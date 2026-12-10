import { describe, expect, it } from 'vitest';
import type { RevTurbineConfig } from '@revt-eng/schema';
import { RevTurbineCustomerSdk } from './customer-side';

function config(): RevTurbineConfig {
  return {
    version: '1.0.0',
    plans: [
      { unique_handle: 'free', name: 'Free', tier_position: 0, sort_order: 0, visibility: 'public' },
      { unique_handle: 'pro', name: 'Pro', tier_position: 1, sort_order: 0, visibility: 'public' },
      { unique_handle: 'secret', name: 'Secret', tier_position: 2, sort_order: 0, visibility: 'unlisted' },
    ],
    addons: [
      { unique_handle: 'support', name: 'Support', sort_order: 0, visibility: 'public' },
    ],
    plan_variations: [
      { handle: 'free_default', plan_handle: 'free', billing_period: 'monthly', segment_handle: null, price_amount: 0, currency: 'usd', pricing_model: 'flat', visibility: 'public', stripe_price_id: null, price_source: 'static' },
      { handle: 'pro_default', plan_handle: 'pro', billing_period: 'monthly', segment_handle: null, price_amount: 4900, currency: 'usd', pricing_model: 'flat', visibility: 'public', stripe_price_id: null, price_source: 'static' },
      { handle: 'pro_startup', plan_handle: 'pro', billing_period: 'monthly', segment_handle: 'startup', price_amount: 2900, currency: 'usd', pricing_model: 'flat', visibility: 'public', stripe_price_id: null, price_source: 'static' },
      { handle: 'secret_default', plan_handle: 'secret', billing_period: 'monthly', segment_handle: null, price_amount: 9900, currency: 'usd', pricing_model: 'flat', visibility: 'public', stripe_price_id: null, price_source: 'static' },
    ],
    addon_variations: [
      { handle: 'support_default', addon_handle: 'support', billing_period: 'monthly', segment_handle: null, price_amount: 1000, currency: 'usd', pricing_model: 'flat', visibility: 'public', stripe_price_id: null, price_source: 'static' },
    ],
    entitlements: [],
    entitlement_rules: [],
    segments: [
      { handle: 'startup', name: 'Startup', dimension_id: 'company_stage', predicates: [{ field: 'stage', operator: 'eq', value: 'startup' }] },
    ],
    content_ui_paths: [],
    surface_templates: [],
    placements: [],
  } as unknown as RevTurbineConfig;
}

function sdk(playbook: RevTurbineConfig = config(), planHandle = 'free'): RevTurbineCustomerSdk {
  const instance = new RevTurbineCustomerSdk({
    tenantId: 'tenant_catalog',
    apiKey: 'test',
    endpoint: 'https://edge.example.com',
    mode: 'snippet',
    runtimeMode: 'local_only',
    locale: 'en-US',
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
    localRuntime: { playbook },
  });
  instance.identify('user_1', { plan_handle: planHandle, custom: { stage: 'startup' } });
  return instance;
}

/** The catalog plus a public plan authored with no price variation at all (BUG-818). */
function configWithVisitorPlan(): RevTurbineConfig {
  const base = config();
  return {
    ...base,
    plans: [
      { unique_handle: 'visitor', name: 'Visitor', tier_position: -1, sort_order: 0, visibility: 'public' },
      ...(base.plans ?? []),
    ],
  } as unknown as RevTurbineConfig;
}

describe('Plan 161 catalog eligibility and price tokens', () => {
  it('returns public plans with segment-specific variation precedence', async () => {
    const plans = await sdk().getEligiblePlans();
    expect(plans.map((plan) => plan.variationHandle)).toEqual(['free_default', 'pro_startup']);
    expect(plans[1]?.price).toEqual({
      price: 2900,
      currency: 'usd',
      pricingModel: 'flat',
      billingPeriod: 'monthly',
    });
  });

  it('lists a public plan with no price variation once, with null variation, segment and price (BUG-818)', async () => {
    const plans = await sdk(configWithVisitorPlan()).getEligiblePlans();
    expect(plans.map((plan) => plan.handle)).toEqual(['visitor', 'free', 'pro']);
    expect(plans[0]).toEqual({
      handle: 'visitor',
      name: 'Visitor',
      tierPosition: -1,
      sortOrder: 0,
      variationHandle: null,
      segmentHandle: null,
      price: null,
    });
  });

  it('formats a null price as an empty token instead of throwing', async () => {
    const instance = sdk(configWithVisitorPlan(), 'visitor');
    expect(instance.getPersonalizationTokens()).toMatchObject({
      plan_price: '',
      upgrade_plan_price: '$0.00',
    });
  });

  it('returns eligible add-ons and formats Playbook prices without a provider', async () => {
    const instance = sdk();
    expect((await instance.getEligibleAddons())[0]?.variationHandle).toBe('support_default');
    expect(instance.getPersonalizationTokens()).toMatchObject({
      plan_price: '$0.00',
      upgrade_plan_price: '$29.00',
    });
  });
});

it('evaluates plans and add-ons over the portable file’s selected price links', async () => {
  const original = config();
  const portable = {
    ...original, environment_id: 'production',
    plan_variations: original.plan_variations?.map(row => ({ ...row, stripe_price_id: 'price_live_' + row.handle })),
    addon_variations: original.addon_variations?.map(row => ({ ...row, stripe_price_id: 'price_live_' + row.handle })),
    environments: { sandbox: { price_links: {
      plan_variations: [{ handle: 'pro_startup', stripe_price_id: 'price_sandbox_pro' }],
      addon_variations: [{ handle: 'support_default', stripe_price_id: 'price_sandbox_support' }],
    } } },
  };
  const instance = new RevTurbineCustomerSdk({
    tenantId: 'tenant_catalog', environmentId: 'sandbox', runtimeMode: 'local_only',
    localRuntime: { playbook: portable }, analytics: false, anonymousTelemetry: false,
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
    user: { id: 'user_1', plan_handle: 'free', custom: { stage: 'startup' } },
  });
  try {
    const plans = await instance.getEligiblePlans();
    const addons = await instance.getEligibleAddons();
    const view = instance.getPlaybook();
    const chosenPlan = plans.find(plan => plan.handle === 'pro')?.variationHandle;
    expect(view?.plan_variations?.find(row => row.handle === chosenPlan)?.stripe_price_id).toBe('price_sandbox_pro');
    expect(view?.addon_variations?.find(row => row.handle === addons[0]?.variationHandle)?.stripe_price_id).toBe('price_sandbox_support');
    expect(view?.plan_variations?.find(row => row.handle === 'pro_default')?.stripe_price_id).toBeNull();
  } finally { instance.dispose(); }
});
