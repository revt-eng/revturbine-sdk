import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildManifest, sha256Hex } from '@revt-eng/core/bundle';
import { RevTurbineCustomerSdk, RevTurbineEnvironmentError, type RevTurbineInitOptions } from './customer-side';
import { initRevTurbine } from './controllers';
import { initRevTurbine as initRoot } from './index';
import { initRevTurbine as initHeadless } from './headless';

const endpoint = 'https://edge.example.com';
const body = {
  artifact_type: 'playbook', format_version: '1.0.0', bundle_schema_version: 16,
  tenant_id: 'tenant_test', environment_id: 'staging',
  plans: [], entitlements: [], entitlement_rules: [], segments: [], content_ui_paths: [],
};
const clients: RevTurbineCustomerSdk[] = [];
const options = {
  endpoint, publicKey: 'pub_test', user: { id: 'user_test' },
  anonymousTelemetry: false, analytics: false,
  contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
};
function client(environmentId?: string, overrides: Partial<RevTurbineInitOptions> = {}) {
  const sdk = new RevTurbineCustomerSdk({ ...options, ...(environmentId ? { environmentId } : {}), ...overrides });
  clients.push(sdk);
  return sdk;
}
afterEach(() => {
  clients.splice(0).forEach((sdk) => sdk.dispose());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

async function directResponse(value: Record<string, unknown> = body, headers: Record<string, string> = {}) {
  const text = JSON.stringify(value);
  return new Response(text, { headers: {
    'x-rt-environment-id': String(value.environment_id),
    'x-bundle-sha256': await sha256Hex(new TextEncoder().encode(text)), ...headers,
  } });
}

function directRouter(response: () => Promise<Response> | Response) {
  return vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).includes('/api/sdk/bootstrap')) return new Response(null, { status: 404 });
    return response();
  });
}

