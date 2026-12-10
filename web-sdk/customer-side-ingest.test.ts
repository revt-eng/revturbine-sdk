/**
 * Plan 41 TASK-5 — web-SDK clickstream ingest path.
 *
 * Asserts the re-pointed ingest behavior (REQ-8 / AC-10):
 *   - the batch POSTs to `/api/track` (NOT the retired
 *     `/api/events/ingest` or `/api/telemetry`),
 *   - it is shaped as the canonical scaffold `TrackIngestBatch`
 *     (`{ events: TrackEvent[] }`),
 *   - it authenticates with the `public` ingest key (falling back to
 *     `apiKey` only when unset),
 *   - the tenant is NOT sent as a header (derived from the token —
 *     plan 41 REQ-13),
 *   - `experiment_id` / `variant_key` survive end-to-end (REQ-7),
 *   - there is NO legacy telemetry fallback on failure (Q-3 — the
 *     `/api/telemetry` sink was retired in TASK-4b), and ingest
 *     failures never throw into the customer app.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { RevTurbineCustomerSdk } from './customer-side';
import type { RevTurbineInitOptions } from './customer-side';
import { admittedSdk } from '../tests/helpers/admitted-sdk';
import { fallbackAccountId, isFallbackAccountId } from './account-identity';

type FetchCall = { url: string; init: RequestInit };

let calls: FetchCall[];
let fetchImpl: (url: string, init: RequestInit) => Promise<Response>;

function okResponse(): Response {
  return {
    ok: true,
    status: 202,
    json: async () => ({ accepted: 1 }),
    text: async () => '',
  } as unknown as Response;
}

beforeEach(() => {
  calls = [];
  fetchImpl = async () => okResponse();
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return fetchImpl(String(url), init ?? {});
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function makeSdk(over: Partial<RevTurbineInitOptions> = {}): Promise<RevTurbineCustomerSdk> {
  return admittedSdk({
    user: { id: 'u_test' },
    tenantId: 'tenant_abc',
    // No `apiKey` by default: on a backend (this test's Node runtime) a server
    // key would be the ingest bearer (hosted-server-key.test.ts).
    publicKey: 'pub_ingest_key',
    environmentId: 'staging',
    endpoint: 'https://edge.example.com',
    mode: 'snippet',
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
    ...over,
  });
}

/** The single POST to `/api/track`, with its parsed JSON body. */
function trackCall(): { url: string; init: RequestInit; body: { events: Array<Record<string, unknown>> } } {
  const hit = calls.find((c) => c.url.endsWith('/api/track'));
  expect(hit, 'expected a POST to /api/track').toBeDefined();
  return { ...hit!, body: JSON.parse(String(hit!.init.body)) };
}

