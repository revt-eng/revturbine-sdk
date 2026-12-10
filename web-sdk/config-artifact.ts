import {
  type Playbook,
  type RevTurbineConfig,
} from '@revt-eng/schema';
import { projectLocalEnvironment } from './local-environment-prices';
import { normalizeEnvironmentId } from './environment';
import { isDevelopmentBuild } from './build-mode';
import { assertPlaybookExtensionsSupported, assertPlaybookPayloadReadable } from '@revt-eng/core/bundle';

const PLAYBOOK_FORMAT_VERSION = '1.0.0';
const REQUIRED_BODY_ARRAY_FIELDS = [
  'plans',
  'entitlements',
  'entitlement_rules',
  'segments',
  'content_ui_paths',
] as const;
const LEGACY_PROJECTION_FIELDS = ['slot_configs', 'content_overrides'] as const;

/** A canonical Playbook or the deprecated RevTurbineConfig wire shape. */
export type ConfigArtifact = Playbook | RevTurbineConfig;

/**
 * A config artifact as raw parsed JSON — what
 * `import playbook from './revturbine.playbook.json'` produces.
 *
 * This exists because TypeScript widens JSON modules to plain `string`/`number`
 * property types, which can never satisfy the literal-typed
 * {@link ConfigArtifact} (`artifact_type: "playbook"` etc.), so a strict-mode
 * project could not pass the imported JSON without a cast.
 *
 * Widening affects only *literal* types, so it is no reason to give up on the
 * rest of the shape. The body arrays are structurally required here, which
 * makes a truncated artifact a **compile** error at the `localRuntime`
 * boundary rather than a runtime one — the whole point of plan 233. The header
 * fields stay unconstrained because those are exactly the widened ones.
 *
 * The required-field list is *derived* from {@link REQUIRED_BODY_ARRAY_FIELDS},
 * the same constant {@link normalizeConfigArtifactOrThrow} validates against at
 * runtime, so the compile-time and runtime contracts cannot drift apart.
 *
 * The index signature keeps every other field open: a Playbook carries many
 * optional header fields, and a *fetched* artifact (`await res.json()`, typed
 * `any`) still satisfies this, so the served path is not made harder to write —
 * only harder to get silently wrong. Values are still validated at runtime by
 * {@link normalizeConfigArtifactOrThrow}, which fails fast with a descriptive
 * error; this type constrains the *shape*, never the values.
 */
export type UnvalidatedConfigArtifact =
  & { [K in (typeof REQUIRED_BODY_ARRAY_FIELDS)[number]]: unknown[] } // sdk-ok: type-definition
  & { [key: string]: unknown }; // sdk-ok: type-definition

/**
 * The target (tenant + environment) the SDK was initialized against.
 *
 * An explicit tenant wins over the artifact's tenant. For local evaluation,
 * a plain artifact keeps its stamped environment. A portable file with environment
 * settings selects the configured environment, defaulting to production.
 * An explicit disagreement warns without preventing initialization. Defaulted
 * placeholders do not represent a caller choice and do not warn.
 *
 * @public
 */
export interface ConfigTargetDefaults {
  /**
   * Tenant the SDK was initialized with. Wins over the artifact's `tenant_id`.
   * Optional since `0.11.14` (BL-0335): a key-only browser init passes none, and
   * the artifact's own `tenant_id` — stamped by the control plane for the
   * public key's tenant — is used.
   */
  tenantId?: string;
  /**
   * True when `tenantId` is the SDK's own placeholder (a local-only init with
   * no tenant, stamped `"local"`) rather than a value the host passed. A
   * disagreement with the Playbook's `tenant_id` is then not author-fixable, so
   * it does not warn (ST-1447, BUG-825).
   */
  tenantIdDefaulted?: boolean;
  /** Normalized environment fallback, used when the artifact has no environment stamp. */
  environmentId: string;
  /**
   * True when the environment fallback came from omitted or blank input.
   * Undefined or false means an explicit caller choice, including production.
   * A stamped artifact keeps precedence in either case.
   */
  environmentIdDefaulted?: boolean;
}

