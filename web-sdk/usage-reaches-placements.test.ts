/**
 * BL-0402 — `update({ usage })` must reach placements.
 *
 * `updateUsage()` wrote only the private `usageBalances` store. `can()` and
 * `getUsage()` read it, but the placement resolver's provider context
 * (`synthesizeProviderContext`) built `entitlements.usage` from
 * `userContext.usage` alone and took `limit` only from a per-entry field
 * (default 0). The shared threshold gate (`matchesThresholdTrigger`) fails
 * closed on a missing/zero limit, so `usage_threshold` / `credit_threshold`
 * placements never fired for app-reported usage and the `{{usage_remaining}}`
 * / `{{usage_percent}}` tokens stayed stale.
 *
 * The fix is one usage view every reader shares: app-reported balances win
 * over context amounts, and a missing per-entry limit resolves from the
 * Playbook allowance for the user's current plan (unlimited = no threshold).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RevTurbineCustomerSdk } from './customer-side';
import type { RevTurbineInitOptions } from './customer-side';
import type { RevTurbineConfig } from '@revt-eng/schema';
import { PlaybookSchema } from '@revt-eng/schema';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () =>
    ({ ok: true, status: 202, json: async () => ({}), text: async () => '' } as unknown as Response),
  ));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function thresholdPlacement(
  id: string,
  type: 'usage_threshold' | 'credit_threshold' | 'seat_threshold',
  entitlementHandle: string,
  body: string,
): Record<string, unknown> {
  return {
    id,
    name: id,
    category: 'usage_credit_seat',
    trigger: { type, entitlement_handle: entitlementHandle, threshold_percent: 80 },
    payloads: [
      {
        id: `${id}_p0`,
        target: { plan_ids: [], segment_chips: [] },
        surfaces: [
          {
            template_id: 'banner_warning',
            fields: { header: 'Heads up', body },
            ctas: [],
          },
        ],
        caps: {},
        status: 'active',
      },
    ],
    order: 0,
  };
}

/** Canonical (flat, plan 147) Playbook: plan-scoped allowances on the rules. */
function playbook(): RevTurbineConfig {
  return {
    version: '1.0.0',
    exported_at: '2026-09-28T00:00:00Z',
    plans: [
      { unique_handle: 'starter', name: 'Starter', tier_position: 0, sort_order: 0 },
      { unique_handle: 'scale', name: 'Scale', tier_position: 1, sort_order: 1 },
    ],
    entitlements: [
      { unique_handle: 'api_calls', name: 'API Calls', type: 'usage_limit', unit: 'calls' },
      { unique_handle: 'credits', name: 'Render Credits', type: 'credits', unit: 'credits' },
    ],
    entitlement_rules: [
      {
        id: 'er_api_calls_starter', entitlement_id: 'api_calls',
        targets: [{ kind: 'plan', id: 'starter' }], segment_ids: [],
        kind: 'usage_limit', limit_value: 1000, unit: 'calls', period_scope: 'per_month', enforcement: 'hard_block',
      },
      {
        id: 'er_api_calls_scale', entitlement_id: 'api_calls',
        targets: [{ kind: 'plan', id: 'scale' }], segment_ids: [],
        kind: 'usage_limit', limit_value: 'unlimited', unit: 'calls', period_scope: 'per_month', enforcement: 'hard_block',
      },
      {
        id: 'er_credits_starter', entitlement_id: 'credits',
        targets: [{ kind: 'plan', id: 'starter' }], segment_ids: [],
        kind: 'credits', allowance_value: 20, reset_period: 'month', unit: 'credits', max_balance: null,
      },
    ],
    segments: [],
    content_ui_paths: [],
    surface_templates: [
      { id: 'banner_warning', surface_type: 'banner', fields: [] },
    ],
    placements: [
      {
        id: 'pl_quota_meter',
        name: 'pl_quota_meter',
        category: 'fixed',
        trigger: { type: 'surface_render', slot_id: 'sidebar_usage' },
        payloads: [
          {
            id: 'pl_quota_meter_p0',
            target: { plan_ids: [], segment_chips: [] },
            surfaces: [
              {
                template_id: 'banner_warning',
                fields: {
                  header: 'API Calls',
                  body: '{{usage_current}} / {{usage_limit}} used ({{calls_usage_remaining}} left)',
                },
                ctas: [],
              },
            ],
            caps: {},
            status: 'active',
          },
        ],
        order: 0,
      },
      thresholdPlacement(
        'pl_usage_warning', 'usage_threshold', 'api_calls',
        "You've used {{usage_percent}}% — {{usage_remaining}} calls left.",
      ),
      thresholdPlacement(
        'pl_credits_low', 'credit_threshold', 'credits',
        '{{usage_remaining}} credits left ({{usage_percent}}% used).',
      ),
    ],
  } as unknown as RevTurbineConfig;
}

