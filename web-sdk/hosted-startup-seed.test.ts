/** Bundled evaluation is available during hosted startup; delivery alone admits scope. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '@revt-eng/core/bundle';
import { RevTurbineCustomerSdk, type RevTurbineInitOptions } from './customer-side';
import { CtaResolverRegistry } from './headless';
import type { CtaResolverContext } from './placements/types';

const seed = {
  artifact_type: 'playbook', format_version: '1.0.0', bundle_schema_version: 16,
  tenant_id: 'bundled_tenant', environment_id: 'production', playbook_version_id: 'bundled',
  plans: [{ unique_handle: 'pro', name: 'Pro', tier_position: 0, sort_order: 0 }],
  plan_variations: [{ handle: 'monthly', plan_handle: 'pro', billing_period: 'monthly',
    price_amount: 20, currency: 'USD', pricing_model: 'flat_rate', price_source: 'static',
    stripe_price_id: 'price_live_pro' }],
  environments: { staging: { price_links: { plan_variations: [{ handle: 'monthly', stripe_price_id: 'price_test_pro' }] } } },
  entitlements: [
    { unique_handle: 'exports', name: 'Exports', type: 'feature' },
    { unique_handle: 'sso', name: 'SSO', type: 'feature' },
    { unique_handle: 'credits', name: 'Credits', type: 'credits' },
  ],
  entitlement_rules: [
    { id: 'r_sso', entitlement_id: 'sso', targets: [{ kind: 'plan', id: 'pro' }], segment_ids: [], type_fields: { kind: 'feature', enabled: true } },
    { id: 'r_credits', entitlement_id: 'credits', targets: [{ kind: 'plan', id: 'pro' }], segment_ids: [], type_fields: { kind: 'credits', allowance_value: 100, enforcement: 'hard_block' } },
  ],
  segments: [], content_ui_paths: [],
  placements: [{ id: 'pl_home', name: 'slot_home', category: 'other_conversion', order: 0, trigger: {},
    payloads: [{ id: 'payload_home', target: { plan_ids: [], segment_chips: [] },
      surfaces: [{ template_id: 'banner_placement', fields: { header: 'Bundled', body: '' }, ctas: [] }], caps: {} }],
  }],
};
const clients: RevTurbineCustomerSdk[] = [];
afterEach(() => {
  clients.splice(0).forEach(sdk => sdk.dispose());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function client(environmentId?: string, overrides: Partial<RevTurbineInitOptions> = {}) {
  const sdk = new RevTurbineCustomerSdk({
    publicKey: 'pub_test', endpoint: 'https://edge.example.com', runtimeMode: 'revturbine_server',
    ...(environmentId ? { environmentId } : {}),
    user: { id: 'user_seed', plan_handle: 'pro', entitlements: { exports: true } },
    analytics: false, anonymousTelemetry: false,
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
    localRuntime: { playbook: seed },
    ...overrides,
  });
  clients.push(sdk);
  sdk.setPlaybookWaitBoundMs(0);
  return sdk;
}

async function header(sdk: RevTurbineCustomerSdk) {
  const placementId = await sdk.registerSurfaceSlot({ id: 'slot_home', name: 'slot_home', surfaceTemplateIds: ['banner_placement'] });
  const decision = await sdk.getPlacementDecision({ placementId, userId: 'user_seed' });
  expect(decision.visible).toBe(true);
  return decision.content.header;
}

async function bundledVerdicts(sdk: RevTurbineCustomerSdk) {
  expect(await sdk.can('exports')).toMatchObject({ allowed: true, reason: 'entitlement_mirrored' });
  expect(await sdk.can('sso')).toMatchObject({ allowed: true });
  expect(await sdk.can('credits', { balance: 2, cost: 3 })).toMatchObject({ allowed: false, reason: 'credit_balance_exhausted' });
  expect(await header(sdk)).toBe('Bundled');
}

describe('hosted bundled Playbook startup', () => {
  it.each(['pending', '503'])('evaluates mirrored context, plan rules, credit denial and placement during %s first delivery', async outcome => {
    let release!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { release = resolve; });
    vi.stubGlobal('fetch', vi.fn(async () => outcome === 'pending' ? pending : new Response(null, { status: 503 })));
    const sdk = client();
    if (outcome === '503') await sdk.whenEnvironmentAdmitted();
    await bundledVerdicts(sdk);
    expect(sdk.getPlaybook()?.playbook_version_id).toBe('bundled');
    expect(sdk.getPlaybookDeliveryInfo()).toBeUndefined();
    expect(Reflect.get(sdk, 'tenantId')).not.toBe('bundled_tenant');
    sdk.dispose();
    release(new Response(null, { status: 503 }));
  });

  it('does not choose delivery tenant or environment from the seed, and hands evaluation over after admission', async () => {
    let release!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { release = resolve; });
    const requests: Array<{ url: string; tenant: string | null }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, tenant: new Headers(init?.headers).get('x-tenant-id') });
      if (url.includes('/api/sdk/bootstrap')) return new Response(null, { status: 404 });
      return pending;
    }));
    const sdk = client();
    await bundledVerdicts(sdk);
    await vi.waitFor(() => expect(requests.some(request => request.url.includes('/api/sdk/config'))).toBe(true));
    expect(requests.every(request => request.tenant === null && !new URL(request.url).searchParams.has('environment_id'))).toBe(true);
    const { environments: _environmentLinks, ...hosted } = seed;
    const delivered = { ...hosted,
      plan_variations: seed.plan_variations.map(variation => ({ ...variation, stripe_price_id: 'price_test_pro' })),
      tenant_id: 'key_tenant', environment_id: 'staging', playbook_version_id: 'delivered',
      entitlement_rules: [], placements: seed.placements.map(placement => ({ ...placement,
        payloads: placement.payloads.map(payload => ({ ...payload, surfaces: payload.surfaces.map(surface => ({ ...surface, fields: { header: 'Delivered', body: '' } })) })),
      })) };
    const text = JSON.stringify(delivered);
    release(new Response(text, { headers: { 'x-rt-environment-id': 'staging', 'x-bundle-sha256': await sha256Hex(new TextEncoder().encode(text)) } }));
    await sdk.whenEnvironmentAdmitted();
    expect(sdk.getPlaybook()).toMatchObject({ tenant_id: 'key_tenant', environment_id: 'staging', playbook_version_id: 'delivered' });
    expect(sdk.getPlaybook()?.plan_variations?.[0]?.stripe_price_id).toBe('price_test_pro');
    expect(await sdk.can('sso')).toMatchObject({ allowed: false });
    expect(await header(sdk)).toBe('Delivered');
  });

  it('strips production and staging provider prices while the seed is unverified', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })));
    const sdk = client('staging');
    await sdk.whenEnvironmentAdmitted();
    expect(sdk.getPlaybook()?.plan_variations?.[0]?.stripe_price_id).toBeNull();
    expect(JSON.stringify(sdk.getPlaybook()?.plan_variations)).not.toMatch(/price_live_pro|price_test_pro/);
  });

  it('uses the seed during draft 503 without claiming draft delivery metadata', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })));
    const sdk = client('staging', { playbook: 'draft' });
    await sdk.whenEnvironmentAdmitted();
    await bundledVerdicts(sdk);
    expect(sdk.getPlaybookDeliveryInfo()).toBeUndefined();
  });

  it('revokes the seed on an invalid draft response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'draft_invalid', findings: [] }, { status: 422 })));
    const sdk = client('staging', { playbook: 'draft' });
    await expect(sdk.whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'draft_invalid' });
    expect(sdk.getPlaybook()).toBeUndefined();
    expect(sdk.getPlaybookDeliveryInfo()).toBeUndefined();
  });

  it('revokes bundled decisions on an explicit scope refusal', async () => {
    let release!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { release = resolve; });
    vi.stubGlobal('fetch', vi.fn(async () => pending));
    const sdk = client('staging');
    await bundledVerdicts(sdk);
    release(Response.json({ code: 'environment_key_mismatch' }, { status: 403 }));
    await expect(sdk.whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_key_mismatch' });
    expect(sdk.getPlaybook()).toBeUndefined();
    expect(await sdk.can('sso')).toMatchObject({ allowed: false, reason: 'config_unavailable' });
  });
});


describe.each(['launched', 'draft'])('pinned-key %s bundled startup', playbook => {
  it.each(['503', 'network'])('retains seed evaluation after %s without an unsigned config fallback', async outcome => {
    const keys = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']);
    const requests: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      requests.push(String(input));
      if (outcome === 'network') throw new TypeError('temporarily unavailable');
      return new Response(null, { status: 503 });
    }));
    const sdk = client('staging', {
      playbook: playbook === 'draft' ? 'draft' : 'launched',
      trustedManifestKeys: [{ key_id: 'pinned', publicKey: keys.publicKey }],
    });
    await sdk.whenEnvironmentAdmitted();
    await bundledVerdicts(sdk);
    expect(sdk.getPlaybookDeliveryInfo()).toBeUndefined();
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every(url => new URL(url).pathname === '/api/sdk/bootstrap')).toBe(true);
    expect(requests.every(url => new URL(url).searchParams.get('environment_id') === 'staging')).toBe(true);
  });
});

it('does not dispatch a registered checkout resolver for a seed before admission', async () => {
  let release!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { release = resolve; });
  vi.stubGlobal('fetch', vi.fn(async () => pending));
  const sdk = client();
  const resolver = vi.fn();
  const fallback = vi.fn();
  const registry = new CtaResolverRegistry();
  registry.register('open_checkout', resolver);
  const path = { type: 'open_checkout', params: { plan_handle: 'pro', stripe_price_id: 'price_live_pro' } };
  const context: CtaResolverContext = { kind: 'primary', placement: {
    output_id: 'checkout', category: 'fixed', surface: { type: 'modal', template: 'modal_overlay' },
    content: {}, cta_path: path, rule_id: 'checkout', decision_id: 'checkout', config_version: 'bundled', present_upsell: true,
  } };
  expect(sdk.dispatchCtaClick(path, context, registry, fallback)).toBe(false);
  expect(resolver).not.toHaveBeenCalled();
  expect(fallback).toHaveBeenCalledExactlyOnceWith({ type: 'open_checkout', params: { plan_handle: 'pro' } });
  sdk.dispose();
  release(new Response(null, { status: 503 }));
});