describe('web-SDK clickstream ingest → /api/track', () => {
  it('keeps local artifact precedence without connected reads or ingest when explicitly local-only', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sdk = await makeSdk({ runtimeMode: 'local_only', environmentId: 'production', localRuntime: { playbook: {
      version: '1.0.0', tenant_id: 'tenant_abc', environment_id: 'staging',
      plans: [], entitlements: [], entitlement_rules: [], segments: [], content_ui_paths: [],
    } } });
    try {
      await sdk.capture('environment_probe', {}, { immediate: true });
      expect(sdk.getPlaybook()?.environment_id).toBe('staging');
      expect(calls.filter((call) => call.url.includes('/api/track') || call.url.includes('/api/sdk/config'))).toHaveLength(0);
      expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(1);
    } finally { sdk.dispose(); }
  });
  it('POSTs a TrackIngestBatch to /api/track with the public ingest key', async () => {
    const sdk = await makeSdk();
    await sdk.capture(
      'placement_presented',
      { experiment_id: 'exp_1', variant_key: 'B', payload: { placement_id: 'pl_9', surface_slot_id: 'slot_3' } },
      { immediate: true },
    );

    const { url, init, body } = trackCall();
    expect(url).toBe('https://edge.example.com/api/track');
    expect(init.method).toBe('POST');

    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer pub_ingest_key');
    // Tenant is derived from the verified token, never a header (REQ-13).
    expect('x-tenant-id' in headers).toBe(false);

    // TrackIngestBatch shape: { events: TrackEvent[] }.
    expect(Array.isArray(body.events)).toBe(true);
    const ev = body.events.find((e) => e.event_name === 'placement_presented')!;
    expect(ev).toBeDefined();
    expect(ev.environment_id).toBe('staging');
    expect(typeof ev.user_id).toBe('string');
    expect((ev.user_id as string).length).toBeGreaterThan(0);
    // BL-0117 / Kent's D-13: no account was identified on this SDK, so
    // `account_id` carries the LABELLED user fallback. It used to be the bare
    // user id, indistinguishable from a real account, which is what poisoned
    // the account map.
    expect(isFallbackAccountId(ev.account_id as string)).toBe(true);
    expect(ev.account_id).toBe(fallbackAccountId(ev.user_id as string));
    expect(ev.account_id).not.toBe(ev.user_id);
    expect(typeof ev.event_ts).toBe('string');
    // REQ-7: experiment_id / variant_key preserved end-to-end.
    expect(ev.experiment_id).toBe('exp_1');
    expect(ev.variant_key).toBe('B');
    // Nested-payload clickstream fields lifted out.
    expect(ev.placement_id).toBe('pl_9');
    expect(ev.surface_slot_id).toBe('slot_3');
    // Raw SDK property bag preserved as the optional JSON string.
    expect(typeof ev.properties).toBe('string');
    expect(JSON.parse(ev.properties as string)).toMatchObject({ source: expect.any(String) });
  });

  it('never calls the retired /api/events/ingest or /api/telemetry routes', async () => {
    const sdk = await makeSdk();
    await sdk.capture('feature_used', {}, { immediate: true });
    expect(calls.some((c) => c.url.includes('/api/events/ingest'))).toBe(false);
    expect(calls.some((c) => c.url.includes('/api/telemetry'))).toBe(false);
    expect(calls.some((c) => c.url.endsWith('/api/track'))).toBe(true);
  });

  it('has no legacy fallback and does not throw when /api/track fails (Q-3)', async () => {
    fetchImpl = async (u: string) => {
      if (u.endsWith('/api/track')) throw new Error('network down');
      return okResponse();
    };
    const sdk = await makeSdk();
    await expect(sdk.capture('feature_used', {}, { immediate: true })).resolves.toBeUndefined();
    // The retired telemetry sink is never attempted as a fallback.
    expect(calls.some((c) => c.url.includes('/api/telemetry'))).toBe(false);
  });

  it('does NOT fall back to apiKey for auth when no publicKey is configured (BL-0113)', async () => {
    // Until 0.11.0 this sent the SERVER key as the browser bearer. Plan 257
    // deprecated that alias in 0.10.0 and promised removal one minor later;
    // BL-0113 is that removal, so the bearer is now empty rather than a secret.
    // The rule is a BROWSER rule: on a backend the server key is the intended
    // credential (hosted-server-key.test.ts).
    vi.stubGlobal('window', { location: { hostname: 'app.example.com' }, addEventListener: () => undefined });
    vi.stubGlobal('document', { addEventListener: () => undefined });
    const sdk = await makeSdk({ publicKey: undefined, apiKey: 'sk_secret_key' });
    await sdk.capture('feature_used', {}, { immediate: true });
    const headers = trackCall().init.headers as Record<string, string>;
    expect(headers.authorization).not.toContain('sk_secret_key');
    expect(headers.authorization).toBe('Bearer ');
  });

  it.each([
    ['omitted', undefined],
    ['empty', ''],
    ['whitespace-only', '   '],
  ])("defaults environment_id to 'production' when environmentId is %s", async (_label, environmentId) => {
    const sdk = await makeSdk({ environmentId });
    await sdk.capture('feature_used', {}, { immediate: true });
    const ev = trackCall().body.events.find((e) => e.event_name === 'feature_used')!;
    expect(ev.environment_id).toBe('production');
  });
});