function makeSdk(overrides: Partial<RevTurbineInitOptions> = {}): RevTurbineCustomerSdk {
  return new RevTurbineCustomerSdk({
    tenantId: 'tenant_bl0402',
    apiKey: 'sk_test',
    publicKey: 'pub_test',
    environmentId: 'staging',
    endpoint: 'https://edge.example.com',
    mode: 'snippet',
    runtimeMode: 'local_only',
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
    localRuntime: { playbook: playbook() },
    ...overrides,
  });
}

async function decide(sdk: RevTurbineCustomerSdk, name: string) {
  const placementId = await sdk.registerPlacement({ name });
  return sdk.getPlacementDecision({ placementId, userId: 'u_1' });
}

describe('BL-0413: usage limits reach every public reader', () => {
  it.each([
    { included_count: 10, max_seats: 20, expected: 10 },
    { max_seats: 10, expected: 10 },
    { included_count: 0, max_seats: 10, expected: undefined },
    { included_count: 'unlimited', max_seats: 10, expected: undefined },
  ])('resolves seat thresholds from $expected seats', async ({ expected, ...allowance }) => {
    const config = PlaybookSchema.parse({
      artifact_type: 'playbook', format_version: '1.0.0',
      tenant_id: 'tenant_bl0402', environment_id: 'staging',
      plans: [{ unique_handle: 'starter', name: 'Starter' }],
      entitlements: [{ unique_handle: 'seats', name: 'Seats', type: 'seat', unit: 'seats' }],
      entitlement_rules: [{
        id: 'seats_starter', entitlement_id: 'seats', kind: 'seat',
        targets: [{ kind: 'plan', id: 'starter' }], ...allowance,
      }],
      segments: [], content_ui_paths: [],
      surface_templates: [{ id: 'banner_warning', surface_type: 'banner', fields: [] }],
      placements: [thresholdPlacement('seat_warning', 'seat_threshold', 'seats', '{{usage_limit}} seats')],
    });
    const sdk = makeSdk({ localRuntime: { playbook: config } });
    sdk.identify('u_1', { plan_handle: 'starter' });
    sdk.update({ usage: { seats: 8 } });
    expect(sdk.getPersonalizationTokens().usage_limit).toBe(expected);
    expect((await decide(sdk, 'seat_warning')).visible).toBe(expected !== undefined);
  });

  it('resolves a wire rule without kind from its entitlement', async () => {
    const config = playbook();
    config.entitlement_rules = config.entitlement_rules.map((rule) => {
      const portable = { ...rule };
      delete portable.kind;
      delete portable.unit;
      return portable;
    });
    const sdk = makeSdk({ localRuntime: { playbook: config } });
    sdk.identify('u_1', { plan_handle: 'starter' });
    sdk.update({ usage: { api_calls: 800 } });
    expect((await decide(sdk, 'pl_usage_warning')).visible).toBe(true);
    expect(sdk.getPersonalizationTokens().usage_limit).toBe(1000);
    expect(sdk.getUsage().calls).toEqual({ current: 800, limit: 1000 });
  });

  it('recomputes limits when a hosted Playbook arrives after usage', async () => {
    let loaded: RevTurbineConfig | undefined;
    let deliver = () => {};
    const delivery = new Promise<void>((resolve) => { deliver = resolve; });
    const sdk = makeSdk({
      runtimeMode: 'revturbine_server',
      configProvider: {
        getPlaybook: () => loaded,
        refresh: async () => { await delivery; loaded = playbook(); return loaded; },
      },
    });
    sdk.identify('u_1', { plan_handle: 'starter' });
    sdk.update({ usage: { api_calls: 800 } });
    expect(sdk.getPersonalizationTokens().usage_limit).toBeUndefined();
    deliver();
    await sdk.whenPlaybookSettled();
    expect(sdk.getPersonalizationTokens().usage_limit).toBe(1000);
    expect((await decide(sdk, 'pl_usage_warning')).visible).toBe(true);
  });

  it('uses the explicit context limit for personalization without changing getUsage', () => {
    const sdk = makeSdk();
    sdk.identify('u_1', {
      plan_handle: 'starter',
      usage: { api_calls: { entitlement_handle: 'api_calls', unit: 'calls', amount: 4000, limit: 5000 } },
    });
    expect(sdk.getPersonalizationTokens()).toMatchObject({
      usage_current: 4000, usage_limit: 5000, usage_remaining: 1000, usage_percent: 80,
    });
    expect(sdk.getUsage().calls).toEqual({ current: 4000, limit: 1000 });
  });
});

