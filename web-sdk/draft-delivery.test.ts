import { afterEach, expect, it, vi } from 'vitest';
import { compileDeliveryPlaybookPayload, buildManifest, type PlaybookSource } from '@revt-eng/core/bundle';
import { PlaybookSchema } from '@revt-eng/schema';
import { RevTurbineCustomerSdk, type RevTurbineInitOptions } from './customer-side';

const endpoint = 'https://example.test/app';
const options = {
  endpoint, publicKey: 'pk_fixture', playbook: 'draft', environmentId: 'staging', user: { id: 'user_1' },
  anonymousTelemetry: false, analytics: false,
  contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
} satisfies RevTurbineInitOptions;
const clients: RevTurbineCustomerSdk[] = [];
function client(overrides: Partial<RevTurbineInitOptions> = {}) {
  const sdk = new RevTurbineCustomerSdk({ ...options, ...overrides });
  clients.push(sdk);
  return sdk;
}
afterEach(() => {
  clients.splice(0).forEach(sdk => sdk.dispose());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const draft: PlaybookSource = { kind: 'draft', draft_id: 'draft_1' };
const released: PlaybookSource = { kind: 'released', reason: 'no_active_draft' };
async function artifact(source: PlaybookSource = draft) {
  const config = PlaybookSchema.parse({
    format_version: '1.0.0', tenant_id: 'tenant_1', environment_id: 'staging',
    playbook_version_id: source.kind === 'draft' ? source.draft_id : 'release_1',
    plans: [], entitlements: [], entitlement_rules: [], segments: [], content_ui_paths: [],
  });
  return compileDeliveryPlaybookPayload(config, { tenantId: 'tenant_1', clock: () => 1_700_000_000_000 }, source);
}
function sourceHeaders(source: PlaybookSource): Record<string, string> {
  return { 'x-rt-environment-id': 'staging', 'x-rt-playbook-source': source.kind, ...(source.kind === 'draft'
    ? { 'x-rt-draft-id': source.draft_id } : { 'x-rt-playbook-reason': source.reason }) };
}
it.each([undefined, '', ' ', 'production'])('refuses draft without an explicit non-production environment (%j)', environmentId => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  expect(() => client({ environmentId })).toThrowError(expect.objectContaining({ code: 'draft_not_allowed_in_production' }));
  expect(fetcher).not.toHaveBeenCalled();
});
it.each(['draft', 'launched'] as const)('refuses an explicit selector %s in local mode', playbook => {
  expect(() => client({ runtimeMode: 'local_only', playbook })).toThrowError(expect.objectContaining({ code: 'playbook_selector_not_supported_locally' }));
});
it('admits a verified source, withdraws on invalid refresh, and recovers the marked release', async () => {
  const first = await artifact(draft);
  const fallback = await artifact(released);
  let response = () => new Response(first.canonical, { headers: { ...sourceHeaders(draft), 'x-bundle-sha256': first.sha256 } });
  const fetcher = vi.fn(async (input: string, init: RequestInit) => {
    const url = new URL(input);
    expect(url.searchParams.get('playbook')).toBe('draft');
    expect(url.searchParams.get('environment_id')).toBe('staging');
    expect(init).toMatchObject({ redirect: 'error', cache: 'no-store' });
    return url.pathname.endsWith('/bootstrap') ? new Response(null, { status: 404 }) : response();
  });
  vi.stubGlobal('fetch', fetcher);
  const sdk = client();
  await sdk.whenEnvironmentAdmitted();
  expect(sdk.getPlaybookDeliveryInfo()).toEqual({ requested: 'draft', environmentId: 'staging', source: draft, versionId: 'draft_1', sha256: first.sha256 });
  expect(sdk.getPlaybook()?.environment_id).toBe('staging');
  const finding = { code: 'invalid_price', severity: 'error_launch', targetRef: {}, message: 'Missing price.' };
  response = () => Response.json({ error: 'draft_invalid', findings: [finding], request_id: 'req_1' }, { status: 422 });
  await expect(sdk.refreshPlaybook()).rejects.toMatchObject({ code: 'draft_invalid', findings: [finding], requestId: 'req_1' });
  expect(sdk.getPlaybookDeliveryInfo()).toBeUndefined();
  expect(sdk.getPlaybook()).toBeUndefined();
  response = () => new Response(fallback.canonical, { headers: { ...sourceHeaders(released), 'x-bundle-sha256': fallback.sha256 } });
  await sdk.refreshPlaybook();
  expect(sdk.getPlaybookDeliveryInfo()?.source).toEqual(released);
});
it.each(['public', 'server'] as const)('limits %s continuation credentials to the same authenticated endpoint and tenant', async kind => {
  const blob = await artifact();
  const query = new URLSearchParams({ delivery: 'draft-v1', playbook: 'draft', environment_id: 'staging', credential_id: 'k1', credential_class: kind, e: String(Math.ceil(Date.now()/1000)+300), s: 'opaque-signature' });
  const immutable = new URLSearchParams(query);
  for (const [field, value] of Object.entries({ sha256: blob.sha256, revision: blob.sha256, source_kind: 'draft', draft_id: 'draft_1', playbook_version_id: 'draft_1' })) immutable.set(field, value);
  const now = Date.now();
  const manifest = await buildManifest({ tenantId: 'tenant_1', environmentId: 'staging', playbookSource: draft,
    configVersion: 'draft_1', notBefore: new Date(now-1000), expiresAt: new Date(now+60_000),
    active: { url: '/api/bundles/tenant_1/'+blob.sha256+'.json?'+immutable, sha256: blob.sha256, byte_length: blob.bytes.length }, now: new Date(now) });
  const fetcher = vi.fn(async (input: string, init: RequestInit) => {
    const path = new URL(input).pathname;
    if (path.endsWith('/bootstrap')) return Response.json({ manifest_url: '/api/config/manifest/tenant_1?'+query, playbook_source: draft }, { headers: sourceHeaders(draft) });
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' });
    expect(new Headers(init.headers).get('authorization')).toBe(kind === 'server' ? 'Bearer private_fixture' : null);
    if (path.includes('/manifest/')) return Response.json(manifest, { headers: sourceHeaders(draft) });
    return new Response(blob.canonical, { headers: { ...sourceHeaders(draft), 'x-bundle-sha256': blob.sha256 } });
  });
  vi.stubGlobal('fetch', fetcher);
  const sdk = client(kind === 'server' ? { apiKey: 'private_fixture', publicKey: undefined, tenantId: 'tenant_1' } : {});
  await sdk.whenEnvironmentAdmitted();
  expect(sdk.getPlaybookDeliveryInfo()?.sha256).toBe(blob.sha256);
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('revalidates a direct response only with matching metadata for the retained digest', async () => {
  const blob = await artifact();
  const etag = '"' + blob.sha256 + '"';
  const headers = { ...sourceHeaders(draft), etag, 'x-bundle-sha256': blob.sha256 };
  let next = () => new Response(blob.canonical, { headers });
  let requestHeaders = new Headers();
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit) => {
    if (new URL(input).pathname.endsWith('/bootstrap')) return new Response(null, { status: 404 });
    requestHeaders = new Headers(init.headers);
    return next();
  }));
  const sdk = client();
  await sdk.whenEnvironmentAdmitted();
  expect(requestHeaders.get('if-none-match')).toBeNull();
  next = () => new Response(null, { status: 304, headers });
  await sdk.refreshPlaybook();
  expect(requestHeaders.get('if-none-match')).toBe(etag);
  expect(sdk.getPlaybookDeliveryInfo()?.sha256).toBe(blob.sha256);
  next = () => new Response(null, { status: 304, headers: { ...headers, 'x-rt-draft-id': 'different' } });
  await expect(sdk.refreshPlaybook()).rejects.toMatchObject({ code: 'draft_delivery_metadata_mismatch' });
  expect(sdk.getPlaybook()).toBeUndefined();
});

