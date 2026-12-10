/**
 * Plan 157 TASK-5 — web-SDK consumes GET /api/sdk/client-context.
 *
 * `fetchClientContext(rt_client_)` enriches the held UserContext with the user's
 * server-known client-safe fields (trial state + coarse billing health), which
 * thread through `synthesizeProviderContext` into provider state. The token is
 * held in memory only and never logged; enrichment is best-effort.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RevTurbineCustomerSdk } from './customer-side';
import type { RevTurbineInitOptions, RevTurbineUserContext } from './customer-side';
import { admittedSdk } from '../tests/helpers/admitted-sdk';

function makeSdk(over: Partial<RevTurbineInitOptions> = {}): Promise<RevTurbineCustomerSdk> {
  return admittedSdk({
    user: { id: 'u_test' },
    tenantId: 'tenant_cc_test',
    apiKey: 'sk_test',
    publicKey: 'pub_test',
    environmentId: 'staging',
    endpoint: 'https://edge.example.com',
    mode: 'snippet',
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
    ...over,
  });
}

interface ResponseLike {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}

function stubFetch(response: ResponseLike) {
  const fn = vi.fn(async () => response as unknown as Response);
  vi.stubGlobal('fetch', fn);
  return fn;
}

const CLIENT_CTX = {
  environment_id: 'staging',
  subject: 'user_1',
  context_version: 'ctx_1',
  trial: { status: 'active', days_remaining: 8, ends_at: '2026-08-01T00:00:00Z' },
  billing: { health: 'attention_required' },
  capabilities: { can_upgrade: true, can_manage_billing: true },
};

function priv(sdk: RevTurbineCustomerSdk) {
  return sdk as unknown as {
    userContext: RevTurbineUserContext & { builtin_dimensions?: Record<string, string> };
    clientContextToken?: string;
    synthesizeProviderContext(): { plan?: { paymentAtRisk?: boolean } } | undefined;
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('web-SDK fetchClientContext (plan 157 T5)', () => {
  it('BL-0422: carries trial episode identity across HTTP into the public context', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      ...CLIENT_CTX,
      trial: { ...CLIENT_CTX.trial, instance_id: 'trial_http_1', started_at: '2026-07-01T00:00:00Z' },
    }), { status: 200, headers: { 'content-type': 'application/json' } })));
    const sdk = await makeSdk({ runtimeMode: 'local_only' });
    sdk.identify('user_1');
    await sdk.fetchClientContext('rt_client_trial');
    expect(sdk.getUserContext().trial).toMatchObject({
      instance_id: 'trial_http_1', started_at: '2026-07-01T00:00:00Z', days_remaining: 8,
    });
  });

  it('fetches /api/sdk/client-context with the client token and merges trial + billing', async () => {
    const fetchMock = stubFetch({
      ok: true,
      status: 200,
      json: async () => CLIENT_CTX,
      text: async () => '',
    });
    const sdk = await makeSdk();
    sdk.setUserContext({ id: 'u1' } as RevTurbineUserContext);

    await sdk.fetchClientContext('rt_client_abc');

    // A context change re-evaluates segments (which also calls fetch), so find
    // OUR client-context call specifically.
    const ccCall = fetchMock.mock.calls.find((c) =>
      String(c[0]).includes('/api/sdk/client-context'),
    );
    expect(ccCall?.[0]).toBe('https://edge.example.com/api/sdk/client-context?environment_id=staging');
    expect((ccCall?.[1]?.headers as Record<string, string>).authorization).toBe('Bearer rt_client_abc');

    const uc = priv(sdk).userContext;
    expect(uc.trial?.state).toBe('active');
    expect(uc.trial?.in_trial).toBe(true);
    expect(uc.trial?.days_remaining).toBe(8);
    expect(uc.payment_at_risk).toBe(true);
    // (The payment_at_risk → provider-state threading is pinned by the plan-138
    // billing-signals test; here we prove the fetch merges it into UserContext.)
  });

  it('holds the token in memory and reuses it when called with no arg', async () => {
    const fetchMock = stubFetch({
      ok: true,
      status: 200,
      json: async () => CLIENT_CTX,
      text: async () => '',
    });
    const sdk = await makeSdk();
    await sdk.fetchClientContext('rt_client_abc');
    await sdk.fetchClientContext();
    const ccCalls = fetchMock.mock.calls.filter((c) =>
      String(c[0]).includes('/api/sdk/client-context'),
    );
    expect(ccCalls).toHaveLength(2);
    for (const call of ccCalls) {
      expect((call[1]?.headers as Record<string, string>).authorization).toBe('Bearer rt_client_abc');
    }
  });

  it('clears the token on 401 and never throws on network error', async () => {
    stubFetch({ ok: false, status: 401, json: async () => ({}), text: async () => '' });
    const sdk = await makeSdk();
    await expect(sdk.fetchClientContext('rt_client_expired')).resolves.toBeUndefined();
    expect(priv(sdk).clientContextToken).toBeUndefined();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down');
      }),
    );
    await expect(sdk.fetchClientContext('rt_client_x')).resolves.toBeUndefined();
  });

  it('does not overwrite an app-set value with server context (app trait wins)', async () => {
    stubFetch({ ok: true, status: 200, json: async () => CLIENT_CTX, text: async () => '' });
    const sdk = await makeSdk();
    // App explicitly says the user is NOT at risk; server enrichment must not
    // clobber an app-set custom trait. (trial is RevTurbine-authoritative and
    // does refresh — asserted above.)
    sdk.setUserContext({ id: 'u1', custom: { tier: 'gold' } } as RevTurbineUserContext);
    await sdk.fetchClientContext('rt_client_abc');
    expect(priv(sdk).userContext.custom?.tier).toBe('gold');
  });

  // Plan 179 TASK-1 (F-74 browser half), reshaped by plan 191: the
  // server-derived plan (Q-2 shape { handle, name }) patches natively as the
  // first-class `plan_handle` — THE identity the single plan resolver reads —
  // with the display object riding along by `handle`. No plan.id shim.
  it('patches the server-derived plan_handle into the context (purchase updates decisions)', async () => {
    stubFetch({
      ok: true,
      status: 200,
      json: async () => ({ ...CLIENT_CTX, plan: { handle: 'pro', name: 'Pro' } }),
      text: async () => '',
    });
    const sdk = await makeSdk();
    // App supplied a stale plan — the Stripe-webhook truth overlays it.
    sdk.setUserContext({ id: 'u1', plan_handle: 'free', plan: { handle: 'free', name: 'Free' } } as RevTurbineUserContext);
    await sdk.fetchClientContext('rt_client_abc');
    expect(priv(sdk).userContext.plan_handle).toBe('pro');
    expect(priv(sdk).userContext.plan).toMatchObject({ handle: 'pro', name: 'Pro' });
  });

  it('falls back to the handle as display name when the server sends no name', async () => {
    stubFetch({
      ok: true,
      status: 200,
      json: async () => ({ ...CLIENT_CTX, plan: { handle: 'team' } }),
      text: async () => '',
    });
    const sdk = await makeSdk();
    await sdk.fetchClientContext('rt_client_abc');
    expect(priv(sdk).userContext.plan_handle).toBe('team');
    expect(priv(sdk).userContext.plan).toMatchObject({ handle: 'team', name: 'team' });
  });

  it('leaves the app-supplied plan untouched when the response carries no plan', async () => {
    stubFetch({ ok: true, status: 200, json: async () => CLIENT_CTX, text: async () => '' });
    const sdk = await makeSdk();
    sdk.setUserContext({ id: 'u1', plan_handle: 'free', plan: { handle: 'free', name: 'Free' } } as RevTurbineUserContext);
    await sdk.fetchClientContext('rt_client_abc');
    expect(priv(sdk).userContext.plan_handle).toBe('free');
    expect(priv(sdk).userContext.plan).toMatchObject({ handle: 'free', name: 'Free' });
  });

  // Plan 279 TASK-5 / AC-4, amended by D-46 (BL-0381): the client-context
  // delivery is the ONLY browser source of `builtin_dimensions`. An app-set
  // value is dropped at the entry point, so the held value is exactly what
  // the server delivered; later deliveries overlay it per leaf.
  describe('builtin_dimensions (plan 279 AC-4, D-46)', () => {
    it('holds exactly the delivered value; an app-set value never reaches the context', async () => {
      stubFetch({
        ok: true,
        status: 200,
        json: async () => ({ ...CLIENT_CTX, builtin_dimensions: { region: 'europe' } }),
        text: async () => '',
      });
      const sdk = await makeSdk();
      sdk.setUserContext({
        id: 'u1',
        builtin_dimensions: { region: 'us_canada', subscription_state: 'paid' },
      } as unknown as RevTurbineUserContext);
      expect(priv(sdk).userContext).not.toHaveProperty('builtin_dimensions');

      await sdk.fetchClientContext('rt_client_abc');

      expect(priv(sdk).userContext.builtin_dimensions).toEqual({ region: 'europe' });
    });

    it('keeps a leaf a prior delivery set when a later delivery omits it', async () => {
      let clientContextCalls = 0;
      vi.stubGlobal('fetch', vi.fn(async (url: unknown) => {
        if (String(url).includes('/api/sdk/client-context')) clientContextCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ...CLIENT_CTX,
            builtin_dimensions: clientContextCalls === 1
              ? { region: 'europe', device_type: 'mobile' }
              : { region: 'rest_of_world' },
          }),
          text: async () => '',
        } as unknown as Response;
      }));
      const sdk = await makeSdk();
      sdk.setUserContext({ id: 'u1' } as RevTurbineUserContext);

      await sdk.fetchClientContext('rt_client_abc');
      await sdk.fetchClientContext('rt_client_abc');

      expect(priv(sdk).userContext.builtin_dimensions).toEqual({
        region: 'rest_of_world',
        device_type: 'mobile',
      });
    });

    it('re-applies (new context object) when only builtin_dimensions changes', async () => {
      // Segment re-evaluation can itself issue unrelated fetches (see the
      // T5 test above), so the client-context call count is tracked by URL,
      // not by the mock's total call count.
      let clientContextCalls = 0;
      const fetchMock = vi.fn(async (url: unknown) => {
        if (String(url).includes('/api/sdk/client-context')) clientContextCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ...CLIENT_CTX,
            builtin_dimensions: { region: clientContextCalls === 1 ? 'europe' : 'rest_of_world' },
          }),
          text: async () => '',
        } as unknown as Response;
      });
      vi.stubGlobal('fetch', fetchMock);
      const sdk = await makeSdk();
      sdk.setUserContext({ id: 'u1' } as RevTurbineUserContext);

      await sdk.fetchClientContext('rt_client_abc');
      const afterFirst = priv(sdk).userContext;
      expect(afterFirst.builtin_dimensions).toMatchObject({ region: 'europe' });

      await sdk.fetchClientContext('rt_client_abc');
      const afterSecond = priv(sdk).userContext;

      // A changed builtin_dimensions value must re-apply: a NEW context
      // object, carrying the new value (this is what makes segments
      // re-evaluate — `applyUserContextPatch` is the only path that creates
      // a new `userContext` object).
      expect(afterSecond).not.toBe(afterFirst);
      expect(afterSecond.builtin_dimensions).toMatchObject({ region: 'rest_of_world' });
    });

    it('does not re-apply (same context object) when builtin_dimensions is unchanged', async () => {
      stubFetch({
        ok: true,
        status: 200,
        json: async () => ({ ...CLIENT_CTX, builtin_dimensions: { region: 'europe' } }),
        text: async () => '',
      });
      const sdk = await makeSdk();
      sdk.setUserContext({ id: 'u1' } as RevTurbineUserContext);

      await sdk.fetchClientContext('rt_client_abc');
      const afterFirst = priv(sdk).userContext;

      // Identical response a second time — trial/plan/builtin_dimensions all
      // hash the same, so the hash-skip must drop the redundant re-apply.
      await sdk.fetchClientContext('rt_client_abc');
      const afterSecond = priv(sdk).userContext;

      expect(afterSecond).toBe(afterFirst);
    });
  });

  it('never logs the client token', async () => {
    const logs: string[] = [];
    const methods = ['log', 'warn', 'error', 'info', 'debug'] as const;
    const spies = methods.map((m) =>
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
        logs.push(args.map((a) => String(a)).join(' '));
      }),
    );
    stubFetch({ ok: true, status: 200, json: async () => CLIENT_CTX, text: async () => '' });
    const sdk = await makeSdk();
    await sdk.fetchClientContext('rt_client_secret_value');
    spies.forEach((s) => s.mockRestore());
    expect(logs.join('\n')).not.toContain('rt_client_secret_value');
  });
});
