import { describe, expect, it, vi } from 'vitest';
import { configArtifactForRuntime } from './config-artifact';
import type { RevTurbineConfig, RevTurbineConfigPlanVariationsItem } from './generated';
import { RevTurbineCheckoutUnavailableError, selectedCheckoutUnavailable } from './checkout-availability';
import { initRevTurbine as initRoot } from './index';
import { initRevTurbine as initHeadless, CtaResolverRegistry } from './headless';
import type { CtaResolverContext } from './placements/types';

const paid: RevTurbineConfigPlanVariationsItem = {
  handle: 'monthly', plan_handle: 'pro', billing_period: 'monthly', segment_handle: null,
  price_amount: 20, currency: 'USD', pricing_model: 'flat', visibility: 'public',
  stripe_price_id: null, price_source: 'static',
};
const selection = { kind: 'plan', planHandle: 'pro', variationHandle: 'monthly' } as const;

function artifact(overrides: Partial<RevTurbineConfig> = {}): RevTurbineConfig {
  const result = configArtifactForRuntime({
    artifact_type: 'playbook', format_version: '1.0.0',
    tenant_id: 'checkout_test', environment_id: 'staging',
    plans: [], entitlements: [], entitlement_rules: [], segments: [], content_ui_paths: [],
    plan_variations: [paid], ...overrides,
  }, 'checkout availability fixture');
  if (!result) throw new Error('Missing checkout fixture');
  return result;
}

describe('exact selected checkout availability', () => {
  it('reports the typed reason only for the selected paid unbound non-production variation', () => {
    const failure = selectedCheckoutUnavailable(artifact(), selection);
    expect(failure).toBeInstanceOf(RevTurbineCheckoutUnavailableError);
    expect(failure).toMatchObject({ code: 'price_not_bound_in_environment', environmentId: 'staging', selection });
    expect(failure?.message).toContain('monthly');
    expect(failure?.message).toContain('staging');
  });

  it('uses the exact selected row rather than the first variation', () => {
    const playbook = artifact({ plan_variations: [
      { ...paid, handle: 'annual', stripe_price_id: 'price_bound' }, paid,
    ] });
    expect(selectedCheckoutUnavailable(playbook, selection)?.code).toBe('price_not_bound_in_environment');
    expect(selectedCheckoutUnavailable(playbook, { ...selection, variationHandle: 'annual' })).toBeUndefined();
  });

  it('permits choosing when no variation was selected, even with one unbound row', () => {
    expect(selectedCheckoutUnavailable(artifact(), undefined)).toBeUndefined();
  });

  it('does not infer selection from another parent or a missing variation', () => {
    expect(selectedCheckoutUnavailable(artifact(), { ...selection, planHandle: 'other' })).toBeUndefined();
    expect(selectedCheckoutUnavailable(artifact(), { ...selection, variationHandle: 'not_selected' })).toBeUndefined();
  });

  it('does not classify an ambiguous identity as an unbound price', () => {
    expect(selectedCheckoutUnavailable(artifact({ plan_variations: [paid, { ...paid, stripe_price_id: 'price_bound' }] }), selection)).toBeUndefined();
  });

  it.each([
    { ...paid, price_amount: 0 },
    { ...paid, stripe_price_id: 'price_bound' },
    { ...paid, price_source: 'clerk' as const },
  ])('preserves free, bound and other-provider purchases', (variation) => {
    expect(selectedCheckoutUnavailable(artifact({ plan_variations: [variation] }), selection)).toBeUndefined();
  });

  it('checks selected add-ons separately from a plan with the same variation handle', () => {
    const { plan_handle: _plan, ...variation } = paid;
    const playbook = artifact({ addon_variations: [{ ...variation, addon_handle: 'storage', price_source: 'static' }] });
    expect(selectedCheckoutUnavailable(playbook, {
      kind: 'addon', addonHandle: 'storage', variationHandle: 'monthly',
    })?.code).toBe('price_not_bound_in_environment');
    expect(selectedCheckoutUnavailable(playbook, {
      kind: 'addon', addonHandle: 'support', variationHandle: 'monthly',
    })).toBeUndefined();
  });

  it('preserves production checkout and cannot decide without an artifact', () => {
    expect(selectedCheckoutUnavailable(artifact({ environment_id: 'production' }), selection)).toBeUndefined();
    expect(selectedCheckoutUnavailable(undefined, selection)).toBeUndefined();
  });
});

describe('public checkout dispatch', () => {
  const context: CtaResolverContext = {
    kind: 'primary', placement: {
      output_id: 'checkout', category: 'fixed', surface: { type: 'modal', template: 'modal_overlay' },
      content: {}, cta_path: { type: 'open_checkout' }, rule_id: 'checkout',
      decision_id: 'checkout', config_version: 'v1', present_upsell: true,
    },
  };

  it('warns from a local artifact once for each paid unbound variation in its named environment', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const session = await initHeadless({
        user: { id: 'checkout_user' }, runtimeMode: 'local_only', analytics: false, anonymousTelemetry: false,
        localRuntime: { playbook: artifact({ plan_variations: [paid, { ...paid, plan_handle: 'enterprise' },
          { ...paid, handle: 'bound', stripe_price_id: 'price_bound' }, { ...paid, handle: 'free', price_amount: 0 }] }) },
      });
      try {
        await session.sdk.whenPlaybookSettled();
        const messages = warning.mock.calls.map(([message]) => String(message)).filter(message => message.includes('has no Stripe price bound'));
        expect(messages).toHaveLength(2);
        expect(messages.every(message => message.includes('monthly') && message.includes('staging'))).toBe(true);
        expect(messages.some(message => message.includes("'pro'"))).toBe(true);
        expect(messages.some(message => message.includes("'enterprise'"))).toBe(true);
      } finally { session.sdk.dispose(); }
    } finally { warning.mockRestore(); vi.unstubAllEnvs(); }
  });

  it.each([['root', initRoot], ['headless', initHeadless]])('%s refuses before the resolver and retains boolean dispatch compatibility', async (_entry, init) => {
    let chosen: typeof selection | undefined = selection;
    const session = await init({
      user: { id: 'checkout_user' }, runtimeMode: 'local_only', analytics: false,
      anonymousTelemetry: false, previewMode: true,
      localRuntime: { playbook: artifact() }, checkoutSelection: () => chosen,
    });
    try {
      const registry = new CtaResolverRegistry();
      let invoked = 0;
      registry.register('open_checkout', () => { invoked += 1; });
      const refusals: RevTurbineCheckoutUnavailableError[] = [];
      const path = { type: 'open_checkout', params: { plan_handle: 'pro' } };
      expect(session.sdk.dispatchCtaClick(path, context, registry, (actualPath, reason) => {
        expect(actualPath).toBe(path);
        if (reason) refusals.push(reason);
      })).toBe(false);
      expect(invoked).toBe(0);
      expect(refusals).toHaveLength(1);
      expect(refusals[0]).toMatchObject({ code: 'price_not_bound_in_environment', selection });
      chosen = undefined;
      expect(session.sdk.dispatchCtaClick(path, context, registry)).toBe(true);
      expect(invoked).toBe(1);
      registry.register('view_plans', () => { invoked += 1; });
      chosen = selection;
      expect(session.sdk.dispatchCtaClick({ type: 'view_plans' }, context, registry)).toBe(true);
      expect(invoked).toBe(2);
    } finally { session.sdk.dispose(); }
  });
});