it.each([['x-bundle-sha256', '0'.repeat(64)], ['x-rt-environment-id', 'other'], ['x-rt-playbook-source', 'released'], ['x-rt-draft-id', 'other']])(
  'refuses mismatched direct %s', async (field, value) => {
    const blob = await artifact();
    vi.stubGlobal('fetch', vi.fn(async (input: string) => new URL(input).pathname.endsWith('/bootstrap')
      ? new Response(null, { status: 404 }) : new Response(blob.canonical, { headers: { ...sourceHeaders(draft), 'x-bundle-sha256': blob.sha256, [field]: value } })));
    const sdk = client();
    await expect(sdk.whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'draft_delivery_metadata_mismatch' });
    expect(sdk.getPlaybookDeliveryInfo()).toBeUndefined();
  },
);
it('keeps a private key at its configured endpoint and omits signed URLs from diagnostics', async () => {
  const fetcher = vi.fn(async () => Response.json({
    manifest_url: 'https://other.example.test/api/config/manifest/tenant_1?delivery=draft-v1&s=fixture_grant',
    playbook_source: draft,
  }, { headers: sourceHeaders(draft) }));
  vi.stubGlobal('fetch', fetcher);
  const sdk = client({ apiKey: 'private_fixture', publicKey: undefined, tenantId: 'tenant_1' });
  await expect(sdk.whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_delivery_destination' });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(sdk.getPlaybookLoadFailure())).not.toMatch(/fixture_grant|private_fixture|other\.example/);
});

it('propagates an authoritative missing environment without a direct retry', async () => {
  const fetcher = vi.fn(async () => Response.json({ details: [{ code: 'environment_not_found' }] }, { status: 404 }));
  vi.stubGlobal('fetch', fetcher);
  await expect(client().whenEnvironmentAdmitted()).rejects.toMatchObject({ code: 'environment_not_found' });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('refreshes the current source when a local readiness read starts at the same time', async () => {
  const sources = [await artifact(draft), await artifact(released)];
  let reads = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    if (new URL(input).pathname.endsWith('/bootstrap')) return new Response(null, { status: 404 });
    const blob = sources[reads++];
    return new Response(blob.canonical, { headers: { ...sourceHeaders(blob.playbookSource), 'x-bundle-sha256': blob.sha256 } });
  }));
  const sdk = client();
  await sdk.whenEnvironmentAdmitted();
  await Promise.all([sdk.whenEnvironmentAdmitted(), sdk.refreshPlaybook()]);
  expect(reads).toBe(2);
  expect(sdk.getPlaybookDeliveryInfo()?.source).toEqual(released);
});

