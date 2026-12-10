import { ValidationFindingSchema, type ValidationFinding } from '@revt-eng/schema/validators/types';
import type { ConfigTargetDefaults } from './config-artifact';
import { ProductKeyEnvironmentIdSchema } from '@revt-eng/schema';

/** A connected Playbook was refused before it could establish environment authority. @public */
export class RevTurbineEnvironmentError extends Error {
  /** Stable server or SDK admission code; never contains credentials. */
  readonly code: string;
  /** Explicit environment requested by the integration, if any. */
  readonly requestedEnvironment?: string;
  /** Environment reported by the delivery, if safe to report. */
  readonly resolvedEnvironment?: string;

  constructor(code: string, requestedEnvironment?: string, resolvedEnvironment?: string,
    readonly findings?: readonly ValidationFinding[], readonly requestId?: string) {
    super(`RevTurbine environment admission failed (${code})${requestedEnvironment ? ` for '${requestedEnvironment}'` : ''}. Check environmentId and the delivery key's environment.`);
    this.name = 'RevTurbineEnvironmentError';
    this.code = code;
    this.requestedEnvironment = requestedEnvironment;
    this.resolvedEnvironment = resolvedEnvironment;
  }
}

/** A connected provider instance keeps the environment its delivery admitted. @internal */
export class DeliveryEnvironment {
  readonly requested?: string;
  candidate?: string;
  admitted?: string;
  failure?: RevTurbineEnvironmentError;

  constructor(defaults: ConfigTargetDefaults, readonly draft = false) {
    this.requested = defaults.environmentIdDefaulted ? undefined : defaults.environmentId;
  }

  selector(url: string): string {
    const resolved = this.admitted ?? this.candidate;
    const scope = this.requested ?? (resolved !== 'production' ? resolved : undefined);
    if (!scope) return url;
    const selected = new URL(url);
    selected.searchParams.set('environment_id', scope);
    return selected.toString();
  }

  playbookSelector(url: string): string {
    const selected = this.selector(url);
    if (!this.draft) return selected;
    const draftUrl = new URL(selected);
    draftUrl.searchParams.set('playbook', 'draft');
    return draftUrl.toString();
  }

  requestOptions(): Pick<RequestInit, 'cache' | 'redirect'> {
    return { redirect: 'error', ...(!this.admitted || this.admitted !== 'production' ? { cache: 'no-store' } : {}) };
  }

  get scoped(): boolean {
    return (this.requested ?? this.admitted ?? this.candidate ?? 'production') !== 'production';
  }

  refuse(code: string, reported?: string): never {
    const error = new RevTurbineEnvironmentError(code, this.requested, reported);
    this.failure = error;
    throw error;
  }

  compare(reported: string): void {
    if (!ProductKeyEnvironmentIdSchema.safeParse(reported).success) this.refuse('environment_delivery_metadata_mismatch');
    const expected = this.admitted ?? this.requested ?? this.candidate;
    if (expected && reported !== expected) this.refuse('environment_delivery_mismatch', reported);
  }

  admit(reported: string): void {
    this.compare(reported);
    this.admitted = reported;
    this.failure = undefined;
  }

  async checkResponse(response: Response): Promise<void> {
    if (response.ok || response.status === 304) return;
    if (this.draft && response.status === 422) {
      const body: unknown = await response.clone().json().catch(() => undefined); // sdk-ok: boundary-parse
      if (body && typeof body === 'object' && 'error' in body && body.error === 'draft_invalid'
          && 'findings' in body && Array.isArray(body.findings) && body.findings.length <= 256) {
        const findings = ValidationFindingSchema.array().safeParse(body.findings);
        if (findings.success) {
          const id = 'request_id' in body && typeof body.request_id === 'string' && /^[\w-]{1,128}$/.test(body.request_id)
            ? body.request_id : undefined;
          this.failure = new RevTurbineEnvironmentError('draft_invalid', this.requested, undefined, findings.data, id);
          throw this.failure;
        }
      }
      this.refuse('draft_delivery_invalid_response');
    }
    const code = await environmentResponseCode(response);
    if (code) this.refuse(code);
    if (this.draft && response.status !== 404 && response.status < 500) this.refuse('draft_delivery_refused');
  }
}

/** Read only known environment codes; never expose the response body. @internal */
export async function environmentResponseCode(response: Response): Promise<string | undefined> {
  let raw: unknown; // sdk-ok: boundary-parse — server error envelope
  try { raw = await response.clone().json(); } catch { return undefined; }
  if (!raw || typeof raw !== 'object') return undefined;
  const nested = 'error' in raw && raw.error && typeof raw.error === 'object' ? raw.error : raw;
  const codes: string[] = [];
  if ('code' in nested && typeof nested.code === 'string') codes.push(nested.code);
  if ('error' in raw && typeof raw.error === 'string') codes.push(raw.error);
  if ('details' in raw && Array.isArray(raw.details)) {
    for (const detail of raw.details) {
      if (detail && typeof detail === 'object' && 'code' in detail && typeof detail.code === 'string') codes.push(detail.code);
    }
  }
  const known = [
    'environment_not_found', 'environment_key_mismatch', 'environment_archived',
    'draft_not_allowed_in_production', 'draft_environment_key_required', 'draft_delivery_disabled', 'draft_delivery_forbidden',
    'environment_not_supported', 'environment_scope_disabled', 'environment_invalid', 'environment_access_denied',
  ];
  return codes.find((code) => known.includes(code));
}

/** Validate a configured credential destination before constructing its headers. @internal */
export function credentialDestination(url: string): string {
  const parsed = new URL(url);
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.hash) {
    throw new RevTurbineEnvironmentError('environment_delivery_destination');
  }
  return parsed.toString();
}