describe('connected environment admission', () => {
  it('preserves omitted legacy production URLs, application headers and optional digest compatibility', async () => {
    const { environment_id: _environment, artifact_type: _artifact, format_version: _format, ...legacy } = body;
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, init });
      if (url.endsWith('/api/sdk/bootstrap')) return new Response(null, { status: 404 });
      if (url.endsWith('/api/sdk/config')) return Response.json({ ...legacy, version: '1.0.0' });
      return new Response(null, { status: 202 });
    }));
    const sdk = client(undefined, { analytics: true });
    await sdk.whenEnvironmentAdmitted();
    expect(sdk.getPlaybook()?.environment_id).toBe('production');
    expect(requests.slice(0, 2).map((request) => request.url)).toEqual([
      `${endpoint}/api/sdk/bootstrap`, `${endpoint}/api/sdk/config`,
    ]);
    for (const request of requests.slice(0, 2)) {
      expect(Object.fromEntries(new Headers(request.init?.headers))).toEqual({
        accept: 'application/json', authorization: 'Bearer pub_test',
      });
      expect(request.init?.body).toBeUndefined();
      expect(request.init?.cache).toBe('no-store');
    }
    await sdk.capture('legacy_production', {}, { immediate: true });
    const ingest = requests.find((request) => request.url.endsWith('/api/track'));
    expect(ingest).toBeDefined();
    expect(JSON.parse(String(ingest?.init?.body)).events).toEqual(expect.arrayContaining([
      expect.objectContaining({ event_name: 'legacy_production', environment_id: 'production' }),
    ]));
  });

  it.each([undefined, 'production', 'staging'])('conveys explicit intent %s and bypasses unresolved HTTP cache', async (environmentId) => {
    const fetcher = directRouter(() => directResponse(environmentId === 'production' ? { ...body, environment_id: 'production' } : body));
    vi.stubGlobal('fetch', fetcher);
    await client(environmentId).whenEnvironmentAdmitted();
    const calls = fetcher.mock.calls;
    for (const [url] of calls) {
      expect(new URL(String(url)).searchParams.get('environment_id')).toBe(environmentId ?? null);
    }
    // Inspect real transport options independently of the application wire.
    for (const call of vi.mocked(fetch).mock.calls) {
      expect(call[1]?.cache).toBe('no-store');
      expect(call[1]?.redirect).toBe('error');
    }
  });

  it.each(['environment_not_found', 'environment_key_mismatch', 'environment_archived'])('preserves %s without trying a production fallback', async (code) => {
    const fetcher = vi.fn(async () => Response.json({ error: 'refused', code }, { status: 403 }));
    vi.stubGlobal('fetch', fetcher);
    await expect(client('staging').whenEnvironmentAdmitted()).rejects.toMatchObject({ code });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('rejects the public async initializer with the typed environment error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { code: 'environment_key_mismatch' } }, { status: 403 })));
    await expect(initRevTurbine({ ...options, environmentId: 'production' })).rejects.toBeInstanceOf(RevTurbineEnvironmentError);
  });

  it.each(['x-rt-environment-id', 'x-bundle-sha256'])('requires scoped header %s', async (missing) => {
    vi.stubGlobal('fetch', directRouter(async () => {
      const response = await directResponse();
      response.headers.delete(missing);
      return response;
    }));
    await expect(client().whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_delivery_metadata_missing' });
  });

  it('refuses a missing scoped raw tenant instead of filling a configured tenant', async () => {
    vi.stubGlobal('fetch', directRouter(() => directResponse({ ...body, tenant_id: undefined })));
    const sdk = client('staging', { tenantId: 'configured_tenant' });
    await expect(sdk.whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_delivery_metadata_missing' });
    expect(sdk.getPlaybook()).toBeUndefined();
  });

  it('still adopts the authenticated delivered tenant over a different configured tenant', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', directRouter(() => directResponse()));
    const sdk = client('staging', { tenantId: 'configured_tenant' });
    await sdk.whenEnvironmentAdmitted();
    expect(sdk.getPlaybook()?.tenant_id).toBe(body.tenant_id);
    expect(warn.mock.calls.filter(([message]) => String(message).includes("key's tenant"))).toHaveLength(1);
  });

  it('refuses a marked cold 304 instead of admitting the startup seed', async () => {
    vi.stubGlobal('fetch', directRouter(() => new Response(null, { status: 304, headers: {
      'x-rt-environment-id': 'staging', 'x-bundle-sha256': 'a'.repeat(64),
    } })));
    const sdk = new RevTurbineCustomerSdk({ ...options, localRuntime: { playbook: body } });
    clients.push(sdk);
    expect(sdk.getPlaybook()).toBeDefined();
    await expect(sdk.whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_cold_not_modified' });
    expect(sdk.getPlaybook()).toBeUndefined();
  });

  it('checks exact response bytes and refuses cross-environment content', async () => {
    vi.stubGlobal('fetch', directRouter(() => directResponse(body, { 'x-bundle-sha256': '0'.repeat(64) })));
    await expect(client('staging').whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_delivery_integrity' });
    vi.stubGlobal('fetch', directRouter(() => directResponse()));
    await expect(client('production').whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_delivery_mismatch' });
  });

  it('checks signed continuation claims and never forwards the bootstrap bearer', async () => {
    const text = JSON.stringify(body);
    const digest = await sha256Hex(new TextEncoder().encode(text));
    const query = `?environment_id=staging&playbook=released&sha256=${digest}&e=9999999999&s=test`;
    const manifest = await buildManifest({ tenantId: body.tenant_id, environmentId: 'staging', configVersion: body.format_version,
      active: { url: `/api/bundles/${body.tenant_id}/${digest}.json${query}`, sha256: digest, byte_length: new TextEncoder().encode(text).length } });
    const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input).includes('/api/sdk/bootstrap')
      ? Response.json({ manifest_url: `/api/config/manifest/${body.tenant_id}${query}`, manifest })
      : new Response(text));
    vi.stubGlobal('fetch', fetcher);
    await client().whenEnvironmentAdmitted();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(new Headers(vi.mocked(fetch).mock.calls[1]?.[1]?.headers).has('authorization')).toBe(false);
  });

  it.each([
    { error: 'environment_scope_disabled', request_id: 'safe_request' },
    { error: 'Forbidden', details: [{ code: 'environment_archived' }] },
  ])('revokes an admitted scope on the actual producer refusal envelope %j', async (envelope) => {
    let clock = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    let refused = false;
    vi.stubGlobal('fetch', directRouter(() => refused
      ? Response.json(envelope, { status: 403 }) : directResponse()));
    const sdk = client('staging');
    await sdk.whenEnvironmentAdmitted();
    expect(sdk.getPlaybook()?.environment_id).toBe('staging');
    refused = true;
    clock += 60_001;
    await expect(sdk.whenEnvironmentAdmitted()).rejects.toBeInstanceOf(RevTurbineEnvironmentError);
    expect(sdk.getPlaybook()).toBeUndefined();
  });

  it('freezes the verified tenant across same-environment refreshes', async () => {
    let clock = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    let tenant = body.tenant_id;
    vi.stubGlobal('fetch', directRouter(() => directResponse({ ...body, tenant_id: tenant })));
    const sdk = client('staging');
    await sdk.whenEnvironmentAdmitted();
    tenant = 'other_tenant';
    clock += 60_001;
    await expect(sdk.whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_delivery_tenant_mismatch' });
    expect(sdk.getPlaybook()).toBeUndefined();
  });

  it('does not publish a malformed candidate tenant before accepting a payload', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let malformed = true;
    const tenantHeaders: Array<string | null> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/api/sdk/bootstrap')) return new Response(null, { status: 404 });
      tenantHeaders.push(new Headers(init?.headers).get('x-tenant-id'));
      return directResponse({ ...body, environment_id: 'production',
        tenant_id: malformed ? 'unverified_tenant' : body.tenant_id,
        ...(malformed ? { plans: 42 } : {}),
      });
    }));
    const sdk = client(undefined, { tenantId: 'configured_tenant' });
    await sdk.whenEnvironmentAdmitted();
    expect(sdk.getPlaybook()).toBeUndefined();
    expect(warn.mock.calls.flat().join(' ')).not.toContain("does not match the key's tenant");
    malformed = false;
    await sdk.whenEnvironmentAdmitted();
    expect(tenantHeaders).toEqual(['configured_tenant', 'configured_tenant']);
    expect(sdk.getPlaybook()?.tenant_id).toBe(body.tenant_id);
  });

  it.each(['manifest', 'bundle'])('honors terminal producer errors at the signed %s continuation', async (stage) => {
    const text = JSON.stringify(body);
    const digest = await sha256Hex(new TextEncoder().encode(text));
    const query = `?environment_id=staging&playbook=released&sha256=${digest}&e=9999999999&s=test`;
    const manifest = await buildManifest({ tenantId: body.tenant_id, environmentId: 'staging', configVersion: body.format_version,
      active: { url: `/api/bundles/${body.tenant_id}/${digest}.json${query}`, sha256: digest, byte_length: new TextEncoder().encode(text).length } });
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/api/sdk/bootstrap')) return Response.json({ manifest_url: `/api/config/manifest/${body.tenant_id}${query}` });
      if (stage === 'bundle' && url.includes('/api/config/manifest/')) return Response.json(manifest);
      return Response.json({ error: 'Forbidden', details: [{ code: 'environment_archived' }] }, { status: 403 });
    }));
    await expect(client('staging').whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_archived' });
    expect(calls.some((url) => url.includes('/api/sdk/config'))).toBe(false);
  });

  it.each(['malformed', 'version'])('refuses exact signed scoped %s payload without direct fallback', async (kind) => {
    const text = kind === 'malformed' ? '{broken JSON' : JSON.stringify({ ...body, bundle_schema_version: 999999 });
    const bytes = new TextEncoder().encode(text);
    const digest = await sha256Hex(bytes);
    const query = `?environment_id=staging&playbook=released&sha256=${digest}&e=9999999999&s=test`;
    const manifest = await buildManifest({ tenantId: body.tenant_id, environmentId: 'staging', configVersion: body.format_version,
      active: { url: `/api/bundles/${body.tenant_id}/${digest}.json${query}`, sha256: digest, byte_length: bytes.length } });
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      return url.includes('/api/sdk/bootstrap')
        ? Response.json({ manifest_url: `/api/config/manifest/${body.tenant_id}${query}`, manifest }) : new Response(text);
    }));
    await expect(client().whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_delivery_unreadable' });
    expect(calls.some((url) => url.includes('/api/sdk/config'))).toBe(false);
  });

  it.each([[undefined, 'json'], [undefined, 'shape'], [undefined, 'url'], ['staging', 'json'], ['staging', 'shape'], ['staging', 'url']] as const)(
    'refuses successful scoped bootstrap with intent %s and malformed %s', async (intent, kind) => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(kind === 'json' ? '{broken' : kind === 'url' ? JSON.stringify({ manifest_url: 'http://[' }) : '{}', {
        headers: intent ? {} : { 'x-rt-environment-id': 'staging' },
      });
    }));
    await expect(client(intent).whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_bootstrap_invalid' });
    expect(calls).toHaveLength(1);
  });

  describe.each([undefined, 'staging'])('provisional scoped continuation with intent %s', (intent) => {
    it.each([
      ['manifest', 'json'], ['manifest', 'shape'], ['manifest', 'unavailable'], ['manifest', 'network'], ['manifest', 'refused'],
      ['bundle', 'json'], ['bundle', 'version'], ['bundle', 'unavailable'], ['bundle', 'network'], ['bundle', 'refused'],
    ] as const)('preserves scope after %s %s and never admits a production fallback', async (stage, outcome) => {
      const payload = outcome === 'json' ? '{broken'
        : JSON.stringify(stage === 'bundle' && outcome === 'version' ? { ...body, bundle_schema_version: 999999 } : body);
      const bytes = new TextEncoder().encode(payload);
      const digest = await sha256Hex(bytes);
      const query = `?environment_id=staging&playbook=released&sha256=${digest}&e=9999999999&s=test`;
      const manifest = await buildManifest({ tenantId: body.tenant_id, environmentId: 'staging', configVersion: body.format_version,
        active: { url: `/api/bundles/${body.tenant_id}/${digest}.json${query}`, sha256: digest, byte_length: bytes.length } });
      const calls: string[] = [];
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.includes('/api/sdk/bootstrap')) return Response.json({ manifest_url: `/api/config/manifest/${body.tenant_id}${query}` });
        if (url.includes('/api/sdk/config')) return directResponse({ ...body, environment_id: 'production' });
        if (stage === 'bundle' && url.includes('/api/config/manifest/')) return Response.json(manifest);
        if (outcome === 'network') throw new TypeError('fixture transport unavailable');
        if (outcome === 'unavailable') return new Response(null, { status: 404 });
        if (outcome === 'refused') return Response.json({ error: 'environment_scope_disabled' }, { status: 403 });
        return new Response(outcome === 'shape' ? '{}' : payload);
      }));
      const sdk = client(intent);
      await expect(sdk.whenEnvironmentAdmitted()).rejects.toBeInstanceOf(RevTurbineEnvironmentError);
      expect(sdk.getPlaybook()).toBeUndefined();
      const fallback = calls.filter((url) => url.includes('/api/sdk/config'));
      expect(fallback).toHaveLength(outcome === 'network' || outcome === 'unavailable' ? 1 : 0);
      expect(fallback.every((url) => new URL(url).searchParams.get('environment_id') === 'staging')).toBe(true);
    });

    it.each(['manifest', 'bundle'] as const)('allows same-scope direct fallback after unavailable %s', async (stage) => {
      const bytes = new TextEncoder().encode(JSON.stringify(body));
      const digest = await sha256Hex(bytes);
      const query = `?environment_id=staging&playbook=released&sha256=${digest}&e=9999999999&s=test`;
      const manifest = await buildManifest({ tenantId: body.tenant_id, environmentId: 'staging', configVersion: body.format_version,
        active: { url: `/api/bundles/${body.tenant_id}/${digest}.json${query}`, sha256: digest, byte_length: bytes.length } });
      const fallback: string[] = [];
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/sdk/bootstrap')) return Response.json({ manifest_url: `/api/config/manifest/${body.tenant_id}${query}` });
        if (url.includes('/api/sdk/config')) { fallback.push(url); return directResponse(); }
        if (stage === 'bundle' && url.includes('/api/config/manifest/')) return Response.json(manifest);
        return new Response(null, { status: 404 });
      }));
      const sdk = client(intent);
      await sdk.whenEnvironmentAdmitted();
      expect(sdk.getPlaybook()?.environment_id).toBe('staging');
      expect(fallback).toHaveLength(1);
      expect(new URL(fallback[0]!).searchParams.get('environment_id')).toBe('staging');
    });
  });

  it.each([undefined, 'other_tenant'])('preserves absent legacy production tenant but refuses signed tenant contradiction %s', async (tenant) => {
    const { tenant_id: _tenant, ...withoutTenant } = { ...body, environment_id: 'production' };
    const payload = JSON.stringify({ ...withoutTenant, ...(tenant ? { tenant_id: tenant } : {}) });
    const bytes = new TextEncoder().encode(payload);
    const digest = await sha256Hex(bytes);
    const query = '?e=9999999999&s=test';
    const manifest = await buildManifest({ tenantId: body.tenant_id, configVersion: body.format_version,
      active: { url: `/api/bundles/${body.tenant_id}/${digest}.json${query}`, sha256: digest, byte_length: bytes.length } });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input).includes('/api/sdk/bootstrap')
      ? Response.json({ manifest_url: `/api/config/manifest/${body.tenant_id}${query}`, manifest }) : new Response(payload)));
    const sdk = client();
    if (tenant) {
      await expect(sdk.whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_delivery_mismatch' });
      expect(sdk.getPlaybook()).toBeUndefined();
    } else {
      await sdk.whenEnvironmentAdmitted();
      expect(sdk.getPlaybook()?.tenant_id).toBe(body.tenant_id);
    }
  });

  it('keeps the provisional signed tenant when an omitted caller falls back after detached unavailability', async () => {
    const digest = 'a'.repeat(64);
    const query = `?environment_id=staging&playbook=released&sha256=${digest}&e=9999999999&s=test`;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/sdk/bootstrap')) return Response.json({ manifest_url: `/api/config/manifest/${body.tenant_id}${query}` });
      if (url.includes('/api/config/manifest/')) return new Response(null, { status: 404 });
      return directResponse({ ...body, tenant_id: 'other_tenant' });
    }));
    const sdk = client();
    await expect(sdk.whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_delivery_tenant_mismatch' });
    expect(sdk.getPlaybook()).toBeUndefined();
  });

  it.each([undefined, 'staging'])('refuses an expired scoped manifest for intent %s without production fallback', async (environmentId) => {
    const now = Date.UTC(2026, 11, 3, 12);
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const text = JSON.stringify(body);
    const digest = await sha256Hex(new TextEncoder().encode(text));
    const query = `?environment_id=staging&playbook=released&sha256=${digest}&e=9999999999&s=test`;
    const manifest = await buildManifest({
      tenantId: body.tenant_id,
      environmentId: 'staging',
      configVersion: body.format_version,
      notBefore: new Date(now - 120_000),
      expiresAt: new Date(now - 60_000),
      active: {
        url: `/api/bundles/${body.tenant_id}/${digest}.json${query}`,
        sha256: digest,
        byte_length: new TextEncoder().encode(text).length,
      },
    });
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/sdk/bootstrap')) {
        return Response.json({ manifest_url: `/api/config/manifest/${body.tenant_id}${query}`, manifest });
      }
      if (String(input).includes('/api/config/manifest/')) return Response.json(manifest);
      // A tempting legacy production response must never be requested.
      return directResponse({ ...body, environment_id: 'production' });
    });
    vi.stubGlobal('fetch', fetcher);
    const sdk = client(environmentId);
    await expect(sdk.whenEnvironmentAdmitted()).rejects.toMatchObject({
      code: 'environment_manifest_window_invalid',
      resolvedEnvironment: 'staging',
    });
    expect(sdk.getPlaybook()).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(new URL(String(fetcher.mock.calls[0]?.[0])).pathname).toBe('/api/sdk/bootstrap');
  });

  it('refuses an off-origin scoped continuation before fetching it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ manifest_url: 'https://hostile.example/api/config/manifest/tenant_test?environment_id=staging' })));
    await expect(client('staging').whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_delivery_destination' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('buffers pre-admission events and stamps admitted staging on flush and healthy disposal', async () => {
    const bootstrap = deferred<Response>();
    const delivered: RequestInit[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/sdk/bootstrap')) return bootstrap.promise;
      if (url.includes('/api/sdk/config')) return directResponse();
      if (url.includes('/api/track') && init) delivered.push(init);
      return new Response(null, { status: 202 });
    }));
    const sdk = client(undefined, { analytics: true });
    await sdk.capture('before_admission', {}, { immediate: true });
    expect(delivered).toHaveLength(0);
    bootstrap.resolve(new Response(null, { status: 404 }));
    await sdk.whenEnvironmentAdmitted();
    await sdk.flushEvents();
    expect(delivered).toHaveLength(1);
    expect(JSON.parse(String(delivered[0].body)).events).toEqual(expect.arrayContaining([
      expect.objectContaining({ event_name: 'before_admission', environment_id: 'staging' }),
    ]));
    expect(delivered[0].redirect).toBe('error');
    await sdk.capture('on_dispose', {});
    sdk.dispose();
    expect(delivered).toHaveLength(2);
    expect(JSON.parse(String(delivered[1].body)).events).toEqual(expect.arrayContaining([
      expect.objectContaining({ event_name: 'on_dispose', environment_id: 'staging' }),
    ]));
  });

  it('discards a disposed pending instance without sending guessed events', async () => {
    const bootstrap = deferred<Response>();
    const requests: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      requests.push(String(input));
      return String(input).includes('/api/sdk/bootstrap') ? bootstrap.promise : directResponse();
    }));
    const sdk = client(undefined, { analytics: true });
    await sdk.capture('pending_event', {}, { immediate: true });
    sdk.dispose();
    bootstrap.resolve(new Response(null, { status: 404 }));
    await sdk.whenEnvironmentAdmitted();
    await sdk.flushEvents();
    expect(requests).toHaveLength(1);
    expect(requests.some((url) => url.includes('/api/track'))).toBe(false);
  });

  it('discards buffered events after scope refusal instead of accepting a 202 API payload as content', async () => {
    const requests: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requests.push(url);
      return url.includes('/api/sdk/bootstrap')
        ? Response.json({ code: 'environment_key_mismatch' }, { status: 403 })
        : Response.json({ accepted: 1 }, { status: 202 });
    }));
    const sdk = client('staging', { analytics: true });
    await sdk.capture('refused_event', {}, { immediate: true });
    await expect(sdk.whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_key_mismatch' });
    await sdk.flushEvents();
    expect(sdk.getPlaybook()).toBeUndefined();
    expect(requests.some((url) => url.includes('/api/track') || url.includes('/api/sdk/config'))).toBe(false);
  });

  it('starts optional context only after admission and preserves staging on its bounded 401 retry', async () => {
    const bootstrap = deferred<Response>();
    const requests: Array<{ url: string; auth: string | null; redirect?: RequestRedirect }> = [];
    let contextCalls = 0;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const mint = vi.fn(async () => 'rt_client_test');
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/sdk/bootstrap')) return bootstrap.promise;
      if (url.includes('/api/sdk/config')) return directResponse();
      requests.push({ url, auth: new Headers(init?.headers).get('authorization'), redirect: init?.redirect });
      contextCalls += 1;
      return contextCalls === 1 ? new Response(null, { status: 401 })
        : Response.json({ error: 'Unavailable', code: 'environment_not_supported' }, { status: 403 });
    }));
    const sdk = client(undefined, { clientSession: mint });
    expect(mint).not.toHaveBeenCalled();
    bootstrap.resolve(new Response(null, { status: 404 }));
    await sdk.whenEnvironmentAdmitted();
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    expect(mint).toHaveBeenCalledTimes(2);
    expect(requests.every((request) => new URL(request.url).searchParams.get('environment_id') === 'staging')).toBe(true);
    expect(requests.every((request) => request.auth === 'Bearer rt_client_test' && request.redirect === 'error')).toBe(true);
    expect(sdk.getPlaybook()?.environment_id).toBe('staging');
    expect(warn.mock.calls.some(([message]) => String(message).includes('environment_not_supported'))).toBe(true);
  });

  it('discards context JSON that resolves after admission is revoked', async () => {
    let clock = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    let refused = false;
    const data = deferred<Record<string, unknown>>();
    const response = Response.json({});
    const parse = vi.spyOn(response, 'json').mockImplementation(() => data.promise);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/sdk/client-context')) return response;
      if (refused) return Response.json({ error: 'environment_scope_disabled' }, { status: 403 });
      if (url.includes('/api/sdk/bootstrap')) return new Response(null, { status: 404 });
      return directResponse();
    }));
    const sdk = client('staging');
    await sdk.whenEnvironmentAdmitted();
    const enriching = sdk.fetchClientContext('rt_client_context');
    await vi.waitFor(() => expect(parse).toHaveBeenCalled());
    refused = true;
    clock += 60_001;
    await expect(sdk.whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_scope_disabled' });
    data.resolve({ environment_id: 'staging', trial: { status: 'active', days_remaining: 9 } });
    await enriching;
    expect(sdk.getUserContext().trial).toBeUndefined();
  });

  it('does not fetch context with a mint that resolves after admission is revoked', async () => {
    let clock = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    let refused = false;
    const minted = deferred<string>();
    const mint = vi.fn(() => minted.promise);
    const context = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/sdk/client-context')) { context(); return Response.json({}); }
      if (refused) return Response.json({ error: 'environment_scope_disabled' }, { status: 403 });
      if (url.includes('/api/sdk/bootstrap')) return new Response(null, { status: 404 });
      return directResponse();
    }));
    const sdk = client('staging', { clientSession: mint });
    await sdk.whenEnvironmentAdmitted();
    await vi.waitFor(() => expect(mint).toHaveBeenCalled());
    refused = true;
    clock += 60_001;
    await expect(sdk.whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_scope_disabled' });
    minted.resolve('rt_client_late');
    await Promise.resolve();
    await Promise.resolve();
    expect(context).not.toHaveBeenCalled();
  });

  it.each([undefined, 'staging', null, 42])('preserves legacy production context without a marker but refuses conflicting %s', async (reported) => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/sdk/client-context')) return Response.json({
        ...(reported !== undefined ? { environment_id: reported } : {}), trial: { status: 'active', days_remaining: 9 },
      });
      if (url.includes('/api/sdk/bootstrap')) return new Response(null, { status: 404 });
      return directResponse({ ...body, environment_id: 'production' });
    }));
    const sdk = client();
    await sdk.whenEnvironmentAdmitted();
    await sdk.fetchClientContext('rt_client_context');
    if (reported !== undefined) expect(sdk.getUserContext().trial).toBeUndefined();
    else expect(sdk.getUserContext().trial?.days_remaining).toBe(9);
  });

  it('keeps public async init pending for a promised user and rejects its later scope refusal', async () => {
    const user = deferred<{ id: string }>();
    const fetcher = vi.fn(async () => Response.json({ code: 'environment_not_found' }, { status: 404 }));
    vi.stubGlobal('fetch', fetcher);
    let settled = false;
    const initializing = initRevTurbine({ ...options, user: user.promise, environmentId: 'stagng' });
    void initializing.then(() => { settled = true; }, () => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
    user.resolve({ id: 'later_user' });
    await expect(initializing).rejects.toMatchObject({ code: 'environment_not_found' });
  });

  describe.each([['root', initRoot], ['headless', initHeadless]] as const)('%s identity lifecycle', (_name, initialize) => {
    it('rejects a scope refusal after delayed identity resolves', async () => {
      const user = deferred<{ id: string }>();
      const fetcher = vi.fn(async () => Response.json({ code: 'environment_key_mismatch' }, { status: 403 }));
      vi.stubGlobal('fetch', fetcher);
      const initializing = initialize({ ...options, user: user.promise, environmentId: 'staging' });
      const rejected = expect(initializing).rejects.toMatchObject({ code: 'environment_key_mismatch' });
      expect(fetcher).not.toHaveBeenCalled();
      user.resolve({ id: 'refused_user' });
      await rejected;
    });

    it('waits for independently resolved identity and then admits the delivered scope', async () => {
      const user = deferred<{ id: string }>();
      const fetcher = directRouter(() => directResponse());
      vi.stubGlobal('fetch', fetcher);
      let settled = false;
      const initializing = initialize({ ...options, user: user.promise, environmentId: 'staging' });
      void initializing.then(() => { settled = true; });
      await Promise.resolve();
      expect(settled).toBe(false);
      expect(fetcher).not.toHaveBeenCalled();
      user.resolve({ id: 'resolved_user' });
      const session = await initializing;
      clients.push(session.sdk);
      expect(session.sdk.getPlaybook()?.environment_id).toBe('staging');
    });

    it('returns a disabled session without prefetch for a JavaScript caller with no user', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const fetcher = vi.fn();
      vi.stubGlobal('fetch', fetcher);
      // Exercise the untyped caller boundary: TypeScript correctly requires user.
      // @ts-expect-error user is deliberately absent at the JavaScript boundary
      const session = await initialize({ endpoint, publicKey: 'pub_test', analytics: false, anonymousTelemetry: false });
      clients.push(session.sdk);
      expect(session.sdk.getPlaybook()).toBeUndefined();
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('preserves immediate local-only initialization while identity is pending', async () => {
      const user = deferred<{ id: string }>();
      const fetcher = vi.fn();
      vi.stubGlobal('fetch', fetcher);
      const session = await initialize({ ...options, tenantId: 'tenant_test', runtimeMode: 'local_only', user: user.promise });
      clients.push(session.sdk);
      expect(fetcher).not.toHaveBeenCalled();
      session.sdk.dispose();
      user.resolve({ id: 'after_disposal' });
      await Promise.resolve();
      expect(fetcher).not.toHaveBeenCalled();
    });
  });

  it('settles a synchronous caller admission wait on disposal without fetching after identity resolves', async () => {
    const user = deferred<{ id: string }>();
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const sdk = client('staging', { user: user.promise });
    const waiting = sdk.whenEnvironmentAdmitted();
    sdk.dispose();
    await waiting;
    user.resolve({ id: 'after_disposal' });
    await Promise.resolve();
    expect(fetcher).not.toHaveBeenCalled();
    expect(sdk.getPlaybook()).toBeUndefined();
  });

  it('warns only for definite paid non-Clerk unbound variations, once per kind and handle', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const variation = { handle: 'monthly', plan_handle: 'pro', billing_period: 'monthly', price_amount: 20,
      currency: 'USD', pricing_model: 'flat_rate', price_source: 'static', stripe_price_id: null };
    vi.stubGlobal('fetch', directRouter(() => directResponse({ ...body,
      plan_variations: [variation, { ...variation, handle: 'free', price_amount: 0 },
        { ...variation, handle: 'clerk', price_source: 'clerk' }, { ...variation, handle: 'bound', stripe_price_id: 'price_test' }],
      addon_variations: [{ ...variation, addon_handle: 'storage' }],
    })));
    const sdk = client();
    await sdk.whenEnvironmentAdmitted();
    await sdk.whenEnvironmentAdmitted();
    const messages = warn.mock.calls.map(([message]) => String(message)).filter((message) => message.includes('has no Stripe price bound'));
    expect(messages).toHaveLength(2);
    expect(messages.some((message) => message.includes("plan variation 'monthly'") && message.includes("'staging'"))).toBe(true);
    expect(messages.some((message) => message.includes("add-on variation 'monthly'"))).toBe(true);
  });
});