describe('BL-0402: update({ usage }) reaches usage_threshold placements', () => {
  it('hides the 80% usage warning at 50% and shows it at 80%', async () => {
    const sdk = makeSdk();
    sdk.identify('u_1', { plan_handle: 'starter' });

    sdk.update({ usage: { api_calls: 500 } });
    expect((await decide(sdk, 'pl_usage_warning')).visible).toBe(false);

    sdk.update({ usage: { api_calls: 800 } });
    const at80 = await decide(sdk, 'pl_usage_warning');
    expect(at80.visible).toBe(true);
    // Tokens read the same view: 800 of the Playbook's 1000 allowance.
    expect(at80.content.body).toBe("You've used 80% — 200 calls left.");
  });

  it('updateUsage() behaves the same as update({ usage })', async () => {
    const sdk = makeSdk();
    sdk.identify('u_1', { plan_handle: 'starter' });
    sdk.updateUsage({ api_calls: 950 });
    const decision = await decide(sdk, 'pl_usage_warning');
    expect(decision.visible).toBe(true);
    expect(decision.content.body).toBe("You've used 95% — 50 calls left.");
  });

  it('the app-reported balance overrides a stale init/identify usage amount', async () => {
    const sdk = makeSdk();
    sdk.identify('u_1', {
      plan_handle: 'starter',
      usage: { api_calls: { entitlement_handle: 'api_calls', unit: 'calls', amount: 100 } },
    });
    expect((await decide(sdk, 'pl_usage_warning')).visible).toBe(false);

    sdk.update({ usage: { api_calls: 900 } });
    const decision = await decide(sdk, 'pl_usage_warning');
    expect(decision.visible).toBe(true);
    expect(decision.content.body).toBe("You've used 90% — 100 calls left.");
  });

  it('a per-entry limit on the user context still wins over the Playbook allowance', async () => {
    const sdk = makeSdk();
    sdk.identify('u_1', {
      plan_handle: 'starter',
      usage: { api_calls: { entitlement_handle: 'api_calls', unit: 'calls', amount: 0, limit: 5000 } },
    });
    sdk.update({ usage: { api_calls: 900 } });
    // 900 / 5000 = 18% — below threshold, even though 900 / 1000 would fire.
    expect((await decide(sdk, 'pl_usage_warning')).visible).toBe(false);
  });

  it('an unlimited plan allowance never fires the threshold', async () => {
    const sdk = makeSdk();
    sdk.identify('u_1', { plan_handle: 'scale' });
    sdk.update({ usage: { api_calls: 1_000_000 } });
    expect((await decide(sdk, 'pl_usage_warning')).visible).toBe(false);
  });
});