/**
 * @deprecated Use {@link ConfigTargetDefaults}. The alias retains the same
 * tenant precedence, local artifact environment precedence and provenance flags.
 * @public
 */
export type LegacyConfigTargetDefaults = ConfigTargetDefaults;

const environmentMismatchWarnings = new WeakMap<ConfigTargetDefaults, Set<string>>();

function environmentWarningContext(defaults: ConfigTargetDefaults): Set<string> {
  let warnings = environmentMismatchWarnings.get(defaults);
  if (!warnings) {
    warnings = new Set<string>();
    environmentMismatchWarnings.set(defaults, warnings);
  }
  return warnings;
}

/** Retain one normalization warning context when a verified delivery changes the tenant. @internal */
export function configTargetDefaultsWithTenant(defaults: ConfigTargetDefaults, tenantId: string | undefined): ConfigTargetDefaults {
  const delivered = { ...defaults, tenantId };
  environmentMismatchWarnings.set(delivered, environmentWarningContext(defaults));
  return delivered;
}

function isRecord(value: unknown): value is Record<string, unknown> { // sdk-ok: boundary-parse
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function warnForLegacyProjections(value: Record<string, unknown>, source: string): void { // sdk-ok: boundary-parse
  if (!isDevelopmentBuild()) return;

  const present = LEGACY_PROJECTION_FIELDS.filter((field) => field in value);
  if (present.length === 0) return;

  console.warn(
    `[RevTurbine] ${source} uses deprecated Playbook projection(s): ${present.join(', ')}. ` +
      'Move activation/triggers to local runtime state and content to Message Blocks/Placement Payloads.',
  );
}

function requireBodyArrays(value: Record<string, unknown>, source: string): void { // sdk-ok: boundary-parse
  for (const key of REQUIRED_BODY_ARRAY_FIELDS) {
    if (!Array.isArray(value[key])) {
      throw new Error(`Invalid ${source}: missing array "${key}"`);
    }
  }
}

/**
 * The identity key of every Playbook row the runtime indexes by handle. A row
 * without one used to load and then crash init deep in normalisation (a
 * segment with no `handle` threw `reading 'startsWith'`, BL-0426), so the load
 * refuses it here with one error that names the row.
 */
const IDENTIFIED_BODY_ROWS: ReadonlyArray<{ array: string; key: string }> = [
  { array: 'segments', key: 'handle' },
  { array: 'plans', key: 'unique_handle' },
  { array: 'entitlements', key: 'unique_handle' },
];

function describeRow(row: unknown): string { // sdk-ok: boundary-parse
  if (!isRecord(row)) return `a ${row === null ? 'null' : typeof row} value`;
  const label = [row.id, row.name].find((value) => typeof value === 'string' && value.length > 0);
  return typeof label === 'string' ? `"${label}"` : 'an unnamed row';
}

function requireIdentifiedRows(value: Record<string, unknown>, source: string): void { // sdk-ok: boundary-parse
  for (const { array, key } of IDENTIFIED_BODY_ROWS) {
    const rows = value[array];
    if (!Array.isArray(rows)) continue;
    rows.forEach((row, index) => {
      const identity = isRecord(row) ? row[key] : undefined;
      if (typeof identity === 'string' && identity.trim().length > 0) return;
      throw new Error(
        `Invalid ${source}: ${array}[${index}] (${describeRow(row)}) has no "${key}". `
          + `Every Playbook ${array.replace(/s$/, '')} needs a non-empty string "${key}"; `
          + 'fix the row in the Playbook you supplied, or re-export it from RevTurbine.',
      );
    });
  }
}

function isPlaybook(value: Record<string, unknown>): value is Playbook { // sdk-ok: boundary-parse
  return value.artifact_type === 'playbook'
    && value.format_version === PLAYBOOK_FORMAT_VERSION
    && typeof value.playbook_handle === 'string'
    && value.playbook_handle.length > 0
    && (value.playbook_version_id === null || typeof value.playbook_version_id === 'string')
    && typeof value.tenant_id === 'string'
    && value.tenant_id.length > 0
    && typeof value.environment_id === 'string'
    && value.environment_id.length > 0
    && REQUIRED_BODY_ARRAY_FIELDS.every((key) => Array.isArray(value[key]));
}

function optionalHeaderFieldsAreValid(value: Record<string, unknown>): boolean { // sdk-ok: boundary-parse
  return (value.project_id === undefined
      || (typeof value.project_id === 'string' && value.project_id.length > 0))
    && (value.exported_at === undefined || typeof value.exported_at === 'string')
    && (value.schema_version === undefined
      || (typeof value.schema_version === 'string' && value.schema_version.length > 0))
    && (value.bundle_schema_version === undefined
      || (Number.isInteger(value.bundle_schema_version) && Number(value.bundle_schema_version) >= 0));
}

/**
 * Resolve the tenant against explicit init authority and the environment
 * against the local artifact stamp. Diagnostics preserve both precedence rules.
 */
function resolveTarget(
  artifactValue: unknown, // sdk-ok: boundary-parse
  initValue: string | undefined,
  field: 'tenant_id' | 'environment_id',
  source: string,
  initValueDefaulted = false,
  warningContext?: ConfigTargetDefaults,
): string | undefined {
  const fromArtifact = typeof artifactValue === 'string' && artifactValue.length > 0
    ? artifactValue
    : undefined;

  if (field === 'environment_id') {
    if (initValue && fromArtifact && initValue !== fromArtifact && !initValueDefaulted) {
      const pair = JSON.stringify([initValue, fromArtifact]);
      const warnings = warningContext ? environmentWarningContext(warningContext) : undefined;
      if (!warnings?.has(pair)) {
        warnings?.add(pair);
        console.warn(
          `[RevTurbine] ${source} declares environment_id "${fromArtifact}" but the SDK was explicitly initialized with `
            + `"${initValue}". Keeping artifact environment "${fromArtifact}" for local evaluation. `
            + `Re-export the Playbook for "${initValue}", or correct environmentId at init.`,
        );
      }
    }
    return fromArtifact ?? initValue;
  }

  if (initValue && fromArtifact && initValue !== fromArtifact && !initValueDefaulted) {
    console.warn(
      `[RevTurbine] ${source} declares ${field} "${fromArtifact}" but the SDK was initialized with `
        + `"${initValue}". Using "${initValue}" — the init option is the authority; the Playbook's `
        + `${field} is a guard against loading another tenant's config. Re-export the Playbook for `
        + `"${initValue}", or correct the value passed at init.`,
    );
  }

  return initValue ?? fromArtifact;
}

/**
 * Parse either supported wire shape into the canonical Playbook shape.
 *
 * Presence of either canonical discriminator selects the canonical parser, so
 * an unsupported future `format_version` can never fall back to legacy.
 */
export function normalizeConfigArtifactOrThrow(
  raw: unknown, // sdk-ok: boundary-parse
  source: string,
  targetDefaults?: ConfigTargetDefaults,
): Playbook | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    throw new Error(`Invalid ${source}: expected top-level object`);
  }

  if ('bundle_schema_version' in raw || 'bundle_min_readable_schema_version' in raw) {
    assertPlaybookPayloadReadable(raw);
  } else {
    // ST-1447 (BUG-1191): no warning. `bundle_schema_version` is read-only in
    // the schema (the launch stamps it), so an authored local Playbook can
    // never carry one; the launched artifact's version is the compatibility
    // signal, checked above when present.
    assertPlaybookExtensionsSupported(raw);
  }

  warnForLegacyProjections(raw, source);
  requireBodyArrays(raw, source);
  requireIdentifiedRows(raw, source);
  const canonical = 'artifact_type' in raw || 'format_version' in raw;
  if (canonical && raw.artifact_type !== 'playbook') {
    throw new Error(`Invalid ${source}: unsupported "artifact_type"`);
  }
  if (canonical && raw.format_version !== PLAYBOOK_FORMAT_VERSION) {
    throw new Error(`Invalid ${source}: unsupported "format_version" ${String(raw.format_version)}`);
  }
  if (!canonical && raw.version !== PLAYBOOK_FORMAT_VERSION) {
    throw new Error(`Invalid ${source}: unsupported legacy "version" ${String(raw.version)}`);
  }

  const tenantId = resolveTarget(
    raw.tenant_id,
    targetDefaults?.tenantId,
    'tenant_id',
    source,
    targetDefaults?.tenantIdDefaulted === true,
  );
  const prepared = Object.prototype.hasOwnProperty.call(raw, 'environments')
    ? projectLocalEnvironment(raw, normalizeEnvironmentId(targetDefaults?.environmentId)) : raw;
  const environmentId = resolveTarget(
    prepared.environment_id,
    targetDefaults?.environmentId,
    'environment_id',
    source,
    targetDefaults?.environmentIdDefaulted === true,
    targetDefaults,
  );
  if (!tenantId) {
    throw new Error(
      `Invalid ${source}: missing non-empty string "tenant_id", and no "tenantId" was passed to the SDK. `
        + 'Pass tenantId in the init options, or stamp tenant_id into the Playbook.',
    );
  }
  if (!environmentId) {
    throw new Error(
      `Invalid ${source}: missing non-empty string "environment_id", and no "environmentId" was passed to the SDK. `
        + 'Pass environmentId in the init options, or stamp environment_id into the Playbook.',
    );
  }
  if (raw.playbook_handle !== undefined
    && (typeof raw.playbook_handle !== 'string' || raw.playbook_handle.length === 0)) {
    throw new Error(`Invalid ${source}: malformed "playbook_handle"`);
  }
  if (!optionalHeaderFieldsAreValid(raw)) {
    throw new Error(`Invalid ${source}: malformed optional Playbook header field`);
  }

  const {
    version: _legacyVersion,
    change_set_id: legacyPlaybookVersionId,
    ...withoutLegacyHeader
  } = prepared;
  const playbookVersionId = canonical
    ? raw.playbook_version_id ?? null
    : legacyPlaybookVersionId ?? null;
  const normalized = {
    ...withoutLegacyHeader,
    artifact_type: 'playbook',
    format_version: PLAYBOOK_FORMAT_VERSION,
    playbook_handle: raw.playbook_handle ?? 'default',
    playbook_version_id: playbookVersionId,
    tenant_id: tenantId,
    environment_id: environmentId,
  };
  if (!isPlaybook(normalized)) {
    throw new Error(`Invalid ${source}: malformed Playbook header`);
  }
  return normalized;
}

/**
 * Normalize a raw config artifact to the canonical Playbook the runtime
 * evaluator consumes.
 *
 * @internal SDK runtime plumbing only. Plan 147 flattened the config schema, so
 * the evaluator consumes the canonical Playbook directly — the former
 * legacy-typed seam that re-emitted `version` / `change_set_id` is retired
 * (callers now read `format_version` / `playbook_version_id`).
 */
export function configArtifactForRuntime(
  raw: unknown, // sdk-ok: boundary-parse
  source: string,
  targetDefaults?: ConfigTargetDefaults,
): RevTurbineConfig | undefined {
  return normalizeConfigArtifactOrThrow(raw, source, targetDefaults);
}

/** An authenticated delivery cannot acquire local-file authority from transient settings. */
export function deliveredConfigForRuntime(raw: unknown, source: string, targetDefaults: ConfigTargetDefaults) { // sdk-ok: boundary-parse
  if (isRecord(raw) && Object.prototype.hasOwnProperty.call(raw, 'environments')) {
    throw new Error('A delivered Playbook cannot contain local environment settings.');
  }
  return configArtifactForRuntime(raw, source, targetDefaults);
}