it('keeps the evaluated draft digest when a queued event flushes after a new draft or released fallback', async () => {
  const first = await artifact(draft);
  const nextSource = { kind: 'draft', draft_id: 'draft_2' } as const;
  const next = await artifact(nextSource);
  const fallback = await artifact(released);
  let selected = { body: first.canonical, headers: { ...sourceHeaders(draft), 'x-bundle-sha256': first.sha256 } };
  const sent: Array<{ event_name: string; playbook_version?: string | null; playbook_provenance?: unknown }> = [];
  const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/track')) {
      sent.push(...JSON.parse(String(init?.body)).events);
      return Response.json({ accepted: true });
    }
    if (path.endsWith('/bootstrap')) return new Response(null, { status: 404 });
    if (path.endsWith('/config')) return new Response(selected.body, { headers: selected.headers });
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetcher);
  const sdk = client({ analytics: true });
  await sdk.whenEnvironmentAdmitted();
  await sdk.track('first_draft_event');
  selected = { body: next.canonical, headers: { ...sourceHeaders(nextSource), 'x-bundle-sha256': next.sha256 } };
  await sdk.refreshPlaybook();
  await sdk.track('second_draft_event');
  selected = { body: fallback.canonical, headers: { ...sourceHeaders(released), 'x-bundle-sha256': fallback.sha256 } };
  await sdk.refreshPlaybook();
  await sdk.track('released_event');
  await sdk.flushEvents();
  expect(sent.find(row => row.event_name === 'first_draft_event')).toMatchObject({
    playbook_version: null, playbook_provenance: { ...draft, content_sha256: first.sha256 },
  });
  expect(sent.find(row => row.event_name === 'second_draft_event')).toMatchObject({
    playbook_version: null, playbook_provenance: { ...nextSource, content_sha256: next.sha256 },
  });
  const release = sent.find(row => row.event_name === 'released_event');
  expect(release?.playbook_version).toBe('release_1');
  expect(release).not.toHaveProperty('playbook_provenance');
});