describe('BL-0402: update({ usage }) reaches credit_threshold placements', () => {
  it('hides the low-credits warning at 50% consumed and shows it at 80%', async () => {
    const sdk = makeSdk();
    sdk.identify('u_1', { plan_handle: 'starter' });

    sdk.update({ usage: { credits: 10 } });
    expect((await decide(sdk, 'pl_credits_low')).visible).toBe(false);

    sdk.update({ usage: { credits: 16 } });
    const at80 = await decide(sdk, 'pl_credits_low');
    expect(at80.visible).toBe(true);
    expect(at80.content.body).toBe('4 credits left (80% used).');
  });
});

describe('BL-0402: usage tokens in decision content read the same view', () => {
  it('fills a fixed quota meter from app-reported usage and the plan allowance', async () => {
    const sdk = makeSdk();
    sdk.identify('u_1', { plan_handle: 'starter' });
    sdk.update({ usage: { api_calls: 500 } });
    expect((await decide(sdk, 'pl_quota_meter')).content.body).toBe('500 / 1000 used (500 left)');

    sdk.update({ usage: { api_calls: 800 } });
    expect((await decide(sdk, 'pl_quota_meter')).content.body).toBe('800 / 1000 used (200 left)');
  });

  it('leaves limit-derived tokens untouched when no limit is known (unlimited plan)', async () => {
    const sdk = makeSdk();
    sdk.identify('u_1', { plan_handle: 'scale' });
    sdk.update({ usage: { api_calls: 42 } });
    expect((await decide(sdk, 'pl_quota_meter')).content.body)
      .toBe('42 / {{usage_limit}} used ({{calls_usage_remaining}} left)');
  });
});

describe('ST-11960: a usage value older than its variable allows is not written into decision content', () => {
  const declared = (maxAgeSeconds: number): RevTurbineConfig => ({
    ...playbook(),
    personalization_tokens: [
      { token: 'usage_current', label: 'Used', category: 'usage', fallback: 'your', max_age_seconds: maxAgeSeconds },
    ],
  });

  afterEach(() => vi.useRealTimers());

  it('writes a fresh value in, then leaves the variable for the renderer once it is too old', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T00:00:00Z'));
    const sdk = makeSdk({ localRuntime: { playbook: declared(60) } });
    sdk.identify('u_1', { plan_handle: 'starter' });
    sdk.update({ usage: { api_calls: 500 } });
    expect((await decide(sdk, 'pl_quota_meter')).content.body).toBe('500 / 1000 used (500 left)');

    vi.advanceTimersByTime(61_000);
    // Only the declared variable is held back; the others keep their values.
    expect((await decide(sdk, 'pl_quota_meter')).content.body).toBe('{{usage_current}} / 1000 used (500 left)');

    sdk.update({ usage: { api_calls: 510 } });
    expect((await decide(sdk, 'pl_quota_meter')).content.body).toBe('510 / 1000 used (490 left)');
  });

  it('a variable with no max_age_seconds is written in however old the value is', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T00:00:00Z'));
    const sdk = makeSdk();
    sdk.identify('u_1', { plan_handle: 'starter' });
    sdk.update({ usage: { api_calls: 500 } });
    vi.advanceTimersByTime(86_400_000);
    expect((await decide(sdk, 'pl_quota_meter')).content.body).toBe('500 / 1000 used (500 left)');
  });
});

describe('BL-0402: getUsage() is unchanged', () => {
  it('reports the same current + plan-scoped limit before and after the fix', () => {
    const sdk = makeSdk();
    sdk.identify('u_1', { plan_handle: 'starter' });
    sdk.update({ usage: { api_calls: 800, credits: 16 } });
    expect(sdk.getUsage()).toEqual({
      calls: { current: 800, limit: 1000 },
      credits: { current: 16, limit: 20 },
    });
  });

  it('reports no limit for an unlimited allowance', () => {
    const sdk = makeSdk();
    sdk.identify('u_1', { plan_handle: 'scale' });
    sdk.update({ usage: { api_calls: 42 } });
    expect(sdk.getUsage()).toEqual({ calls: { current: 42 } });
  });
});
