import {
  PlaybookSourceSchema, parseDeliveryPlaybookPayload, sha256Hex,
  type DeliveryBundleManifest, type PlaybookSource,
} from '@revt-eng/core/bundle';
import { RevTurbineEnvironmentError } from './delivery-environment';

function mismatch(): never {
  throw new RevTurbineEnvironmentError('draft_delivery_metadata_mismatch');
}

function sameSource(actual: PlaybookSource, expected: PlaybookSource): boolean {
  return actual.kind === 'draft'
    ? expected.kind === 'draft' && actual.draft_id === expected.draft_id
    : expected.kind === 'released' && actual.reason === expected.reason;
}

/** Read the authenticated HTTP source markers without accepting mixed or missing values. */
export function draftResponseSource(headers: Headers, environment: string): PlaybookSource {
  if (headers.get('x-rt-environment-id') !== environment) mismatch();
  const kind = headers.get('x-rt-playbook-source');
  const id = headers.get('x-rt-draft-id');
  const reason = headers.get('x-rt-playbook-reason');
  if (kind === 'draft' ? reason !== null : id !== null) mismatch();
  const result = PlaybookSourceSchema.safeParse(kind === 'draft' ? { kind, draft_id: id } : { kind, reason });
  if (!result.success) mismatch();
  return result.data;
}

export function confirmDraftSource(source: PlaybookSource, expected: PlaybookSource): void {
  if (!sameSource(source, expected)) mismatch();
}

/** Verify the authenticated bytes before exposing the canonical evaluation view. */
export async function readDraftResponse(
  bytes: Uint8Array, headers: Headers, environment: string, manifest?: DeliveryBundleManifest,
) {
  const headerSource = draftResponseSource(headers, environment);
  const digest = await sha256Hex(bytes);
  if (headers.get('x-bundle-sha256') !== digest) mismatch();
  const { playbook, payload, playbookSource } = parseDeliveryPlaybookPayload(bytes);
  if (payload.environment_id !== environment ||
      (playbookSource.kind === 'draft' && playbookSource.draft_id !== payload.playbook_version_id)) mismatch();
  confirmDraftSource(playbookSource, headerSource);
  if (manifest) {
    if (manifest.environment_id !== environment || manifest.tenant_id !== payload.tenant_id ||
        manifest.config_version !== payload.playbook_version_id || manifest.active.sha256 !== digest ||
        manifest.active.byte_length !== bytes.byteLength) mismatch();
    confirmDraftSource(playbookSource, manifest.playbook_source);
  }
  return { playbook, source: playbookSource, digest, versionId: payload.playbook_version_id };
}

/** Validate the signed destination before a private continuation can be given a credential. */
export function draftContinuation(
  endpoint: string, input: string, environment: string, credentialKind: 'public' | 'server',
  tenant?: string, manifest?: DeliveryBundleManifest,
): URL {
  const base = new URL(endpoint);
  const url = new URL(input, base);
  const refuse = () => { throw new RevTurbineEnvironmentError('environment_delivery_destination'); };
  if (url.origin !== base.origin || url.username || url.password || url.hash) refuse();
  const parts = url.pathname.slice(base.pathname.replace(/\/+$/, '').length).split('/');
  const tenantPart = manifest ? parts[3] : parts[4];
  if (!tenantPart || /[\\/]/.test(decodeURIComponent(tenantPart)) || /%2e|%25/i.test(tenantPart)
      || tenantPart !== encodeURIComponent(decodeURIComponent(tenantPart))
      || (tenant !== undefined && tenantPart !== encodeURIComponent(tenant))) refuse();
  const expected = manifest ? `/api/bundles/${tenantPart}/${manifest.active.sha256}.json` : `/api/config/manifest/${tenantPart}`;
  if (url.pathname !== base.pathname.replace(/\/+$/, '') + expected) refuse();
  const params = url.searchParams;
  const expectedFields = new Set(['delivery', 'playbook', 'environment_id', 'credential_id', 'credential_class', 'e', 's']);
  if (manifest) {
    for (const field of ['sha256', 'revision', 'playbook_version_id', 'source_kind', manifest.playbook_source.kind === 'draft' ? 'draft_id' : 'reason']) expectedFields.add(field);
    if (params.get('sha256') !== manifest.active.sha256 || params.get('playbook_version_id') !== manifest.config_version
        || params.get('source_kind') !== manifest.playbook_source.kind || !/^[a-f0-9]{64}$/.test(params.get('revision') ?? '')) refuse();
    if (manifest.playbook_source.kind === 'draft' ? params.get('draft_id') !== manifest.playbook_source.draft_id : params.get('reason') !== manifest.playbook_source.reason) refuse();
  }
  if (params.size !== expectedFields.size || [...expectedFields].some(field => params.getAll(field).length !== 1 || !params.get(field))) refuse();
  if (params.get('delivery') !== 'draft-v1' || params.get('playbook') !== 'draft' || params.get('environment_id') !== environment
      || params.get('credential_class') !== credentialKind) refuse();
  return url;
}
