import { classifyEmailType, type EmailType } from '@revt-eng/core/user';
import { readBuiltinDimensions, resolveEmailTypeValue } from './legacy-email-type';
import {
  CLIENT_EMAIL_TYPE_CONTEXT_ACCEPT,
  isEmailTypeContextResponse,
  readEmailTypeHintState,
  writeEmailTypeHint,
  type EmailTypeHintState,
} from './client-email-type-sync';
import { withoutHostedPriceBindings } from './local-environment-prices';
import type { CtaResolverContext, PlacementUiPath, CtaFallback } from './placements/types';
import { warnUnboundPrices, selectedCheckoutUnavailable, type RevTurbineCheckoutSelection, type RevTurbineCheckoutUnavailableError } from './checkout-availability';
export { RevTurbineCheckoutUnavailableError } from './checkout-availability';
export type { RevTurbineCheckoutSelection } from './checkout-availability';
import { DomainProviderRegistry } from './providers/registry';
import { registerPlacementProviderReader, registerStaleTokenReader } from './placements/provider-access';
import { ServerUserContextProvider } from './providers/server-user-context-provider';
import {
  composeEffectiveExperimentContext,
  createCompositeExperimentProvider,
} from './providers/experiment-context';
import { collectAssignmentFactDeclarations } from './providers/assignment-facts';
import type { AssignmentFactUnit, ExperimentAssignmentFactDeclaration } from './providers/assignment-facts';
import type {
  AnyDomainProvider,
  DomainProviderResolutionInput,
  EffectiveUserContextResolution,
  ExperimentAssignmentProvider,
  ExperimentVariantSelection,
  ResolvedProviderContext,
} from './providers/types';
import { resolveBranding, type ResolvedBranding } from './branding';
import { TrialTriggerHistory } from './trial-trigger-history';
import type { BrandingConfig } from './generated';
import { isServer, isBrowser, isServerKeyContext } from './env';
import { classifyEnvironmentId, normalizeEnvironmentId } from './environment';
import { readDraftResponse, draftContinuation, draftResponseSource, confirmDraftSource } from './draft-delivery';
import { DeliveryEnvironment, RevTurbineEnvironmentError, credentialDestination, environmentResponseCode } from './delivery-environment';
export { RevTurbineEnvironmentError } from './delivery-environment';
import { categorizeActionError } from './action-error-category';
import { devWarn as warnInDevelopmentBuild, isDevelopmentBuild } from './build-mode';
import { redactPii, redactIdentityField, redactEnvelope } from './pii-redact';
import { fallbackAccountId } from './account-identity';
// Re-exported here rather than only from the barrel: the account-identity
// contract is part of the same wire surface this module emits, and the TSDoc
// on `identify` / `track` / `trackControlPlaneEvent` links straight to it.
export {
  FALLBACK_ACCOUNT_ID_PREFIX,
  fallbackAccountId,
  isFallbackAccountId,
} from './account-identity';
import { evaluateSegments } from './segments';
import { withLocalBuiltinSegments } from './local-builtin-segments';
import { buildControlPlaneEvent } from './control-plane-events';
import type { ControlPlaneEventType } from './control-plane-events';
import type { RevTurbineStorage } from './storage';
import { resolvePersistentStorage, resolveSessionStorage } from './storage';
import type {
  ServerEvaluationPayload as GeneratedServerEvaluationPayload,
  PlacementDecisionOutput,
  EntitlementStatus as SchemaEntitlementStatus,
  EntitlementCheckResult,
  Playbook,
  RevTurbineConfig,
  RevTurbineConfigPlacementItem,
  RevTurbineConfigSegmentsItem,
  RevTurbineConfigSegmentsItemPredicatesItem,
  ContentUiPath,
  ClientContext,
  SdkBrowserUserContextInput,
  SdkUserContextInput,
  SdkUserContextSnapshot,
  UserTrialStatus,
  SdkTrialInstance as TrialInstance,
  UserPlanContext,
  TriggerEventType,
  DraftEventProvenance,
  TrackEvent,
} from '@revt-eng/schema';
import {
  EVENT_PREFIX_FAMILIES,
  SDK_AUTOMATIC_NON_EMITTED_NAMES,
  SDK_CLIENT_EVENT_NAMES,
  CONTROL_PLANE_EVENT_NAMES,
  PLATFORM_EVENT_TAXONOMY,
  EVENT_PAYLOAD_CONTRACTS,
  namespacePlatformCollision,
  validateEventPayload,
  ComponentTypeSchema,
  TriggerEventTypeSchema,
  ProductKeyEnvironmentIdSchema,
} from '@revt-eng/schema';
import type { EventPayloadInput, PlatformEventName } from '@revt-eng/schema';
import type { components } from './generated/openapi';
import { version as SDK_VERSION } from './package.json';
import type {
  InteractionState,
  PresentationCapState,
  PresentationCapHistory,
  CandidateGateHistory,
  CandidateGateResult,
  PresentationCapSettings,
  EntitlementMergeOptions,
  AppEntitlementInputs,
  EffectiveEntitlementInput,
  MirroredEntitlement,
  PlacementCapPolicy,
  PlacementCapRule,
  CapPeriod,
  CapCheckResult,
  EntitlementCheckInput,
  HelperTrialContext,
  JsonValue,
  JsonObject,
  PredicateEvaluationResult,
} from '@revt-eng/core';
import {
  classifySegment,
  evaluatePlanEligibility,
  evaluateSegmentEligibility,
  isReservedSegmentHandle,
  isReservedTraitKey,
  resolvePlacementComponentType,
  segmentDimensionKeys,
} from '@revt-eng/core';
import {
  getEligibleAddons as coreGetEligibleAddons,
  getEligiblePlans as coreGetEligiblePlans,
} from '@revt-eng/core/plans';
// Plan 177 TASK-5: Server mode consumes the canonical-JSON payload artifact —
// integrity-checked against its content address, version-refused before any
// evaluation. (Replaces plan 160's client-side binary-bundle decode.)
import {
  assertPlaybookPayloadReadable,
  PlaybookPayloadVersionError,
  DELIVERY_PLAYBOOK_FORMAT_VERSION,
  RUNTIME_ABI,
  BundleManifestSchema,
  checkManifestWindow,
  sha256Hex,
  verifyManifest,
  type BundleManifest,
  type PlaybookSource,
  PlaybookSourceSchema,
  DeliveryBundleManifestSchema, type DeliveryBundleManifest,
  type TrustedKey,
} from '@revt-eng/core/bundle';
import {
  ImpressionHistory,
  StorageImpressionStore,
  // ── Pure helpers (from core/helpers.ts) ──
  isRecord,
  ensureArray,
  firstStringValue,
  parseNumberish,
  normalizedRoute,
  sanitizeSlug as coreSanitizeSlug,
  normalizeEventType,
  parseCapRule,
  periodWindowStart,
  planTargetAliases,
  placementTargetPlanIds,
  usageTokenPrefixFromEntitlementId,
  sanitizeUsageTokenPrefix,
  looksGenericUsageUnit,
  usageAmountsFromEntries,
  configuredPlanNameFromPlaybook,
  categoryBucket,
  placementScore,
  placementPriority,
  serverOrder,
  milestoneVersion,
  supersededVersions,
  stableStringify,
  validateTrialStatusShape,
  // ── Crypto helpers ──
  base64UrlFromBytes,
  fallbackHashBase64Url,
  // ── Evaluation helpers ──
  evaluatePredicateVerbose,
  // ── Lifecycle pure functions ──
  SDK_USER_CONTEXT_SERVER_ASSIGNED_KEYS,
  mergeUserContext as coreMergeUserContext,
  computeUserContextHash,
  validatePurchasedAddons,
  toSegmentEvaluationTraits as coreToSegmentEvaluationTraits,
  buildTargetingState as coreBuildTargetingState,
  generatePlacementId as coreGeneratePlacementId,
  decisionCacheKey as coreDecisionCacheKey,
  normalizeDecisionFromResponse as coreNormalizeDecisionFromResponse,
  normalizePlacementOutput as coreNormalizePlacementOutput,
  extractPlacementCapPolicies as coreExtractPlacementCapPolicies,
  checkPlacementCaps,
  evaluateCandidateGate as coreEvaluateCandidateGate,
  candidateGatePayloadKey as coreCandidateGatePayloadKey,
  presentationCapCandidateForOutput as corePresentationCapCandidateForOutput,
  recordPresentationCapPresentation as coreRecordPresentationCapPresentation,
  presentationCapSettingsFromPlaybook as corePresentationCapSettingsFromPlaybook,
  emptyPresentationCapHistory as coreEmptyPresentationCapHistory,
  interactionStateKey as coreInteractionStateKey,
  suppressionForState as coreSuppression,
  deriveEffectiveEntitlement as coreDeriveEffectiveEntitlement,
  deriveEffectiveEntitlements as coreDeriveEffectiveEntitlements,
  reverseTrialGrants as coreReverseTrialGrants,
  mirroredEntitlementTrait as coreMirroredEntitlementTrait,
  usageThresholdForEntitlement as coreUsageThreshold,
  evaluateUsageThresholdCrossings as coreEvaluateUsageCrossings,
  recalculateDerivedUsageTokens,
  getPersonalizationTokens as coreGetPersonalizationTokens,
  getUsage as coreGetUsage,
  evaluateTrialStatus as coreEvaluateTrialStatus,
  projectSdkTrialInstance,
} from '@revt-eng/core';
import {
  NO_TRIAL_PROVIDER_NOTICE,
  USER_GRAIN_SIGNUP_SOURCES,
  resolveTrialRevision,
  stampSignupEmailType,
  type AccountCreatedPayload,
  type TrialEpisodeFacts,
  type TrialRevisionLabels,
  type TrialRevisionRecordResult,
} from './trial-revision';
import {
  configArtifactForRuntime,
  deliveredConfigForRuntime,
  configTargetDefaultsWithTenant,
  type ConfigArtifact,
  type ConfigTargetDefaults,
  type UnvalidatedConfigArtifact,
} from './config-artifact';
import { PlacementTypeRegistry } from './placements/registry';
import { applyPlacementRegistrySeed } from './placements/registry';
import {
  bridgeUiPathResolversIntoRegistry,
  canonicalCtaActionType,
  dispatchCtaClick as dispatchPlacementCta,
  CtaResolverRegistry,
  getDefaultCtaResolverRegistry,
  registerBuiltinSnoozeResolver,
  registerServerActionResolvers,
  type ServerActionContext,
  type ServerActionMap,
} from './placements/cta-resolvers';
import {
  resolveRecommendedPlanTokens,
  type RecommendationStrategy,
} from './placements/recommendation';
import {
  createStaticPlacementResolver,
  type LocalPlacementDataset,
} from './placements/local-resolver';
import { eventIds, deliverWithRetry, createTelemetryCounters } from './telemetry';
import type { TelemetryCounters } from './telemetry';

// ── Semantic type aliases ─────────────────────────────────────────────────────
// These replace raw `Record<string, unknown>` and `unknown` with named types
// that communicate intent and satisfy the SDK type-safety gate.

// Re-export core JSON types for public SDK surface
export type { JsonValue, JsonObject } from '@revt-eng/core';
/** Non-authoritative display price carried by an eligible variation. */
export interface EligiblePrice {
  price: number;
  currency: string;
  pricingModel: 'flat' | 'per_unit' | 'tiered' | 'metered';
  billingPeriod: 'monthly' | 'annual' | 'one_time' | 'custom';
}

/**
 * A public plan variation eligible for the active targeting context.
 *
 * A public plan authored with no price variation (a free plan) is still part of
 * the catalog (BUG-818): it appears once with `variationHandle`, `segmentHandle`
 * and `price` all `null`.
 */
export interface EligiblePlan {
  handle: string;
  name: string;
  tierPosition: number;
  sortOrder: number;
  variationHandle: string | null;
  segmentHandle: string | null;
  price: EligiblePrice | null;
}

/** A public add-on variation eligible for the active targeting context. */
export interface EligibleAddon {
  handle: string;
  name: string;
  sortOrder: number;
  variationHandle: string;
  segmentHandle: string | null;
  price: EligiblePrice;
}

/** Format an integer minor-unit amount for Playbook-backed display tokens. */
export function formatCurrencyMinorUnits(amount: number, currencyCode: string, locale?: string): string {
  const currency = currencyCode.toUpperCase();
  try {
    const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency });
    const fractionDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    return formatter.format(amount / (10 ** fractionDigits));
  } catch {
    return `${currency} ${amount}`;
  }
}
export type {
  ServerActionContext,
  ServerActionHandler,
  ServerActionMap,
  ServerActionResult,
} from './placements/cta-resolvers';

/** Extensible metadata bag attached to placements, events, and interactions. */
export type SdkMetadata = Record<string, JsonValue>;

/** User-provided traits or custom context (inherently untyped from customer code). */
export type SdkTraits = Record<string, JsonValue>;

/**
 * Top-level keys {@link RevTurbineCustomerSdk.identify} recognizes on a
 * canonical user-context input. Anything else is dropped and reported
 * (plan 168 REQ-3, plan 191 REQ-3). `satisfies` guards each entry against
 * typos; `update-keys-exhaustiveness.test-d.ts` derives the reverse
 * direction, so an {@link IdentifyContextInput} field identify() does not
 * merge has to be acknowledged there (BL-0352).
 */
const RECOGNIZED_IDENTIFY_KEYS = [
  'account_id',
  'email',
  'email_type',
  'plan',
  'plan_handle',
  'usage',
  'entitlements',
  'addons',
  'custom',
  'personalization',
] as const satisfies readonly (keyof IdentifyContextInput)[];
const RECOGNIZED_IDENTIFY_KEY_SET: ReadonlySet<string> = new Set(RECOGNIZED_IDENTIFY_KEYS);

/**
 * The top-level {@link IdentifyContextInput} keys
 * {@link RevTurbineCustomerSdk.identify} merges into the held context (the
 * entries of its recognized-key list). Exported for type-level
 * exhaustiveness checks; it has no runtime value.
 */
export type RecognizedIdentifyKey = (typeof RECOGNIZED_IDENTIFY_KEYS)[number];

/**
 * The pre-plan-191 plan shape a plain-JS caller may still send: the current
 * plan context plus the removed `id` key. Named so the guard can narrow it
 * without reaching for a bare index signature.
 */
type PlanContextWithLegacyId = NonNullable<RevTurbineUserContext['plan']> & { id?: string };

/**
 * One entry of the Playbook's authored surface registry (`placement_slots[]`) —
 * the declaration a slot-id lookup resolves against (BL-0119).
 */
type AuthoredSurfaceSlot = NonNullable<RevTurbineConfig['placement_slots']>[number];

/**
 * One entitlement's counters in the synthesized provider context — the
 * `EntitlementProviderState.usage` entry shape the shared threshold gate and
 * placement token derivation read (BL-0402).
 */
interface SynthesizedUsageEntry {
  used: number;
  limit: number;
  remaining: number;
  unit?: string;
  reset_date?: string;
}

/**
 * Whether a trial status carries data an integration actually supplied, as
 * opposed to the SDK's untouched `{ in_trial: false }` default (BL-0120).
 * The non-`in_trial` fields count too, so a non-time-mode or edge-state trial
 * (only `state` or usage-mode fields set) is still recognised.
 */
function carriesTrialData(trial: RevTurbineTrialContext): boolean {
  return trial.in_trial === true
    || trial.trial_limit_type !== undefined
    || trial.progress_percent !== undefined
    || trial.days_remaining !== undefined
    || trial.day_number !== undefined
    || trial.state !== undefined
    || trial.usage_entitlement_handle !== undefined
    || trial.usage_consumed !== undefined
    || trial.usage_limit !== undefined;
}

/** Heuristic for an email-shaped `identify()` id — ids should be opaque; emails belong in `{ email }`. */
const EMAIL_SHAPED_ID = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Dev detection mirrors the React-ecosystem convention: bundlers replace
// NODE_ENV for production builds; environments without `process` (raw browser
// ESM) are treated as dev so misuse diagnostics stay visible there. See
// `build-mode.ts` for why the read must emit the literal
// `process.env.NODE_ENV` token rather than route through `globalThis`.
const IS_DEV_ENV = isDevelopmentBuild();

/** Dev-only diagnostic channel — silenced in production builds. */
function devWarn(message: string): void {
  if (IS_DEV_ENV) console.warn(message);
}

/**
 * Identity values already warned about, so a re-render or a per-navigation
 * `identify()` cannot turn one integration mistake into a console flood
 * (BL-0131). Keyed by `"<field>:<value>"` so a genuinely different bad id still
 * gets its own warning — a single global flag would hide the second mistake.
 *
 * Module-scoped rather than per-instance: the point is one message per mistake
 * per page, and an app that constructs two clients has still only made one.
 */
const warnedIdentityValues = new Set<string>();

/**
 * Warn once, gently, when an identity value looks like an email (BL-0131,
 * Kent's ruling **D-19**, 2026-09-25: *"We want our customers to use UUIDs, but
 * if they pass an email, we need to hash it consistently."*).
 *
 * The SDK **detects but never hashes**: the app should fix the id, not have it
 * silently rewritten client-side. Consistent hashing belongs to the ingest
 * boundary — `events_clickstream` and `placement_presentations` must agree on
 * one key, and a client that hashed identity independently would also diverge
 * from the offline decisions evaluated against the un-hashed context.
 *
 * `identify()` has warned on an email-shaped `user_id` since plan 191.
 * `account_id` — the other identity key, and the one
 * `monetization_funnel`/`cohort_rollup` build their account map from — had no
 * such warning, so the more consequential of the two mistakes was the silent one.
 */
function warnOnEmailShapedIdentity(field: 'user id' | 'account_id', value: string): void {
  if (!EMAIL_SHAPED_ID.test(value)) return;
  const key = `${field}:${value}`;
  if (warnedIdentityValues.has(key)) return;
  warnedIdentityValues.add(key);
  devWarn(
    `[RevTurbine] identify() received an email-shaped ${field} ("${value}"). `
      + 'Identity keys should be opaque and stable — a UUID is ideal. Pass the '
      + 'email as { email } instead. Ingest will hash an email-shaped identity '
      + 'key consistently so analytics still join, but the raw address is not '
      + 'stored and the id is not yours to recognize afterwards.',
  );
}


/** Properties attached to analytics events. */
export type SdkEventProperties = Record<string, JsonValue>;

// --- Provider Pattern Types ---
export interface RevTurbineSdkProvider {
  getPlacement?: (config: RevTurbinePlacementRequestConfig) => Promise<PlacementOutput | null>;
  checkEntitlement?: (handle: string, context?: RevTurbineEntitlementContext) => Promise<EntitlementResult>;
  persistPlacementTypes?: (types: RevTurbinePlacementTypeEntity[]) => Promise<void>;
  identify?: (userId: string, contextOrTraits?: UserContextInput | SdkTraits) => void;
}

export type RevTurbineProviderFactory = (options: RevTurbineInitOptions) => RevTurbineSdkProvider;

export type RevTurbineProviderFailureSlotBehavior = 'placeholder' | 'invisible';

interface RevTurbineProviderOptionAugmentations {
  provider?: RevTurbineSdkProvider | RevTurbineProviderFactory;
  providerFallbacks?: Array<RevTurbineSdkProvider | RevTurbineProviderFactory>;
}

export type RevTurbineInitWithProviderOptions = RevTurbineInitOptions & RevTurbineProviderOptionAugmentations;

/**
 * Minimal initialization options for local-only mode.
 *
 * When `localRuntime.playbook` is provided, core transport options can be
 * omitted and the SDK will inject safe local defaults. The runtime resolves
 * it through {@link resolveLocalPlaybook}.
 */
export type RevTurbineLocalOnlyMinimalInitOptions = Omit<
  RevTurbineInitOptions,
  'tenantId' | 'apiKey' | 'endpoint' | 'mode' | 'runtimeMode' | 'localRuntime'
> & {
  tenantId?: string;
  apiKey?: string;
  endpoint?: string;
  mode?: RevTurbineSdkMode;
  runtimeMode?: 'local_only';
  localRuntime: RevTurbineLocalRuntimeOptions & { playbook: ConfigArtifact | UnvalidatedConfigArtifact };
};

/**
 * Public SDK initialization input.
 *
 * Accepts either full options for any runtime mode, or local-only minimal
 * options when `localRuntime.playbook` is provided.
 */
export type RevTurbineInitInputOptions =
  | RevTurbineInitWithProviderOptions
  | (RevTurbineLocalOnlyMinimalInitOptions & RevTurbineProviderOptionAugmentations);

/**
 * Every key any init-options branch accepts.
 *
 * Built from the branches rather than written as `keyof RevTurbineInitInputOptions`:
 * `keyof` over a union yields the INTERSECTION of its members' keys, so that
 * form would reject `localRuntime` (local-only branch) and `provider`
 * (augmentation branch) — every key that makes the union worth having.
 */
type RevTurbineInitOptionKey =
  | keyof RevTurbineInitOptions
  | keyof RevTurbineProviderOptionAugmentations;

/**
 * Exact-check for init options (plan 233 REQ-2b).
 *
 * A key the options do not declare becomes `never`, which turns a typo or a
 * stale option into a compile error instead of a value the SDK silently ignores.
 *
 * The motivating shape is the same one `Exact` was introduced for in plan 191:
 * TypeScript's excess-property check applies only to fresh object literals, so
 * options assembled in a variable — or in an un-annotated `useMemo`, which is
 * exactly how React integrations build them — carried unknown keys with no
 * diagnostic at all.
 *
 * Scope limit worth stating: this cannot catch a wrong VALUE. The escalated
 * `tenant_id` defect was never reachable from here — that one is caught by
 * init-time validation (REQ-1/REQ-2) and the reachable init status (REQ-3).
 *
 * It is *not* true that a Playbook is beyond compile-time reach. An earlier
 * version of this note claimed a served artifact is `Record<string, unknown>`
 * “by necessity”; that was wrong. {@link UnvalidatedConfigArtifact} structurally
 * requires the body arrays, so a truncated Playbook fails to compile at the
 * `localRuntime` boundary. What genuinely cannot be checked is the artifact's
 * *contents* — whether a plan handle exists, whether a rule is satisfiable.
 *
 * @public
 */
export type ExactInitOptions<T> = {
  [K in keyof T]: K extends RevTurbineInitOptionKey ? T[K] : never;
};

/**
 * SDK integration mode.
 * - `snippet` — lightweight script tag embed
 * - `react` — React component integration
 * - `iframe` — sandboxed iframe embed
 */
export type RevTurbineSdkMode = 'snippet' | 'react' | 'iframe';

/**
 * Hosted-mode endpoint used when `endpoint` is omitted. Every hosted
 * integration talks to the same control plane, so the option is a knob for
 * proxies and self-hosted edges, not a requirement.
 */
export const DEFAULT_HOSTED_ENDPOINT = 'https://revturbine.com/app';

/**
 * Integration mode used when `mode` is omitted. `mode` labels telemetry
 * (`page_view.mode`, diagnostics) and changes no behavior; `<RevTurbineProvider>`
 * passes `'react'`, everything else is a snippet.
 */
export const DEFAULT_SDK_MODE: RevTurbineSdkMode = 'snippet';

/**
 * Where the Playbook config load stands (BL-0177).
 *
 * `config_unavailable` used to be a single undifferentiated outcome, so a slot
 * that lost the race against a cold config fetch could not tell "wait, it is
 * coming" from "nothing is coming" and rendered its fallback permanently. This
 * is the distinction: `loading` makes a `config_unavailable` decision
 * retriable, `unavailable` makes it terminal for now.
 */
export type RevTurbinePlaybookLoadState = 'ready' | 'loading' | 'unavailable';

/**
 * Why the hosted Playbook did not load (BL-0012).
 *
 * A failed load used to look exactly like "no config yet": the fetch returned
 * nothing, `can()` answered `config_unavailable`, and neither the console nor
 * any API named the endpoint or the credential. Read it with
 * `getPlaybookLoadFailure()`; the SDK also warns once per distinct failure
 * while no Playbook is loaded.
 *
 * - `credentials` — no `publicKey` was supplied, so nothing can be fetched
 *   (an `apiKey` is the server key and is never sent from this SDK).
 * - `bootstrap` / `manifest` / `bundle` — a step of the signed CDN delivery
 *   failed; the legacy `config` endpoint is tried next.
 * - `config` — the legacy `GET /api/sdk/config` fetch failed too.
 *
 * @public
 */
export interface RevTurbinePlaybookLoadFailure {
  /** Which step failed. */
  stage: 'credentials' | 'bootstrap' | 'manifest' | 'bundle' | 'config';
  /** The URL the step requested, when it made a request. */
  url?: string;
  /** The HTTP status, when the step got a response. */
  status?: number;
  /** A human-readable explanation, naming the credential when it is the likely cause. */
  message: string;
}

/**
 * How long a placement decision waits for an in-flight Playbook load before
 * failing closed (BL-0177).
 *
 * Bounded deliberately: the decision path stays a bounded async call, and a
 * provider that never settles degrades to today's fail-closed behavior instead
 * of hanging a render. A load that lands after the bound still re-decides,
 * through `onPlaybookSettled`.
 */
const DEFAULT_PLAYBOOK_WAIT_MS = 4_000;

/**
 * Lower bound on the Playbook wait, in ms (BL-0179).
 *
 * `0` is a legitimate injected value — it is how a test reaches the
 * post-bound retry path (the load always outruns a zero wait) without fake
 * timers, which fight `act()`.
 */
const MIN_PLAYBOOK_WAIT_MS = 0;

/**
 * Canonical component type for placement rendering.
 * Re-exported from `@revt-eng/core` — single source of truth.
 */
export type { RevTurbineComponentType, RevTurbineSurfaceType } from '@revt-eng/core';
import type { RevTurbineComponentType, RevTurbineSurfaceType } from '@revt-eng/core';

const VALID_COMPONENT_TYPES: ReadonlySet<RevTurbineComponentType> = new Set<RevTurbineComponentType>(
  ComponentTypeSchema.options,
);

/**
 * Convenience input type for identify / setUserContext calls.
 * Omits the persistence envelope fields (`tenant_id`, `user_id`,
 * `created_at`, `updated_at`) which the SDK populates automatically.
 * The server resolves storage scope from the authenticated credential.
 *
 * @example
 * ```ts
 * sdk.identify('user_123', {
 *   account_id: 'acct_456',
 *   email: 'jane@acme.com',
 *   plan_handle: 'pro',
 *   entitlements: { data_export: true },
 *   custom: { role: 'editor' },
 * });
 * ```
 */
export type UserContextInput = SdkUserContextInput;

/**
 * User-context fields only the server may write, so the browser input types
 * ({@link IdentifyContextInput}, {@link RevTurbineUserContext} and, through it,
 * {@link RevTurbineUpdateInput}) omit them, and every browser entry point
 * (`identify()`, `update()`, `setUserContext()`, the `user` init option)
 * drops them at runtime for plain-JS callers (BL-0351, BL-0352, BL-0381).
 *
 * Trust is by party (D-46): the browser client never asserts these values;
 * the customer's server may (a server-key user-context write, or a server
 * SDK's overlay inputs), and RevTurbine's server may enrich them.
 *
 * - `seat_type_handle` — the user's seat-type assignment (plan 279, D-36).
 *   It has exactly two writers: the tenant's backend, through a server-key
 *   user-context upsert, and RevTurbine's own server-side enrichment in
 *   hosted mode. It is never accepted from `identify()`, `update()` or any
 *   credential the browser holds; the control plane resolves the delivered
 *   `seat_type` / `buyer_role` built-in dimensions from it.
 * - `activity_score` / `activity_score_computed_at` — computed by the
 *   control plane's hourly activity-score refresh from the event stream and
 *   persisted on `user_contexts` (plan 180; targeting-studio-ui.md §4.1,
 *   Activity State). The browser receives the derived level through the
 *   `activity_level` built-in dimension, never the score, and never writes
 *   either field (D-36's principle).
 * - `builtin_dimensions` — the resolved built-in segment dimensions that
 *   stamp the reserved `rt_<dimension>` traits (plan 279 PD-3, as amended by
 *   D-46; BL-0381). The only browser source is the authenticated
 *   `GET /api/sdk/client-context` delivery, which the SDK merges into its
 *   held context itself; an app-supplied value would let the browser claim
 *   any built-in segment (e.g. `rt.subscription_state.paid`).
 * - `customer_builtin_dimensions` — the customer-set built-in dimension
 *   values and their per-key `override` pins (D-47; BL-0382). Written only by
 *   the customer's server through the server-key `POST /api/sdk/user-contexts`
 *   upsert (server-node `setBuiltinDimensions`); the control plane folds them
 *   into `builtin_dimensions` before delivery.
 */
type ServerAssignedUserContextKey = (typeof SDK_USER_CONTEXT_SERVER_ASSIGNED_KEYS)[number];
const SERVER_ASSIGNED_USER_CONTEXT_KEY_SET: ReadonlySet<string> = new Set([
  ...SDK_USER_CONTEXT_SERVER_ASSIGNED_KEYS,
  'email_type_hint_state',
]);

/**
 * Copy `context` without its server-assigned keys (see
 * {@link ServerAssignedUserContextKey}), returning the copy and the names of
 * the keys removed. A non-record, or one carrying none of them, passes
 * through unchanged.
 */
function withoutServerAssignedKeys<T>(context: T): { accepted: T; dropped: string[] } {
  if (!isRecord(context)) return { accepted: context, dropped: [] };
  const dropped = Object.keys(context).filter((key) => SERVER_ASSIGNED_USER_CONTEXT_KEY_SET.has(key));
  if (dropped.length === 0) return { accepted: context, dropped };
  const accepted = { ...context };
  for (const key of dropped) Reflect.deleteProperty(accepted, key);
  return { accepted, dropped };
}

/**
 * Sets a context's Email Type (ST-1810): the app's own `email_type` wins when
 * it is `business` or `personal` (a retired `unknown` reads as `business`);
 * otherwise the address is classified; otherwise `business`. Never `unknown`.
 * A context with neither an address nor a value is left alone.
 */
function normalizeEmailType<T extends Pick<RevTurbineUserContext, 'email' | 'email_type'>>(context: T): T {
  if (context.email === undefined && context.email_type === undefined) return context;
  const email_type = resolveEmailTypeValue(context.email_type, classifyEmailType(context.email));
  return { ...context, email_type };
}

function localRuntimeUserContext(context: HeldUserContext, omitBrowserEmailType = false): Omit<HeldUserContext, 'email'> {
  const { email: _email, ...persistable } = context;
  if (omitBrowserEmailType && persistable.builtin_dimensions) {
    const { email_type: _hint, ...builtin_dimensions } = persistable.builtin_dimensions;
    return { ...persistable, builtin_dimensions };
  }
  return persistable;
}

/**
 * User-context fields `identify()` does not merge, omitted from
 * {@link IdentifyContextInput} since 0.12.0 (before that they compiled and
 * were dropped at runtime with a warning).
 */
type IdentifyUnmergedUserContextKey =
  | 'trial'
  | 'payment_failed'
  | 'payment_at_risk'
  | 'tiers'
  | 'instances'
  | 'experiments'
  | 'derived_config_version'
  | 'context_hash'
  | 'derived_computed_at';

/**
 * Input accepted by {@link RevTurbineCustomerSdk.identify} for the canonical
 * user-context shape (plan 191). `plan_handle` is THE plan matching
 * identity — the plan's `unique_handle`; the `plan` object is display
 * metadata (name/price/period) and never participates in matching.
 *
 * Server-assigned fields (`seat_type_handle`, `activity_score`,
 * `activity_score_computed_at`, `builtin_dimensions`) are not accepted here
 * (plan 279, D-36, D-46; BL-0352, BL-0381); the tenant's backend or
 * RevTurbine's enrichment writes them.
 *
 * Since 0.12.0 the type also omits the user-context fields `identify()` never
 * merged (it dropped them with a warning): trial, billing and tier state,
 * instances, experiments and the derived-context bookkeeping. Set those
 * through {@link RevTurbineCustomerSdk.update} / `setUserContext`, or let
 * client-context enrichment deliver them.
 */
export type IdentifyContextInput = Partial<Omit<UserContextInput, ServerAssignedUserContextKey | IdentifyUnmergedUserContextKey | 'entitlements' | 'email_type'>> & {
  /**
   * Your own Email Type for the user: `business` or `personal`. It wins over
   * the SDK's classification of `email`; leave it unset and the SDK classifies
   * the address (a known consumer mailbox provider is `personal`, anything
   * else, a missing address included, is `business`).
   */
  email_type?: EmailType;
  /** THE plan matching identity — the plan's `unique_handle` (e.g. `'pro'`). */
  plan_handle?: string;
  /**
   * App-supplied entitlement data, keyed by handle: a boolean or a grant with
   * optional `status`, `allowed`, `limit`, `used`, `remaining`, `reason`.
   */
  entitlements?: Record<string, MirroredEntitlement>;
};

/**
 * Exact-shape constraint: rejects keys the target shape does not declare, and
 * — unlike TypeScript's built-in excess-property check — keeps rejecting them
 * when the value arrives through a variable rather than a fresh object
 * literal (plan 191 REQ-3).
 *
 * That distinction is the whole point: the shape docs used to teach
 * (`user: { id, context: { plan_handle } }`) compiled cleanly whenever the
 * options object was built in an un-annotated intermediate — a `useMemo`, a
 * helper function, a spread — because excess-property checking had already
 * been discarded. The user then had no plan at runtime, silently. Under this
 * constraint every excess key maps to `never`, so the call fails to compile
 * wherever the object was built.
 *
 * Free-form customer values belong under `custom`, which stays open.
 *
 * @example
 * ```ts
 * // ✗ compile error — `context` is not a user-context field
 * rt.identify('u_1', { context: { plan_handle: 'pro' } });
 * // ✓
 * rt.identify('u_1', { plan_handle: 'pro', custom: { anything: 'you like' } });
 * ```
 */
/**
 * Mints a short-lived client-session token for the signed-in user (plan 191
 * Q-6). Called by the SDK on first need, after `identify()`, and again when a
 * token is rejected as expired. Return the raw `rt_client_…` token your
 * backend minted from `POST /api/sdk/client-sessions`.
 */
export type RevTurbineClientSessionProvider = () => string | Promise<string>;

export type Exact<Shape, T> = {
  // Homomorphic (`K in keyof T`) on purpose: a mapped type in this form is
  // inference-preserving, so `T` is still inferred from the argument at the
  // call site. Map any key the shape does not declare to `never`, which is
  // what turns an excess key into a compile error instead of a silent drop.
  [K in keyof T]: K extends keyof Shape ? T[K] : never;
};

/**
 * A placement output returned by the decision engine.
 * Re-exported from `@revt-eng/core`.
 */
export type { PlacementOutput } from '@revt-eng/core';
import type { PlacementOutput } from '@revt-eng/core';
import { isModalOrToast } from './placements/surface-slot-constants';

/**
 * Canonical entitlement check status.
 * Re-exported from `@revt-eng/schema`.
 */
export type EntitlementStatus = SchemaEntitlementStatus;

/**
 * Result from an entitlement check.
 * Re-exported from `@revt-eng/core`.
 */
export type { EntitlementResult } from '@revt-eng/core';
import type { EntitlementResult } from '@revt-eng/core';

export type { RevTurbineEntitlementContext } from '@revt-eng/core';
import type { RevTurbineEntitlementContext } from '@revt-eng/core';

export interface RevTurbinePlacementRequestConfig {
  /** Slot identifier used for slot-based decisions. */
  slotId?: string;
  /** Named safe moment just sent by the host. */
  moment?: string;
  /** Component type declared by the slot integration point. */
  componentType?: RevTurbineComponentType;
  /** @deprecated Use `componentType`. */
  surfaceType?: RevTurbineSurfaceType;
  /** Entitlement handle used for entitlement-based decisions. */
  entitlementHandle?: string;
  /** Optional plan context when rendering plan-specific placements. */
  planHandle?: string;
  /** Optional placement handle for chaining from a prior CTA path. */
  placementHandle?: string;
  /**
   * When true, restrict candidate resolution to Fixed-category placements
   * only for this call. Use when a slot is reserved for PM-wired content
   * (e.g., a header upgrade button that should never show an RT-initiated
   * nudge). RT-initiated placements (Usage/Trial/Conversion/Retention) are
   * filtered out even if they would otherwise match the slot.
   *
   * Defaults to `false`. See placement-prioritization-logic spec §1 and
   * placement-studio-ui.md Appendix C.2 "Restricting a slot to Fixed".
   */
  fixedOnly?: boolean;
}

/** Tenant-scoped placement type metadata persisted by SDK integrations. */
export interface RevTurbinePlacementTypeEntity {
  id: string;
  label: string;
  description: string;
  surfaceType: RevTurbineSurfaceType;
  priority?: number;
}

/**
 * Current trial status for the identified user.
 *
 * Re-exported from the schema's {@link UserTrialStatus} — uses the
 * canonical snake_case field names (`in_trial`, `trial_type`, etc.)
 * to match the wire format and avoid brittle remapping.
 */
export type RevTurbineTrialContext = UserTrialStatus;

/**
 * Arbitrary key/value metadata persisted with an impression record.
 *
 * Free-form by design — consumers attach whatever context is useful
 * for downstream analytics (CTA type, variant id, surface slot id,
 * experiment arm, etc.). The shape is intentionally untyped because
 * it's a passthrough into the scaffold's ImpressionRecord.metadata
 * field, which is the same type (`Record<string, unknown>`) on the
 * persistence side. Defining the alias here gives the SDK type-
 * safety scan one place to suppress instead of three identical
 * parameter sites.
 */
export type RevTurbineImpressionMetadata = Record<string, unknown>; // sdk-ok: type-definition

/** Map of entitlement handle → current usage count. */
export type UsageBalances = Record<string, number>;

/**
 * Outcome of {@link RevTurbineCustomerSdk.gate} — the advertised `gate(action, fn)`
 * verb. When the action was permitted, `ran` is `true` and `result` holds the
 * callback's return value; otherwise `ran` is `false`, the callback did not run,
 * and the caller should surface the `entitlement` (e.g. render an `<RTSlot>` paywall).
 */
export type RevTurbineGateResult<T> =
  | { ran: true; result: T; entitlement: EntitlementResult }
  | { ran: false; entitlement: EntitlementResult };

/**
 * Input to {@link RevTurbineCustomerSdk.update} — the advertised `update(patch)` verb.
 *
 * Accepts **every session-scoped user-context field** — everything on
 * {@link RevTurbineUserContext} except the identity handle `id` (and the
 * persistence envelope `tenant_id` / `user_id` / timestamps, which the input
 * type never carried). Those are bound at {@link RevTurbineCustomerSdk.identify}
 * time and are not patchable here; use `identify()` to (re)establish identity.
 *
 * Every field is optional and merged with upsert semantics — an omitted field
 * leaves the currently-held value untouched, so a partial patch (e.g. just
 * `{ plan }`) never clobbers other context. Patchable fields include `plan`,
 * `email`, `account_id`, `entitlements`, `custom`, `personalization`, `trial`,
 * the billing-recovery signals (`payment_failed` / `payment_at_risk`), `tiers`,
 * app-known experiment assignments (`experiments`, plan 183), and `usage`.
 * Server-assigned fields (`seat_type_handle`, `activity_score`,
 * `activity_score_computed_at`, `builtin_dimensions`) are not patchable
 * (D-36, D-46; BL-0352, BL-0381): built-in dimension values reach the browser
 * only from the authenticated client-context delivery.
 *
 * `usage` keeps its friendly `Record<string, number>` shape (absolute balances),
 * distinct from the richer per-entry `usage` on {@link RevTurbineUserContext}.
 */
export type RevTurbineUpdateInput = Omit<RevTurbineUserContext, 'id' | 'usage'> & {
  /** Usage balances to merge into the current snapshot (absolute values). */
  usage?: UsageBalances;
};

/**
 * Runtime mirror of {@link RevTurbineUpdateInput}'s keys — the fields
 * `update()` patches. `satisfies` guards each entry against typos/renames;
 * `update-keys-exhaustiveness.test-d.ts` (compiled by
 * `pnpm check:types:exact`) derives the reverse direction, so a
 * schema-added context field fails the build until it is acknowledged here
 * or omitted from the browser input types (BL-0352). JS callers' keys
 * outside this set are dropped with a warning rather than merged into the
 * context.
 */
export const RECOGNIZED_UPDATE_KEYS = [
  'usage',
  'addons',
  'account_id',
  'email',
  'email_type',
  'plan_handle',
  'plan',
  'trial',
  'payment_failed',
  'payment_at_risk',
  'tiers',
  'entitlements',
  'instances',
  'custom',
  'personalization',
  'experiments',
  'derived_config_version',
  'context_hash',
  'derived_computed_at',
] as const satisfies readonly (keyof RevTurbineUpdateInput)[];
const RECOGNIZED_UPDATE_KEY_SET: ReadonlySet<string> = new Set(RECOGNIZED_UPDATE_KEYS);

/**
 * The top-level {@link RevTurbineUpdateInput} keys
 * {@link RevTurbineCustomerSdk.update} patches (the entries of
 * {@link RECOGNIZED_UPDATE_KEYS}). Exported for type-level exhaustiveness
 * checks; it has no runtime value.
 */
export type RecognizedUpdateKey = (typeof RECOGNIZED_UPDATE_KEYS)[number];

/** Usage snapshot entry for a usage unit. */
export interface RevTurbineUsageSnapshotEntry {
  /** Current consumed amount for the usage unit. */
  current: number;
  /** Configured limit for the usage unit when available. */
  limit?: number;
}

/** Map of usage unit -> usage snapshot. */
export type RevTurbineUsageSnapshot = Record<string, RevTurbineUsageSnapshotEntry>;

/** Snapshot of policy-related SDK runtime settings and loaded config metadata. */
export interface RevTurbinePolicySnapshot {
  contextPolicy: Required<RevTurbineContextPolicy>;
  placementBehavior: RevTurbinePlacementBehaviorFlags;
  runtimeMode: RevTurbineRuntimeMode;
  /** `format_version` of the loaded Playbook, when the artifact declares one. */
  playbookVersion?: string;
}

export type RevTurbinePersonalizationTokens = Record<string, string | number>;

/**
 * Snapshot of the active targeting context used by placement eligibility.
 */
export interface RevTurbineTargeting extends UserTargetingContext {
  /** Segment definitions configured in the active RevTurbineConfig. */
  configuredSegments: RevTurbineConfigSegmentsItem[];
  /** Predicate fields discovered from configured segments (targeting dimensions). */
  configuredTraitFields: string[];
}

/**
 * Payload shape accepted by {@link RevTurbineCustomerSdk.hydrate}.
 *
 * This is a re-export of the generated `ServerEvaluationPayload` from the
 * schema, which is the contract between the server-side SDK's `evaluate()`
 * output and the client-side SDK's hydration input.
 */
export type ServerEvaluationHydrationPayload = GeneratedServerEvaluationPayload;

/**
 * SDK-local user context state.
 *
 * Extends the canonical browser input with a local `id` for user identification.
 * To read the SDK snapshot with tenant ID, user ID and timestamps, use
 * {@link RevTurbineCustomerSdk.getUserContext getUserContext()}.
 *
 * `custom` is widened to `Record<string, unknown>` at the SDK boundary
 * for customer convenience; values are narrowed to `TraitValue` when
 * persisted via the API.
 *
 * `seat_type_handle` is omitted on purpose (plan 279, D-36). A user's seat
 * type is assigned only server-side: by the tenant's backend through a
 * server-key user-context upsert, or by RevTurbine's enrichment in hosted
 * mode. The browser never writes it, so neither `identify()`, `update()`,
 * `setUserContext()` nor the `user` init option accepts it. The browser
 * receives the resolved `seat_type` / `buyer_role` as built-in dimensions
 * delivered by `GET /api/sdk/client-context` instead. The server-computed
 * `activity_score` / `activity_score_computed_at` are omitted on the same
 * principle (BL-0352); the browser receives the derived `activity_level`
 * dimension.
 *
 * `builtin_dimensions` is omitted too (D-46, BL-0381): the browser never
 * asserts a built-in dimension value. The SDK holds the values
 * `fetchClientContext` delivers and stamps the reserved `rt_<dimension>`
 * segment traits from them; read them back through
 * {@link RevTurbineCustomerSdk.getUserContext getUserContext()}. A plain-JS
 * caller that passes any of these keys has them dropped and reported at
 * runtime.
 */
export interface RevTurbineUserContext
  extends Omit<
    SdkBrowserUserContextInput,
    | 'custom'
    | 'entitlements'
    | 'usage'
    | 'personalization'
    | 'derived_computed_at'
    | 'context_hash'
    | 'email_type'
  > {
  /**
   * Your own Email Type for the user: `business` or `personal`. It wins over
   * the SDK's classification of `email`; leave it unset and the SDK classifies
   * the address (a known consumer mailbox provider is `personal`, anything
   * else, a missing address included, is `business`).
   */
  email_type?: EmailType;
  /**
   * Authenticated user identifier — your stable internal user id.
   *
   * Required at init (`user: { id }` on {@link RevTurbineInitOptions.user}):
   * the SDK has no anonymous mode, and a missing or blank id leaves it
   * disabled. This patch shape keeps `id` optional only because
   * `setUserContext()` merges partial updates; identity is (re)established
   * with `identify()`.
   */
  id?: string;
  /**
   * Server-computed derived-entitlement cache stamp (plan 74). Optional at the
   * SDK input boundary — local mode does not compute it; the control plane
   * populates and round-trips it, defaulting to `null` when absent.
   */
  derived_computed_at?: UserContextInput['derived_computed_at'];
  /**
   * Server-computed user-context hash (plan 74). Optional at the SDK input
   * boundary for the same reason as `derived_computed_at`.
   */
  context_hash?: UserContextInput['context_hash'];
  /** Customer-defined fields for segmentation and personalization. */
  custom?: SdkTraits;
  /**
   * App-supplied entitlement data, keyed by handle — a boolean or a grant
   * (`status`, `allowed`, `limit`, `used`, `remaining`, `reason`, all
   * optional; no `entitlement_id` or `entitlement_handle` needed). This is
   * Entitlement Mirroring (D-61): it merges with the Playbook evaluation, and
   * by default the app's data wins. Browser-supplied data shapes the UI only;
   * the server re-check on the same inputs stays authoritative for paid
   * actions.
   */
  entitlements?: Record<string, MirroredEntitlement>;
  /** Usage entries derived from credits / usage_limit entitlements, keyed by handle. */
  usage?: UserContextInput['usage'];
  /**
   * Transient personalization token map.
   *
   * Holds SDK-derived tokens (plan_name, usage_current, etc.) merged with
   * app-provided tokens.  Not persisted — rebuilt on each SDK session.
   * Widened to accept `unknown` at the SDK boundary; narrowed to
   * `string | number` when serialized.
   */
  personalization?: SdkTraits;
}

/**
 * The context the browser SDK holds: the app-writable
 * {@link RevTurbineUserContext} plus the built-in dimensions only
 * `fetchClientContext` may write (plan 279 PD-3, D-46; BL-0381).
 *
 * `builtin_dimensions` has one leaf per resolved dimension keyed by its
 * dimension key (e.g. `subscription_state`, `region`; vocabulary in
 * `targeting-studio-ui.md` §4.1). Each delivery overlays the held value per
 * leaf; a dimension never delivered is absent (unknown is trait absence —
 * plan 255), so its built-in segments fail closed (PD-4). Every app-facing
 * entry point drops this key, so nothing but that authenticated response
 * reaches it.
 */
type HeldUserContext = RevTurbineUserContext & {
  builtin_dimensions?: UserContextInput['builtin_dimensions'];
};

/**
 * The user an SDK is initialised for: a {@link RevTurbineUserContext} whose
 * `id` is required. Omitting `user`, or `user.id`, at any public init entry
 * point (`initRevTurbine`, `<RevTurbineProvider options>`,
 * `window.RevTurbine.init`) is a compile error. A blank `id` cannot be ruled
 * out by the type and is refused at runtime instead.
 *
 * @public
 */
export type RevTurbineInitUser = RevTurbineUserContext & {
  /** Your stable internal user id. Must be a non-empty string. */
  id: string;
};

/**
 * The browser snapshot returned by {@link RevTurbineCustomerSdk.getUserContext}
 * omits the server-owned storage scope. Its `entitlements` carries what the app
 * mirrored in (a boolean or a grant with optional `status`, `allowed`,
 * `limit`, `used`, `remaining`, `reason`) rather than a full schema row.
 *
 * @public
 */
export type RevTurbineHeldUserContext = Omit<SdkUserContextSnapshot, 'entitlements'> & {
  /** App-mirrored entitlement data, keyed by handle. */
  entitlements: Record<string, MirroredEntitlement>;
};

/**
 * A user the app is still resolving (`0.16.0`): a promise of the same
 * identity-plus-context an `identify(id, context)` call takes. Resolving it
 * is equivalent to calling `identify()` with that user; a missing or blank
 * `id`, or a rejection, is the loud `user_id_required` error. See
 * {@link RevTurbineInitOptions.user}.
 *
 * @public
 */
export type RevTurbineInitUserPromise = PromiseLike<{ id: string } & IdentifyContextInput>;

/**
 * The one diagnostic an SDK without an identified user reports (`0.13.0`).
 *
 * The SDK never throws into the host app for a missing user: it sits in its
 * disabled state (no network, no evaluation, no user-scoped storage) and
 * records this. Read it with `getUserRequiredDiagnostic()`; the SDK also
 * logs it once per entry point.
 *
 * @public
 */
export interface RevTurbineUserRequiredDiagnostic {
  /** Stable machine code. */
  code: 'user_id_required';
  /** Which entry point received the missing or blank id. */
  entryPoint: 'init' | 'identify' | 'setUserContext';
  /** What happened and the fix. */
  message: string;
}

/**
 * The `reason` a disabled SDK stamps on denied entitlement checks when it has
 * no identified user (the sibling of `sdk_disabled_provider_failure`).
 */
const USER_REQUIRED_REASON = 'user_id_required';

/**
 * The client-safe shape returned by `GET /api/sdk/client-context` (plan 157).
 * Only `client_safe` fields cross the boundary — `server_only` / `decision_only`
 * leaves are stripped server-side, so this response never carries raw provider
 * ids or failed-payment detail.
 */
interface ClientSafeContextResponse {
  subject?: string;
  context_version?: string;
  trial?: Partial<NonNullable<ClientContext['trial']>>;
  billing?: { health?: string };
  /**
   * Server-derived plan identity (plan 174 TASK-9 / F-74 / plan 179 TASK-1):
   * the Stripe-webhook-maintained truth, NOT anything the app supplied. When
   * present it patches the canonical `userContext.plan`, so a purchase
   * updates client decisions without app code.
   */
  plan?: ClientContext['plan'] | null;
  addons?: ClientContext['addons'];
  capabilities?: { can_upgrade?: boolean; can_manage_billing?: boolean };
  /**
   * Server-evaluated built-in segment dimensions (plan 279 PD-3). Present
   * only for the dimensions the control plane classified for this subject —
   * a dimension it has not evaluated is simply absent from this object
   * (unknown is trait absence, plan 255), not `null` or a sentinel string.
   */
  builtin_dimensions?: ClientContext['builtin_dimensions'];
}

/** Page-level context automatically inferred or manually set. */
export interface RevTurbinePageContext {
  /** Fully qualified page URL. */
  url?: string;
  /** Document title. */
  title?: string;
  /** HTTP referrer. */
  referrer?: string;
  /** Semantic tags for page classification (e.g. `['pricing', 'upgrade']`). */
  tags?: string[];
}

/**
 * Controls automatic context inference behavior.
 * All flags default to `true` when omitted.
 */
export interface RevTurbineContextPolicy {
  /**
   * Infer user TRAITS from browser APIs for an identified user. Never creates
   * an identity: the user id always comes from `user.id` / `identify()`, and
   * an SDK without one is disabled whatever this flag says.
   */
  inferUser?: boolean;
  /** Infer page context (URL, title, referrer) from `window.location`. */
  inferPage?: boolean;
  /** Automatically track SPA route changes via History API patching. */
  routerAutoTrack?: boolean;
}

/**
 * Feature flags for placement pipeline behavior that may alter decision semantics.
 *
 * Each flag defaults to what the loaded Playbook authors (plan 174 TASK-2 /
 * F-72): authored payload caps (`caps.max_per_period` / `caps.cooldown_days`
 * or a `remind_later_minutes` window) turn on client caps enforcement; a
 * `gated`-category placement turns on auto gated placement; a
 * `trials`-category placement turns on trial auto-triggers. A Playbook that
 * authors none of these leaves every flag `false` — existing integrations
 * whose config authors nothing are unchanged. An explicit
 * {@link RevTurbineInitOptions.placementBehavior} value (true or false)
 * always overrides the derived default.
 */
export interface RevTurbinePlacementBehaviorFlags {
  /** Enable client-side payload cap enforcement (max-per-period + cooldown precedence). */
  enableClientCapsEnforcement: boolean;
  /** Enable automatic gated placement rendering helpers on entitlement denial. */
  enableAutoGatedPlacement: boolean;
  /** Enable automatic trial lifecycle trigger derivation in local-only mode. */
  enableTrialAutoTriggers: boolean;
  /**
   * Count a decision your app draws itself only when the app reports that it
   * rendered. Defaults to `false`, and is never derived from the Playbook.
   *
   * By default a decision from `getPlacementDecision()` (or a headless
   * `PlacementController`) counts toward frequency limits when it is decided:
   * once for each new winner in a slot, never again while the slot keeps that
   * winner. With this flag `true`, such a decision counts nothing until the app
   * reports the render with `recordImpression(decision.output.rule_id,
   * decision.output.output_id)`, an `impression` sent through
   * `trackTreatmentInteraction()`, or `PlacementController.markRendered()`. A
   * decision that is never reported then uses no allowance, so report every
   * render. Surfaces the SDK draws (`Gate`, `InlineSlot`, `OverlaySlot`,
   * `Slot`) always count when they render, whatever this flag says.
   */
  enableRenderReporting?: boolean;
}

/** Resolver function for a UI path action type. */
export type RevTurbineUiPathResolver = (uiPath: JsonObject, context?: CtaResolverContext) => void | Promise<void>;

/** Return the actual selected purchase, or undefined while the shopper is choosing. */
export type RevTurbineCheckoutSelectionResolver = (
  uiPath: PlacementUiPath,
  context: CtaResolverContext,
) => RevTurbineCheckoutSelection | undefined;

/** Map of `action_type` -> resolver implementation supplied by the customer app. */
export type RevTurbineUiPathResolverMap = Record<string, NonNullable<RevTurbineUiPathResolver>>;

/** Extracts `action_type` string literals from a UI path array type. */
export type RevTurbineUiPathActionTypes<TUiPaths extends readonly unknown[]> = Extract<
  {
    [Index in keyof TUiPaths]: TUiPaths[Index] extends { action_type: infer ActionType }
      ? ActionType
      : never;
  }[number],
  string
>;

/** Resolver map that requires handlers for every `action_type` present in `TUiPaths`. */
export type RevTurbineRequiredUiPathResolvers<TUiPaths extends readonly unknown[]> = {
  [ActionType in RevTurbineUiPathActionTypes<TUiPaths>]: RevTurbineUiPathResolver;
};

/**
 * Compile-time helper for authoring complete UI-path resolver maps.
 *
 * When `uiPaths` is provided as a `const` array, TypeScript enforces that
 * `resolvers` contains every `action_type` key.
 */
export function defineUiPathResolvers<const TUiPaths extends readonly unknown[]>(
  uiPaths: TUiPaths,
  resolvers: RevTurbineRequiredUiPathResolvers<TUiPaths> & RevTurbineUiPathResolverMap,
): RevTurbineUiPathResolverMap {
  void uiPaths;
  return sanitizeUiPathResolverMap(resolvers, 'defineUiPathResolvers(resolvers)');
}

function sanitizeUiPathResolverMap(
  resolvers: RevTurbineUiPathResolverMap | undefined,
  sourceLabel: string,
): RevTurbineUiPathResolverMap {
  if (!resolvers) return {};

  const normalized: RevTurbineUiPathResolverMap = {};

  for (const [actionType, resolver] of Object.entries(resolvers)) {
    const normalizedActionType = String(actionType || '').trim();
    if (!normalizedActionType) {
      throw new Error(`[RevTurbine] ${sourceLabel} contains an empty action_type key.`);
    }
    if (typeof resolver !== 'function') {
      throw new Error(`[RevTurbine] ${sourceLabel} contains a non-function resolver for action_type '${normalizedActionType}'.`);
    }
    normalized[normalizedActionType] = resolver;
  }

  return normalized;
}

function sanitizeServerActionMap(actions: ServerActionMap | undefined): ServerActionMap {
  if (!actions) return {};
  const normalized: ServerActionMap = {};
  for (const [actionType, handler] of Object.entries(actions)) {
    const normalizedActionType = String(actionType || '').trim();
    if (!normalizedActionType) {
      throw new Error('[RevTurbine] RevTurbineInitOptions.serverActions contains an empty action type key.');
    }
    if (typeof handler !== 'function') {
      throw new Error(`[RevTurbine] RevTurbineInitOptions.serverActions contains a non-function handler for action type '${normalizedActionType}'.`);
    }
    normalized[normalizedActionType] = handler;
  }
  return normalized;
}

export interface RevTurbineUiPathResolverValidationIssue {
  uiPathId?: string;
  name?: string;
  actionType: string;
  reason: 'missing_resolver' | 'missing_action_type';
  /**
   * Where the action type was authored: a `content_ui_paths` entry (the
   * default) or a placement CTA (`cta_path`, with the owning `placementId`).
   */
  source?: 'content_ui_path' | 'cta_path';
  /** The placement whose CTA lacks a resolver, for `source: 'cta_path'`. */
  placementId?: string;
}

export interface RevTurbineUiPathResolverValidationReport {
  valid: boolean;
  totalUiPaths: number;
  resolvedUiPaths: number;
  /** Placement CTAs that need a resolver (`dismiss` and `snooze` are handled by the SDK). */
  totalCtaPaths: number;
  /** Of {@link totalCtaPaths}, those with a resolver registered. */
  resolvedCtaPaths: number;
  issues: RevTurbineUiPathResolverValidationIssue[];
}

export interface RevTurbineUiPathResolverValidationOptions {
  /** Optional explicit UI path definitions to validate. Defaults to the local Playbook's content_ui_paths. */
  uiPaths?: ContentUiPath[];
  /** Additional action resolver map to validate against for this invocation. */
  resolvers?: RevTurbineUiPathResolverMap;
  /** Include CTA handler provider resolvers from domain providers. Default true. */
  includeProviderHandlers?: boolean;
  /** Throw when missing resolver coverage is detected. Default false. */
  throwOnMissing?: boolean;
}

/**
 * Provider abstraction for Playbook access inside the SDK.
 *
 * Local mode typically uses a static provider backed by `localRuntime.playbook`.
 * Other modes can provide custom or REST-backed resolvers via `refresh()`.
 *
 * Implement **`getPlaybook()`**; it is required.
 */
export interface RevTurbineConfigProvider {
  /** Return the latest available Playbook snapshot. */
  getPlaybook(): ConfigArtifact | undefined;
  /** Optionally refresh the snapshot (for example, from a REST API). */
  refresh?(): Promise<ConfigArtifact | undefined>;
}

/**
 * The shape the SDK accepts for `configProvider`; identical to
 * {@link RevTurbineConfigProvider}.
 */
export type RevTurbineConfigProviderInput = RevTurbineConfigProvider;

/**
 * Read a Playbook out of a customer-supplied provider via `getPlaybook()`.
 *
 * This is the ONE place that reads the accessor, so no call site can disagree
 * about how a provider is consulted.
 *
 * @internal
 */
export function resolveProviderPlaybook(
  provider: RevTurbineConfigProvider,
): ConfigArtifact | undefined {
  if (typeof provider.getPlaybook === 'function') return provider.getPlaybook();
  throw new Error('RevTurbine: `configProvider` must implement `getPlaybook()`.');
}

/**
 * The Playbook-named counterpart of {@link RevTurbineConfigProvider}.
 *
 * Identical to {@link RevTurbineConfigProvider}, which remains the primary
 * name.
 */
export type PlaybookProvider = RevTurbineConfigProvider;

/**
 * Options for initializing the RevTurbine SDK.
 *
 * @example
 * ```ts
 * import { initRevTurbine } from '@revturbine/sdk';
 *
 * const session = await initRevTurbine({
 *   publicKey: 'rtk_…', // your ingest key; add your app's origin to its allowed origins
 *   mode: 'react',
 *   user: { id: 'user_123' }, // required: the signed-in user's stable id
 * });
 * ```
 */

/**
 * Behavior-telemetry consent state (plan 144 TASK-8 / REQ-11).
 *
 * - `granted` — emit normally (the default when the `telemetry` option is omitted).
 * - `denied` — prevent event **creation**; nothing reaches ingest, consumers, or
 *   integrations.
 * - `pending` — like `denied` in MVP: events are dropped and never persisted.
 */
export type TelemetryConsent = 'granted' | 'denied' | 'pending';

/** Behavior-telemetry configuration (plan 144). */
export interface RevTurbineTelemetryOptions {
  /**
   * Consent gate for behavior telemetry. Defaults to `granted`. `denied` and
   * `pending` both stop event creation, so no clickstream event reaches ingest,
   * a registered {@link RevTurbineEventConsumer}, or an integration. Change it at
   * runtime with {@link RevTurbineCustomerSdk.setTelemetryConsent} — no provider
   * remount is needed (REQ-12). Independent of
   * {@link RevTurbineInitOptions.anonymousTelemetry}, which governs the keyless
   * SDK-init beacon (REQ-13).
   *
   * Placement interactions are reported only as `placement_interaction`
   * clickstream events, so this gate covers them: with `denied` or `pending`
   * the SDK sends no interaction data at all. Consent never affects Playbook
   * delivery, entitlement or placement decisions, dismissal cooldowns,
   * suppression or presentation caps — those keep working from local state.
   */
  consent?: TelemetryConsent;
}

export interface RevTurbineInitOptions {
  /**
   * Your RevTurbine tenant identifier — **optional whenever a
   * {@link publicKey} is supplied** (BL-0335, `0.11.14`).
   *
   * The public key is bound to exactly one tenant, so the control plane
   * resolves the tenant from the key alone and the SDK reads it back from the
   * launched Playbook it fetches (the signed manifest's and the Playbook's
   * `tenant_id`). Passing a tenant id as well is still accepted, but the key
   * is the sole arbiter of the tenant (D-49): when the key-authenticated
   * delivery names a different tenant, the SDK warns once per init
   * (`tenantId <x> does not match the key's tenant <y>; using <y>`) and adopts
   * the key's tenant. The control plane likewise ignores a mismatching tenant
   * id (with a server-side warning); it never refuses the request.
   *
   * Still required when there is no public key to identify the tenant — a
   * `local_only` init without `localRuntime.playbook` (with one, the SDK
   * defaults it to `'local'`), or a server-key (`apiKey`) headless init. The
   * SDK throws a descriptive error at init when neither is present.
   */
  tenantId?: string;
  /**
   // @revturbine-graph configuration:revturbine-sdk-internal:web-sdk/customer-side.ts#RevTurbineInitOptions
   * Your **public key** — the browser credential.
   *
   * Mint one in your RevTurbine tenant under **Settings → API Token
   * Management → Ingest Keys**, and add every origin that loads the SDK to its
   * allowed origins (the list fails closed). It is a tenant-scoped `rtk_…`
   * token of type `public`:
   * it authorizes event ingestion (`POST /api/track`) and the read-only
   * SDK fetches (launched Playbook, user context, branding) and carries
   * no role authority, so it is safe to ship in client bundles. The
   * name says what it is — a scanner or an agent that meets `publicKey`
   * in a bundle knows it is meant to be there.
   *
   * Never pass a **server key** here. The server key (type `server`) is
   * the backend credential for `RevTurbineServer` (exported from
   * `@revturbine/sdk/headless`), where it is the `apiKey` option; the
   * control plane refuses it on browser-like requests.
   *
   * Required for hosted runtime modes. Optional for `local_only`, where
   * the SDK fills a placeholder.
   */
  publicKey?: string;
  /**
   * Your **server key** — the secret backend credential.
   *
   * `apiKey` always means the secret server key (`rtk_…`, type `server`,
   * minted under **Settings → API Token Management → Server Token**), exactly
   * as it does on `RevTurbineServer`, which `@revturbine/sdk/headless`
   * exports: `new RevTurbineServer({ tenantId, apiKey, endpoint })` mints
   * client sessions from your server. Keep it in server-side code only.
   *
   * On a backend (no `window` / `document`), `initRevTurbine` authenticates
   * its Playbook delivery and event ingest with `apiKey` when it is supplied
   * (since 0.12.2): a hosted `RuntimeMode.Server` instance in a Node server
   * loads and refreshes the launched Playbook and reports events, with no
   * `publicKey`. Create one instance per process, outside the request
   * handler. The theme API always takes {@link publicKey}.
   *
   * In the browser, pass {@link publicKey} instead. As of `0.11.0` `apiKey`
   * is **no longer accepted as an alias of the public key** (BL-0113): a
   * browser init that supplies only `apiKey` resolves no browser credential
   * and fails at init rather than silently sending a server key — or a
   * placeholder — as the bearer. The `0.10.0` alias window is closed.
   */
  apiKey?: string;
  /**
   * Optional Ed25519 trust store for signed Playbook manifests.
   *
   * When supplied, hosted delivery activates a manifest only after its
   * detached signature verifies against one of these keys. When omitted,
   * transport and content-hash integrity still apply. Manifest activation
   * windows are enforced in both modes, so an expired manifest is never used.
   */
  trustedManifestKeys?: readonly TrustedKey[];
  /**
   * Select the connected Playbook environment and stamp its events. Explicit
   * production is sent to the server; omitted or blank input adopts the key's
   * environment (production for a tenant-wide key). Unknown or conflicting
   * environments produce {@link RevTurbineEnvironmentError}. Local artifacts
   * retain their existing artifact-first precedence and warning behavior.
   */
  environmentId?: string;
  /** Request the active draft in an explicit non-production connected environment. */
  playbook?: 'draft' | 'launched';
  /**
   * Locale used to format Playbook-backed price tokens. When omitted, the
   * host runtime locale is used by `Intl.NumberFormat`.
   */
  locale?: string;
  /**
   * Test-traffic marker (plan 164).
   *
   * Set to `true` when this SDK instance generates **test traffic** — a
   * staging deploy, an integration test, a QA walkthrough. Every emitted
   * event (every clickstream row sent to `POST /api/track`, treatment
   * interactions included) is then stamped `test: true`, and
   * RevTurbine analytics **exclude those events by default** from every
   * metric, rollup, and denominator; an `include_test` toggle reveals them.
   *
   * This is a deliberate, code-passed decision: pass it explicitly from your
   * own configuration. The SDK never infers it from the environment (no
   * `NODE_ENV` sniffing) — whether traffic is test traffic is your call, not
   * a deployment artifact. Off by default (`false`); omitted or `false`
   * emits events unchanged.
   */
  test?: boolean;
  /**
   * Analytics/clickstream telemetry opt-out.
   *
   * Analytics is **on by default** (`true`). Set to `false` to opt out:
   * the SDK then emits **no** clickstream events to `POST /api/track`
   * across every path (`capture` / `track` / batched flush / page-unload).
   * Locally-registered {@link RevTurbineEventConsumer} adapters and
   * `local_only` runtime state are unaffected — this flag governs only the
   * RevTurbine ingest network call.
   *
   * Placement interactions (impression, dismiss, CTA click, conversion, snooze,
   * suppress) are reported only as `placement_interaction` clickstream events,
   * so this opt-out covers them too. It never affects Playbook delivery,
   * entitlement or placement decisions, dismissal cooldowns, suppression or
   * presentation caps: those keep working from local state.
   *
   * Note: this opt-out covers the authed clickstream. The separate keyless
   * anonymous SDK-init beacon has its own opt-out ({@link anonymousTelemetry}).
   */
  analytics?: boolean;
  /**
   * Anonymous SDK init and error telemetry to RevTurbine (plan 95; widened in
   * `0.16.0`).
   *
   * The SDK sends anonymous events to `POST /api/sdk/meta`: one `sdk_init`
   * beacon per session (config-shape **counts only**: number of plans,
   * entitlements, placements, etc.), `sdk_error` and `resolution_failure`
   * diagnostics. They carry the SDK version, runtime/bundle versions, a
   * one-way hashed config id, closed reason codes and author-defined handles;
   * **never** a user, account, URL or any value a customer typed, and the
   * request carries no cookies (`credentials: 'omit'`). In a connected mode
   * with a {@link publicKey} configured the request carries it as
   * `Authorization: Bearer <public key>`, only so the events are attributed to
   * your tenant (they appear in its SDK health view); a server key is never
   * sent, and with no public key there is no header.
   *
   * On by default (`true`), in every runtime mode for `sdk_init` and the
   * diagnostics, and **regardless of `analytics` and `telemetry.consent`**:
   * these are not behavior events. Set to `false` to stop sending them to
   * RevTurbine; combine with {@link sdkTelemetryProviders} to send them only to
   * your own endpoint instead. When active, the SDK logs a one-time info
   * console notice naming this flag. To silence it for a non-install render
   * (a docs example, a component preview), use {@link previewMode}.
   *
   * A missing user (`user_id_required`) is reported as one `sdk_error` with the
   * fixed message `user_id_required at <init|identify|setUserContext|
   * user_promise_rejected|user_promise_resolved_blank>` (connected modes only;
   * never an id, trait or rejection text). It is the one event an
   * unidentified SDK sends; `sdk_init` still waits for an identified user.
   */
  anonymousTelemetry?: boolean;
  /**
   * Your own sinks for the same anonymous init and error events RevTurbine
   * receives (`0.16.0`): `sdk_init`, `sdk_error`, `sdk_validation_warning` and
   * `resolution_failure`, as the `/api/sdk/meta` event shape, after the same
   * de-duplication, session cap and browser / `previewMode` gates.
   *
   * With providers and `anonymousTelemetry` left on, events go to both. With
   * providers and `anonymousTelemetry: false`, they go only to the providers.
   * Providers also receive events in `local_only` mode, and independent of
   * `analytics` and `telemetry.consent`. A provider that throws or rejects
   * never affects the SDK or another destination (no retry; at most one
   * `console.warn` per provider per session). This is separate from the
   * clickstream {@link RevTurbineEventConsumer} mechanism.
   *
   * @example
   * ```ts
   * sdkTelemetryProviders: [createHttpSdkTelemetryProvider({ url: '/internal/sdk-meta' })]
   * ```
   */
  sdkTelemetryProviders?: SdkTelemetryProvider[];
  /**
   * Preview / example render marker.
   *
   * Set to `true` when this SDK instance is **not** a real installation but a
   * throwaway render — a documentation example, a live playground, a component
   * preview, a screenshot harness. The only current effect is that the keyless
   * anonymous `sdk_init` beacon (see {@link anonymousTelemetry}) is suppressed,
   * so these renders never inflate SDK-adoption metrics. Unlike
   * `anonymousTelemetry: false`, this reads as "this isn't an install" rather
   * than a customer opting out of telemetry, and it is reserved for future
   * preview-only behavior.
   *
   * Off by default (`false`).
   */
  previewMode?: boolean;
  /**
   * Behavior-telemetry configuration (plan 144). Currently carries
   * {@link RevTurbineTelemetryOptions.consent}, the granted/denied/pending gate
   * over event creation. Omit it entirely to keep the default `granted`
   * behavior — no change from prior versions.
   */
  telemetry?: RevTurbineTelemetryOptions;
  /**
   * Client-side clickstream batching policy (plan 95). Events are buffered and
   // @revturbine-graph configuration:revturbine-sdk-internal:web-sdk/customer-side.ts#RevTurbineInitOptions
   * flushed to `POST /api/track` on whichever comes first: the batch reaching
   * {@link RevTurbineEventBatchingOptions.maxBatchSize}, the
   * {@link RevTurbineEventBatchingOptions.flushIntervalMs} timer elapsing, or a
   * page-unload signal (`pagehide` / `visibilitychange: hidden`). Tune for
   * low-volume sessions that would otherwise strand events.
   */
  eventBatching?: RevTurbineEventBatchingOptions;
  /**
   * Base URL of the RevTurbine control plane. Defaults to
   * {@link DEFAULT_HOSTED_ENDPOINT}; set it only for a proxy or a self-hosted
   * edge. Local mode ignores it.
   */
  endpoint?: string;
  /**
   * SDK integration mode. Labels telemetry only. Defaults to
   * {@link DEFAULT_SDK_MODE} (`'snippet'`); `<RevTurbineProvider>` passes `'react'`.
   */
  mode?: RevTurbineSdkMode;
  /**
   * SDK deployment/runtime mode:
   * - `revturbine_server` (default): standard RevTurbine-hosted endpoints.
   * - `custom_endpoints`: customer-provided endpoint replacements.
   * - `local_only`: no server calls, runtime data initialized locally.
   *
   * With {@link localRuntime} `.playbook` and no `runtimeMode`, the SDK
   * defaults to `local_only`. With hosted delivery the bundle answers
   * entitlement and placement decisions during startup and transient outages.
   * Supply the intended copy, including for draft requests. Hosted delivery
   * establishes the tenant, environment and Stripe price bindings, and replaces
   * the bundle. An explicit admission refusal withdraws the fallback.
   */
  runtimeMode?: RevTurbineRuntimeMode;
  /** Optional endpoint overrides used in `custom_endpoints` mode. */
  endpointOverrides?: Partial<RevTurbineEndpointOverrides>;
  /**
   * Optional provider for Playbook-backed data (plans, segments, rules, ui paths).
   *
   * Must implement `getPlaybook()`.
   */
  configProvider?: RevTurbineConfigProviderInput;
  /**
   * Supplies the Playbook for local evaluation in `local_only` mode.
   * For bundled Playbook behavior with hosted delivery, see {@link runtimeMode}.
   */
  localRuntime?: RevTurbineLocalRuntimeOptions;
  /**
   * Slot behavior after provider-chain failure disables the SDK.
   * - `invisible` (default): slots return hidden decisions.
   * - `placeholder`: slots return visible placeholder content.
   */
  providerFailureSlotBehavior?: RevTurbineProviderFailureSlotBehavior;
  /** Typed domain providers (plan, entitlements, segments, content, rules, traits). */
  domainProviders?: AnyDomainProvider[];
  /** Maximum time for one client experiment provider resolution. Default: 5000ms. */
  experimentProviderTimeoutMs?: number;
  /**
   * Canonical-version declarations for `experiment_assigned` assignment facts
   * (plan 224, war-games spec §9.1).
   *
   * The assignment fact's (experiment handle, experiment version) pair is the
   * SRM join key, and the runtime assignment snapshot deliberately carries
   * handles only — so a fact is emitted **only** for experiments declared
   * here (or via `CanonicalExperimentAllocation.sequence` on the native
   * provider, which declares automatically). Works for ANY assignment source:
   * native bucketer, external adapters (GrowthBook, Optimizely, custom), and
   * caller-supplied `user.experiments` assignments alike. An assigned
   * experiment with no declaration emits no fact rather than one with a
   * fabricated version; unenrolled subjects emit nothing — not-enrolled is
   * absence. Entries here override a provider-derived declaration for the
   * same handle.
   */
  experimentAssignmentFacts?: readonly ExperimentAssignmentFactDeclaration[];
  /** Optional UI path resolver map used by `validateUiPathResolvers()`. */
  uiPathResolvers?: RevTurbineUiPathResolverMap;
  /**
   * Read the application's actual checkout selection at activation time.
   * Return undefined until a variation is selected; the SDK never chooses one
   * from a plan handle, catalog order or an authored purchase hint.
   */
  checkoutSelection?: RevTurbineCheckoutSelectionResolver;
  /**
   * App-owned handlers for CTA-triggered server mutations.
   *
   * A handler calls your backend and returns fresh server-authoritative user
   * context. On success the SDK merges that context and re-evaluates mounted
   * decisions. `extend_trial` is the documented v1 action. A matching
   * `uiPathResolvers` or explicit `registerCtaResolver()` entry takes
   * precedence.
   */
  serverActions?: ServerActionMap;
  /**
   * The user the SDK evaluates for — **required**, with a non-empty `id`, in
   * every runtime mode (`0.13.0`).
   *
   * A Playbook can only be evaluated against a UserContext, and an anonymous
   * visitor never receives one, so the SDK has no anonymous mode. Initialise
   * it after you know who the user is (after login); on logout unmount the
   * provider or `identify()` the next user.
   *
   * A missing user is an error, never a quiet state: an omitted or `null`
   * `user`, or a `null`, omitted or blank `user.id`, never throws but leaves
   * the SDK disabled, logs one `user_id_required` console error and records a
   * {@link RevTurbineUserRequiredDiagnostic} (`getUserRequiredDiagnostic()`).
   * A later `identify(id)` with a real id enables it.
   *
   * When the user is resolved asynchronously (`0.16.0`), pass a
   * `Promise<RevTurbineInitUser>` ({@link RevTurbineInitUserPromise}) instead.
   * While it is pending the SDK is disabled **without** console output or a
   * diagnostic (no request, no evaluation, no storage, no Playbook fetch; a
   * `<Gate>` renders nothing; events are dropped, not buffered). When it
   * resolves to a valid user the SDK behaves exactly as `identify()` with
   * that user. When it resolves to a missing or blank id, or rejects, the
   * same loud `user_id_required` error is reported and the SDK stays
   * disabled. An explicit `identify()` while it is pending wins; the
   * promise's later result is ignored. Keep the promise **stable** (memoise
   * it): a new promise identity re-initialises the SDK exactly as a new user
   * object does.
   *
   * @example
   * ```ts
   * initRevTurbine({ publicKey: 'rtk_…', mode: 'snippet', user: { id: 'user_123' } });
   * // Resolved asynchronously:
   * initRevTurbine({ publicKey: 'rtk_…', mode: 'snippet', user: fetchSessionUser() });
   * ```
   */
  user: RevTurbineInitUser | RevTurbineInitUserPromise;
  /**
   * Mint a short-lived client-session token (`rt_client_`, plan 157) for the
   * signed-in user — the SDK's hook into server-authoritative context
   * (plan 191 REQ-5 / Q-6).
   *
   * Supply this and the purchase-to-plan loop closes itself: the SDK fetches
   * `GET /api/sdk/client-context` on your behalf, so a Stripe webhook that
   * changes the user's plan reaches client decisions with **no app code** —
   * previously the enrichment path existed but nothing ever called it.
   *
   * A **callback**, not a token value, because these tokens carry a ~10-minute
   * TTL: a static string would go stale mid-session. The SDK calls this when
   * it first needs a token, again after `identify()` (a new user needs a new
   * token), and again when the control plane rejects one as expired — so
   * short TTLs stay an implementation detail of your backend.
   *
   * The token is transport credential, never user context: it is held in
   * memory only, never persisted, never logged, never put in a URL, and never
   * merged into the context the app can set. Rejections are swallowed —
   * enrichment is best-effort and never breaks the host app.
   *
   * @example
   * ```ts
   * initRevTurbine({
   *   publicKey: 'rtk_…',
   *   user: { id: 'user_123', plan_handle: 'free' },
   *   clientSession: () =>
   *     fetch('/api/revturbine-session', { method: 'POST' })
   *       .then((r) => r.json())
   *       .then((j) => j.client_token),
   * });
   * ```
   */
  clientSession?: RevTurbineClientSessionProvider;
  page?: RevTurbinePageContext;
  contextPolicy?: RevTurbineContextPolicy;
  /**
   * Explicit overrides for placement decision behavior flags.
   *
   * When omitted, each flag derives from what the loaded Playbook authors —
   * caps authored → enforcement on; gated placements authored → auto-gating
   * on; trial placements authored → trial triggers on (plan 174 TASK-2 /
   * F-72). Set a flag here (true or false) to pin it regardless of the
   * Playbook.
   */
  placementBehavior?: Partial<RevTurbinePlacementBehaviorFlags>;
  /**
   * How app-supplied entitlement data (`userContext.entitlements`, an app
   * entitlement provider) merges with the Playbook evaluation (D-61).
   * Provider-level `precedence` defaults to `'app'`; `fields` overrides it
   * per field (`status`, `limit`, `used`, `remaining`). Use the same value
   * on your server SDK so verification matches.
   */
  entitlementMerge?: EntitlementMergeOptions;
  extension?: {
    enabled?: boolean;
  };
  /**
   * Persistent storage provider (survives page reloads).
   * Browser default: `localStorage`. Server default: in-memory.
   * Override with a Redis/cookie/DB-backed implementation for SSR persistence.
   */
  persistentStorage?: RevTurbineStorage;
  /**
   * Session-scoped storage provider (cleared when the tab/session ends).
   * Browser default: `sessionStorage`. Server default: in-memory.
   */
  sessionStorage?: RevTurbineStorage;
  /**
   * Explicit branding — theme tokens, workspace name, logo, support email — the
   * top rung of the branding resolution ladder (plan 118). Branding is a display
   * concern only: it never affects placement decisions or entitlement checks and
   * is not part of the compiled Bundle. When omitted, {@link getBranding} falls
   * back to the config's legacy embedded `theme` (deprecated), then
   * {@link apiBranding}, then {@link DEFAULT_BRANDING}. See {@link resolveBranding}.
   */
  branding?: BrandingConfig;
  /** Display palette for embedded theme defaults; defaults to light. */
  colorScheme?: 'light' | 'dark';
  /**
   * Branding fetched from the RevTurbine Branding API or a workspace-settings
   * source, supplied by the host. The third rung of the branding ladder — used
   * when no explicit {@link branding} and no legacy config-embedded theme apply.
   */
  apiBranding?: BrandingConfig;
  /**
   * Fetch the tenant's theme overrides from the control plane's
   * `GET /api/sdk/theme` and apply them OVER the launched Playbook's theme
   * (plan 184).
   *
   * Opt-in and `false` by default, deliberately: the SDK otherwise issues no
   * theme request at all, so an integration with no branding configured never
   * pays a round-trip — and never logs a failed one. Enable it when branding is
   * managed from the RevTurbine dashboard and should change without a redeploy.
   *
   * Independent of {@link apiBranding}, which is the same rung supplied by the
   * host instead of fetched by the SDK.
   *
   * Applies to `<RevTurbineProvider>` and headless `initRevTurbine()` alike.
   * The request authenticates with {@link publicKey} only, which also names
   * the tenant; with no public key nothing is fetched (BL-0477).
   */
  fetchThemeOverride?: boolean;
}

/** Base init options shared by all runtime mode helper builders. */
export type RevTurbineInitBaseOptions = Omit<
  RevTurbineInitOptions,
  'runtimeMode' | 'endpointOverrides' | 'localRuntime'
>;

/**
 * Runtime-mode values (plan 144). Reference these constants instead of raw
 * string literals when setting {@link RevTurbineInitOptions.runtimeMode} — e.g.
 * `runtimeMode: RuntimeMode.LocalOnly`.
 */
export const RuntimeMode = {
  /** Standard RevTurbine-hosted endpoints (the default). */
  Server: 'revturbine_server',
  /** Customer-provided endpoint replacements. */
  CustomEndpoints: 'custom_endpoints',
  /**
   * No server calls — runtime data is initialized locally from
   * {@link RevTurbineInitOptions.localRuntime}. Emits **no telemetry** (neither
   * the `/api/track` clickstream nor the keyless `/api/sdk/meta` beacon), which
   * makes it the correct mode for demos and examples so they never report events.
   */
  LocalOnly: 'local_only',
} as const;

/** The set of valid runtime modes (plan 144), derived from {@link RuntimeMode}. */
export type RevTurbineRuntimeMode = (typeof RuntimeMode)[keyof typeof RuntimeMode];

/**
 * Per-operation endpoint path/URL overrides for `custom_endpoints` mode.
 * Each key maps to a fully-qualified URL or an `endpoint`-relative path.
 */
export interface RevTurbineEndpointOverrides {
  decideContext: string;
  bootstrapContext: string;
  decide: string;
  getPlacement: string;
  checkEntitlement: string;
  userContext: string;
  /** Secure per-user client-safe context read (`GET /api/sdk/client-context`, plan 157). */
  clientContext?: string;
  trialStatus: string;
  ingestEvents: string;
  /** Keyless anonymous SDK telemetry endpoint (`POST /api/sdk/meta`). */
  ingestSdkMeta: string;
  /**
   * @deprecated Ignored since plan 232. This pointed at a fallback the SDK
   * retried when the interactions POST failed — against a route the app does
   * not serve, with the internal queue shape rather than the wire shape, so it
   * could only ever 404. Setting it has no effect; the key remains so an
   * existing integration that passes it still compiles.
   */
  legacyInteractions?: string;
  placementTypes: string;
  /**
   * Optional sink for registered surface slots.
   *
   * RevTurbine hosts **no default route** for this verb (BL-0197). Slot
   * registration is client-local and discovery is ingestion-driven — the
   * pipeline derives discovered slots from the `slot_*` telemetry the SDK
   * already emits through `/api/track`. Set this only when you run your own
   * slot-inventory service; unset, `registerSurfaceSlot()` performs no
   * network write.
   */
  surfaceSlots: string;
}

/** Client-side clickstream batching policy (plan 95 TASK-6). */
export interface RevTurbineEventBatchingOptions {
  /**
   * Flush the buffer once this many events are queued. Default `20`.
   * Clamped to a minimum of `1`.
   */
  maxBatchSize?: number;
  /**
   * Also flush the buffer on this interval, in milliseconds, so low-volume
   * sessions don't strand events. Default `5000`. Set to `0` to disable the
   * timer (size + page-unload flushing still apply).
   */
  flushIntervalMs?: number;
}

export interface RevTurbineLocalRuntimeData {
  placementDecisionsByPlacementId?: Record<string, RevTurbinePlacementDecision>;
  entitlementByHandle?: Record<string, EntitlementResult>;
  userContextByUserId?: Record<string, UserTargetingContext>;
  trialStatus?: RevTurbineTrialContext;
}

export interface RevTurbineLocalRuntimeResolvers {
  getPlacementDecision?: (input: RevTurbinePlacementDecisionInput, placement?: RevTurbinePlacementRecord, context?: JsonObject) => RevTurbinePlacementDecision | Promise<RevTurbinePlacementDecision>;
  getPlacement?: (config: RevTurbinePlacementRequestConfig) => PlacementOutput | null | Promise<PlacementOutput | null>;
  checkEntitlement?: (handle: string, context?: RevTurbineEntitlementContext) => EntitlementResult | Promise<EntitlementResult>;
  fetchUserContext?: (userId: string) => UserTargetingContext | Promise<UserTargetingContext>;
  getTrialStatus?: () => RevTurbineTrialContext | Promise<RevTurbineTrialContext>;
  /** Optional Playbook resolver for provider-backed config access in any mode. */
  resolvePlaybook?: () => ConfigArtifact | Promise<ConfigArtifact>;
}

/**
 * Resolve the provider-backed Playbook resolver (`resolvers.resolvePlaybook`).
 *
 * @internal
 */
export function resolvePlaybookResolver(
  resolvers?: Pick<RevTurbineLocalRuntimeResolvers, 'resolvePlaybook'> | null,
): (() => ConfigArtifact | Promise<ConfigArtifact>) | undefined {
  return resolvers?.resolvePlaybook;
}

/**
 * Resolve the local-mode Playbook (`localRuntime.playbook`).
 *
 * This stays the one reader of the option so consumers never read the key
 * directly.
 *
 * The returned artifact may be the raw {@link UnvalidatedConfigArtifact} the
 * caller supplied (e.g. an imported JSON module); the runtime config pipeline
 * validates it via `configArtifactForRuntime` before evaluation.
 */
export function resolveLocalPlaybook(
  localRuntime?: Pick<RevTurbineLocalRuntimeOptions, 'playbook'> | null,
): ConfigArtifact | UnvalidatedConfigArtifact | undefined {
  return localRuntime?.playbook;
}

export interface RevTurbineLocalRuntimeOptions {
  /**
   * The {@link Playbook} the SDK evaluates against in local-only execution —
   * plans, entitlements, entitlement rules, segments, ui paths, surface
   * templates, trial, and theme. Providers and resolvers read this to hydrate
   * domain state without a server.
   *
   * Typically distributed as `revturbine.playbook.json`. Accepts the artifact
   * either as the typed {@link ConfigArtifact} or as raw parsed JSON
   * ({@link UnvalidatedConfigArtifact}) — `import playbook from
   * './revturbine.playbook.json'` passes `tsc --strict` directly, no cast
   * needed; the SDK validates the shape at init and fails fast on a malformed
   * artifact.
   *
   * Built-in segments (`rt.<dimension>.<value>`) need no definitions in the
   * file: the SDK adds them at load from RevTurbine's catalogue, with Seat Type
   * values taken from the Playbook's own `seat_types`. An authored segment
   * under the reserved `rt.` prefix is ignored.
   *
   * The definitions exist, but the values do not come from the app: the
   * browser never sets built-in dimensions (D-46, BL-0381). They reach the
   * SDK only from `GET /api/sdk/client-context` (a `clientSession` minter
   * backed by your server), so without that delivery every built-in segment
   * fails closed — a chip or rule naming one matches nobody.
   */
  playbook?: ConfigArtifact | UnvalidatedConfigArtifact;
  /** Optional static placements dataset used by the SDK's built-in local resolver. */
  placements?: LocalPlacementDataset;
  /**
   * Arbitrary configuration/context/content passed at initialization for local-only execution.
   * This is persisted under localStorage and used as runtime source-of-truth.
   */
  initialData?: RevTurbineLocalRuntimeData;
  /** Optional resolver callbacks for advanced local decisioning behavior. */
  resolvers?: RevTurbineLocalRuntimeResolvers;
  /** Optional explicit storage key for persisted local-only runtime state. */
  storageKey?: string;
  /**
   * Reactive context callback. When provided, the SDK calls this before every
   * local decision request and passes the result as the third argument to
   * `resolvers.getPlacementDecision`.
   *
   * This allows local resolvers to react to user context changes (plan state,
   * trial day, usage counters) without rebuilding the provider.
   */
  getContext?: () => JsonObject | Promise<JsonObject>;
}

type RevTurbineBaseInitWithoutRuntimeSpecifics = Omit<
  RevTurbineInitOptions,
  'runtimeMode' | 'localRuntime' | 'uiPathResolvers'
>;

/**
 * Strict initialization mode for compile-time safety:
 * when using `local_only` runtime with a Playbook (`localRuntime.playbook`),
 * `uiPathResolvers` is required.
 */
export type RevTurbineInitOptionsStrict =
  | (RevTurbineBaseInitWithoutRuntimeSpecifics & {
      runtimeMode: 'local_only';
      localRuntime: RevTurbineLocalRuntimeOptions & { playbook: ConfigArtifact };
      uiPathResolvers: RevTurbineUiPathResolverMap;
    })
  | (RevTurbineBaseInitWithoutRuntimeSpecifics & {
      runtimeMode: 'local_only';
      localRuntime: RevTurbineLocalRuntimeOptions & {
        playbook?: undefined;
      };
      uiPathResolvers?: RevTurbineUiPathResolverMap;
    })
  | (RevTurbineBaseInitWithoutRuntimeSpecifics & {
      runtimeMode?: Exclude<RevTurbineRuntimeMode, 'local_only'>;
      localRuntime?: RevTurbineLocalRuntimeOptions;
      uiPathResolvers?: RevTurbineUiPathResolverMap;
    });

/**
 * Build a server-backed SDK config (default runtime mode).
 */
export function createServerRuntimeConfig(
  options: RevTurbineInitBaseOptions,
): RevTurbineInitOptions {
  return {
    ...options,
    runtimeMode: 'revturbine_server',
  };
}

/**
 * Build a custom-endpoint SDK config.
 */
export function createCustomEndpointRuntimeConfig(
  options: RevTurbineInitBaseOptions & {
    endpointOverrides: Partial<RevTurbineEndpointOverrides>;
  },
): RevTurbineInitOptions {
  return {
    ...options,
    runtimeMode: 'custom_endpoints',
    endpointOverrides: options.endpointOverrides,
  };
}

/**
 * Build a local-only SDK config.
 */
export function createLocalRuntimeConfig<const TUiPaths extends readonly unknown[]>(
  options: RevTurbineInitBaseOptions & {
    localRuntime: RevTurbineLocalRuntimeOptions &
      (
        {
          playbook:
            | (Omit<RevTurbineConfig, 'content_ui_paths'> & { content_ui_paths: TUiPaths })
            | (Omit<Playbook, 'content_ui_paths'> & { content_ui_paths: TUiPaths });
        }
      );
    uiPathResolvers: RevTurbineRequiredUiPathResolvers<TUiPaths> & RevTurbineUiPathResolverMap;
  },
): RevTurbineInitOptions;
export function createLocalRuntimeConfig(
  options: RevTurbineInitBaseOptions & {
    localRuntime: RevTurbineLocalRuntimeOptions;
    uiPathResolvers?: RevTurbineUiPathResolverMap;
  },
): RevTurbineInitOptions;
export function createLocalRuntimeConfig(
  options: RevTurbineInitBaseOptions & {
    localRuntime: RevTurbineLocalRuntimeOptions;
    uiPathResolvers?: RevTurbineUiPathResolverMap;
  },
): RevTurbineInitOptions {
  const normalizedUiPathResolvers = sanitizeUiPathResolverMap(
    options.uiPathResolvers,
    'createLocalRuntimeConfig(uiPathResolvers)',
  );

  return {
    ...options,
    runtimeMode: 'local_only',
    localRuntime: options.localRuntime,
    uiPathResolvers: normalizedUiPathResolvers,
  };
}

/**
 * Build a strict local-only SDK config.
 *
 * Unlike {@link createLocalRuntimeConfig}, this helper always requires
 * `playbook.content_ui_paths` and complete `uiPathResolvers` coverage at
 * compile time for action types present in that Playbook.
 */
export function createStrictLocalRuntimeConfig<const TUiPaths extends readonly unknown[]>(
  options: RevTurbineInitBaseOptions & {
    localRuntime: RevTurbineLocalRuntimeOptions &
      (
        {
          playbook:
            | (Omit<RevTurbineConfig, 'content_ui_paths'> & { content_ui_paths: TUiPaths })
            | (Omit<Playbook, 'content_ui_paths'> & { content_ui_paths: TUiPaths });
        }
      );
    uiPathResolvers: RevTurbineRequiredUiPathResolvers<TUiPaths> & RevTurbineUiPathResolverMap;
  },
): RevTurbineInitOptions {
  return createLocalRuntimeConfig(options);
}

/** Optional context for slot-based placement requests. */
export interface RevTurbineSlotPlacementRequestOptions {
  entitlementHandle?: string;
  planHandle?: string;
  placementHandle?: string;
}

/** Optional context for entitlement-based placement requests. */
export interface RevTurbineEntitlementPlacementRequestOptions {
  slotId?: string;
  componentType?: RevTurbineComponentType;
  /** @deprecated Use `componentType`. */
  surfaceType?: RevTurbineSurfaceType;
  planHandle?: string;
  placementHandle?: string;
}

/** Optional context for chained placement requests. */
export interface RevTurbineChainedPlacementRequestOptions {
  slotId?: string;
  componentType?: RevTurbineComponentType;
  /** @deprecated Use `componentType`. */
  surfaceType?: RevTurbineSurfaceType;
  entitlementHandle?: string;
  planHandle?: string;
}

/**
 * Create a typed placement request for slot + surface lookups.
 */
export function createSlotPlacementRequest(
  slotId: string,
  componentType: RevTurbineComponentType,
  options: RevTurbineSlotPlacementRequestOptions = {},
): RevTurbinePlacementRequestConfig {
  return {
    slotId,
    componentType,
    entitlementHandle: options.entitlementHandle,
    planHandle: options.planHandle,
    placementHandle: options.placementHandle,
  };
}

/**
 * Create a typed placement request for entitlement-gated lookups.
 */
export function createEntitlementPlacementRequest(
  entitlementHandle: string,
  options: RevTurbineEntitlementPlacementRequestOptions = {},
): RevTurbinePlacementRequestConfig {
  return {
    entitlementHandle,
    slotId: options.slotId,
    componentType: resolvePlacementComponentType(options),
    planHandle: options.planHandle,
    placementHandle: options.placementHandle,
  };
}

/**
 * Create a typed placement request for chained/CTA follow-up lookups.
 */
export function createChainedPlacementRequest(
  placementHandle: string,
  options: RevTurbineChainedPlacementRequestOptions = {},
): RevTurbinePlacementRequestConfig {
  return {
    placementHandle,
    slotId: options.slotId,
    componentType: resolvePlacementComponentType(options),
    entitlementHandle: options.entitlementHandle,
    planHandle: options.planHandle,
  };
}

/**
 * Configuration for registering a placement slot.
 * The combination of name + route + scope key produces a deterministic placement ID.
 *
 * @deprecated Use `RevTurbineSurfaceSlotConfig`.
 */
export interface RevTurbinePlacementConfig {
  /** Human-readable placement name (e.g. `'pricing_banner'`). */
  name: string;
  /** Optional scope key to differentiate placements on the same route. */
  placementScopeKey?: string;
  /** Arbitrary metadata attached to the placement for analytics. */
  metadata?: SdkMetadata;
}

/**
 * Canonical configuration for a renderable surface slot.
 *
 * `id` must be unique within the customer app integration.
 */
export interface RevTurbineSurfaceSlotConfig {
  /** Required unique identifier for the surface slot. */
  id: string;
  /** Optional human-readable label used for analytics and debugging. */
  name?: string;
  /**
   * Surface template IDs that this slot accepts.
   *
   * When provided, only placements whose surface template matches one of
   * these IDs are eligible to render in this slot. This acts as a filter
   * at decision time — both the local resolver and the remote
   * decide-context endpoint use this constraint.
   */
  surfaceTemplateIds?: string[];
  /** Arbitrary metadata attached to the slot for analytics and traceability. */
  metadata?: SdkMetadata;
}

export type { RevTurbinePlacementRecord } from '@revt-eng/core';
import type { RevTurbinePlacementRecord } from '@revt-eng/core';

export interface RevTurbinePlacementContent {
  placementId: string;
  requestId: string;
  decisionSource: 'remote' | 'fallback';
  content: RevTurbineDecisionContent;
}

/**
 * Simplified content fields carried on placement decisions.
 * Re-exported from `@revt-eng/core`.
 */
export type { RevTurbineDecisionContent } from '@revt-eng/core';
import type { RevTurbineDecisionContent } from '@revt-eng/core';

/** Build a {@link RevTurbineDecisionContent} populating both canonical and deprecated aliases. */
function decisionContent(header: string, body: string, ctaLabel: string): RevTurbineDecisionContent {
  return { header, body, cta_label: ctaLabel, title: header, cta: ctaLabel };
}

export type { RevTurbineContextMode } from '@revt-eng/core';
import type { RevTurbineContextMode } from '@revt-eng/core';

export type { RevTurbineMeterUsageOverride } from '@revt-eng/core';
import type { RevTurbineMeterUsageOverride } from '@revt-eng/core';

export type { RevTurbinePlacementDecisionOverrides } from '@revt-eng/core';
import type { RevTurbinePlacementDecisionOverrides } from '@revt-eng/core';

/**
 * Input for requesting a placement decision.
 * Re-exported from `@revt-eng/core`.
 */
export type { RevTurbinePlacementDecisionInput } from '@revt-eng/core';
import type { RevTurbinePlacementDecisionInput } from '@revt-eng/core';

export interface RevTurbineBootstrapDecisionInput {
  userId: string;
  contextMode?: RevTurbineContextMode;
  overrides?: RevTurbinePlacementDecisionOverrides;
  traits?: Record<string, string | number | boolean>;
  ttlMs?: number;
  placementIds: string[];
}

/**
 * A placement decision returned by the decision engine.
 * Re-exported from `@revt-eng/core`.
 */
export type { RevTurbinePlacementDecision } from '@revt-eng/core';

/** The selected follow-on and the first placement that started the flow. @public */
export interface RevTurbineChainedPlacementDecision extends RevTurbinePlacementDecision, PlacementChainOrigin {
  output: PlacementOutput;
}

interface PlacementChainOrigin {
  origin_output_id: string;
  origin_placement_id?: string;
  origin_decision_id?: string;
}
import type { RevTurbinePlacementDecision } from '@revt-eng/core';

/** Predicate-level evaluation detail for segment matching diagnostics. */
export type RevTurbineSegmentPredicateEvaluation = PredicateEvaluationResult;

/** Segment-level evaluation detail for placement diagnostics. */
export interface RevTurbineSegmentEvaluation {
  segmentId: string;
  segmentName?: string;
  matched: boolean;
  predicates: RevTurbineSegmentPredicateEvaluation[];
}

/** Entitlement-rule evaluation detail for placement diagnostics. */
export interface RevTurbineEntitlementRuleEvaluation {
  ruleId: string;
  entitlementId?: string;
  entitlementHandle?: string;
  kind?: string;
  /** Human-readable plan scopes resolved from `planIds` (e.g. `starter`, `professional`). */
  planScopes: string[];
  planIds: string[];
  /**
   * Segment IDs the rule is scoped to. Empty array means "matches all users".
   * Evaluated with intra-dimension OR + cross-dimension AND per spec §2.5
   * (plan #39 REQ-8).
   */
  segmentIds?: string[];
  matchesPlan: boolean;
  matchesSegment: boolean;
  matched: boolean;
  outcome: EntitlementStatus | 'unknown';
  /** Human-readable description of what this rule grants (e.g. "grants access", "sets limit to 5,000 calls / month"). */
  outcomeDescription?: string;
  reason?: string;
}

/** Placement rule signals extracted from the selected placement output. */
export interface RevTurbinePlacementRuleEvaluation {
  ruleId?: string;
  decisionId?: string;
  category?: string;
  suppressionReason?: string;
  reasonCodes: string[];
  capPolicies: Array<{
    count: number;
    period: PlacementCapPolicy['rules'][number]['period'];
    cooldownMs?: number;
  }>;
}

/** Placement payload eligibility detail for explainability UI. */
export interface RevTurbinePlacementPayloadEvaluation {
  payloadId: string;
  placementId: string;
  placementName: string;
  status: 'draft' | 'active' | 'disabled';
  planIds: string[];
  planScopes: string[];
  segmentChips: string[];
  surfaceTemplateIds: string[];
  matchesPlan: boolean;
  matchesSegment: boolean;
  eligible: boolean;
  selected: boolean;
}

/** Structured explanation object for placement decision visualization. */
export interface RevTurbinePlacementDecisionExplanation {
  generatedAt: string;
  input: RevTurbinePlacementDecisionInput;
  decision: RevTurbinePlacementDecision;
  targeting: RevTurbineTargeting;
  policy: RevTurbinePolicySnapshot;
  entitlements: Record<string, EntitlementResult>;
  segments: RevTurbineSegmentEvaluation[];
  entitlementRules: RevTurbineEntitlementRuleEvaluation[];
  eligiblePayloads: RevTurbinePlacementPayloadEvaluation[];
  placementRules: RevTurbinePlacementRuleEvaluation;
}

/**
 * Types of user interactions with a placement treatment.
 * Re-exported from `@revt-eng/core`.
 */
export type { RevTurbineTreatmentInteractionType } from '@revt-eng/core';
import type { RevTurbineTreatmentInteractionType } from '@revt-eng/core';

export type { RevTurbineTreatmentInteractionInput } from '@revt-eng/core';
import type { RevTurbineTreatmentInteractionInput } from '@revt-eng/core';

/**
 * Optional fields for constructing typed interaction payloads.
 */
export interface RevTurbineTreatmentInteractionOptions {
  treatmentId?: string;
  interactionAt?: string;
  metadata?: SdkMetadata;
}

/**
 * Create a typed treatment interaction payload.
 */
export function createTreatmentInteraction(
  userId: string,
  placementId: string,
  interactionType: RevTurbineTreatmentInteractionType,
  options: RevTurbineTreatmentInteractionOptions = {},
): RevTurbineTreatmentInteractionInput {
  return {
    userId,
    placementId,
    interactionType,
    treatmentId: options.treatmentId,
    interactionAt: options.interactionAt,
    metadata: options.metadata,
  };
}

export interface RevTurbineEventOptions {
  immediate?: boolean;
}

/**
 * One surface slot this app currently has mounted.
 *
 * @public
 */
export interface RevTurbineRegisteredSlot {
  /**
   * The author-facing slot id — what a Playbook placement's `trigger.slot_id`
   * must equal. NOT the internal hashed registry key.
   */
  slotId: string;
  /** Display name supplied at registration. */
  name: string;
  /** Normalized route the slot was mounted on. */
  route: string;
  /** The SDK's internal registry id (hashed). Useful when correlating logs. */
  internalId: string;
  /** Surface template ids the slot declared it can render, if any. */
  surfaceTemplateIds: string[];
}

/**
 * A Playbook placement that targets a surface slot.
 *
 * @public
 */
export interface RevTurbineAuthoredSlotRef {
  /** The slot id the placement targets (`trigger.slot_id`). */
  slotId: string;
  /** The authored placement's id. */
  placementId: string;
  /** The placement's category, when the Playbook declares one. */
  category?: string;
}

/**
 * Result of {@link RevTurbineCustomerSdk.diagnoseSlotInventory}.
 *
 * @public
 */
export interface RevTurbineSlotInventoryDiagnosis {
  /** Every slot mounted by this app right now. */
  mounted: RevTurbineRegisteredSlot[];
  /** Every slot-targeted placement in the Playbook. */
  authored: RevTurbineAuthoredSlotRef[];
  /**
   * Placements targeting a slot no code renders. **These can never show**, and
   * nothing else reports them — the decision path is never asked about a slot
   * that was never mounted, so there is no error and no reason code.
   */
  authoredButUnmounted: RevTurbineAuthoredSlotRef[];
  /**
   * Slots mounted that no placement targets. They render their fallback
   * forever; usually a typo in the slot id, or config that was never deployed.
   */
  mountedButUnauthored: RevTurbineRegisteredSlot[];
  /**
   * Whether a Playbook was available to diff against. When `false`, `authored`
   * is empty because nothing could be read — which is NOT the same as "nothing
   * is authored", and a caller must not treat the two alike.
   */
  configAvailable: boolean;
}

/**
 * User targeting context for payload eligibility.
 * Re-exported from `@revt-eng/core`.
 */
export type { UserTargetingContext } from '@revt-eng/core';
import type { UserTargetingContext } from '@revt-eng/core';

/** A named semantic event with structured payload. */
export interface RevTurbineSemanticEvent {
  /** Event type name (e.g. `'checkout_started'`). */
  eventType: string;
  /** Structured event payload. */
  payload: SdkEventProperties;
  /** Delivery options. */
  options?: RevTurbineEventOptions;
}

/**
 * Canonical trigger event names recognised by the SDK and decision engine.
 *
 * These correspond to the placement categories defined in the product requirements
 * (trial lifecycle, usage/limits, feature gating, retention, expansion).
 */
/** @deprecated Report presentation opportunities with moment(). */
export type RevTurbineTriggerEvent = TriggerEventType;

/** Payload for trial-related trigger events. */
export interface TrialTriggerPayload {
  days_remaining?: number;
}

/** Payload for usage/limit trigger events. */
export interface UsageTriggerPayload {
  /** The entitlement handle this usage event refers to. */
  entitlement_handle?: string;
  /** Current usage count for the entitlement. */
  current_usage?: number;
  /** Usage limit configured for the entitlement on the active plan. */
  usage_limit?: number;
  usage_percent?: number;
  threshold?: number;
  balance?: number;
  allocation?: number;
  seats_used?: number;
  seats_allowed?: number;
}

/** Payload for feature-gate trigger events. */
export interface FeatureGateTriggerPayload {
  feature: string;
}

/** Payload for payment-related trigger events. */
export interface PaymentTriggerPayload {
  retry_count?: number;
  renewal_date?: string;
}

/** Union of all typed trigger payloads. */
export type RevTurbineTriggerPayload =
  | TrialTriggerPayload
  | UsageTriggerPayload
  | FeatureGateTriggerPayload
  | PaymentTriggerPayload
  | SdkEventProperties;

/**
 * Create a typed semantic event payload.
 */
export function createSemanticEvent(
  eventType: string,
  payload: SdkEventProperties,
  options?: RevTurbineEventOptions,
): RevTurbineSemanticEvent {
  return {
    eventType,
    payload,
    options,
  };
}

export type { RevTurbineEventEnvelope } from '@revt-eng/core';
import type { RevTurbineEventEnvelope } from '@revt-eng/core';

interface RevTurbineBridge {
  getSnapshot: () => {
    tenantId: string;
    user: RevTurbineUserContext;
    page: RevTurbinePageContext;
    placements: RevTurbinePlacementRecord[];
  };
  setPageContext: (context: RevTurbinePageContext) => void;
  setUserContext: (context: RevTurbineUserContext) => void;
}

interface HistoryWithPatchMarker extends History {
  __rtPatched?: boolean;
}

const ROUTE_CHANGE_EVENT = 'revturbine:sdk-route-change';
const SDK_WARNING_EVENT_TYPE = 'sdk_validation_warning';
const DECISION_CACHE_STORAGE_PREFIX = 'revturbine:decision-cache';
const OUTPUT_PLACEMENT_INDEX_STORAGE_PREFIX = 'revturbine:output-placement-index';
const INTERACTION_STATE_STORAGE_PREFIX = 'revturbine:interaction-state';
const QUALIFIER_EPISODES_STORAGE_PREFIX = 'revturbine:qualifier-episodes';
const PRESENTATION_CAPS_STORAGE_PREFIX = 'revturbine:presentation-caps';
/** Overall presentation cap rule history (D-59), per tenant + user. */
const PRESENTATION_CAP_RULES_STORAGE_PREFIX = 'revturbine:presentation-cap-rules';
/** Session start, in session storage, so `session` cap periods survive a reload within a tab. */
const SESSION_STARTED_STORAGE_PREFIX = 'revturbine:session-started';
const INGEST_GATEWAY_PATH = '/api/track';
const SDK_META_GATEWAY_PATH = '/api/sdk/meta';
const SDK_EVENT_SOURCE = 'revturbine-web-sdk';

/**
 * Reserved clickstream event name for the user-context field-names signal
 * (plan 114 TASK-4). Emitted on identify/setUserContext carrying only the NAMES
 * of the custom fields set (never their values). The tenant-scoped
 * `user_context_fields` pipe (TASK-5) reads `events_clickstream` filtered on
 * this name and unnests `properties.context_fields` into per-field last-seen.
 */
const USER_CONTEXT_FIELDS_EVENT = 'user_context_observed';

/** Default client-side clickstream batching policy (plan 95 TASK-6). */
const DEFAULT_EVENT_BATCH_SIZE = 20;
const DEFAULT_EVENT_FLUSH_INTERVAL_MS = 5_000;

// Keyless anonymous SDK telemetry body shapes — sourced from the generated
// OpenAPI client (the scaffold contract), never hand-rolled (plan 95 TASK-7).
type SdkMetaIngestBatchBody = components['schemas']['SdkMetaIngestBatch'];
type SdkMetaEventBody = components['schemas']['SdkMetaEvent'];

/**
 * The persisted impression history, minus bare-click suppression (ST-1696 C3b).
 *
 * SDK 0.15.0 and earlier recorded a `clicked_thru` row carrying a
 * `suppressUntil` (the dismiss cooldown) for a bare CTA click. A bare click now
 * starts no cooldown, so a window an older SDK persisted must not be honoured
 * after an upgrade. Everything else, a dismiss, a remind-me-later and a
 * suppression, is read exactly as before; an older dismiss under a click row
 * counts again because the click no longer masks it.
 */
class BareClickBlindImpressionStore extends StorageImpressionStore {
  override getSuppressedPlacements(userId: string): Map<string, string> {
    // `query()` returns rows NEWEST first. Core's extractor walks the stored
    // (oldest-first) list from the end, i.e. newest first, and takes the first
    // unexpired window per placement: an expired or window-less newer row does
    // not mask an older unexpired one. Walk the same direction and skip the same rows.
    const records = this.query(userId).filter((record) => record.outcome !== 'clicked_thru');
    const suppressed = new Map<string, string>();
    const now = Date.now();
    for (const record of records) {
      if (record.outcome === 'cta_completed' || suppressed.has(record.placementId)) continue;
      const until = record.metadata?.suppressUntil;
      if (typeof until === 'string' && new Date(until).getTime() > now) suppressed.set(record.placementId, until);
    }
    return suppressed;
  }
}

/**
 * A destination for the SDK's anonymous init and error events, alongside or
 * instead of RevTurbine (see {@link RevTurbineInitOptions.sdkTelemetryProviders}).
 * `send` must not be relied on to run to completion: a throw or a rejection is
 * swallowed (one `console.warn` per provider per session).
 *
 * @public
 */
export interface SdkTelemetryProvider {
  /** Names the provider in its one failure warning. */
  name: string;
  /**
   * Receive events that already passed the SDK's de-duplication, cap and
   * gates: the `SdkMetaEvent` shape `POST /api/sdk/meta` takes (`sdk_init`,
   * `sdk_error`, `sdk_validation_warning`, `resolution_failure`). Never a
   * user, tenant, token or URL.
   */
  send(events: SdkMetaEventBody[]): void | Promise<void>;
}

/**
 * Build an {@link SdkTelemetryProvider} that POSTs `{ events: [...] }` JSON —
 * the same body the RevTurbine lane receives — to your endpoint, with
 * `keepalive` so it survives page unload. The SDK adds no `Authorization`
 * header; pass your own in `headers`.
 *
 * @public
 */
export function createHttpSdkTelemetryProvider(options: {
  url: string;
  headers?: Record<string, string>;
  name?: string;
}): SdkTelemetryProvider {
  return {
    name: options.name ?? `http:${options.url.split('?')[0]}`,
    async send(events) {
      const response = await fetch(options.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...options.headers },
        body: JSON.stringify({ events }),
        keepalive: true,
        credentials: 'omit', // anonymous events: no cookie, even same-origin
      });
      if (!response.ok) throw new Error(`SDK telemetry endpoint answered ${response.status}`);
    },
  };
}
type SdkConfigShapeBody = components['schemas']['SdkConfigShape'];

interface ValidationIssue {
  code: string;
  reason: string;
  details?: JsonObject;
}

/**
 * What the SDK remembers about an output so a later `convert()` / `dismiss()` /
 * `snooze()` — which receive only an output id — can reach the interaction path.
 */
// Private metadata survives envelope redaction and never appears in customer properties.
const capturedPlaybook = Symbol('capturedPlaybook');
type CapturedReference = Pick<TrackEvent, 'playbook_version'> & { playbook_provenance?: DraftEventProvenance };
type CapturedEnvelope = RevTurbineEventEnvelope & { [capturedPlaybook]?: CapturedReference };

interface OutputPlacementRef {
  chain?: PlacementChainOrigin;
  playbookReference?: CapturedReference;
  placementId: string;
  category?: string;
  treatmentId?: string;
  surfaceSlotId?: string;
  surfaceTemplateId?: string;
  decisionId?: string;
  experimentId?: string;
  variantKey?: string;
  /**
   * The winning placement rule (BL-0182). Held separately from `treatmentId`
   * even though `indexDecisionOutput` currently fills both from
   * `decision.output.rule_id`: `treatmentId` is an addressing key that other
   * paths derive differently (the React controller reads
   * `decision.placementId` for it), while this one is the analytics identity
   * and must not drift with it.
   */
  ruleHandle?: string;
  /**
   * The plan the output's CTA converts the user ONTO, when the authored CTA
   * names one (`cta_path.plan_handle`, e.g. an `open_checkout` upgrade).
   *
   * BL-0004: `convert()` receives only an output id, so this is the only place
   * the optimistic post-conversion plan can come from. Absent when the CTA
   * names no plan (`view_plans`, a bare `custom_url`) — then the
   * conversion's plan effect is left entirely to the server refresh.
   */
  targetPlanHandle?: string;
  /**
   * The action the output's primary CTA dispatches (`cta_path.type`), so a
   * later `cta_clicked` on this output can tell a plan-picker / pricing-page
   * CTA — which emits `checkout_started` — from one that opens checkout
   * directly (plan 282 TASK-9).
   */
  ctaActionType?: string;
  /**
   * The segment HANDLES the user was in when this output was decided — the
   * provider context's `segmentSlugs` at decision time: scaffold's
   * `evaluateSegments` output (which returns `segment.handle`) plus any
   * hosted-resolved slugs. Remembered here so an interaction on the output
   * reports presentation-time segments rather than whatever the SDK resolves
   * later (plan 282 TASK-9).
   */
  segmentHandles?: readonly string[];
  /**
   * The minted segment ids a hosted context supplied at decision time, and
   * only those — never the evaluated handles. Absent in local mode.
   */
  segmentIds?: readonly string[];
}

/**
 * The Stripe Checkout `revturbine_*` metadata bag for a rendered output
 * (plan 282 REQ-5; research §6.2). String-valued and Stripe-shaped: spread it
 * into a Checkout Session's `metadata` and `subscription_data.metadata` as-is.
 *
 * A key the SDK does not hold is ABSENT, never empty or a placeholder — Stripe
 * reads an empty metadata value as an unset, and an invented id would be worse
 * than a gap on the attribution side.
 */
export interface RevTurbineCheckoutMetadataBag {
  /** `PlacementOutput.output_id` — the rendered payload / treatment. */
  revturbine_output_id: string;
  /** The placement whose CTA led to checkout — what confirms credit to it. */
  revturbine_placement_id: string;
  /** The payload that opened a follow-on placement. */
  revturbine_origin_output_id?: string;
  /** The placement ID on the original offer's presentation. */
  revturbine_origin_placement_id?: string;
  /** The original offer's decision ID. */
  revturbine_origin_decision_id?: string;
  /**
   * The id `identify()` set, as this SDK's own telemetry carries it: an
   * email-shaped id is hashed the same way on every lane, so the purchase
   * joins the presentation and click rows. Absent for an unidentified user.
   */
  revturbine_user_id?: string;
  /**
   * The identified account, redacted like the wire lanes. Absent when none was
   * identified — never the user-derived fallback the interaction lane labels.
   */
  revturbine_account_id?: string;
  /** `PlacementOutput.decision_id`. */
  revturbine_decision_id?: string;
  /** `PlacementOutput.rule_id` — the rule handle the interaction lanes stamp as `rule_handle`. */
  revturbine_rule_id?: string;
  /** The plan the CTA converts onto (`cta_path.plan_handle`), when it names one. */
  revturbine_plan_handle?: string;
}

/**
 * What {@link RevTurbineCustomerSdk.checkoutMetadata} returns: the bag to put
 * on the Checkout Session and its subscription, plus Stripe's own caller-side
 * session key.
 */
export interface RevTurbineCheckoutMetadata {
  /**
   * The user id, for the session's `client_reference_id` — Stripe's native
   * caller-side key, which RevTurbine's identity bridge also reads. The same
   * value as `metadata.revturbine_user_id`; absent for an unidentified user.
   */
  client_reference_id?: string;
  /** Pass as BOTH `metadata` and `subscription_data.metadata`. */
  metadata: RevTurbineCheckoutMetadataBag;
}

/**
 * The full input {@link RevTurbineCustomerSdk.trackTreatmentInteraction}
 * accepts — a plain alias of core's {@link RevTurbineTreatmentInteractionInput}
 * (plan 282 TASK-9 follow-up, BL-0463).
 *
 * Through scaffold 0.1.382 this file defined its own
 * `RevTurbineTreatmentInteractionDecisionContext` (`decisionId`,
 * `segmentHandles`, `segmentIds`) and intersected it onto core's input type,
 * because core did not carry those fields yet. Scaffold 0.1.383 (#439) moved
 * that same shape — TSDoc included — onto
 * {@link RevTurbineTreatmentInteractionInput} itself, so the intersection had
 * nothing left to add. This alias exists only so the exported name stays
 * `RevTurbineTreatmentInteractionRequest` for callers; the type it names is
 * now exactly core's.
 */
export type RevTurbineTreatmentInteractionRequest = RevTurbineTreatmentInteractionInput;

/**
 * An interaction plus the account identity resolved at the moment the
 * interaction happened (plan 232 REQ-4 / BL-0011).
 *
 * Internal only — {@link RevTurbineTreatmentInteractionRequest} stays the public
 * input shape. The account is read from the SDK's own user context rather than
 * asked of the caller, and it is captured at `track` time rather than at send
 * time because a queued event can outlive an `identify()` that swapped the
 * acting account underneath it.
 */
interface QueuedTreatmentInteraction extends RevTurbineTreatmentInteractionInput {
  /**
   * The account the user acted on behalf of, already PII-redacted the same way
   * `/api/track` redacts it, so the two land byte-identical and join. When the
   * integration identified no account this is the PREFIXED user-derived
   * fallback (`user-fallback:<user_id>`), never a bare copy of `user_id`
   * (Kent's D-13, BL-0117).
   */
  readonly accountId: string;
}

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

// InteractionState, CapPeriod, PlacementCapRule, PlacementCapPolicy,
// PresentationCapState — imported from @revt-eng/core at top of file.

/**
 * The plan handle an output's primary CTA converts onto, when it names one.
 *
 * BL-0004. `cta_path` and `ui_path` are the same object on a normalized output
 * (`normalizePlacementOutput` assigns both from one source), so `cta_path` is
 * read first and `ui_path` covers a hand-built output that only set the alias.
 * `Record<string, unknown>` on the schema side, hence the `typeof` guard rather
 * than a cast.
 */
function outputCtaPlanHandle(output: PlacementOutput | undefined): string | undefined {
  for (const path of [output?.cta_path, output?.ui_path]) {
    const handle = path?.['plan_handle'];
    if (typeof handle === 'string' && handle.trim().length > 0) return handle.trim();
  }
  return undefined;
}

/**
 * The action an output's primary CTA dispatches — `type` on a normalized
 * `cta_path`, `action_type` on a hand-built one that kept the authored
 * `content_ui_paths` spelling — read the way {@link outputCtaPlanHandle} reads
 * the plan.
 */
function outputCtaActionType(output: PlacementOutput | undefined): string | undefined {
  for (const path of [output?.cta_path, output?.ui_path]) {
    for (const key of ['type', 'action_type']) {
      const value = path?.[key];
      if (typeof value === 'string' && value.trim().length > 0) return value.trim();
    }
  }
  return undefined;
}

/**
 * CTA actions that open a plan picker or pricing page rather than checkout
 * itself. A `cta_clicked` on an output whose CTA is one of these emits
 * `checkout_started` (plan 282 TASK-8/9) — the step between the click and
 * checkout, so the placement chain can hold
 * `success ≤ checkout_started ≤ clicked ≤ presented`.
 *
 * `open_checkout` (and its deprecated name `open_checkout_modal`) opens
 * checkout directly ("on click") and is deliberately NOT listed: that placement
 * has no separate step, so its started count equals its clicked count.
 * `open_upgrade_modal` opens another placement whose own CTA then decides which
 * of the two it is, so it is not listed either. The local resolver now delivers
 * `view_plans` exactly as authored (BUG-1192); `navigate_to_plans` is its
 * deprecated name and is kept for an output built by hand.
 */
export const CHECKOUT_STARTED_CTA_ACTION_TYPES: readonly string[] = ['navigate_to_plans', 'view_plans'];

function isCheckoutStartedCtaAction(actionType: string | undefined): boolean {
  return typeof actionType === 'string' && CHECKOUT_STARTED_CTA_ACTION_TYPES.includes(actionType);
}

/**
 * Pull an optional clickstream string field (`placement_id`,
 * `experiment_id`, …) out of an SDK event's free-form properties bag for
 * the `/api/track` `TrackEvent` mapping. Placement events carry these
 * either at the top level or nested under a semantic `payload` object
 * (see `collectPayloadIssues`), so both shapes are checked. Returns
 * `null` when absent — matching the nullable scaffold contract — which
 * keeps `experiment_id`/`variant_key` preserved end-to-end (plan 41
 * REQ-7) without inventing values.
 */
function pickClickstreamField(
  properties: Record<string, unknown>, // sdk-ok: boundary-parse
  key: string,
): string | null {
  const top = properties[key];
  if (typeof top === 'string' && top.trim().length > 0) return top;
  const semantic = semanticBagOf(properties);
  if (semantic) {
    const nested = semantic[key];
    if (typeof nested === 'string' && nested.trim().length > 0) return nested;
  }
  return null;
}

// ── Canonical event-property extraction (plan 144 TASK-6) ────────────────────
//
// An event's customer properties arrive in one of two shapes: flat at the top
// level (`capture(name, { … })`), or under a nested `payload` sub-object — the
// form `emitSemantic` produces (`{ semantic: true, payload: { … } }`) and that
// some `capture` callers pass directly (`{ payload: { … } }`). Both are
// preserved on the wire unchanged; the nested `payload` form is the CANONICAL
// carrier and the flat form is the compatibility projection.
//
// The two helpers below are the single extraction path. Read a lifted/semantic
// field through `pickClickstreamField` (per-key: top-level wins, else nested)
// or the nested bag through `semanticBagOf` — never re-implement the unwrap
// inline, so a new lifted field (e.g. the plan-144 decision provenance) has ONE
// place to be added, not two.

/** The nested semantic `payload` bag when present, else `null`. */
function semanticBagOf(
  properties: Record<string, unknown>, // sdk-ok: boundary-parse
): Record<string, unknown> | null { // sdk-ok: boundary-parse
  return isRecord(properties.payload) ? properties.payload : null;
}

/**
 * Fields lifted from an event's properties to named `TrackEvent` columns so
 * analytics can group by them (plan 41 / plan 144). Single source of truth: the
 * wire mapping lifts exactly this set via {@link liftClickstreamFields}, so a
 * new lifted field is added here once rather than hand-written into the mapping.
 */
const CLICKSTREAM_LIFTED_FIELDS = [
  'surface_slot_id',
  'placement_id',
  'payload_id',
  'experiment_id',
  'variant_key',
] as const;

type ClickstreamLiftedField = (typeof CLICKSTREAM_LIFTED_FIELDS)[number];

/** Resolve every {@link CLICKSTREAM_LIFTED_FIELDS} value from an event's properties. */
function liftClickstreamFields(
  properties: Record<string, unknown>, // sdk-ok: boundary-parse
): Record<ClickstreamLiftedField, string | null> {
  const out = {} as Record<ClickstreamLiftedField, string | null>;
  for (const field of CLICKSTREAM_LIFTED_FIELDS) out[field] = pickClickstreamField(properties, field);
  return out;
}

/** The lifted event origin (plan 144 TASK-10). Matches scaffold's `EventOriginSchema`. */
type EventOrigin = 'explicit' | 'automatic' | 'derived' | 'raw';

// Event names the SDK emits on its own behalf (auto-tracked lifecycle +
// derived signals), as opposed to a customer `track()` call — the input to
// origin classification.
//
// CONVERGED onto the scaffold taxonomy (plan 181 TASK-2 / REQ-8): the fixed
// names come from `SDK_CLIENT_EVENT_NAMES`, so origin classification and the
// data dictionary cannot disagree about what the platform emits. Two things
// are added on top, and both are deliberate:
//   - `SDK_AUTOMATIC_NON_EMITTED_NAMES` — names the SDK classifies as
//     automatic without emitting (today: `impression`, an interaction TYPE
//     that lands in placement_presentations.outcome). They belong to origin
//     classification, not to the event taxonomy.
//   - the prefix families, whose members are author-defined and therefore
//     unenumerable; the taxonomy declares them AS open.
const SDK_AUTOMATIC_EVENT_PREFIXES = EVENT_PREFIX_FAMILIES.map((family) => family.prefix);
const SDK_AUTOMATIC_EVENT_NAMES = new Set<string>([
  ...SDK_CLIENT_EVENT_NAMES,
  ...SDK_AUTOMATIC_NON_EMITTED_NAMES,
]);

// ── Typed platform emit surface (plan 228 TASK-4) ───────────────────────────

/**
 * Every event name on the taxonomy's `control_plane` surface — emitted via
 * {@link RevTurbineCustomerSdk.trackControlPlaneEvent}, never the platform
 * surface. The TYPE is the CP ingest enum; the runtime set below derives
 * from the taxonomy's surface field, so a scaffold surface reclassification
 * (plan 228's dogfood ruling moved `area_viewed`/`feature_gated` OUT of
 * this surface) flows through on a pin bump with no SDK edit.
 */
type ControlPlaneEventName = (typeof CONTROL_PLANE_EVENT_NAMES)[number];

/**
 * Every platform event the typed emit surface accepts: the full taxonomy
 * MINUS the control-plane surface (structural exclusion — the CP has its own
 * typed path with source classification, and a customer emitting
 * `playbook_version_deployed` would be forging RevTurbine's own product
 * telemetry). Includes the R-2 billing vocabulary: billing facts consumed
 * from Stripe must be equally emittable first-party (plan 228 R-1).
 */
export type EmittablePlatformEventName = Exclude<PlatformEventName, ControlPlaneEventName>;

const CONTROL_PLANE_EVENT_NAME_SET: ReadonlySet<string> = new Set(
  PLATFORM_EVENT_TAXONOMY.events
    .filter((entry) => entry.surface === 'control_plane')
    .map((entry) => entry.name),
);

/**
 * Runtime mirror of {@link EmittablePlatformEventName}, derived from the
 * payload-contract map so the emit surface and the taxonomy cannot drift —
 * the parity test asserts this set plus the control-plane surface IS the
 * taxonomy.
 */
export const EMITTABLE_PLATFORM_EVENT_NAMES: readonly string[] = Object.keys(
  EVENT_PAYLOAD_CONTRACTS,
).filter((name) => !CONTROL_PLANE_EVENT_NAME_SET.has(name)).sort();

/**
 * Classify an event's `origin` for the lifted column (plan 144 TASK-10 / REQ-8).
 * `derived` = an SDK-synthesized diagnostic; `automatic` = SDK-emitted lifecycle;
 * `explicit` = a customer `track()` / trigger. (`raw` is reserved for a future
 * unclassified-passthrough lane.)
 */
function classifyEventOrigin(eventType: string): EventOrigin {
  const type = normalizeEventType(eventType);
  if (type === SDK_WARNING_EVENT_TYPE) return 'derived';
  if (SDK_AUTOMATIC_EVENT_NAMES.has(type)) return 'automatic';
  if (SDK_AUTOMATIC_EVENT_PREFIXES.some((prefix) => type.startsWith(prefix))) return 'automatic';
  return 'explicit';
}

// Decision provenance lifted to named columns from the same nested payload the
// clickstream fields use (plan 144 TASK-10 / REQ-8). `decision_id` correlates
// every event caused by one decision; it's emitted by the placement lifecycle.
const PROVENANCE_LIFTED_FIELDS = ['decision_id'] as const;
type ProvenanceLiftedField = (typeof PROVENANCE_LIFTED_FIELDS)[number];

/** Resolve decision provenance from an event's properties (top-level, else nested). */
function liftProvenanceFields(
  properties: Record<string, unknown>, // sdk-ok: boundary-parse
): Record<ProvenanceLiftedField, string | null> {
  const out = {} as Record<ProvenanceLiftedField, string | null>;
  for (const field of PROVENANCE_LIFTED_FIELDS) out[field] = pickClickstreamField(properties, field);
  return out;
}

/** Wraps core sanitizeSlug with a browser-secure random fallback suffix. */
function sanitizeSlug(input: string): string {
  return coreSanitizeSlug(input, secureRandomHex(8));
}

async function sha256Base64Url(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return base64UrlFromBytes(new Uint8Array(digest));
}

function secureRandomHex(length: number): string {
  const byteLength = Math.ceil(length / 2);
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const byteHex = bytes[i].toString(16).padStart(2, '0');
    hex += byteHex;
  }
  return hex.slice(0, length);
}

function requestId(): string {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${secureRandomHex(16)}`;
}

function inferPageContext(): RevTurbinePageContext {
  if (isServer()) return {};
  return {
    url: window.location.href,
    title: document.title,
    referrer: document.referrer || undefined,
  };
}

function inferUserContext(): RevTurbineUserContext {
  return {
    id: undefined,
    custom: {},
    entitlements: {},
    usage: {},
    personalization: {},
  };
}

function evaluateSegmentPredicateForDiagnostics(
  predicate: RevTurbineConfigSegmentsItemPredicatesItem,
  traits: SdkTraits,
): RevTurbineSegmentPredicateEvaluation {
  // Narrow SdkTraits (Record<string, JsonValue>) to Trait (Record<string, string|number|boolean>)
  // by filtering out non-primitive values — matches core's Trait constraint.
  const narrowed: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(traits)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      narrowed[k] = v;
    }
  }
  return evaluatePredicateVerbose(predicate, narrowed);
}

/**
 * Basic-segment combination for diagnostics (ST-1391): predicates on the same
 * field are OR'd, fields are AND'd. `results` is `[field, matched]` per
 * predicate.
 */
function fieldGroupsMatch(results: ReadonlyArray<readonly [string, boolean]>): boolean {
  const byField = new Map<string, boolean>();
  for (const [field, matched] of results) {
    byField.set(field, (byField.get(field) ?? false) || matched);
  }
  for (const matched of byField.values()) {
    if (!matched) return false;
  }
  return true;
}

/**
 * Apply intra-dimension OR + cross-dimension AND segment matching for one
 * entitlement rule, mirroring scaffold's `segment-matching.ts` helper
 * (plan #39 REQ-8). Empty `ruleSegmentIds` means "matches all users".
 * Segments missing a `dimension_id` bucket together under `__no_dim__`,
 * preserving flat-OR back-compat for pre-PR-B exports.
 */
function matchesEntitlementRuleSegmentsForDiagnostics(
  ruleSegmentIds: readonly string[],
  userSegments: ReadonlySet<string>,
  segmentDimensionsById: ReadonlyMap<string, string>,
): boolean {
  if (ruleSegmentIds.length === 0) return true;
  const byDimension = new Map<string, string[]>();
  for (const segId of ruleSegmentIds) {
    const dim = segmentDimensionsById.get(segId) ?? '__no_dim__';
    const bucket = byDimension.get(dim) ?? [];
    bucket.push(segId);
    byDimension.set(dim, bucket);
  }
  for (const bucket of byDimension.values()) {
    if (!bucket.some((s) => userSegments.has(s))) return false;
  }
  return true;
}

/**
 * Two instances' records of the same counter, merged: each timestamp is kept
 * as often as the copy that holds it most. A record both copies share is not
 * doubled, and two presentations in the same millisecond stay two.
 */
function mergePresentationStamps(mine: readonly number[], stored: readonly number[]): number[] {
  const tally = (stamps: readonly number[]) => {
    const counts = new Map<number, number>();
    for (const stamp of stamps) counts.set(stamp, (counts.get(stamp) ?? 0) + 1);
    return counts;
  };
  const merged = tally(mine);
  for (const [stamp, count] of tally(stored)) merged.set(stamp, Math.max(merged.get(stamp) ?? 0, count));
  return [...merged.entries()].sort(([a], [b]) => a - b).flatMap(([stamp, count]) => Array<number>(count).fill(stamp));
}

function errorMessage(error: unknown): string { // sdk-ok: boundary-parse
  return error instanceof Error ? error.message : String(error);
}

/** Error codes (or Vercel mitigation values) that mean a firewall or bot challenge answered, not the key check. */
const CHALLENGE_OR_BLOCK_CODE = /challenge|block|firewall|captcha|rate_?limit/i;

/** What a 401/403 body said, read tolerantly (ST-1447, BUG-1184). */
interface RefusalEnvelope {
  code?: string;
  message?: string;
}

/**
 * Read the error envelope from a refusal body. Accepts the shapes the control
 * plane and its edge produce: `{ error: { code, message } }` (Vercel challenge,
 * apiError), `{ error: 'text' }`, and a flat `{ code, message }`. Anything else
 * (an HTML challenge page) yields no envelope.
 */
function parseRefusalEnvelope(text: string): RefusalEnvelope | undefined {
  let parsed: unknown; // sdk-ok: boundary-parse
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed)) return undefined;
  const source = isRecord(parsed.error) ? parsed.error : parsed;
  const code = typeof source.code === 'string' ? source.code : undefined;
  const message = typeof source.message === 'string'
    ? source.message
    : typeof parsed.error === 'string' ? parsed.error : undefined;
  if (code === undefined && message === undefined) return undefined;
  return { ...(code !== undefined ? { code } : {}), ...(message !== undefined ? { message } : {}) };
}

/**
 * A failed hosted-delivery step, worded for the integrator (BL-0012).
 *
 * A 401/403 reports the response body and tells a challenge or block (a
 * firewall or bot check answered before the key was read) apart from a refused
 * key (ST-1447, BUG-1184).
 */
async function playbookResponseFailure(
  stage: RevTurbinePlaybookLoadFailure['stage'],
  url: string,
  response: Pick<Response, 'status' | 'headers' | 'text'>,
): Promise<RevTurbinePlaybookLoadFailure> {
  const status = response.status;
  if (status !== 401 && status !== 403) {
    return { stage, url, status, message: `the Playbook request to ${url} failed with HTTP ${status}.` };
  }
  let body = '';
  let mitigated: string | null = null;
  // Best-effort: a response the runtime cannot read (or a minimal fetch
  // double) still yields the status-only message.
  try {
    mitigated = response.headers.get('x-vercel-mitigated');
    body = (await response.text()).trim();
  } catch {
    body = '';
  }
  const envelope = parseRefusalEnvelope(body);
  const challenged = (mitigated !== null && mitigated.length > 0)
    || (envelope?.code !== undefined && CHALLENGE_OR_BLOCK_CODE.test(envelope.code));
  const detail = envelope
    ? [envelope.code, envelope.message].filter((part): part is string => part !== undefined).join(': ')
    : body.length > 0 ? body.slice(0, 200) : '';
  const bodyNote = detail.length > 0 ? ` Response body: ${detail}` : '';
  if (challenged) {
    return {
      stage,
      url,
      status,
      message: `the request was blocked by a challenge or firewall before the key was checked (HTTP ${status}) at ${url}. `
        + 'This is not a refused key: allow the request through the firewall or bot protection in front of the control plane.'
        + bodyNote,
    };
  }
  return {
    stage,
    url,
    status,
    message: `the control plane refused the key (HTTP ${status}) at ${url}. In a browser, check that publicKey is a public `
      + 'key for this tenant (Settings → API tokens → Ingest keys) and that this page\'s origin is on its allowlist. '
      + 'On a backend, pass the tenant\'s server key as apiKey, and a tenantId only if it is that key\'s tenant.'
      + bodyNote,
  };
}

/** A failed hosted-delivery step that never got a usable response (BL-0012). */
function playbookStepFailure(
  stage: RevTurbinePlaybookLoadFailure['stage'],
  url: string | undefined,
  detail: string,
): RevTurbinePlaybookLoadFailure {
  return { stage, ...(url ? { url } : {}), message: `${detail}${url ? ` (${url})` : ''}.` };
}

/** Provenance of the admitted payload for an explicit draft request. @public */
export interface RevTurbinePlaybookDeliveryInfo {
  requested: 'draft';
  source: PlaybookSource;
  environmentId: string;
  versionId: string;
  sha256: string;
}

// A connection failure has no bearing on whether a customer-provided policy is usable.
class PlaybookTransportError extends Error {}

async function requestHostedPlaybook(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (cause) {
    throw new PlaybookTransportError(errorMessage(cause));
  }
}

interface RuntimePlaybookProvider {
  draftInfo?: RevTurbinePlaybookDeliveryInfo;
  getPlaybook(): RevTurbineConfig | undefined;
  dispose?(): void;
  hasUnreadablePayload?(): boolean;
  refresh?(explicit?: boolean): Promise<RevTurbineConfig | undefined>;
  /**
   * Why the most recent load produced no Playbook, or `undefined` after a
   * successful one (BL-0012). Only hosted delivery reports failures.
   */
  lastLoadFailure?(): RevTurbinePlaybookLoadFailure | undefined;
  /**
   * The key's tenant, when a key-authenticated delivery named one that differs
   * from the configured `tenantId` (D-49): the SDK adopts it. Undefined when
   * they agree, when none was configured, or before the first delivery.
   */
  adoptedTenantId?(): string | undefined;
  deliveryEnvironment?: DeliveryEnvironment;
}

class StaticPlaybookProvider implements RuntimePlaybookProvider {
  private readonly playbook?: RevTurbineConfig;

  constructor(playbook?: RevTurbineConfig) {
    this.playbook = playbook;
  }

  getPlaybook(): RevTurbineConfig | undefined {
    return this.playbook;
  }
}

/**
 * Server-mode launched-config provider. The primary path exchanges the public
 * token once at `/api/sdk/bootstrap`, then fetches signed manifest and bundle
 * URLs from the CDN. Every decision still evaluates locally. The legacy
 * `/api/sdk/config` endpoint remains the fail-soft fallback for any bootstrap,
 * manifest, integrity, decode, or compatibility failure.
 */
class ServerLaunchedPlaybookProvider implements RuntimePlaybookProvider {
  private readonly cancellation = new AbortController();
  readonly deliveryEnvironment: DeliveryEnvironment;
  draftInfo?: RevTurbinePlaybookDeliveryInfo;
  private warnedDraftFallback = false;
  // In-memory direct-response cache for this immutable environment, credential and intent.
  // It stays unavailable to evaluation until a current conditional read authenticates it.
  private draftRevalidation?: { etag: string; config: RevTurbineConfig; info: RevTurbinePlaybookDeliveryInfo; tenant: string };
  private verifiedDigest?: string;
  private attemptManifest?: BundleManifest;
  // A customer-supplied evaluation fallback is never an authenticated cache entry.
  private startupSeed?: RevTurbineConfig;
  private cached?: RevTurbineConfig;
  private unreadablePayload = false;
  private etag?: string;
  private lastFetchedAt = 0;
  private inFlight?: Promise<RevTurbineConfig | undefined>;
  private static readonly REFRESH_TTL_MS = 60_000;
  private static readonly MANIFEST_NOT_BEFORE_SKEW_MS = 60_000;

  constructor(
    private readonly endpoint: string,
    // The integration's configured tenant, if any (BL-0335). The public key
    // is the sole arbiter of the tenant (D-49): the delivery is authenticated
    // with the key, so the manifest's / Playbook's `tenant_id` IS the key's
    // tenant. A configured tenant that differs is warned about once and the
    // delivered tenant is adopted — never a refusal.
    private readonly tenantId: string | undefined,
    private readonly token: string,
    private readonly targetDefaults: ConfigTargetDefaults,
    private readonly trustedManifestKeys: readonly TrustedKey[],
    initialConfig?: RevTurbineConfig,
    draft = false,
    private readonly credentialKind: 'public' | 'server' = 'public',
  ) {
    if (initialConfig) this.startupSeed = withoutHostedPriceBindings(initialConfig);
    this.deliveryEnvironment = new DeliveryEnvironment(targetDefaults, draft);
    credentialDestination(endpoint);
  }

  getPlaybook(): RevTurbineConfig | undefined {
    if (this.deliveryEnvironment.failure || this.cancellation.signal.aborted) return undefined;
    return this.cached ?? this.startupSeed;
  }

  dispose(): void {
    this.cancellation.abort();
  }

  hasUnreadablePayload(): boolean {
    return this.unreadablePayload && !this.cached;
  }

  adoptedTenantId(): string | undefined {
    return this.adopted;
  }

  /** The signed-delivery failure of the current attempt, kept for the legacy step's report. */
  private cdnFailure?: RevTurbinePlaybookLoadFailure;
  private failure?: RevTurbinePlaybookLoadFailure;

  lastLoadFailure(): RevTurbinePlaybookLoadFailure | undefined {
    return this.failure;
  }

  /** The key's tenant, adopted when it differs from the configured one (D-49). */
  private adopted?: string;
  private verifiedTenant?: string;
  private continuationTenantPath?: string;
  private tenantMismatchWarned = false;

  /**
   * Compare a candidate tenant without publishing it. The first fully accepted
   * key-authenticated delivery establishes immutable tenant authority.
   */
  private observeDeliveredTenant(delivered: string | undefined): string | undefined {
    if (delivered && (this.verifiedTenant && delivered !== this.verifiedTenant
      || this.continuationTenantPath && encodeURIComponent(delivered) !== this.continuationTenantPath)) {
      this.deliveryEnvironment.refuse('environment_delivery_tenant_mismatch');
    }
    return delivered ?? this.verifiedTenant ?? this.tenantId;
  }

  /** Publish tenant authority only alongside a fully accepted payload. */
  private admitDeliveredTenant(delivered: string): void {
    this.observeDeliveredTenant(delivered);
    this.verifiedTenant = delivered;
    if (this.tenantId !== undefined && delivered !== this.tenantId) {
      if (!this.tenantMismatchWarned) {
        this.tenantMismatchWarned = true;
        console.warn(
          `[RevTurbine] tenantId ${this.tenantId} does not match the key's tenant ${delivered}; using ${delivered}`,
        );
      }
    }
    this.adopted = delivered;
  }

  /** Target defaults for a key-delivered Playbook: the key's tenant wins. */
  private deliveredTargetDefaults(tenantId: string | undefined): ConfigTargetDefaults {
    return configTargetDefaultsWithTenant(this.targetDefaults, tenantId);
  }

  async refresh(explicit = false): Promise<RevTurbineConfig | undefined> {
    if (this.cancellation.signal.aborted) return undefined;
    const now = Date.now();
    // Poll no more than once per TTL — a launched Playbook is immutable per
    // version, so intra-TTL re-fetching only wastes requests.
    if (this.cached && (this.deliveryEnvironment.draft ? !explicit : now - this.lastFetchedAt < ServerLaunchedPlaybookProvider.REFRESH_TTL_MS)) {
      return this.cached;
    }
    if (this.inFlight) return this.inFlight;
    if (this.deliveryEnvironment.draft && explicit) {
      this.deliveryEnvironment.failure = undefined;
      this.deliveryEnvironment.admitted = undefined;
      this.cached = undefined;
      this.draftInfo = undefined;
    }
    this.lastFetchedAt = now;
    const refresh = this.refreshOnce();
    this.inFlight = refresh;
    try {
      return await refresh;
    } finally {
      if (this.inFlight === refresh) this.inFlight = undefined;
    }
  }

  private async refreshOnce(): Promise<RevTurbineConfig | undefined> {
    this.attemptManifest = undefined;
    this.continuationTenantPath = undefined;
    if (this.deliveryEnvironment.failure) return undefined;
    try {
      if (this.deliveryEnvironment.draft) {
        this.cached = await this.fetchDraftConfig();
        if (this.cached) this.startupSeed = undefined;
        this.failure = undefined;
        return this.cached;
      }
      const cdnConfig = await this.fetchCdnConfig();
      if (this.cancellation.signal.aborted) return undefined;
      if (cdnConfig) {
        this.cached = cdnConfig;
        this.startupSeed = undefined;
        this.unreadablePayload = false;
        this.failure = undefined;
        return this.cached;
      }
      if (this.trustedManifestKeys.length > 0) {
        if (this.startupSeed && this.cdnFailure?.status && this.cdnFailure.status >= 500) {
          this.failure = this.cdnFailure;
          return undefined;
        }
        this.deliveryEnvironment.refuse('environment_manifest_trust_failed');
      }
      return await this.fetchLegacyConfig();
    } catch (error) {
      if (this.deliveryEnvironment.draft) {
        if (this.startupSeed && error instanceof PlaybookTransportError) {
          this.failure = playbookStepFailure('config', undefined, error.message);
          return undefined;
        }
        this.startupSeed = undefined;
        const refusal = error instanceof RevTurbineEnvironmentError ? error : new RevTurbineEnvironmentError('draft_delivery_unavailable', this.deliveryEnvironment.requested);
        this.deliveryEnvironment.failure = refusal;
        this.draftRevalidation = undefined;
        this.draftInfo = undefined;
        this.cached = undefined;
        this.failure = playbookStepFailure('config', undefined, refusal.message);
        return undefined;
      }
      if (error instanceof RevTurbineEnvironmentError) {
        this.startupSeed = undefined;
        this.cached = undefined;
        this.etag = undefined;
        this.failure = playbookStepFailure('config', undefined, error.message);
        return undefined;
      }
      // Network/parse/refusal failure — keep last-known-good; never throw.
      this.failure = playbookStepFailure('config', undefined, `the Playbook load failed: ${errorMessage(error)}`);
      return this.cached;
    }
  }

  private async fetchDraftConfig(): Promise<RevTurbineConfig | undefined> {
    const scope = this.deliveryEnvironment;
    const environment = scope.requested;
    if (!environment || environment === 'production') return scope.refuse('draft_not_allowed_in_production');
    const initial = (path: string, etag?: string) => requestHostedPlaybook(scope.playbookSelector(credentialDestination(this.endpoint + path)), {
      signal: this.cancellation.signal, ...scope.requestOptions(), credentials: 'omit',
      headers: { accept: 'application/json', authorization: `Bearer ${this.token}`, ...(etag ? { 'if-none-match': etag } : {}) },
    });
    const continuation = (url: URL) => requestHostedPlaybook(url.toString(), {
      signal: this.cancellation.signal, ...scope.requestOptions(), credentials: 'omit',
      headers: this.credentialKind === 'server'
        ? { accept: 'application/json', authorization: `Bearer ${this.token}` } : { accept: 'application/json' },
    });
    let manifest: DeliveryBundleManifest | undefined;
    let response: Response;
    const bootstrap = await initial('/api/sdk/bootstrap').catch(() => undefined);
    if (this.cancellation.signal.aborted) return undefined;
    if (bootstrap) await scope.checkResponse(bootstrap);
    if (!bootstrap || bootstrap.status === 404 || bootstrap.status >= 500) {
      if (this.trustedManifestKeys.length) {
        if (this.startupSeed && (!bootstrap || bootstrap.status >= 500)) throw new PlaybookTransportError('Signed draft delivery is unavailable.');
        scope.refuse('environment_manifest_trust_failed');
      }
      const previous = this.draftRevalidation;
      response = await initial('/api/sdk/config', previous?.etag);
      if (response.status === 304) {
        if (!previous) return scope.refuse('environment_cold_not_modified');
        if (response.headers.get('x-bundle-sha256') !== previous.info.sha256
            || response.headers.get('etag') !== previous.etag) return scope.refuse('draft_delivery_metadata_mismatch');
        confirmDraftSource(draftResponseSource(response.headers, environment), previous.info.source);
        if (this.cancellation.signal.aborted) return undefined;
        this.admitDeliveredTenant(previous.tenant);
        scope.admit(environment);
        this.draftInfo = previous.info;
        return previous.config;
      }
    } else {
      if (bootstrap.status === 304) scope.refuse('environment_cold_not_modified');
      if (!bootstrap.ok) scope.refuse('draft_delivery_unavailable');
      const body: unknown = await bootstrap.json(); // sdk-ok: boundary-parse
      if (!isRecord(body) || typeof body.manifest_url !== 'string') return scope.refuse('draft_delivery_metadata_mismatch');
      const bootSource = PlaybookSourceSchema.safeParse(body.playbook_source);
      if (!bootSource.success) return scope.refuse('draft_delivery_metadata_mismatch');
      confirmDraftSource(bootSource.data, draftResponseSource(bootstrap.headers, environment));
      const mutable = draftContinuation(this.endpoint, this.resolveDeliveryUrl(body.manifest_url), environment, this.credentialKind, this.verifiedTenant);
      let raw = body.manifest;
      let source = bootSource.data;
      if (raw === undefined) {
        const res = await continuation(mutable);
        await scope.checkResponse(res);
        if (res.status >= 500) throw new PlaybookTransportError(`Draft manifest request failed with HTTP ${res.status}.`);
        if (!res.ok) scope.refuse('draft_delivery_unavailable');
        source = draftResponseSource(res.headers, environment);
        raw = await res.json();
      }
      const parsed = DeliveryBundleManifestSchema.safeParse(raw);
      if (!parsed.success) return scope.refuse('environment_manifest_invalid');
      manifest = parsed.data;
      draftContinuation(this.endpoint, this.resolveDeliveryUrl(body.manifest_url), environment, this.credentialKind, manifest.tenant_id);
      if (manifest.runtime_abi !== RUNTIME_ABI) scope.refuse('environment_manifest_abi_unsupported');
      if (manifest.environment_id !== environment) scope.refuse('environment_delivery_mismatch');
      confirmDraftSource(source, manifest.playbook_source);
      if (!this.manifestWindowIsValid(manifest, Date.now())) scope.refuse('environment_manifest_expired');
      if (this.trustedManifestKeys.length && !(await verifyManifest(manifest, this.trustedManifestKeys)).ok) scope.refuse('environment_manifest_trust_failed');
      const immutable = draftContinuation(this.endpoint, this.resolveDeliveryUrl(manifest.active.url), environment, this.credentialKind, manifest.tenant_id, manifest);
      if (immutable.searchParams.get('credential_id') !== mutable.searchParams.get('credential_id')) scope.refuse('draft_delivery_metadata_mismatch');
      response = await continuation(immutable);
    }
    await scope.checkResponse(response);
    if (response.status >= 500) throw new PlaybookTransportError(`Draft Playbook request failed with HTTP ${response.status}.`);
    if (!response.ok) scope.refuse('draft_delivery_unavailable');
    const bytes = new Uint8Array(await response.arrayBuffer());
    const accepted = await readDraftResponse(bytes, response.headers, environment, manifest);
    if (manifest && !this.manifestWindowIsValid(manifest, Date.now())) scope.refuse('environment_manifest_expired');
    if (this.cancellation.signal.aborted) return undefined;
    const tenant = accepted.playbook.tenant_id;
    const config = deliveredConfigForRuntime(accepted.playbook, 'authenticated Playbook', this.deliveredTargetDefaults(this.observeDeliveredTenant(tenant)));
    if (!config || !tenant) return scope.refuse('environment_delivery_unreadable');
    this.admitDeliveredTenant(tenant);
    scope.admit(environment);
    this.draftInfo = { requested: 'draft', environmentId: environment, source: accepted.source, versionId: accepted.versionId, sha256: accepted.digest };
    const etag = response.headers.get('etag');
    this.draftRevalidation = !manifest && etag ? { etag, config, info: this.draftInfo, tenant } : undefined;
    if (accepted.source.kind === 'released' && !this.warnedDraftFallback) {
      this.warnedDraftFallback = true;
      warnInDevelopmentBuild('[RevTurbine] No active draft is available. Using the released Playbook (no_active_draft).');
    }
    return config;
  }

  /** Record a signed-delivery failure and report "no config" (BL-0012). */
  private cdnMiss(failure: RevTurbinePlaybookLoadFailure): undefined {
    if (failure.status === 401 || failure.status === 403) this.startupSeed = undefined;
    this.cdnFailure = failure;
    return undefined;
  }

  private async fetchCdnConfig(): Promise<RevTurbineConfig | undefined> {
    this.cdnFailure = undefined;
    const bootstrapUrl = this.deliveryEnvironment.playbookSelector(credentialDestination(`${this.endpoint}/api/sdk/bootstrap`));
    let stage: RevTurbinePlaybookLoadFailure['stage'] = 'bootstrap';
    let stageUrl = bootstrapUrl;
    let decodingScopedBundle = false;
    let decodingScopedResponse = false;
    try {
      const bootstrap = await requestHostedPlaybook(bootstrapUrl, {
        signal: this.cancellation.signal,
        ...this.deliveryEnvironment.requestOptions(),
        method: 'GET',
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${this.token}`,
        },
      });
      if (this.cancellation.signal.aborted) return undefined;
      await this.deliveryEnvironment.checkResponse(bootstrap);
      if (!bootstrap.ok) return this.cdnMiss(await playbookResponseFailure('bootstrap', bootstrapUrl, bootstrap));

      // A key-authenticated scope marker is provisional authority, never a
      // Playbook admission. Keep it across every later availability fallback.
      const bootstrapEnvironment = bootstrap.headers.get('x-rt-environment-id');
      if (bootstrapEnvironment !== null) {
        this.deliveryEnvironment.compare(bootstrapEnvironment);
        this.deliveryEnvironment.candidate = bootstrapEnvironment;
      }

      decodingScopedResponse = this.deliveryEnvironment.scoped;
      const bootstrapRaw: unknown = await bootstrap.json(); // sdk-ok: boundary-parse
      if (!isRecord(bootstrapRaw) || typeof bootstrapRaw.manifest_url !== 'string') {
        if (this.deliveryEnvironment.scoped) this.deliveryEnvironment.refuse('environment_bootstrap_invalid');
        return this.cdnMiss(playbookStepFailure('bootstrap', bootstrapUrl, 'the bootstrap response named no manifest_url'));
      }

      // The server issues `not_before` during this request, so validate against
      // a post-response clock instead of the TTL timestamp captured pre-fetch.
      stageUrl = this.resolveDeliveryUrl(bootstrapRaw.manifest_url);
      stage = 'manifest';
      if (this.deliveryEnvironment.scoped || new URL(stageUrl).searchParams.has('environment_id')) {
        this.validateContinuation(stageUrl, 'manifest');
        this.continuationTenantPath = new URL(stageUrl).pathname.split('/').pop();
      }
      const continuationEnvironment = new URL(stageUrl).searchParams.get('environment_id');
      if (continuationEnvironment !== null) {
        this.deliveryEnvironment.compare(continuationEnvironment);
        this.deliveryEnvironment.candidate = continuationEnvironment;
      }
      decodingScopedResponse = false;
      let manifest = await this.acceptManifest(bootstrapRaw.manifest, Date.now());
      if (!manifest) {
        const manifestResponse = await requestHostedPlaybook(stageUrl, {
          signal: this.cancellation.signal,
          method: 'GET',
          redirect: 'error',
          headers: { accept: 'application/json' },
        });
        await this.deliveryEnvironment.checkResponse(manifestResponse);
        if (!manifestResponse.ok) return this.cdnMiss(await playbookResponseFailure('manifest', stageUrl, manifestResponse));
        decodingScopedResponse = this.deliveryEnvironment.scoped;
        const manifestRaw: unknown = await manifestResponse.json(); // sdk-ok: boundary-parse
        decodingScopedResponse = false;
        manifest = await this.acceptManifest(manifestRaw, Date.now());
      }
      if (!manifest) {
        if (this.deliveryEnvironment.scoped) this.deliveryEnvironment.refuse('environment_manifest_invalid');
        return this.cdnMiss(playbookStepFailure(
          'manifest',
          stageUrl,
          'the bundle manifest was malformed, outside its validity window, or failed signature verification',
        ));
      }

      this.attemptManifest = manifest;
      const manifestEnvironment = 'environment_id' in manifest ? manifest.environment_id : 'production';
      this.deliveryEnvironment.compare(manifestEnvironment);
      stageUrl = this.validateContinuation(stageUrl, 'manifest', manifest.tenant_id, manifestEnvironment, manifest.active.sha256);
      stage = 'bundle';
      stageUrl = this.validateContinuation(this.resolveDeliveryUrl(manifest.active.url), 'bundle', manifest.tenant_id, manifestEnvironment, manifest.active.sha256);
      const bundleResponse = await requestHostedPlaybook(stageUrl, {
        signal: this.cancellation.signal,
        redirect: 'error',
        method: 'GET',
        headers: { accept: 'application/json' },
      });
      await this.deliveryEnvironment.checkResponse(bundleResponse);
      if (!bundleResponse.ok) return this.cdnMiss(await playbookResponseFailure('bundle', stageUrl, bundleResponse));
      const bytes = new Uint8Array(await bundleResponse.arrayBuffer());
      if (this.cancellation.signal.aborted) return undefined;
      if (bytes.byteLength !== manifest.active.byte_length || await sha256Hex(bytes) !== manifest.active.sha256) {
        if (manifestEnvironment !== 'production') this.deliveryEnvironment.refuse('environment_delivery_integrity');
        return this.cdnMiss(playbookStepFailure('bundle', stageUrl, 'the Playbook bundle failed its integrity check'));
      }
      // The bundle fetch itself may cross the activation boundary. Re-check
      // immediately before decode so even a just-expired manifest cannot
      // activate after a slow network response.
      if (!this.manifestWindowIsValid(manifest, Date.now())) {
        if (manifestEnvironment !== 'production') this.deliveryEnvironment.refuse('environment_manifest_expired');
        return this.cdnMiss(playbookStepFailure('bundle', stageUrl, 'the bundle manifest expired during the download'));
      }

      decodingScopedBundle = manifestEnvironment !== 'production';
      const text = new TextDecoder('utf-8', { fatal: decodingScopedBundle }).decode(bytes);
      const raw: unknown = JSON.parse(text); // sdk-ok: boundary-parse
      assertPlaybookPayloadReadable(raw);
      const reported = this.rawEnvironment(raw);
      if (reported !== manifestEnvironment || (isRecord(raw) && typeof raw.tenant_id === 'string' && raw.tenant_id !== manifest.tenant_id)
        || (manifestEnvironment !== 'production'
        && (!isRecord(raw) || raw.tenant_id !== manifest.tenant_id || raw.format_version !== manifest.config_version))) {
        this.deliveryEnvironment.refuse('environment_delivery_mismatch', reported);
      }
      // The signed manifest names the key's tenant; it wins over a configured
      // one (D-49), but authority is published only after payload validation.
      const accepted = deliveredConfigForRuntime(
        raw,
        'signed Playbook bundle',
        this.deliveredTargetDefaults(this.observeDeliveredTenant(manifest.tenant_id)),
      );
      if (accepted) {
        this.admitDeliveredTenant(manifest.tenant_id);
        this.deliveryEnvironment.admit(reported);
        this.verifiedDigest = manifest.active.sha256;
      } else if (manifestEnvironment !== 'production') {
        this.deliveryEnvironment.refuse('environment_delivery_unreadable');
      }
      return accepted;
    } catch (error) {
      if (error instanceof RevTurbineEnvironmentError) throw error;
      if (error instanceof PlaybookTransportError && this.trustedManifestKeys.length && this.startupSeed) throw error;
      if (decodingScopedResponse) {
        this.deliveryEnvironment.refuse(stage === 'manifest' ? 'environment_manifest_invalid' : 'environment_bootstrap_invalid');
      }
      if (decodingScopedBundle) {
        this.deliveryEnvironment.refuse('environment_delivery_unreadable');
      }
      if (error instanceof PlaybookPayloadVersionError) this.unreadablePayload = true;
      return this.cdnMiss(playbookStepFailure(stage, stageUrl, `the ${stage} step failed: ${errorMessage(error)}`));
    }
  }

  private async acceptManifest(
    raw: unknown, // sdk-ok: boundary-parse
    nowMs: number,
  ): Promise<BundleManifest | undefined> {
    // Bootstrap may name only the signed continuation; absence is not an
    // invalid manifest and must allow that tokenless request to run.
    if (raw === undefined) return undefined;
    const parsed = BundleManifestSchema.safeParse(raw);
    if (!parsed.success) {
      if (this.deliveryEnvironment.scoped || isRecord(raw)
        && (raw.manifest_version === '1.1.0' || typeof raw.environment_id === 'string')) {
        this.deliveryEnvironment.refuse('environment_manifest_invalid');
      }
      return undefined;
    }
    // Source-aware delivery is opt-in in the published producer contract.
    // ST-11568 enables that lane only after its Web dependency is ready.
    if ('playbook_source' in parsed.data) {
      this.deliveryEnvironment.refuse('environment_delivery_source_not_enabled');
    }
    const environment = 'environment_id' in parsed.data ? parsed.data.environment_id : 'production';
    this.deliveryEnvironment.compare(environment);
    if (!this.manifestWindowIsValid(parsed.data, nowMs)) {
      // A scoped refusal must not lose its scope and become an eligible
      // ordinary-production fallback when the caller omitted environmentId.
      if (environment !== 'production') {
        this.deliveryEnvironment.refuse('environment_manifest_window_invalid', environment);
      }
      return undefined;
    }
    if (this.trustedManifestKeys.length > 0) {
      const verified = await verifyManifest(parsed.data, this.trustedManifestKeys);
      if (!verified.ok) return undefined;
    }
    // Retain scope for continuation validation. Tenant authority is committed
    // with a fully validated payload, preserving the configured-tenant warning.
    this.deliveryEnvironment.candidate = environment;
    return parsed.data;
  }

  private manifestWindowIsValid(manifest: BundleManifest, nowMs: number): boolean {
    const notBeforeMs = Date.parse(manifest.not_before);
    const validationTime = notBeforeMs > nowMs
      && notBeforeMs - nowMs <= ServerLaunchedPlaybookProvider.MANIFEST_NOT_BEFORE_SKEW_MS
      ? notBeforeMs
      : nowMs;
    // Allow only bounded client/server skew at the opening edge. Expiry stays
    // strict because validationTime never moves backward from the client clock.
    return checkManifestWindow(manifest, new Date(validationTime)).ok;
  }

  private rawEnvironment(raw: unknown): string { // sdk-ok: boundary-parse — compare raw delivery metadata before canonical normalization
    if (isRecord(raw) && ('playbook_source' in raw || raw.format_version === DELIVERY_PLAYBOOK_FORMAT_VERSION)) {
      this.deliveryEnvironment.refuse('environment_delivery_source_not_enabled');
    }
    if (isRecord(raw) && typeof raw.environment_id === 'string' && raw.environment_id.length > 0) return raw.environment_id;
    if (this.deliveryEnvironment.scoped) this.deliveryEnvironment.refuse('environment_delivery_metadata_missing');
    return 'production';
  }

  private validateContinuation(url: string, stage: 'manifest' | 'bundle', tenant?: string, environment?: string, digest?: string): string {
    if (!(this.deliveryEnvironment.scoped || environment && environment !== 'production' || new URL(url).searchParams.has('environment_id'))) return url;
    const parsed = new URL(url);
    const base = new URL(this.endpoint);
    const prefix = base.pathname.replace(/\/+$/, '');
    const expected = stage === 'manifest' ? `${prefix}/api/config/manifest/` : `${prefix}/api/bundles/`;
    const parts = parsed.pathname.slice(expected.length).split('/');
    if (parsed.origin !== base.origin || parsed.username || parsed.password || parsed.hash
      || !parsed.pathname.startsWith(expected) || !parts[0]
      || (tenant !== undefined && parts[0] !== encodeURIComponent(tenant))
      || (stage === 'manifest' ? parts.length !== 1 : parts.length !== 2)
      || (environment ?? this.deliveryEnvironment.requested ?? this.deliveryEnvironment.admitted ?? this.deliveryEnvironment.candidate) !== undefined
        && parsed.searchParams.get('environment_id') !== (environment ?? this.deliveryEnvironment.requested ?? this.deliveryEnvironment.admitted ?? this.deliveryEnvironment.candidate)
      || ['environment_id', 'playbook', 'sha256', 'e', 's'].some((name) => parsed.searchParams.getAll(name).length !== 1)
      || parsed.searchParams.get('playbook') !== 'released'
      || (digest !== undefined && (parsed.searchParams.get('sha256') !== digest
        || stage === 'bundle' && parts[1] !== `${digest}.json`))) {
      this.deliveryEnvironment.refuse('environment_delivery_destination');
    }
    return url;
  }

  private resolveDeliveryUrl(url: string): string {
    const endpoint = new URL(this.endpoint);
    if (url.startsWith('//')) return new URL(url, endpoint).toString();
    if (!url.startsWith('/')) return new URL(url, `${this.endpoint.replace(/\/+$/, '')}/`).toString();

    const endpointPath = endpoint.pathname.replace(/\/+$/, '');
    const path = endpointPath && (url === endpointPath || url.startsWith(`${endpointPath}/`))
      ? url
      : `${endpointPath}${url}`;
    return new URL(path, endpoint.origin).toString();
  }

  /**
   * Record that the legacy fallback failed too (BL-0012). An auth refusal on
   * the signed delivery is the more useful report — it names the credential —
   * so it wins; otherwise the legacy failure is reported with the signed
   * delivery's reason appended.
   */
  private legacyMiss(failure: RevTurbinePlaybookLoadFailure): RevTurbineConfig | undefined {
    if (failure.status === 401 || failure.status === 403 || this.unreadablePayload) this.startupSeed = undefined;
    const cdn = this.cdnFailure;
    if (cdn && (cdn.status === 401 || cdn.status === 403)) {
      this.failure = cdn;
    } else {
      this.failure = cdn
        ? { ...failure, message: `${failure.message} The signed delivery failed first: ${cdn.message}` }
        : failure;
    }
    return this.cached;
  }

  private async fetchLegacyConfig(): Promise<RevTurbineConfig | undefined> {
    const configUrl = this.deliveryEnvironment.playbookSelector(credentialDestination(`${this.endpoint}/api/sdk/config`));
    let readingScopedPayload = false;
    try {
      const response = await fetch(configUrl, {
        signal: this.cancellation.signal,
        ...this.deliveryEnvironment.requestOptions(),
        method: 'GET',
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${this.token}`,
          // Only a CONFIGURED tenant is sent — the key's tenant once one was
          // adopted (D-49). The control plane ignores a mismatching value with
          // a warning; absent, the key names the tenant.
          ...(this.tenantId !== undefined ? { 'x-tenant-id': this.adopted ?? this.tenantId } : {}),
          ...(this.etag ? { 'if-none-match': this.etag } : {}),
        },
      });
      if (this.cancellation.signal.aborted) return undefined;
      await this.deliveryEnvironment.checkResponse(response);
      // 304 (unchanged) or any non-2xx: keep the last-known-good config. A
      // caller with no config at all fails closed at the check site.
      if (response.status === 304) {
        if (!this.deliveryEnvironment.admitted || !this.cached) this.deliveryEnvironment.refuse('environment_cold_not_modified');
        if (this.deliveryEnvironment.scoped && (response.headers.get('x-rt-environment-id') !== this.deliveryEnvironment.admitted
          || !this.verifiedDigest || response.headers.get('x-bundle-sha256') !== this.verifiedDigest)) this.deliveryEnvironment.refuse('environment_delivery_metadata_mismatch');
        if (this.cached) this.failure = undefined;
        return this.cached;
      }
      if (!response.ok) return this.legacyMiss(await playbookResponseFailure('config', configUrl, response));
      // The body is the canonical-JSON payload artifact (plan 177 TASK-5).
      // Read it as TEXT so integrity is verified over the exact received
      // bytes, not a re-serialization.
      readingScopedPayload = this.deliveryEnvironment.scoped
        || (response.headers.get('x-rt-environment-id') !== null
          && response.headers.get('x-rt-environment-id') !== 'production');
      const bytes = readingScopedPayload ? new Uint8Array(await response.arrayBuffer()) : undefined;
      const text = bytes ? new TextDecoder('utf-8', { fatal: true }).decode(bytes) : await response.text();
      // Integrity: when the server names the content address, the received
      // bytes MUST hash to it — a mismatch is a failed fetch (keep
      // last-known-good). An older control plane that doesn't address its
      // body skips the check rather than failing every fetch.
      const expectedSha = response.headers.get('x-bundle-sha256');
      if (expectedSha) {
        const actualSha = await sha256Hex(bytes ?? new TextEncoder().encode(text));
        if (actualSha !== expectedSha) {
          if (this.deliveryEnvironment.scoped || response.headers.get('x-rt-environment-id')) this.deliveryEnvironment.refuse('environment_delivery_integrity');
          return this.legacyMiss(playbookStepFailure('config', configUrl, 'the Playbook failed its integrity check'));
        }
      }
      const raw: unknown = JSON.parse(text); // sdk-ok: boundary-parse
      // Version refusal BEFORE consumption (plan 177 AC-3): a payload this
      // runtime cannot fully understand is never partially applied — the
      // throw lands in the fail-soft catch below, keeping last-known-good.
      assertPlaybookPayloadReadable(raw);
      const reported = this.rawEnvironment(raw);
      this.deliveryEnvironment.compare(reported);
      if (reported !== 'production'
        && (!isRecord(raw) || typeof raw.tenant_id !== 'string' || raw.tenant_id.trim().length === 0)) {
        this.deliveryEnvironment.refuse('environment_delivery_metadata_missing', reported);
      }
      const responseEnvironment = response.headers.get('x-rt-environment-id');
      if (responseEnvironment !== null && responseEnvironment !== reported) {
        this.deliveryEnvironment.refuse('environment_delivery_metadata_mismatch', reported);
      }
      if (reported !== 'production' && this.attemptManifest
        && (this.attemptManifest.active.sha256 !== expectedSha
          || !isRecord(raw) || raw.tenant_id !== this.attemptManifest.tenant_id
          || raw.format_version !== this.attemptManifest.config_version)) this.deliveryEnvironment.refuse('environment_delivery_mismatch', reported);
      if ((reported !== 'production' || this.deliveryEnvironment.scoped)
        && (!expectedSha || response.headers.get('x-rt-environment-id') !== reported)) {
        this.deliveryEnvironment.refuse('environment_delivery_metadata_missing', reported);
      }
      // The config response is key-authenticated, so its `tenant_id` is the
      // key's tenant and wins over a configured one (D-49).
      const delivered = isRecord(raw) && typeof raw.tenant_id === 'string' && raw.tenant_id.length > 0
        ? raw.tenant_id
        : undefined;
      const next = deliveredConfigForRuntime(
        raw,
        'GET /api/sdk/config',
        this.deliveredTargetDefaults(this.observeDeliveredTenant(delivered)),
      );
      if (this.cancellation.signal.aborted) return undefined;
      if (next) {
        if (delivered) this.admitDeliveredTenant(delivered);
        this.startupSeed = undefined;
        this.deliveryEnvironment.admit(reported);
        this.verifiedDigest = expectedSha ?? undefined;
        this.cached = next;
        this.unreadablePayload = false;
        this.etag = response.headers.get('etag') ?? undefined;
        this.failure = undefined;
      }
      return this.cached;
    } catch (error) {
      if (error instanceof RevTurbineEnvironmentError) throw error;
      if (readingScopedPayload) this.deliveryEnvironment.refuse('environment_delivery_unreadable');
      if (error instanceof PlaybookPayloadVersionError) this.unreadablePayload = true;
      return this.legacyMiss(playbookStepFailure('config', configUrl, `the Playbook could not be read: ${errorMessage(error)}`));
    }
  }
}

class ResolverBackedPlaybookProvider implements RuntimePlaybookProvider {
  private cached?: RevTurbineConfig;
  private readonly resolver: () => ConfigArtifact | Promise<ConfigArtifact>;
  private readonly targetDefaults: ConfigTargetDefaults;

  constructor(
    resolver: () => ConfigArtifact | Promise<ConfigArtifact>,
    targetDefaults: ConfigTargetDefaults,
    initialConfig?: RevTurbineConfig,
  ) {
    this.resolver = resolver;
    this.cached = initialConfig;
    this.targetDefaults = targetDefaults;
  }

  getPlaybook(): RevTurbineConfig | undefined {
    return this.cached;
  }

  async refresh(): Promise<RevTurbineConfig | undefined> {
    const next = withLocalBuiltinSegments(configArtifactForRuntime(
      await this.resolver(),
      'localRuntime.resolvers.resolvePlaybook()',
      this.targetDefaults,
    ));
    if (next) {
      this.cached = next;
    }
    return this.cached;
  }
}

class ExternalRuntimePlaybookProvider implements RuntimePlaybookProvider {
  private readonly source: RevTurbineConfigProvider;
  private readonly targetDefaults: ConfigTargetDefaults;

  constructor(
    source: RevTurbineConfigProvider,
    targetDefaults: ConfigTargetDefaults,
  ) {
    this.source = source;
    this.targetDefaults = targetDefaults;
  }

  getPlaybook(): RevTurbineConfig | undefined {
    return configArtifactForRuntime(
      resolveProviderPlaybook(this.source),
      'configProvider.getPlaybook()',
      this.targetDefaults,
    );
  }

  async refresh(): Promise<RevTurbineConfig | undefined> {
    const refreshed = await this.source.refresh?.();
    return configArtifactForRuntime(
      refreshed ?? resolveProviderPlaybook(this.source),
      'configProvider.refresh()',
      this.targetDefaults,
    );
  }
}

/**
 * The core RevTurbine customer-facing SDK.
 *
 * Provides methods for:
 * - **Identity** — `identify()`, `resetIdentity()`
 * - **Placements** — `registerPlacement()`, `getPlacementDecision()`, `getPlacement()`
 * - **Entitlements** — `checkEntitlement()`, `updateUsage()`
 * - **Trials** — `getTrialStatus()`
 * - **Events** — `track()` / `capture()` (generic lane; platform-name
 *   collisions are namespaced), `emitPlatformEvent()` (typed platform lane,
 *   contract-validated payloads)
 * - **Interactions** — `trackTreatmentInteraction()`, `dismiss()`, `convert()`
 * - **Context** — `setUserContext()`, `setPageContext()`, `refreshPageContext()`
 *
 * @example
 * ```ts
 * import { initRevTurbine } from '@revturbine/sdk';
 *
 * const session = await initRevTurbine({
 *   publicKey: 'rtk_…',
 *   mode: 'react',
 *   user: { id: 'user_123' }, // required: the signed-in user's stable id
 * });
 *
 * session.identify('user_123', { plan_handle: 'pro' });
 * const branding = session.sdk.getBranding();
 * ```
 */
export class RevTurbineCustomerSdk {
  /**
   * The tenant the integration passed at init, if any. Optional since BL-0335:
   * with a public key the tenant is read from the launched Playbook instead —
   * see the `tenantId` getter.
   */
  private readonly configuredTenantId?: string;
  /**
   * Stable namespace for everything the SDK keys LOCALLY — storage keys,
   * cache/cap keys, generated placement ids. It is the configured tenant id
   * when one was passed (so existing integrations keep every persisted key
   * byte-for-byte), else a hash of the public key. It never changes during a
   * session, unlike `tenantId`, which a key-only integration learns only once
   * the Playbook loads.
   */
  private readonly tenantNamespace: string;
  /** The browser credential — `publicKey`, the only name it arrives under. */
  private readonly publicKey: string;
  /** Bearer for `/api/track`: the public key, or on a backend the server key (see resolveSdkDeliveryCredential). */
  private readonly ingestBearer: string;
  /**
   * True when the integration supplied a real `publicKey`, as opposed to the
   * local-only placeholder. (It no longer gates the anonymous beacon: since
   * 0.16.0 keyed installs send `sdk_init` too.)
   */
  private readonly ingestKeyConfigured: boolean;
  private readonly configuredEnvironmentId: string;
  private get environmentId(): string {
    return this.configProvider?.deliveryEnvironment?.admitted ?? this.configuredEnvironmentId;
  }
  private disposed = false;
  private clientContextGeneration = 0;
  private readonly contextScopeWarnings = new Set<string>();
  private readonly unboundPriceWarnings = new Set<string>();
  private pendingUserReady?: Promise<void>;
  private settlePendingUser?: () => void;
  private readonly locale?: string;
  // Caller-declared test traffic (plan 164) — stamps `test: true` on every
  // emitted event; analytics default-exclude those rows.
  private readonly testTraffic: boolean;
  private readonly analyticsEnabled: boolean;
  private readonly anonymousTelemetryEnabled: boolean;
  /** The app's own sinks for the anonymous init / error events (0.16.0). */
  private readonly sdkTelemetryProviders: SdkTelemetryProvider[] = [];
  /** Providers that already warned this session (one warning each). */
  private readonly warnedTelemetryProviders = new Set<SdkTelemetryProvider>();
  // Preview/example render (docs, playground) — suppresses the keyless init beacon.
  private readonly previewMode: boolean;
  // Behavior-telemetry consent (plan 144 TASK-8). Mutable — `setTelemetryConsent`
  // flips it at runtime with no remount (REQ-12).
  private telemetryConsent: TelemetryConsent;
  private readonly telemetryCounters: TelemetryCounters = createTelemetryCounters();
  private readonly maxBatchSize: number;
  private readonly flushIntervalMs: number;
  private flushTimer?: ReturnType<typeof setInterval>;
  private readonly batchingTeardown: Array<() => void> = [];
  private anonTelemetryNoticeShown = false;
  private trialProviderNoticeShown = false;
  private piiRedactionWarned = false;
  private readonly endpoint: string;
  private readonly runtimeMode: RevTurbineRuntimeMode;
  private readonly endpointOverrides: Partial<RevTurbineEndpointOverrides>;
  private readonly localRuntime?: RevTurbineLocalRuntimeOptions;
  private readonly localStorageKey: string;
  private readonly mode: RevTurbineSdkMode;
  private readonly policy: Required<RevTurbineContextPolicy>;
  private readonly extensionEnabled: boolean;
  private readonly placementBehaviorOverrides: Partial<RevTurbinePlacementBehaviorFlags>;
  private readonly entitlementMerge: EntitlementMergeOptions | undefined;
  /** Entries from an app-registered entitlement provider (D-61 mirroring), from the last provider resolution. */
  private appProviderEntitlements: Record<string, EntitlementResult> = {};
  /** Plan from an app-registered plan provider (D-61) — wins over the user-context plan, as on the server. */
  private appProviderPlanHandle: string | undefined;
  private appProviderAddons: UserContextInput['addons'];
  private appProviderBillingPeriod: NonNullable<ResolvedProviderContext['plan']>['billingPeriod'];
  /** Usage from an app entitlement provider (D-61), fed into the evaluation as on the server. */
  private appProviderUsage: Record<string, number> = {};
  /** Segment membership from an app segment provider (D-61), as a server runtime sees it. */
  private appProviderSegments: string[] = [];
  private readonly reportedUnknownEntitlements = new Set<string>();
  private derivedPlacementBehaviorMemo: {
    config: RevTurbineConfig | undefined;
    flags: RevTurbinePlacementBehaviorFlags;
  } | null = null;
  private readonly providerFailureSlotBehavior: RevTurbineProviderFailureSlotBehavior;
  private readonly uiPathResolvers: RevTurbineUiPathResolverMap;
  private readonly checkoutSelection?: RevTurbineCheckoutSelectionResolver;
  private checkoutSelectionWarningIssued = false;
  private readonly serverActions: ServerActionMap;
  private unbridgeUiPathCtaResolvers: () => void = () => {};
  private unregisterBuiltinSnoozeResolver: () => void = () => {};
  private unregisterServerActionResolvers: () => void = () => {};
  private readonly persistentStore: RevTurbineStorage;
  private readonly sessionStore: RevTurbineStorage;
  /**
   * Per-instance event correlation id, carried on the event envelope next to
   * the user id. It is NOT an identity: it is random per SDK instance, never
   * persisted, and never stands in for a user id anywhere.
   */
  private readonly correlationId: string;
  private readonly sessionId: string;
  /** Set once the user-scoped runtime (storage hydration, Playbook load, telemetry) has started. */
  private userRuntimeStarted = false;
  private userRequiredDiagnostic?: RevTurbineUserRequiredDiagnostic;
  private readonly reportedUserRequiredEntryPoints = new Set<string>();
  private readonly decisionCache = new Map<string, CacheEntry<RevTurbinePlacementDecision>>();
  /**
   * `output_id` → the placement it was decided for, plus the attribution fields
   * the interaction path needs.
   *
   * The public `dismiss()` / `snooze()` / `convert()` take an **output** id,
   * while every terminal-state write is keyed by the **placement** id. Without
   * this index those three methods cannot reach the interaction path at all,
   * which is why `convert()` only ever emitted an event (plan 233 TASK-14).
   *
   * It outlives the decision cache deliberately. A conversion is confirmed after
   * the user comes back from a checkout redirect, long after a 60-second
   * decision TTL has expired and often in a fresh page load — so this persists,
   * and is bounded so a long session cannot grow it without limit.
   */
  private readonly outputPlacementIndex = new Map<string, OutputPlacementRef>();
  private readonly outputPlacementIndexLimit = 200;
  private readonly interactionState = new Map<string, InteractionState>();
  private readonly defaultDecisionTtlMs = 60_000;
  private readonly defaultDismissCooldownMs = 24 * 60 * 60 * 1000;
  /**
   * Default dismiss cooldown window — 7 days, matching the engine's
   * `cooldown_after_dismiss_days` default. Applied to `dismiss` when the
   * payload supplies neither `cooldown_ms` nor `caps.cooldown_days` (an
   * authored `0` means no cooldown). A bare `cta_clicked` starts none
   * (ST-1696). Replaces the legacy 24h dismiss window.
   */
  private readonly dismissCooldownDefaultMs = 7 * 24 * 60 * 60 * 1000;
  private readonly defaultRemindLaterMs = 60 * 60 * 1000;
  private readonly defaultUsageWarningPercent = 80;
  private readonly defaultTrialExpiringDays = 3;
  private readonly events: CapturedEnvelope[] = [];
  private readonly assignmentReferences = new WeakMap<RevTurbineEventOptions, CapturedReference>();
  private readonly placements = new Map<string, RevTurbinePlacementRecord>();
  private readonly syncedSurfaceSlotFingerprints = new Map<string, string>();
  private userContext: HeldUserContext;
  private contextRevision = 0;
  // Assignment-fact state (plan 224 TASK-8): declarations gate emission; the
  // key set dedupes per context revision — cleared on every revision change.
  private assignmentFactDeclarationsByHandle: ReadonlyMap<string, ExperimentAssignmentFactDeclaration> = new Map();
  private readonly emittedAssignmentFactKeys = new Set<string>();
  private emittedAssignmentFactRevision?: string;
  private providerResolutionController = new AbortController();
  private lastEffectiveContext?: EffectiveUserContextResolution & {
    readonly userContext: Readonly<HeldUserContext>;
  };
  /**
   * The effective segment memberships from the most recent provider
   * resolution — resolved provider segments ∪ locally evaluated segments.
   * Stamped onto every event envelope as `segment_ids`, exactly as
   * `experiment_assignments` is stamped (plan 228 TASK-4 / REQ-11a), so
   * segment cuts read as-of-event truth instead of requiring a config join.
   */
  private lastEffectiveSegmentIds: readonly string[] = [];
  /**
   * The effective segment HANDLES at the last resolution — the provider
   * context's `segmentSlugs`: scaffold's `evaluateSegments` output plus any
   * hosted-resolved slugs. The analytics join key the interaction lane sends
   * as `segment_handles` (plan 282 TASK-9; Kent, 2026-09-29). Kept apart from
   * `lastEffectiveSegmentIds`, which mixes minted ids into those handles and
   * stamps the envelope's legacy `segment_ids` (BL-0462 owns that name).
   */
  private lastEffectiveSegmentHandles: readonly string[] = [];
  /**
   * The minted segment ids a hosted context supplied at the last resolution
   * (`resolved.segments.segmentIds`) and nothing else — never the evaluated
   * handles. Telemetry only, sent as the interaction lane's `segment_ids`;
   * `undefined` when no hosted context supplied any, so local mode omits the
   * key entirely.
   */
  private lastHostedSegmentIds?: readonly string[];
  private pageContext: RevTurbinePageContext;
  /**
   * Secure per-user client token (`rt_client_`, plan 157). Minted by the
   * customer's backend and handed to the SDK. Used as a bearer for
   * client-context reads and explicitly authorized email-type synchronization.
   * Held in memory, outside storage, URLs and logs.
   */
  private clientContextToken?: string;
  /**
   * App-supplied minter for the token above (plan 191 Q-6). Its presence is
   * what turns client-context enrichment from "the app must call an
   * undocumented method" into an automatic loop.
   */
  private readonly clientSessionProvider?: RevTurbineClientSessionProvider;
  private emailTypeIntent?: { value: EmailType; environment?: string };
  private emailTypeHintSource?: EmailTypeHintState['source'];
  private emailTypeHintDisabledToken?: string;
  private emailTypeRetry?: { environment: string; at: number };
  private clientContextRequest?: { task: Promise<void>; generation: number; environment?: string; token?: string };

  /**
   * The `traits:server` provider (plan 165 TASK-4), auto-wired on the first
   * successful client-context fetch and fed EXCLUSIVELY from the
   * token-authenticated response — never from app-assertable input (plan 157
   * client-session token model).
   */
  private serverUserContextProvider?: ServerUserContextProvider;
  /**
   * `computeUserContextHash` of the last applied server context. A subsequent
   * fetch whose evaluation-relevant inputs hash the same is dropped, skipping a
   * redundant segment re-evaluation.
   */
  private lastServerContextHash?: string;
  /**
   * The plan move an optimistic `convert()` made ahead of the server (BL-0004),
   * held only until a `client-context` read stops reporting the old plan. See
   * {@link dropStalePostConversionPlan}.
   */
  private pendingConversionPlan?: { from?: string; to: string };
  private usageBalances: UsageBalances = {};
  private localDecisionsByPlacementId = new Map<string, RevTurbinePlacementDecision>();
  private localEntitlementsByHandle = new Map<string, EntitlementResult>();
  private localUserContextsByUserId = new Map<string, UserTargetingContext>();
  /**
   * The SDK-held trial status — written ONLY by the server-delivered /
   * SDK-derived sources (`localRuntime.initialData.trialStatus`, `hydrate()`,
   * `getTrialStatus()`, `setTrialInstances()`), always through
   * {@link writeTrialStatus}. Readers never read it directly: they read
   * {@link resolveTrialView}, which weighs it against the app-supplied
   * `userContext.trial` (BL-0403).
   */
  private localTrialStatus: RevTurbineTrialContext = { in_trial: false };
  /**
   * Trial write clock (BL-0403). Each source of trial state stamps the next
   * tick when it changes the trial; {@link resolveTrialView} picks the
   * source with the later stamp. `0` = that source has never written.
   */
  private trialWriteClock = 0;
  /** Tick of the last {@link localTrialStatus} write; `0` = never supplied. */
  private trialStatusWrittenAt = 0;
  /** Tick of the last change to `userContext.trial`; `0` = never supplied. */
  private contextTrialWrittenAt = 0;
  private readonly qualifierEpisodes = new Map<string, { active: boolean; counts: Record<string, number>; startedAt?: number }>();
  private readonly presentationCapsByKey = new Map<string, PresentationCapState>();
  /**
   * The winner each slot holds for a caller that draws its own UI, keyed by
   * registered placement id (DEC-11935). A winner in here has been counted
   * once; the slot keeps it, uncounted and ungated by its own record, until a
   * decision for the slot returns a different winner or none, or the user
   * changes. In memory only: a page load is a new presentation.
   */
  private readonly appDrawnWinners = new Map<string, PlacementOutput>();
  /** With render reporting on: visible app-drawn decisions not yet reported as rendered. */
  private readonly unreportedAppDrawnDecisions = new Map<string, RevTurbinePlacementDecision>();
  private presentationCapHistory: { key: string; history: PresentationCapHistory } | null = null;
  private presentationCapSettingsMemo: { config: RevTurbineConfig | undefined; settings: PresentationCapSettings | null } | null = null;
  private sessionStartedAtMs: number | null = null;
  private readonly usageLimitByEntitlement = new Map<string, { limit: number; warningPercent: number }>();
  private readonly usageTokenPrefixByEntitlement = new Map<string, string>();
  /**
   * When the app last supplied each value in this session, by `custom:<key>`
   * or `usage:<entitlement handle>` (ST-11960). The clock is this SDK's own at
   * receipt; a value restored from storage or delivered by the control plane
   * has no entry, so its age is unknown.
   */
  private readonly appValueReceivedAt = new Map<string, number>();
  private readonly segmentIdsByPredicateField = new Map<string, Set<string>>();
  private readonly configuredSegmentsById = new Map<string, RevTurbineConfigSegmentsItem>();
  private readonly dirtySegmentIds = new Set<string>();
  private readonly segmentMembershipBySegmentId = new Map<string, boolean>();
  private segmentMembershipUserId?: string;
  private readonly trialTriggerHistory = new TrialTriggerHistory();
  private readonly configProvider?: RuntimePlaybookProvider;
  private readonly branding?: BrandingConfig;
  private colorScheme: 'light' | 'dark';
  // Not readonly: `setApiBranding` replaces it when the SDK fetches the
  // branding-API rung itself (plan 184 `fetchThemeOverride`), so `getBranding()`
  // and the React theme context resolve from the same value.
  private apiBranding?: BrandingConfig;
  // Lazily (re)built config-driven placement resolver (plan 159 TASK-4).
  // Cached BY CONFIG REFERENCE: Server mode fetches/revalidates the config
  // asynchronously, so a constructor-time build would be permanently stale —
  // the cache invalidates whenever configProvider hands back a new object.
  private cachedPlacementResolver?: NonNullable<RevTurbineLocalRuntimeResolvers['getPlacementDecision']>;
  private cachedPlacementResolverConfig?: RevTurbineConfig;
  // Playbook load bookkeeping (BL-0177). `config_unavailable` means two
  // different things and callers could not tell them apart: the config is still
  // in flight (retriable — a later decision succeeds) or no config is coming
  // (terminal for now). These three fields are the whole distinction.
  private playbookLoadInFlight: Promise<void> | null = null;
  private playbookLoadAttempted = false;
  private playbookAdmissionRefused = false;
  // BL-0012: why the Playbook did not load, and which failures were already
  // reported, so a refresh loop warns once per distinct failure.
  private credentialFailure?: RevTurbinePlaybookLoadFailure;
  private readonly warnedPlaybookFailures = new Set<string>();
  private readonly playbookSettleListeners = new Set<() => void>();
  // Injectable so the post-bound retry path is testable (BL-0179). See
  // `setPlaybookWaitBoundMs`.
  private playbookWaitMs = DEFAULT_PLAYBOOK_WAIT_MS;
  private sdkDisabledByProviderFailure = false;
  private sdkDisabledReason?: string;
  readonly providerRegistry: DomainProviderRegistry;
  readonly placementTypeRegistry: PlacementTypeRegistry;
  readonly impressionHistory: ImpressionHistory;

  constructor(options: RevTurbineInitOptions) {
    if (options.playbook !== undefined) {
      if (options.playbook !== 'draft' && options.playbook !== 'launched') throw new RevTurbineEnvironmentError('invalid_playbook_selector');
      if (options.runtimeMode === RuntimeMode.LocalOnly) throw new RevTurbineEnvironmentError('playbook_selector_not_supported_locally');
      if (options.playbook === 'draft') {
        const environment = classifyEnvironmentId(options.environmentId);
        if (environment.environmentIdDefaulted || environment.environmentId === 'production') throw new RevTurbineEnvironmentError('draft_not_allowed_in_production');
        if (!ProductKeyEnvironmentIdSchema.safeParse(environment.environmentId).success) throw new RevTurbineEnvironmentError('environment_invalid');
        const target = new URL(credentialDestination(options.endpoint ?? DEFAULT_HOSTED_ENDPOINT));
        if (target.search || (target.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname))) throw new RevTurbineEnvironmentError('environment_delivery_destination');
        if (!resolveSdkDeliveryCredential(options) || options.configProvider || resolvePlaybookResolver(options.localRuntime?.resolvers)) {
          throw new RevTurbineEnvironmentError('draft_requires_connected_delivery', environment.environmentId);
        }
      }
    }
    this.configuredTenantId = hasValue(options.tenantId) ? options.tenantId : undefined;
    // BL-0335: `tenantId` is optional only because the public key names the
    // tenant through the control plane. `local_only` makes no such round trip,
    // so there it stays required (`initRevTurbine` defaults it to 'local' when
    // a `localRuntime.playbook` is supplied, before this runs).
    if (this.configuredTenantId === undefined && options.runtimeMode === RuntimeMode.LocalOnly) {
      throw new Error(
        '[RevTurbine] `tenantId` is required in `local_only` mode: there is no control-plane round trip '
          + 'for the public key to identify the tenant. Pass `tenantId`, or supply `localRuntime.playbook` '
          + '(the SDK then defaults it).',
      );
    }
    this.publicKey = resolveBrowserPublicKey(options) ?? '';
    this.ingestBearer = resolveSdkDeliveryCredential(options)?.token ?? '';
    this.ingestKeyConfigured = hasValue(options.publicKey);
    // On a backend the server key identifies the tenant just as a public key
    // does (only its hash ever reaches a storage key).
    this.tenantNamespace = resolveTenantNamespace(this.configuredTenantId, this.publicKey || this.ingestBearer);
    this.configuredEnvironmentId = normalizeEnvironmentId(options.environmentId);
    this.locale = options.locale?.trim() || undefined;
    this.testTraffic = options.test === true;
    this.analyticsEnabled = options.analytics !== false;
    this.anonymousTelemetryEnabled = options.anonymousTelemetry !== false;
    for (const provider of options.sdkTelemetryProviders ?? []) {
      if (provider && typeof provider.send === 'function') this.sdkTelemetryProviders.push(provider);
    }
    this.previewMode = options.previewMode === true;
    // Default `granted` so an integration with no `telemetry` option is
    // unchanged (AC-21). `anonymousTelemetry` above stays separate (REQ-13).
    this.telemetryConsent = options.telemetry?.consent ?? 'granted';
    this.maxBatchSize = Math.max(1, options.eventBatching?.maxBatchSize ?? DEFAULT_EVENT_BATCH_SIZE);
    this.flushIntervalMs = Math.max(0, options.eventBatching?.flushIntervalMs ?? DEFAULT_EVENT_FLUSH_INTERVAL_MS);
    this.endpoint = (options.endpoint ?? DEFAULT_HOSTED_ENDPOINT).replace(/\/$/, '');
    this.runtimeMode = options.runtimeMode ?? RuntimeMode.Server;
    this.endpointOverrides = options.endpointOverrides ?? {};
    this.localRuntime = options.localRuntime;
    this.clientSessionProvider = options.clientSession;
    this.branding = options.branding;
    this.colorScheme = options.colorScheme ?? 'light';
    this.apiBranding = options.apiBranding;
    this.configProvider = this.resolveConfigProvider(options);
    // BL-0012: a hosted init with no public key can never fetch a Playbook.
    // Say so at init instead of answering `config_unavailable` forever.
    if (!this.configProvider && this.runtimeMode !== RuntimeMode.LocalOnly) {
      this.credentialFailure = {
        stage: 'credentials',
        message: hasValue(options.apiKey)
          ? 'no publicKey was supplied, so the hosted Playbook cannot be fetched. apiKey is the secret server key '
            + 'and is never sent from a browser; pass your public key as publicKey.'
          : 'no key was supplied, so the hosted Playbook cannot be fetched. In a browser pass your public key as '
            + 'publicKey; on a backend pass the server key as apiKey; or supply localRuntime.playbook for local mode.',
      };
      this.warnPlaybookLoadFailure(this.credentialFailure);
    }
    this.localStorageKey =
      options.localRuntime?.storageKey ?? `revturbine:${this.tenantNamespace}:local-runtime`;
    this.mode = options.mode ?? DEFAULT_SDK_MODE;
    this.policy = {
      inferUser: options.contextPolicy?.inferUser ?? true,
      inferPage: options.contextPolicy?.inferPage ?? true,
      routerAutoTrack: options.contextPolicy?.routerAutoTrack ?? true,
    };
    this.extensionEnabled = Boolean(options.extension?.enabled);
    // Plan 174 TASK-2 (F-72): flags derive from the loaded Playbook at read
    // time (see the placementBehavior getter); only explicit options pin them.
    this.placementBehaviorOverrides = { ...options.placementBehavior };
    this.entitlementMerge = options.entitlementMerge;
    this.providerFailureSlotBehavior = options.providerFailureSlotBehavior ?? 'invisible';
    this.uiPathResolvers = sanitizeUiPathResolverMap(options.uiPathResolvers, 'RevTurbineInitOptions.uiPathResolvers');
    this.checkoutSelection = typeof options.checkoutSelection === 'function' ? options.checkoutSelection : undefined;
    this.serverActions = sanitizeServerActionMap(options.serverActions);
    this.persistentStore = resolvePersistentStorage(options.persistentStorage);
    this.sessionStore = resolveSessionStorage(options.sessionStorage);
    // BL-0352: the `user` option is a browser entry point like identify(), so
    // a plain-JS caller's server-assigned keys are dropped here too (reported
    // once the SDK can emit warnings, below).
    // A plain-JS caller can omit `user` or pass a non-object; the type forbids
    // it, the runtime must still not throw (ST-1416).
    // 0.16.0: `user` may be a promise of the user. While it is pending the SDK
    // is in the disabled state with no diagnostic (the user is on its way, not
    // missing); the settled value is applied by `identify()` below.
    const userOption = options.user;
    const pendingUserPromise = isThenable(userOption) ? userOption : undefined;
    const initUserInput: RevTurbineUserContext = !isThenable(userOption) && userOption && typeof userOption === 'object' ? userOption : {};
    const initUser = withoutServerAssignedKeys(initUserInput);
    this.userContext = {
      usage: {},
      ...(this.policy.inferUser ? inferUserContext() : {}),
      ...normalizeEmailType(initUser.accepted),
      ...(initUser.accepted.addons === undefined ? {} : { addons: validatePurchasedAddons(initUser.accepted.addons) }),
    };
    this.captureEmailTypeIntent(initUser.accepted);
    // ST-1416: identity comes only from `user.id`. A blank or non-string id is
    // not an identity (the plain-JS caller's `''`, `'   '`, `42`), so it is
    // dropped here and the SDK stays disabled until `identify()` supplies one.
    if (!hasValue(this.userContext.id)) {
      this.userContext = { ...this.userContext, id: undefined };
    }
    // BL-0403: an init `user.trial` is app-supplied trial state. Stamped here,
    // BEFORE `hydrateLocalRuntimeState()` below, so an
    // `initialData.trialStatus` supplied alongside it is the newer write and
    // wins (see {@link resolveTrialView}).
    if (isRecord(this.userContext.trial)) {
      this.contextTrialWrittenAt = ++this.trialWriteClock;
    }
    this.pageContext = {
      ...(this.policy.inferPage ? inferPageContext() : {}),
      ...(options.page || {}),
      tags: ensureArray(options.page?.tags),
    };
    this.correlationId = requestId();
    // ST-1416: a user with a non-empty id is required in every runtime mode
    // (a Playbook can only be evaluated against a UserContext, and anonymous
    // users never receive one). Without it the SDK is disabled — no network,
    // no evaluation, no user-scoped storage — and says so once. It never
    // throws into the host app.
    // A missing user (omitted, null, blank id) is an error. A pending user
    // promise is not: it is reported only if it settles without a user.
    if (this.identifiedUserId === undefined && !pendingUserPromise) this.reportUserRequired('init');
    this.reportServerAssignedContextKeys('init', initUser.dropped);
    this.sessionId = requestId();
    this.providerRegistry = new DomainProviderRegistry();
    registerStaleTokenReader(this, () => this.staleContentTokens());
    this.noteAppSuppliedValues(initUser.accepted);
    registerPlacementProviderReader(this, async () => {
      const input = this.providerResolutionInput();
      const providers = await this.providerRegistry.resolveAll(input);
      input.signal.throwIfAborted();
      return providers;
    });
    const configuredDomainProviders = [...(options.domainProviders ?? [])];
    this.placementTypeRegistry = new PlacementTypeRegistry();
    this.impressionHistory = new ImpressionHistory({
      store: new BareClickBlindImpressionStore({
        storage: this.persistentStore,
        tenantId: this.tenantNamespace,
      }),
      userId: this.identifiedUserId ?? '',
    });
    applyPlacementRegistrySeed(this.placementTypeRegistry);
    const experimentProviders = configuredDomainProviders.filter(
      (provider): provider is ExperimentAssignmentProvider => provider.domain === 'experiments',
    );
    for (const provider of configuredDomainProviders) {
      if (provider.domain !== 'experiments') this.providerRegistry.register(provider);
    }
    if (experimentProviders.length > 0) {
      this.providerRegistry.register(createCompositeExperimentProvider(experimentProviders, {
        timeoutMs: options.experimentProviderTimeoutMs,
      }));
    }
    // Assignment-fact declarations (plan 224 TASK-8): provider-carried
    // metadata first, explicit init declarations last so they win per handle.
    this.assignmentFactDeclarationsByHandle = collectAssignmentFactDeclarations(
      experimentProviders,
      options.experimentAssignmentFacts,
    );
    this.warnOnUiPathResolverCoverageGaps();
    // Plan 174 TASK-1 (F-70): init-supplied resolvers drive runtime CTA
    // dispatch; explicit registerCtaResolver() registrations keep precedence.
    this.unbridgeUiPathCtaResolvers = bridgeUiPathResolversIntoRegistry(this.uiPathResolvers);
    // Plan 174 TASK-6 / Q-5: authored `snooze` dispatches to the remind-later
    // verb by default; registered after the bridge so a customer resolver wins.
    this.unregisterBuiltinSnoozeResolver = registerBuiltinSnoozeResolver((outputId, seconds) => {
      void this.snooze(outputId, seconds);
    });
    // Plan 176: server-owned mutations use the same CTA dispatch path, after
    // customer uiPathResolvers and built-ins so those existing registrations
    // keep precedence. A successful response merges server-authoritative
    // context and notifies mounted decisions through setUserContext().
    // BL-0352 / BL-0381: the handler's `UserContextInput` may echo
    // server-assigned fields (seat_type_handle, activity_score,
    // builtin_dimensions) back from the backend. The handler is app code, so
    // the echo is still browser-asserted; they are dropped silently here — a
    // backend echo is not a caller mistake worth a warning.
    this.unregisterServerActionResolvers = registerServerActionResolvers(this.serverActions, {
      applyUserContext: (context) => this.setUserContext(withoutServerAssignedKeys(context).accepted as RevTurbineUserContext), // sdk-ok: boundary-parse — generated UserContextInput is the public handler contract
      // @revturbine-graph source:revturbine-sdk-internal:web-sdk/customer-side.ts#uiPathResolver.trackResult
      trackResult: (context, success, error) => this.trackServerActionClick(context, success, error),
    });
    // ST-1416: everything below that reads user-scoped storage, loads the
    // Playbook or talks to the network waits for an identified user. With one
    // it runs here, in its original order; without one it runs on the first
    // valid `identify()` instead (see {@link startUserRuntime}).
    const identifiedAtInit = this.identifiedUserId !== undefined;
    if (identifiedAtInit) {
      this.userRuntimeStarted = true;
      this.hydrateUserScopedRuntime();
    }

    if (isBrowser() && this.policy.routerAutoTrack) {
      this.installRouteTracking();
    }

    if (isBrowser() && this.extensionEnabled) {
      this.installBridge();
    }

    if (identifiedAtInit) this.emitUserRuntimeStartEvents();

    // Plan 95 TASK-6: time-interval + page-unload flushing so buffered
    // clickstream events reach /api/track even in low-volume sessions.
    this.startEventBatchFlushing();
    if (identifiedAtInit) this.startUserRuntimeTelemetry();

    if (pendingUserPromise) this.awaitPendingUser(pendingUserPromise);
  }

  /**
   * The token of the user promise this SDK is still waiting on, or `undefined`
   * when none is pending. Any explicit identity change ({@link identify},
   * {@link reset}) and {@link dispose} clear it, so a late settlement is ignored.
   */
  private pendingUserToken?: object;

  /**
   * Apply a `user` promise (0.16.0). A valid result is exactly an `identify()`
   * with that user; a missing or blank id, or a rejection, is the loud
   * `user_id_required` error and the SDK stays disabled. Never throws.
   */
  private awaitPendingUser(promise: RevTurbineInitUserPromise): void {
    const token = {};
    this.pendingUserReady = new Promise((resolve) => { this.settlePendingUser = resolve; });
    this.pendingUserToken = token;
    const isCurrent = (): boolean => this.pendingUserToken === token;
    promise.then(
      (user) => {
        if (!isCurrent()) return;
        this.pendingUserToken = undefined;
        this.settlePendingUser?.();
        const id: unknown = isRecord(user) ? user.id : undefined; // sdk-ok: boundary-parse — a promise from plain JS can resolve to anything
        if (!hasValue(id)) {
          this.reportUserRequired('init', {
            context: 'user_promise_resolved_blank',
            detail: 'the user promise resolved without a non-empty user id.',
          });
          // Pending became the loud error state: mounted gates re-evaluate.
          this.fireUserContextListeners();
          return;
        }
        const { id: _id, ...context } = user;
        this.identify(id, context);
      },
      (reason: unknown) => { // sdk-ok: boundary-parse — a rejection can be any value
        if (!isCurrent()) return;
        this.pendingUserToken = undefined;
        this.settlePendingUser?.();
        const detail = reason instanceof Error ? reason.message : String(reason);
        this.reportUserRequired('init', {
          context: 'user_promise_rejected',
          detail: `the user promise rejected: ${detail}`,
        });
        this.fireUserContextListeners();
      },
    );
  }

  /**
   * The identified user's id, or `undefined` when the SDK has none (ST-1416).
   * A blank / whitespace-only / non-string id is not an identity. This is the
   * ONE place the SDK decides whether it has a user; the disabled state, the
   * storage keys and every network path derive from it.
   */
  private get identifiedUserId(): string | undefined {
    const id: unknown = this.userContext.id; // sdk-ok: boundary-parse — plain-JS callers can put any value here
    return hasValue(id) ? id : undefined;
  }

  /**
   * Read user-scoped storage, load the Playbook and derive state for the
   * identified user — the first half of what the constructor used to do
   * unconditionally. Only ever runs with an identified user.
   */
  private hydrateUserScopedRuntime(restoreUserContext = true): void {
    this.hydrateDecisionCache();
    this.hydrateInteractionState();
    this.hydrateOutputPlacementIndex();
    this.hydratePresentationCaps();
    this.hydrateQualifierEpisodes();
    this.hydrateLocalRuntimeState(restoreUserContext);
    // Hydrate impression history so retired-placement cache is warm before resolutions.
    void this.impressionHistory.hydrate();
    this.rebuildSegmentPredicateFieldIndex();
    void this.refreshPlaybookSnapshot();
    // recalculateDerivedUsageTraits() hydrates usage limits for the current plan.
    this.recalculateDerivedUsageTraits();
  }

  /** The initial `page_view` and trial-lifecycle evaluation — identified user only. */
  private emitUserRuntimeStartEvents(): void {
    // @revturbine-graph source:revturbine-sdk-internal:web-sdk/customer-side.ts#initialPageView
    void this.capture('page_view', {
      mode: this.mode,
      runtime_mode: this.runtimeMode,
      source: 'sdk_init',
      placement_behavior_flags: this.placementBehavior as unknown as JsonValue, // sdk-ok: boundary-parse
    });

    // BL-0417: an init `user.trial` / `initialData.trialStatus` / restored
    // trial runs the lifecycle evaluation once the SDK can emit.
    this.syncTrialLifecycleWithView();
  }

  /** The keyless init beacon and the client-context loop — identified user only. */
  private startUserRuntimeTelemetry(): void {
    // Plan 95 TASK-7: the anonymous `sdk_init` beacon (see emitSdkInitTelemetry);
    // best-effort. Since 0.16.0 it is sent from keyed installs too. It carries
    // no user identity and no install id, and (ST-1416) is withheld until the
    // SDK has an identified user. (The one request an SDK without a user makes
    // is the missing-user `sdk_error`.)
    void this.emitSdkInitTelemetry();
    // Plan 191 REQ-5: with a `clientSession` minter configured, the SDK owns
    // the client-context loop from here — no app call required. Fire-and-
    // forget: enrichment must never delay or fail construction.
    this.autoFetchClientContext();
  }

  /**
   * Start the user-scoped runtime the first time an identified user exists
   * after an init that had none (ST-1416). Idempotent; the constructor sets
   * {@link userRuntimeStarted} for an init that was identified.
   */
  private startUserRuntime(): void {
    if (this.userRuntimeStarted || this.identifiedUserId === undefined) return;
    this.userRuntimeStarted = true;
    this.hydrateUserScopedRuntime(false);
    this.emitUserRuntimeStartEvents();
    this.startUserRuntimeTelemetry();
  }

  /**
   * Re-point the in-memory copies of user-scoped storage at the current
   * identified user (ST-1416). Before the user-scoped runtime has started the
   * start itself hydrates, so this is a no-op until then.
   */
  private rehydrateUserScopedStorage(): void {
    if (!this.userRuntimeStarted) return;
    this.interactionState.clear();
    this.outputPlacementIndex.clear();
    this.presentationCapsByKey.clear();
    this.qualifierEpisodes.clear();
    this.appDrawnWinners.clear();
    this.unreportedAppDrawnDecisions.clear();
    this.hydrateDecisionCache();
    this.hydrateInteractionState();
    this.hydrateOutputPlacementIndex();
    this.hydratePresentationCaps();
    this.hydrateQualifierEpisodes();
  }

  /**
   * Report that the SDK has no identified user — the single typed diagnostic
   * (ST-1416). Logged once per entry point and kept for
   * {@link getUserRequiredDiagnostic}. Never throws; makes no network request.
   */
  private reportUserRequired(
    entryPoint: RevTurbineUserRequiredDiagnostic['entryPoint'],
    promise?: { context: 'user_promise_rejected' | 'user_promise_resolved_blank'; detail: string },
  ): void {
    // The anonymous report to RevTurbine / telemetry providers: a FIXED
    // vocabulary, never the rejection text or anything a customer value can
    // flow into. Connected modes only for RevTurbine's copy; providers always.
    this.emitSdkError(
      USER_REQUIRED_REASON,
      `${USER_REQUIRED_REASON} at ${promise?.context ?? entryPoint}`,
      `${USER_REQUIRED_REASON}|${promise?.context ?? entryPoint}`,
      true,
    );
    const message = promise !== undefined
      ? `RevTurbine requires an identified user, but ${promise.detail} The SDK stays disabled; call identify(id) to enable it.`
      : entryPoint !== 'init'
      ? `${entryPoint}() requires a non-empty user id; the blank id was ignored. Pass your stable internal user id.`
      : 'RevTurbine requires an identified user: pass `user: { id }` (your stable internal user id) when you '
        + 'initialise the SDK, after the user is known (after login). Without it the SDK is disabled: it makes '
        + 'no requests, evaluates nothing and returns fallbacks. Call identify(id) to enable it.';
    this.userRequiredDiagnostic = { code: 'user_id_required', entryPoint, message };
    if (this.reportedUserRequiredEntryPoints.has(entryPoint)) return;
    this.reportedUserRequiredEntryPoints.add(entryPoint);
    console.error(`[RevTurbine] ${USER_REQUIRED_REASON}: ${message}`);
  }

  /**
   * The diagnostic naming why the SDK is disabled, or `undefined` when it has
   * not refused a missing or blank user id (ST-1416). See
   * {@link RevTurbineUserRequiredDiagnostic}.
   *
   * @public
   */
  getUserRequiredDiagnostic(): RevTurbineUserRequiredDiagnostic | undefined {
    return this.userRequiredDiagnostic ? { ...this.userRequiredDiagnostic } : undefined;
  }

  /**
   * Whether a `user` promise passed at init is still pending (`0.16.0`).
   *
   * While `true` the SDK is disabled but nothing is wrong yet (the user is on
   * its way): checks answer `user_id_required`, and a `<Gate>` renders nothing.
   * It turns `false` when the promise settles (a valid user, a blank result or a
   * rejection), or when `identify()` / a reset supersedes it. A missing user
   * that is NOT pending (omitted, `null`, blank id, a settled bad promise) is the
   * loud error state, reported by {@link getUserRequiredDiagnostic}.
   *
   * @public
   */
  isUserPending(): boolean {
    return this.pendingUserToken !== undefined;
  }

  private isLocalOnlyMode(): boolean {
    return this.runtimeMode === RuntimeMode.LocalOnly;
  }

  /**
   * The tenant this SDK operates in: the key's tenant once a key-authenticated
   * delivery named one that differs from the configured `tenantId` (D-49),
   * else the configured `tenantId`, else the one the Playbook delivery named
   * (BL-0335). `undefined` only between init and the first Playbook load of a
   * key-only integration.
   */
  private get tenantId(): string | undefined {
    return this.configProvider?.adoptedTenantId?.()
      ?? this.configuredTenantId
      ?? (this.configProvider?.deliveryEnvironment ? undefined : this.getConfiguredPlaybook()?.tenant_id || undefined);
  }

  /**
   * The tenant header for the SDK's direct control-plane calls: sent only when
   * the integration CONFIGURED a tenant id — and then the key's tenant once it
   * was adopted (D-49). The control plane ignores a mismatching value with a
   * warning. A key-only integration sends none — the key names the tenant.
   */
  private tenantHeader(): { 'x-tenant-id'?: string } {
    return this.configuredTenantId !== undefined ? { 'x-tenant-id': this.tenantId ?? this.configuredTenantId } : {};
  }

  private resolveConfigProvider(options: RevTurbineInitOptions): RuntimePlaybookProvider | undefined {
    const targetDefaults: ConfigTargetDefaults = {
      // Undefined for a key-only integration: the Playbook's own `tenant_id`
      // (stamped by the control plane for the key's tenant) is then used.
      tenantId: hasValue(options.tenantId) ? options.tenantId : undefined,
      // normalizeInitOptions stamps "local" on a local-only init that gave no
      // tenant; that placeholder is not the author's claim (BUG-825).
      ...(options.tenantId === LOCAL_ONLY_INIT_DEFAULTS.tenantId ? { tenantIdDefaulted: true } : {}),
      ...classifyEnvironmentId(options.environmentId),
    };

    if (options.configProvider) {
      return new ExternalRuntimePlaybookProvider(options.configProvider, targetDefaults);
    }

    // BL-0365: a Playbook the app supplies was never exported, so it carries
    // no built-in `rt.*` definitions; synthesize them from the catalogue here.
    const initialConfig = withLocalBuiltinSegments(configArtifactForRuntime(
      resolveLocalPlaybook(options.localRuntime),
      'localRuntime.playbook',
      targetDefaults,
    ));
    const configResolver = resolvePlaybookResolver(options.localRuntime?.resolvers);

    if (configResolver) {
      return new ResolverBackedPlaybookProvider(
        configResolver,
        targetDefaults,
        initialConfig,
      );
    }

    // Hosted delivery must authenticate its first snapshot even when a bundle was supplied.
    // LocalOnly keeps the caller-supplied snapshot static.
    const runtimeMode = options.runtimeMode ?? RuntimeMode.Server;
    // The public key in a browser; on a backend, the server key when supplied
    // (hosted Node server SDK) — see resolveSdkDeliveryCredential.
    const credential = resolveSdkDeliveryCredential(options);
    if (runtimeMode !== RuntimeMode.LocalOnly && credential) {
      return new ServerLaunchedPlaybookProvider(
        this.endpoint,
        targetDefaults.tenantId,
        credential.token,
        targetDefaults,
        options.trustedManifestKeys ?? [],
        initialConfig,
        options.playbook === 'draft',
        credential.kind,
      );
    }

    if (initialConfig) {
      return new StaticPlaybookProvider(initialConfig);
    }

    return undefined;
  }

  private async refreshPlaybookSnapshot(explicit = false): Promise<void> {
    // Concurrent callers share one attempt (BL-0177): a cold load kicks this
    // from the constructor and from every racing `getPlacementDecision`, and
    // awaiting the same in-flight promise is what lets those decisions wait for
    // the fetch instead of each firing their own.
    if (this.disposed) return;
    if (this.playbookLoadInFlight) return this.playbookLoadInFlight;
    // A local read must not occupy the request slot ahead of an explicit draft refresh.
    const scope = this.configProvider?.deliveryEnvironment;
    if (!explicit && scope?.draft && (this.configProvider?.draftInfo || scope.failure)) return;
    // ST-1416: the Playbook is delivered for a user. Without one nothing is
    // fetched (no /api/sdk/config, no CDN bootstrap) and nothing is loaded.
    if (this.identifiedUserId === undefined) return;

    const attempt = (async () => {
      let previousConfig: RevTurbineConfig | undefined;
      try {
        previousConfig = this.getConfiguredPlaybook();
        const previousEnvironment = scope?.admitted;
        await this.configProvider?.refresh?.(explicit);
        if (this.disposed) return;
        if (this.configProvider?.deliveryEnvironment?.failure) {
          this.events.length = 0;
          this.playbookAdmissionRefused = true;
        }
        if (this.getConfiguredPlaybook()) {
          this.playbookAdmissionRefused = false;
          this.warnUnboundEnvironmentPrices();
          if (!previousConfig || (!previousEnvironment && scope?.admitted)) this.autoFetchClientContext();
        }
        this.warnPlaybookLoadFailure(this.configProvider?.lastLoadFailure?.());
        this.rebuildSegmentPredicateFieldIndex();
        if (previousConfig !== this.getConfiguredPlaybook()) {
          if (this.configProvider?.deliveryEnvironment) this.decisionCache.clear();
          this.invalidateEffectiveContext();
          this.recalculateDerivedUsageTraits();
          // BL-0417: a Playbook that authors `trials` placements turns the
          // lifecycle triggers on — evaluate a trial supplied before it loaded.
          this.syncTrialLifecycleWithView();
        }
      } catch (error) {
        if (error instanceof PlaybookPayloadVersionError && !previousConfig) {
          this.playbookAdmissionRefused = true;
        }
        // Config refresh is best-effort; keep SDK operational without throwing,
        // but never silently (BL-0012): a throwing resolver or an unreadable
        // Playbook is named once.
        this.warnPlaybookLoadFailure(
          playbookStepFailure('config', undefined, `the Playbook load threw: ${errorMessage(error)}`),
        );
      }
    })();

    this.playbookLoadInFlight = attempt;
    try {
      await attempt;
    } finally {
      this.playbookLoadInFlight = null;
      this.playbookLoadAttempted = true;
      this.notifyPlaybookSettled();
    }
  }

  /**
   * Return a typed refusal for an exact selected unbound sandbox price.
   * Undefined is not proof of checkout availability: it also covers an absent
   * or ambiguous selection and a hosted environment still awaiting admission.
   * @public
   */
  getCheckoutUnavailableReason(selection?: RevTurbineCheckoutSelection): RevTurbineCheckoutUnavailableError | undefined {
    const scope = this.configProvider?.deliveryEnvironment;
    if (scope && (!scope.admitted || scope.failure)) return undefined;
    return selectedCheckoutUnavailable(this.getConfiguredPlaybook(), selection);
  }

  /**
   * Dispatch a CTA through this SDK's actual selection callback and catalog.
   * A definite unbound selection calls fallback with the typed reason before
   * any registered resolver, including init resolvers and server actions.
   * The boolean result retains dispatchCtaClick's handled/fallback contract.
   * @public
   */
  dispatchCtaClick(
    uiPath: PlacementUiPath,
    context: CtaResolverContext,
    resolvers: CtaResolverRegistry = getDefaultCtaResolverRegistry(),
    fallback?: CtaFallback,
  ): boolean {
    const scope = this.configProvider?.deliveryEnvironment;
    if (this.localRuntime?.playbook && scope && (!scope.admitted || scope.failure) && canonicalCtaActionType(uiPath.type) === 'open_checkout') {
      // An app-owned checkout may use its verified catalog, even for a path
      // supplied directly by a headless caller.
      fallback?.(withoutHostedPriceBindings(uiPath));
      return false;
    }
    if (uiPath.type === 'open_rt_placement') {
      const click = ++this.chainedPlacementClick;
      const listeners = [...this.chainedPlacementListeners];
      if (!resolvers.has(uiPath.type)) {
        if (listeners.length === 0) return true;
        void this.resolveChainedPlacement(uiPath, context).then(decision => {
          if (!decision || click !== this.chainedPlacementClick) return;
          const moment = this.chainedPlacementMoment(context.placement.rule_id);
          for (const listener of listeners) {
            if (this.chainedPlacementListeners.has(listener)) listener(decision, moment);
          }
        }).catch(() => warnInDevelopmentBuild('Unable to resolve the follow-on placement.'));
        return true;
      }
    }
    return dispatchPlacementCta(uiPath, context, resolvers, fallback, (path, cta) => {
      let selection: RevTurbineCheckoutSelection | undefined;
      try {
        selection = this.checkoutSelection?.(path, cta);
      } catch {
        if (!this.checkoutSelectionWarningIssued) {
          this.checkoutSelectionWarningIssued = true;
          warnInDevelopmentBuild('[RevTurbine] checkoutSelection failed; no variation was inferred.');
        }
      }
      return this.getCheckoutUnavailableReason(selection);
    });
  }

  /**
   * Activate an open_rt_placement CTA for an app that renders its own
   * placements. A registered app resolver handles the click when present.
   * Call recordImpression after rendering the returned decision.
   * @public
   */
  async dispatchChainedPlacement(
    path: PlacementUiPath,
    context: CtaResolverContext,
    resolvers = getDefaultCtaResolverRegistry(),
  ): Promise<RevTurbineChainedPlacementDecision | undefined> {
    if (path.type !== 'open_rt_placement') return undefined;
    if (resolvers.has(path.type)) {
      this.dispatchCtaClick(path, context, resolvers);
      return undefined;
    }

    const decision = await this.resolveChainedPlacement(path, context);
    if (decision) {
      this.indexDecisionOutput(decision, decision);
      const ref = this.outputPlacementIndex.get(decision.output.output_id);
      if (ref) this.unpresentedChainedOutputs.set(ref, decision.output);
    }
    return decision;
  }

  private async resolveChainedPlacement(
    path: PlacementUiPath,
    context: CtaResolverContext,
  ): Promise<RevTurbineChainedPlacementDecision | undefined> {
    const origin = context.placement;
    const targetHandle = path.placement_handle;
    const userId = this.identifiedUserId;
    if (!targetHandle || !origin.rule_id || !userId || this.disposed) return undefined;
    const accountId = this.interactionAccountId();
    if (this.getPlaybookLoadState() === 'loading') await this.whenPlaybookSettled();
    const playbook = this.getConfiguredPlaybook();
    const moment = this.chainedPlacementMoment(origin.rule_id);
    const target = playbook?.placements?.find(({ id }) => id === targetHandle || id.replace(/^pl_/, '') === targetHandle);
    if (!target || target.id === origin.rule_id || target.category !== 'fixed'
      || target.trigger?.type !== 'surface_render' || target.trigger.slot_id !== 'overlay'
      || target.moment?.type !== 'named' || !target.moment.names.includes(moment)) return undefined;

    const decision = await this.resolvePlacementDecision({ placementId: target.id, userId, accountId, moment }, {
      placement: {
        id: target.id,
        name: target.id,
        route: normalizedRoute(this.currentPathname()),
        metadata: { surface_slot_id: 'overlay' },
      },
      chainedModal: true,
    });
    if (this.disposed || userId !== this.identifiedUserId || accountId !== this.interactionAccountId()
      || playbook !== this.getConfiguredPlaybook()
      || !decision.visible || decision.output?.surface.type !== 'modal'
      || decision.output.rule_id !== target.id) return undefined;
    const indexed = this.outputPlacementIndex.get(origin.output_id);
    const previous = indexed?.decisionId === origin.decision_id ? indexed : undefined;
    const first = previous?.chain ?? {
      origin_output_id: origin.output_id,
      origin_placement_id: context.presentationPlacementId ?? previous?.placementId,
      origin_decision_id: origin.decision_id || undefined,
    };
    return {
      ...decision,
      output: decision.output,
      origin_output_id: first.origin_output_id,
      ...(first.origin_placement_id ? { origin_placement_id: first.origin_placement_id } : {}),
      ...(first.origin_decision_id ? { origin_decision_id: first.origin_decision_id } : {}),
    };
  }

  private chainedPlacementMoment(ruleId: string | undefined): string {
    return namespacePlatformCollision(normalizeEventType(`${ruleId ?? ''}_cta_clicked`));
  }

  private warnUnboundEnvironmentPrices(): void {
    if (!isDevelopmentBuild()) return;
    const playbook = this.getConfiguredPlaybook();
    if (!playbook) return;
    const delivery = this.configProvider?.deliveryEnvironment;
    const environment = delivery ? delivery.admitted : playbook.environment_id;
    if (!environment || environment === 'production') return;
    warnUnboundPrices(playbook, environment, this.unboundPriceWarnings);
  }

  /**
   * Await the first eligible connected environment admission. Scope refusals
   * reject with {@link RevTurbineEnvironmentError}; ordinary unavailable reads
   * retain the SDK's fail-soft policy. Pending user identity is respected.
   * This is separate from the never-rejecting {@link whenPlaybookSettled}.
   */
  async whenEnvironmentAdmitted(): Promise<void> {
    if (!this.configProvider?.deliveryEnvironment) return;
    if (this.pendingUserToken) await this.pendingUserReady;
    if (this.disposed) return;
    await this.refreshPlaybookSnapshot();
    if (this.disposed) return;
    const failure = this.configProvider.deliveryEnvironment.failure;
    if (failure) throw failure;
  }

  /** Return the active draft-requested source and its exact content digest. */
  getPlaybookDeliveryInfo(): RevTurbinePlaybookDeliveryInfo | undefined {
    const info = this.configProvider?.draftInfo;
    return !this.disposed && info ? { ...info, source: { ...info.source } } : undefined;
  }

  /** Current connected admission failure, for the provider's existing settled subscription. @internal */
  getPlaybookAdmissionError(): RevTurbineEnvironmentError | undefined {
    return this.configProvider?.deliveryEnvironment?.failure;
  }

  /** Request current content again. A failed draft refresh withdraws the previous Playbook. */
  async refreshPlaybook(): Promise<void> {
    await this.refreshPlaybookSnapshot(true);
    const error = this.configProvider?.deliveryEnvironment?.failure;
    if (error) throw error;
  }

  /**
   * Where the Playbook load stands right now (BL-0177).
   *
   * - `ready` — a config is loaded; decisions resolve locally.
   * - `loading` — a load is in flight (or none has been attempted yet) and a
   *   later decision can succeed. A `config_unavailable` seen in this state is
   *   TRANSIENT.
   * - `unavailable` — no config provider is configured, or the last load
   *   settled without one. A `config_unavailable` seen in this state is
   *   TERMINAL for now: nothing is pending, so nothing will re-decide on its
   *   own until something kicks another refresh.
   *
   * @internal
   */
  getPlaybookLoadState(): RevTurbinePlaybookLoadState {
    if (this.getConfiguredPlaybook()) return 'ready';
    if (!this.configProvider) return 'unavailable';
    // ST-1416: nothing is loading and nothing will until a user is identified.
    if (this.identifiedUserId === undefined) return 'unavailable';
    if (this.playbookLoadInFlight) return 'loading';
    return this.playbookLoadAttempted ? 'unavailable' : 'loading';
  }

  /**
   * Why the hosted Playbook has not loaded, or `undefined` when nothing failed
   * (BL-0012).
   *
   * A failed load is otherwise indistinguishable from "not loaded yet": checks
   * answer `config_unavailable` either way. This names the failing step, the
   * URL, the HTTP status and — for a 401/403 or a missing `publicKey` — the
   * credential to check. A failed refresh while a previously loaded Playbook
   * is still in use is reported here too; the SDK keeps deciding with the
   * last-known-good Playbook.
   *
   * @example
   * ```ts
   * if (!(await rt.can('export')).allowed) {
   *   const failure = rt.getPlaybookLoadFailure();
   *   if (failure) console.error('RevTurbine Playbook did not load:', failure.message);
   * }
   * ```
   *
   * @public
   */
  getPlaybookLoadFailure(): RevTurbinePlaybookLoadFailure | undefined {
    const failure = this.credentialFailure ?? this.configProvider?.lastLoadFailure?.();
    return failure ? { ...failure } : undefined;
  }

  /**
   * Warn once per distinct failure while no Playbook is loaded (BL-0012).
   * Prod-visible on purpose: in a deployed app this is the only place the
   * cause of a blanket `config_unavailable` deny is ever named.
   */
  private warnPlaybookLoadFailure(failure: RevTurbinePlaybookLoadFailure | undefined): void {
    if (!failure || this.getConfiguredPlaybook()) return;
    const key = `${failure.stage}|${failure.status ?? ''}|${failure.url ?? ''}`;
    if (this.warnedPlaybookFailures.has(key)) return;
    this.warnedPlaybookFailures.add(key);
    console.warn(
      `[RevTurbine] The Playbook did not load (${failure.stage}): ${failure.message} `
        + 'Entitlement checks answer config_unavailable until it does. Details: rt.getPlaybookLoadFailure().',
    );
  }

  /**
   * Resolve once the in-flight Playbook load settles, or once `timeoutMs`
   * elapses — whichever comes first — and report the state then (BL-0177).
   *
   * Never rejects and never waits when nothing is pending, so a caller can
   * always await it before failing closed.
   *
   * @internal
   */
  async whenPlaybookSettled(timeoutMs = this.playbookWaitMs): Promise<RevTurbinePlaybookLoadState> {
    if (this.getPlaybookLoadState() !== 'loading') return this.getPlaybookLoadState();

    const pending = this.playbookLoadInFlight ?? this.refreshPlaybookSnapshot();
    await new Promise<void>((resolve) => {
      let done = false;
      const settle = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      // Cleared on settle (below), so the timer never outlives the wait — a
      // Node consumer is not held open by it.
      const timer = setTimeout(settle, Math.max(0, timeoutMs));
      void pending.then(settle, settle);
    });
    return this.getPlaybookLoadState();
  }

  /**
   * Subscribe to Playbook load attempts settling (BL-0177).
   *
   * Fires after every attempt, whether it produced a config or not, so a
   * subscriber holding a `config_unavailable` decision can re-decide exactly
   * once per attempt rather than polling. Returns an unsubscribe function.
   *
   * @internal
   */
  /**
   * Override how long {@link whenPlaybookSettled} waits for an in-flight load
   * (BL-0179) — the seam that makes the post-bound retry path testable.
   *
   * The retry path only runs when a load OUTRUNS the wait, which at the 4s
   * default means either a 4s test or fake timers, and fake timers fight
   * React's `act()` (BL-0177 hit exactly this and shipped that path untested).
   * Injecting `0` makes every load outrun the bound deterministically, with
   * real timers.
   *
   * Not part of the supported surface: production code has no reason to move
   * this, and nothing persists it.
   *
   * @internal
   */
  setPlaybookWaitBoundMs(ms: number): void {
    this.playbookWaitMs = Math.max(MIN_PLAYBOOK_WAIT_MS, ms);
  }

  onPlaybookSettled(listener: () => void): () => void {
    this.playbookSettleListeners.add(listener);
    return () => {
      this.playbookSettleListeners.delete(listener);
    };
  }

  private notifyPlaybookSettled(): void {
    for (const listener of [...this.playbookSettleListeners]) {
      try {
        listener();
      } catch {
        // A subscriber must never break a config refresh for the host app.
      }
    }
  }

  private getConfiguredPlaybook(): RevTurbineConfig | undefined {
    return this.configProvider?.getPlaybook();
  }

  /**
   * Effective placement-behavior flags: an explicit init override wins;
   * otherwise each flag derives from what the loaded Playbook authors
   * (plan 174 TASK-2 / F-72). Resolved at read time so hosted modes pick up
   * the derivation once the config snapshot loads — every consumer reads
   * through this one resolver.
   */
  private get placementBehavior(): RevTurbinePlacementBehaviorFlags {
    const derived = this.derivePlacementBehaviorFromPlaybook();
    return {
      enableClientCapsEnforcement:
        this.placementBehaviorOverrides.enableClientCapsEnforcement ?? derived.enableClientCapsEnforcement,
      enableAutoGatedPlacement:
        this.placementBehaviorOverrides.enableAutoGatedPlacement ?? derived.enableAutoGatedPlacement,
      enableTrialAutoTriggers:
        this.placementBehaviorOverrides.enableTrialAutoTriggers ?? derived.enableTrialAutoTriggers,
      // An integration choice (DEC-11935), fixed at init: never derived.
      enableRenderReporting: this.placementBehaviorOverrides.enableRenderReporting === true,
    };
  }

  private derivePlacementBehaviorFromPlaybook(): RevTurbinePlacementBehaviorFlags {
    const config = this.getConfiguredPlaybook();
    if (this.derivedPlacementBehaviorMemo && this.derivedPlacementBehaviorMemo.config === config) {
      return this.derivedPlacementBehaviorMemo.flags;
    }
    const placements = config?.placements ?? [];
    const authoredPayloads = [
      ...placements.flatMap((placement) => placement.payloads ?? []),
      ...(config?.placement_payloads ?? []),
    ];
    const hasAuthoredCaps = authoredPayloads.some(
      (payload) =>
        payload.caps?.max_per_period !== undefined ||
        payload.caps?.cooldown_days !== undefined ||
        (payload.remind_later_minutes !== undefined && payload.remind_later_minutes !== null),
    );
    const flags: RevTurbinePlacementBehaviorFlags = {
      // D-59: authored overall presentation cap rules / session cooldown
      // switch enforcement on too, not only per-payload caps.
      enableClientCapsEnforcement: hasAuthoredCaps || corePresentationCapSettingsFromPlaybook(config) !== null,
      enableAutoGatedPlacement: placements.some((placement) => placement.category === 'gated'),
      enableTrialAutoTriggers: placements.some((placement) => placement.category === 'trials'),
    };
    this.derivedPlacementBehaviorMemo = { config, flags };
    return flags;
  }

  /** Rule ids already warned about by {@link warnOnUnmatchedEntitlementRules}. */
  private readonly unmatchedRuleWarnings = new Set<string>();

  /**
   * BL-0426 (2): a rule whose `entitlement_id` names no entitlement
   * `unique_handle` can never apply, so a check on that handle denies with
   * `no_matching_entitlement_rule` and nothing says why. Warn once per rule per
   * SDK instance, in development builds only, naming the rule and the handle.
   * The check's reason contract is unchanged.
   */
  private warnOnUnmatchedEntitlementRules(playbook: RevTurbineConfig | undefined): void {
    if (!playbook || !isDevelopmentBuild()) return;
    const handles = new Set((playbook.entitlements ?? []).map((entitlement) => entitlement.unique_handle));
    for (const rule of playbook.entitlement_rules ?? []) {
      const handle = rule.entitlement_id;
      if (typeof handle !== 'string' || handles.has(handle)) continue;
      const ruleId = typeof rule.id === 'string' && rule.id !== '' ? rule.id : `(unnamed rule for ${handle})`;
      if (this.unmatchedRuleWarnings.has(ruleId)) continue;
      this.unmatchedRuleWarnings.add(ruleId);
      warnInDevelopmentBuild(
        `Playbook entitlement rule "${ruleId}" names entitlement "${handle}", which is not an entitlement `
          + 'unique_handle in this Playbook. The rule never applies, so a check on that handle denies '
          + 'with no_matching_entitlement_rule. Fix the rule\'s entitlement_id or add the entitlement.',
      );
    }
  }

  private rebuildSegmentPredicateFieldIndex(): void {
    this.segmentIdsByPredicateField.clear();
    this.configuredSegmentsById.clear();

    const playbook = this.getConfiguredPlaybook();
    this.warnOnUnmatchedEntitlementRules(playbook);
    const configuredSegments = playbook?.segments ?? [];

    for (const segment of configuredSegments) {
      this.configuredSegmentsById.set(segment.handle, segment);
      if (!segment.predicates || segment.predicates.length === 0) continue;

      for (const predicate of segment.predicates) {
        const field = String(predicate.field || '').trim();
        if (!field) continue;
        const segmentIds = this.segmentIdsByPredicateField.get(field) ?? new Set<string>();
        segmentIds.add(segment.handle);
        this.segmentIdsByPredicateField.set(field, segmentIds);
      }
    }

    this.markAllSegmentsDirty();
  }

  /**
   * The config-driven placement resolver (core `createStaticPlacementResolver`
   * — the parity-locked engine behind every local_only/demo render), now
   * available in EVERY mode once a config is present (plan 159 TASK-4 / Q-4):
   * in Server mode the config arrives via the plan-159 fetch, so the resolver
   * is built lazily and rebuilt whenever the provider hands back a new config
   * object (revalidation). A custom `localRuntime.resolvers` override still
   * wins in local_only. Returns undefined only while no config is available —
   * callers fail closed with a distinct reason, mirroring TASK-3's
   * checkEntitlement contract.
   */
  private getOrBuildPlacementResolver(
    current?: PlacementOutput,
    retainedOnly = false,
    excludeNewOverlays = false,
    chainedModal = false,
    excludedFollowOn?: string,
    held?: PlacementOutput,
  ): NonNullable<RevTurbineLocalRuntimeResolvers['getPlacementDecision']> | undefined {
    if (this.localRuntime?.resolvers?.getPlacementDecision) {
      return this.localRuntime.resolvers.getPlacementDecision;
    }
    const playbook = this.getConfiguredPlaybook();
    if (!playbook) return undefined;
    const cacheable = !current && !held && !retainedOnly && !excludeNewOverlays && !chainedModal && !excludedFollowOn;
    if (cacheable && this.cachedPlacementResolver && this.cachedPlacementResolverConfig === playbook) {
      return this.cachedPlacementResolver;
    }
    const placements = this.localRuntime?.placements
      ?? (Array.isArray(playbook.placements)
        ? { placements: playbook.placements }
        : undefined);
    if (!placements) return undefined;
    const resolver = createStaticPlacementResolver({
      placements,
      playbook,
      impressionHistory: this.impressionHistory,
      onQualifierState: (rule: string, active: boolean) => this.observeQualifier(rule, active),
      // D-59: caps run before the pick, so a capped winner yields to the next candidate.
      candidateGate: (output, { slotId }) => {
        if (excludedFollowOn && output.rule_id
          && (output.rule_id === excludedFollowOn || output.rule_id.replace(/^pl_/, '') === excludedFollowOn)) {
          return { allowed: false, reason: 'other_presentation' };
        }
        if (current && output.rule_id === current.rule_id && output.output_id === current.output_id) return { allowed: true };
        // The winner an app-drawn slot already holds was counted when it
        // arrived (DEC-11935): its own record cannot remove it, a dismissal can.
        if (held && output.rule_id === held.rule_id && output.output_id === held.output_id) {
          return this.candidateCapGate(output, slotId, false, true);
        }
        if (retainedOnly || (excludeNewOverlays && isModalOrToast(output.surface.type))) {
          return { allowed: false, reason: 'other_presentation' };
        }
        if (chainedModal && output.surface.type !== 'modal') {
          return { allowed: false, reason: 'other_presentation' };
        }
        return this.candidateCapGate(output, slotId, chainedModal);
      },
    });
    if (cacheable) {
      this.cachedPlacementResolverConfig = playbook;
      this.cachedPlacementResolver = resolver;
    }
    return resolver;
  }

  /**
   * The single usage view placements read (BL-0402): one entry per
   * entitlement handle the SDK holds usage for, in the
   * `EntitlementProviderState.usage` shape the shared threshold gate
   * (`matchesThresholdTrigger`) and the placement token derivation consume.
   *
   * - **Which handles** — every object entry on `userContext.usage` (in
   *   context order, so the first-entry shorthand tokens are unchanged), then
   *   every handle reported only through `update({ usage })` /
   *   `updateUsage()` / `identify(…, { usage })`.
   * - **`used`** — the app-reported balance (`usageBalances`, the most recent
   *   write) wins; else the context entry's `amount`; else `0`. This is the
   *   precedence `getUsage()` and `can()` already apply, so the meter, the
   *   gate, and the placement agree.
   * - **`limit`** — the context entry's own `limit` wins; else the limit
   *   `getUsage()` reports for the handle (the Playbook allowance for the
   *   user's CURRENT plan: the plan-scoped `usage_limit` rule's `limit_value`
   *   or `credits` rule's `allowance_value`); else `0`. `0` means "no
   *   usable limit" (an `unlimited` or absent allowance): the threshold gate
   *   fails closed on it, so no threshold placement fires.
   * - **`remaining`** — `max(0, limit − used)` when a limit is known, else `0`.
   */
  private resolveUsageView(): Record<string, SynthesizedUsageEntry> {
    const view: Record<string, SynthesizedUsageEntry> = {};
    const contextUsage: Record<string, unknown> = isRecord(this.userContext.usage) ? this.userContext.usage : {}; // sdk-ok: boundary-parse
    const handles: string[] = [];
    for (const [handle, entry] of Object.entries(contextUsage)) {
      if (isRecord(entry)) handles.push(handle);
    }
    for (const [handle, balance] of Object.entries(this.usageBalances)) {
      if (Number.isFinite(balance) && !handles.includes(handle)) handles.push(handle);
    }

    for (const handle of handles) {
      const rawEntry = contextUsage[handle];
      const entry = isRecord(rawEntry) ? rawEntry : undefined;
      const reported = this.usageBalances[handle];
      const used = typeof reported === 'number' && Number.isFinite(reported)
        ? reported
        : (typeof entry?.amount === 'number' ? entry.amount : 0);
      const limit = typeof entry?.limit === 'number'
        ? entry.limit
        : (this.usageThresholdForEntitlement(handle)?.limit ?? 0);
      view[handle] = {
        used,
        limit,
        remaining: limit > 0 ? Math.max(0, limit - used) : 0,
        unit: typeof entry?.unit === 'string' ? entry.unit : undefined,
        reset_date: typeof entry?.reset_date === 'string' ? entry.reset_date : undefined,
      };
    }
    return view;
  }

  /**
   * The single trial view every trial reader shares (BL-0403): the placement
   * resolver's `__providers.plan.trial*` fields (and so `trial_started` /
   * `trial_progress` / `trial_ending` / `trial_ended` / `trial_converted`
   * gating and the `{{trial_days_*}}` tokens), reverse-trial entitlement
   * grants, and a `local_only` `getTrialStatus()` with no resolver.
   *
   * Two sources hold trial state:
   *
   * - **the user context's `trial`** — what the app supplies (`user.trial` at
   *   init, `update({ trial })`, `setUserContext`, a server action's
   *   `userContext` result) plus the authenticated client-context delivery,
   *   which merges its trial into the same field;
   * - **the SDK trial status** — `localRuntime.initialData.trialStatus`,
   *   `hydrate()`'s `trial_status`, `getTrialStatus()`, `setTrialInstances()`.
   *
   * **Precedence: the most recent change wins** — the same rule the usage view
   * applies to reported balances ({@link resolveUsageView}). A server-delivered
   * or hydrated status therefore wins when it was supplied after the app's
   * trial; an app `update({ trial })` made after it wins over it. A write that
   * leaves the context trial unchanged is not a newer write, so re-sending the
   * same trial every render never displaces a fresher server status. A source
   * never supplied does not compete: with no SDK status, the context trial is
   * used; with no context trial (or after it is cleared), the SDK status is.
   */
  private resolveTrialView(): RevTurbineTrialContext {
    const contextTrial = this.userContext.trial;
    if (isRecord(contextTrial)
      && (this.trialStatusWrittenAt === 0 || this.contextTrialWrittenAt > this.trialStatusWrittenAt)) {
      return contextTrial;
    }
    return this.localTrialStatus;
  }

  /**
   * Write the SDK trial status (server-delivered / SDK-derived — see
   * {@link resolveTrialView}) and stamp it as the newest trial write.
   */
  private writeTrialStatus(status: RevTurbineTrialContext): void {
    this.localTrialStatus = status;
    this.trialStatusWrittenAt = ++this.trialWriteClock;
  }

  /**
   * Forget the SDK-held trial state of the current user (BL-0417): the SDK
   * trial status, both {@link resolveTrialView} source markers, and the
   * lifecycle stage {@link evaluateTrialLifecycleTriggers} dedupes on — so the
   * next user starts with no trial, and a trial-less next user is not read as
   * "the trial just ended" (`trial_expired`). The context `trial` is cleared by
   * the caller along with the rest of the user context.
   */
  private clearTrialState(): void {
    this.localTrialStatus = { in_trial: false };
    this.trialStatusWrittenAt = 0;
    this.contextTrialWrittenAt = 0;
    this.trialTriggerHistory.reset();
  }

  /**
   * Whether `nextUserId` names a DIFFERENT identified user than the one the
   * SDK currently holds (BL-0417). No-user → identified (an init without a
   * user, or after a reset) is not a switch: nothing belonged to a previous
   * user, so what the app supplied in the meantime is kept.
   */
  private isIdentifiedUserSwitch(nextUserId: unknown): boolean { // sdk-ok: boundary-parse
    const currentUserId = this.userContext.id;
    return typeof currentUserId === 'string' && currentUserId !== ''
      && typeof nextUserId === 'string' && nextUserId.trim() !== ''
      && nextUserId !== currentUserId;
  }

  /**
   * Drop EVERYTHING the previous user owned on a switch to a different
   * identified user without an intervening reset (BL-0417, BL-0421).
   *
   * A user-id change is a full reset of user-scoped state: the held context
   * (plan handle and plan, entitlements, payment flags, tiers, instances,
   * add-ons, built-in dimensions, experiments, custom and personalization
   * fields, email, account), the SDK trial status and markers, the reported
   * usage balances, the app-provider snapshot and a pending optimistic
   * conversion. Only tenant, session and config survive. The new identity's
   * own values are merged in afterwards by the caller, so user B can never be
   * granted user A's plan or entitlements until the next server delivery.
   *
   * No-user → identified and re-identifying the same user are not switches
   * (see {@link isIdentifiedUserSwitch}) and keep merging.
   */
  private dropPreviousUserState(): void {
    this.resetEmailTypeSync();
    this.appValueReceivedAt.clear();
    this.clearTrialState();
    this.usageBalances = {};
    this.captureAppProviderState(undefined);
    this.pendingConversionPlan = undefined;
    this.userContext = {
      id: undefined,
      usage: {},
      custom: {},
      entitlements: {},
      personalization: {},
    };
  }

  /**
   * Run the trial lifecycle evaluation against the resolved trial view
   * (BL-0417). Called after every change that can move the view — the app's
   * context trial (`user.trial` at init, `update({ trial })`,
   * `setUserContext`, a server action's context, the client-context
   * delivery), `hydrate()`, a reset or user switch, and a Playbook load that
   * enables the triggers — so `trial_midpoint` / `trial_expiring` /
   * `trial_expired` fire whichever source supplied the trial.
   *
   * Each stage fires once per trial episode, including after sparse updates
   * and local-state reloads. Identity comes from the trial instance or start
   * time; legacy inputs start a new episode after an explicit end. While the
   * triggers are off (no Playbook loaded yet, or none authoring a `trials`
   * placement) nothing is evaluated or recorded, so a trial supplied before
   * the Playbook loads still fires once it does.
   */
  private syncTrialLifecycleWithView(): void {
    if (!this.placementBehavior.enableTrialAutoTriggers) return;
    this.evaluateTrialLifecycleTriggers(this.resolveTrialView()).catch(() => {
      // Lifecycle emission is best-effort; it must never break the verb.
    });
  }

  /**
   * Build a minimal provider context from the SDK's user state when no
   * explicit domain providers are registered.  This allows the local
   * placement resolver to access plan and usage data for token
   * interpolation (e.g. `{{usage_remaining}}`).
   */
  private synthesizeProviderContext(): Awaited<ReturnType<DomainProviderRegistry['resolveAll']>> | undefined {
    const plan = this.userContext.plan;
    // The matching identity is the first-class handle (plan 191): a context
    // carrying only `plan_handle` (no display object) still yields plan state.
    const planHandle = this.resolveContextPlanRaw();
    const usage = this.userContext.usage;
    // BL-0403: the ONE trial view — app-supplied `userContext.trial` or the
    // SDK-held status, whichever was written last. See {@link resolveTrialView}.
    const trial = this.resolveTrialView();
    // Billing-recovery signals (plan 138) → PlanProviderState for the Retention
    // `qualifier` triggers; the user's current tiers (plan 138 TASK-4) →
    // EntitlementProviderState for the `entitlement_gate.tier_threshold` gate.
    // Both are read straight off the user context, mirroring plan/usage/trial.
    const paymentFailed = this.userContext.payment_failed;
    const paymentAtRisk = this.userContext.payment_at_risk;
    const tiers = this.userContext.tiers;
    const hasTiers = tiers !== undefined && Object.keys(tiers).length > 0;
    // Experiment assignments (plan 183). Read straight off the user context
    // like plan/usage/tiers, so an app that passes `experiments` gets segment
    // enrollment and decision attribution without registering a provider.
    const experiments = this.userContext.experiments;
    const hasExperiments = experiments !== undefined && Object.keys(experiments).length > 0;
    // BL-0120: an integration supplying ONLY `initialData.trialStatus` (no
    // `plan` / `plan_handle`) must still get provider context — otherwise
    // `trial_ending` / `trial_progress` gating and `{{trial_days_remaining}}`
    // token derivation silently see no plan state at all. The trial view
    // defaults to `{ in_trial: false }` when nothing was supplied, so `trial.in_trial === true` is the
    // signal an integration actually supplied trial data; the other fields
    // are checked too so a non-time-mode or edge-state trial (e.g. only
    // `state` or usage-mode fields set, `in_trial` omitted) still counts.
    const hasTrial = carriesTrialData(trial);
    // BL-0402: the ONE usage view every usage reader shares — see
    // {@link resolveUsageView}. Built before the early return so an app that
    // reports usage only through `update({ usage })` still gets provider
    // context (and therefore threshold gating + usage tokens).
    const usageEntries = this.resolveUsageView();
    const hasUsageView = Object.keys(usageEntries).length > 0;
    if (!plan && !planHandle && !usage && !hasUsageView && !hasTiers && !hasExperiments && !hasTrial) return undefined;

    // PlanProvider trial fields — pass through every UserTrialStatus
    // field the @revt-eng/core types declare (plan 43 TASK-8). Both
    // the bundle resolver's matchesTrialTrigger and applyMilestoneSupersession
    // read from these; partial population would silently break
    // trial-trigger gating for usage-mode trials and trial_ended /
    // trial_converted placements. UserTrialStatus.day_number + days_remaining
    // are time-mode-only; usage_consumed / usage_remaining / usage_limit
    // are usage-mode-only; progress_percent + state are universal.
    const planTrialFields = {
      ...(trial.in_trial !== undefined ? { trialActive: trial.in_trial } : {}),
      ...(trial.trial_limit_type !== undefined ? { trialLimitType: trial.trial_limit_type } : {}),
      ...(trial.progress_percent !== undefined ? { trialProgressPercent: trial.progress_percent } : {}),
      ...(trial.days_remaining !== undefined ? { trialDaysRemaining: trial.days_remaining } : {}),
      ...(trial.day_number !== undefined && trial.days_remaining !== undefined
        ? { trialDaysTotal: trial.day_number + trial.days_remaining }
        : {}),
      ...(trial.state !== undefined ? { trialState: trial.state } : {}),
      ...(trial.usage_entitlement_handle !== undefined ? { trialUsageEntitlementHandle: trial.usage_entitlement_handle } : {}),
      ...(trial.usage_consumed !== undefined ? { trialUsageConsumed: trial.usage_consumed } : {}),
      ...(trial.usage_limit !== undefined ? { trialUsageLimit: trial.usage_limit } : {}),
    };

    return {
      ...(plan || planHandle || hasTrial || this.userContext.addons ? {
        plan: {
          // Identity from the first-class handle (plan 191 Q-1 amendment:
          // the object's symbol is `handle` — there is no plan id).
          currentPlanHandle: planHandle || (plan?.handle ?? ''),
          ...(plan?.name !== undefined ? { currentPlanName: plan.name } : {}),
          ...(plan?.billing_period !== undefined ? { billingPeriod: plan.billing_period } : {}),
          ...(this.userContext.addons !== undefined ? { addons: this.userContext.addons } : {}),
          ...planTrialFields,
          ...(paymentFailed !== undefined ? { paymentFailed } : {}),
          ...(paymentAtRisk !== undefined ? { paymentAtRisk } : {}),
        },
      } : {}),
      ...(hasUsageView || hasTiers ? {
        entitlements: {
          entries: {},
          usage: usageEntries,
          ...(hasTiers ? { tiers } : {}),
        },
      } : {}),
      ...(hasExperiments ? { experiments: { assignments: experiments } } : {}),
    };
  }

  private immutableProviderUserContext(): Readonly<HeldUserContext> {
    const snapshot = {
      ...this.userContext,
      ...(this.userContext.addons ? { addons: this.userContext.addons.map(holding => Object.freeze({ ...holding })) } : {}),
      ...(this.userContext.custom
        ? { custom: Object.freeze({ ...this.userContext.custom }) }
        : {}),
      ...(this.userContext.entitlements
        ? { entitlements: Object.freeze({ ...this.userContext.entitlements }) }
        : {}),
      ...(this.userContext.usage
        ? { usage: Object.freeze({ ...this.userContext.usage }) }
        : {}),
      ...(this.userContext.personalization
        ? { personalization: Object.freeze({ ...this.userContext.personalization }) }
        : {}),
      ...(this.userContext.experiments
        ? { experiments: Object.freeze({ ...this.userContext.experiments }) }
        : {}),
    };
    return Object.freeze(snapshot);
  }

  private invalidateEffectiveContext(): void {
    this.providerResolutionController.abort();
    this.providerResolutionController = new AbortController();
    this.contextRevision += 1;
    this.lastEffectiveContext = undefined;
    this.lastEffectiveSegmentIds = [];
    this.lastEffectiveSegmentHandles = [];
    this.lastHostedSegmentIds = undefined;
    this.providerRegistry.invalidateAll();
    this.decisionCache.clear();
  }

  private providerResolutionInput() {
    return {
      userContext: this.immutableProviderUserContext(),
      contextRevision: String(this.contextRevision),
      signal: this.providerResolutionController.signal,
    } satisfies DomainProviderResolutionInput;
  }

  private async resolveEffectiveProviderContext(): Promise<{
    providers: ResolvedProviderContext | undefined;
    effective: EffectiveUserContextResolution & {
      readonly userContext: Readonly<HeldUserContext>;
    };
  }> {
    const input = this.providerResolutionInput();
    const { contextRevision: revision, signal, userContext } = input;
    const synthesized = this.synthesizeProviderContext();

    return (async () => {
      const resolved = this.providerRegistry.size > 0
        ? await this.providerRegistry.resolveAll(input)
        : undefined;
      this.captureAppProviderState(resolved);
      if (signal.aborted || revision !== String(this.contextRevision)) {
        return this.resolveEffectiveProviderContext();
      }

      const effective = composeEffectiveExperimentContext(
        userContext,
        resolved?.experiments,
        revision,
      );
      const experimentSelections = effective.experimentSelections;
      const experimentAssignments = effective.userContext.experiments ?? {};
      const hasExperimentState = Object.keys(experimentSelections).length > 0
        || Object.keys(experimentAssignments).length > 0;
      const configuredSegments = this.getConfiguredPlaybook()?.segments ?? [];
      const targetingState = this.buildTargetingState(effective.userContext);
      const evaluatedSegmentIds = evaluateSegments(
        configuredSegments,
        targetingState.segmentTraits,
        experimentAssignments,
      );
      const segmentIds = [...new Set([
        ...(resolved?.segments?.segmentIds ?? []),
        ...evaluatedSegmentIds,
      ])];
      // `segmentSlugs` is the handle-bearing field, and it is the same field in
      // every runtime: the server ports key segment matching off `segment_slugs`
      // and treat `segment_ids` as minted ids. `evaluateSegments` returns
      // `segment.handle`, so the evaluated set belongs here — without it a
      // payload's `segment_chips` (which are handles) would match nothing once
      // the resolver enforces them (plan 233 TASK-7).
      const segmentSlugs = [...new Set([
        ...(resolved?.segments?.segmentSlugs ?? []),
        ...evaluatedSegmentIds,
      ])];
      const hasSegmentState = segmentIds.length > 0 || resolved?.segments !== undefined;
      const providers: ResolvedProviderContext | undefined = (
        synthesized || resolved || hasExperimentState || hasSegmentState
      ) ? {
          ...synthesized,
          ...resolved,
          ...(hasExperimentState ? {
            experiments: {
              assignments: { ...experimentAssignments },
              selections: { ...experimentSelections },
            },
          } : {}),
          ...(hasSegmentState ? {
            segments: {
              ...resolved?.segments,
              segmentIds,
              segmentSlugs,
            },
          } : {}),
        } : undefined;

      this.markAllSegmentsDirty();
      this.lastEffectiveContext = effective;
      this.lastEffectiveSegmentIds = segmentIds;
      // Plan 282 TASK-9: the handle set and the hosted-only minted ids, held
      // separately so the interaction lane never mixes the two the way the
      // legacy `segment_ids` union above does.
      this.lastEffectiveSegmentHandles = segmentSlugs;
      const hostedSegmentIds = resolved?.segments?.segmentIds;
      this.lastHostedSegmentIds = hostedSegmentIds && hostedSegmentIds.length > 0
        ? [...hostedSegmentIds]
        : undefined;
      this.emitExperimentAssignmentFacts(effective);
      return { providers, effective };
    })();
  }

  /**
   * Resolve the normalized variant used by RevTurbine decisions and telemetry.
   * Missing, conflicting, and unavailable assignments remain explicit and are
   * never converted to a control variant.
   *
   * @public
   */
  async getExperimentVariant(experimentHandle: string): Promise<ExperimentVariantSelection> {
    const handle = experimentHandle.trim();
    if (!handle) {
      return {
        status: 'unsupported',
        experimentHandle,
        reason: 'invalid_handle',
      };
    }
    const { effective } = await this.resolveEffectiveProviderContext();
    return effective.experimentSelections[handle] ?? {
      status: 'unsupported',
      experimentHandle: handle,
      reason: 'provider_missing',
    };
  }

  /**
   * Return the immutable ephemeral context currently entering local evaluation.
   *
   * @public
   */
  async getEffectiveUserContext(): Promise<Readonly<RevTurbineUserContext>> {
    return (await this.resolveEffectiveProviderContext()).effective.userContext;
  }

  /**
   * Emit `experiment_assigned` assignment facts for the resolved snapshot
   * (plan 224 TASK-8, war-games spec §9.1). One fact per (experiment handle,
   * experiment version, subject), declaration-gated and deduped per context
   * revision: re-resolution within one revision emits nothing new, and a new
   * revision re-emits the same idempotent `assignment_id`, which collapses in
   * storage. Only `status: 'assigned'` selections emit — an unenrolled
   * subject is absence (assignment spec §4), and provider failures
   * (`unavailable` / `unsupported` / `not_assigned`) never fabricate a fact.
   */
  private emitExperimentAssignmentFacts(effective: EffectiveUserContextResolution): void {
    if (this.assignmentFactDeclarationsByHandle.size === 0) return;
    if (this.emittedAssignmentFactRevision !== effective.contextRevision) {
      this.emittedAssignmentFactRevision = effective.contextRevision;
      this.emittedAssignmentFactKeys.clear();
    }
    for (const selection of Object.values(effective.experimentSelections)) {
      if (selection.status !== 'assigned') continue;
      const declaration = this.assignmentFactDeclarationsByHandle.get(selection.experimentHandle);
      // No declared canonical version → no fact. A fabricated (handle,
      // version) join key poisons SRM; a missing row does not.
      if (!declaration) continue;
      const declaredSubject =
        typeof declaration.subject === 'function' ? declaration.subject() : declaration.subject;
      const subjectId = (declaredSubject ?? this.userContext.id ?? '').trim();
      if (!subjectId) continue; // no stable subject → no fact; absent beats wrong
      const assignmentUnit = declaration.assignmentUnit ?? 'user';
      // JSON-array encoding keeps tuple fields unambiguous without relying
      // on a separator character the values could themselves contain.
      const dedupeKey = JSON.stringify([
        selection.experimentHandle,
        declaration.experimentVersion,
        assignmentUnit,
        subjectId,
        selection.variantHandle,
      ]);
      if (this.emittedAssignmentFactKeys.has(dedupeKey)) continue;
      this.emittedAssignmentFactKeys.add(dedupeKey);
      void this.emitExperimentAssignmentFact(declaration, selection, assignmentUnit, subjectId);
    }
  }

  /** Hash and emit one assignment fact; best-effort, never throws into the app. */
  private async emitExperimentAssignmentFact(
    declaration: ExperimentAssignmentFactDeclaration,
    selection: Extract<ExperimentVariantSelection, { status: 'assigned' }>,
    assignmentUnit: AssignmentFactUnit,
    subjectId: string,
  ): Promise<void> {
    try {
      // Idempotency key per ExperimentAssignmentFactSchema: a stable hash of
      // (tenant, experiment_handle, experiment_version, assignment_unit,
      // subject_id). Algorithm, fixed for every emitter of this fact:
      // SHA-256 over the UTF-8 bytes of the JSON array of the five fields
      // (version as a number), hex-encoded. JSON-array encoding keeps the
      // tuple unambiguous regardless of the characters ids contain, so
      // re-resolution of the same subject collapses in storage.
      const playbookReference = this.capturePlaybookReference();
      const assignmentId = await sha256Hex(new TextEncoder().encode(JSON.stringify([
        // The real tenant (a decision runs on a loaded Playbook, which names
        // it); the namespace only as a never-expected fallback.
        this.tenantId ?? this.tenantNamespace,
        selection.experimentHandle,
        declaration.experimentVersion,
        assignmentUnit,
        subjectId,
      ])));
      const options = { immediate: false };
      if (playbookReference) this.assignmentReferences.set(options, playbookReference);
      await this.emitPlatformEvent('experiment_assigned', {
        schema_version: 1,
        assignment_id: assignmentId,
        // Wire vocabulary is telemetry's (assignment spec §8): `experiment_id`
        // carries the experiment HANDLE; `variant_key` the variant identifier.
        experiment_id: selection.experimentHandle,
        experiment_version: declaration.experimentVersion,
        variant_key: selection.variantHandle,
        assignment_unit: assignmentUnit,
        subject_id: subjectId,
        assigned_at: new Date().toISOString(),
        ...(selection.providerHandle ? { provider_handle: selection.providerHandle } : {}),
        ...(selection.providerRevision !== undefined
          ? { provider_revision: String(selection.providerRevision) }
          : {}),
      }, options);
    } catch {
      // Telemetry must never break the calling app.
    }
  }

  private markAllSegmentsDirty(): void {
    this.dirtySegmentIds.clear();
    for (const segmentId of this.configuredSegmentsById.keys()) {
      this.dirtySegmentIds.add(segmentId);
    }
    this.segmentMembershipBySegmentId.clear();
  }

  private markSegmentsDirtyForFields(fields: Iterable<string>): void {
    for (const field of fields) {
      const segmentIds = this.segmentIdsByPredicateField.get(field);
      if (!segmentIds) continue;
      for (const segmentId of segmentIds) {
        this.dirtySegmentIds.add(segmentId);
      }
    }
  }

  private toSegmentEvaluationTraits(
    traits: SdkTraits,
    effectivePlan: string | undefined,
    usage: Record<string, number>,
  ): Record<string, string | number | boolean> {
    return coreToSegmentEvaluationTraits(traits, effectivePlan, usage);
  }

  private buildTargetingState(context: HeldUserContext): {
    effectivePlan: string | undefined;
    traits: SdkTraits;
    usage: Record<string, number>;
    segmentTraits: Record<string, string | number | boolean>;
  } {
    const targetingContext = context.email_type !== undefined && (context.builtin_dimensions?.email_type === undefined
      || this.emailTypeHintSource === 'browser_hint' || this.emailTypeHintSource === 'none')
      ? { ...context, builtin_dimensions: { ...context.builtin_dimensions, email_type: context.email_type } }
      : context;
    return coreBuildTargetingState(targetingContext, this.getConfiguredPlaybook(), this.usageBalances);
  }

  private markSegmentsDirtyFromContextChange(
    previousContext: HeldUserContext,
    nextContext: HeldUserContext,
  ): void {
    if (this.configuredSegmentsById.size === 0) return;

    const previousUserId = previousContext.id ?? '';
    const nextUserId = nextContext.id ?? '';
    if (previousUserId !== nextUserId) {
      this.segmentMembershipUserId = nextUserId;
      this.markAllSegmentsDirty();
      return;
    }

    const previousState = this.buildTargetingState(previousContext);
    const nextState = this.buildTargetingState(nextContext);

    const changedFields = new Set<string>();
    const allFields = new Set<string>([
      ...Object.keys(previousState.segmentTraits),
      ...Object.keys(nextState.segmentTraits),
    ]);

    for (const field of allFields) {
      if (previousState.segmentTraits[field] !== nextState.segmentTraits[field]) {
        changedFields.add(field);
      }
    }

    this.markSegmentsDirtyForFields(changedFields);
  }

  /** Resolve current pathname from page context or window.location (server-safe). */
  private currentPathname(): string {
    if (this.pageContext.url) {
      try { return new URL(this.pageContext.url).pathname; } catch { /* fall through */ }
    }
    if (isBrowser()) return window.location.pathname;
    return '/';
  }

  disableForProviderFailure(reason: string): void {
    if (this.sdkDisabledByProviderFailure) return;
    this.sdkDisabledByProviderFailure = true;
    this.sdkDisabledReason = reason;
    this.decisionCache.clear();
    this.persistDecisionCache();
    console.warn(`[RevTurbine] SDK disabled after provider fallback chain failed: ${reason}`);
  }

  /**
   * Whether the SDK is in its disabled/fallback state: either the provider
   * chain failed ({@link disableForProviderFailure}) or — ST-1416 — there is no
   * identified user. Both answer every decision and check with their fallback;
   * the reason differs ({@link disabledReason}).
   */
  private isSdkDisabled(): boolean {
    return this.sdkDisabledByProviderFailure || this.identifiedUserId === undefined;
  }

  /** Why the SDK is disabled: the provider-failure reason, else {@link USER_REQUIRED_REASON}. */
  private disabledReason(): string {
    return this.sdkDisabledReason ?? (
      this.sdkDisabledByProviderFailure ? 'sdk_disabled_provider_failure' : USER_REQUIRED_REASON
    );
  }

  private disabledDecisionForPlacement(
    placementId: string,
    placementName?: string,
  ): RevTurbinePlacementDecision {
    // A missing user (ST-1416) is never rendered as a placeholder: with no
    // UserContext there is no experience to stand in for.
    const userRequired = !this.sdkDisabledByProviderFailure;
    const reason = userRequired ? USER_REQUIRED_REASON : 'sdk_disabled_provider_failure';
    const visible = !userRequired && this.providerFailureSlotBehavior === 'placeholder';
    const title = visible
      ? `${placementName ?? placementId} temporarily unavailable`
      : `${placementName ?? placementId} unavailable`;
    const body = visible
      ? 'This placement is in safe fallback mode because all configured providers failed.'
      : userRequired
        ? 'This placement is hidden because the SDK has no identified user.'
        : 'This placement is currently hidden because provider fallback resolution failed.';

    this.emitResolutionFailure({
      reason,
      placement_handle: placementId,
    });
    return {
      placementId,
      requestId: requestId(),
      visible,
      decisionSource: 'fallback',
      reasonCodes: [reason],
      suppressionReason: visible ? undefined : reason,
      content: decisionContent(
        title,
        body,
        visible ? 'Retry later' : 'Continue',
      ),
    };
  }

  private disabledPlacementOutputForConfig(
    config: RevTurbinePlacementRequestConfig,
  ): PlacementOutput | null {
    if (!this.sdkDisabledByProviderFailure || this.providerFailureSlotBehavior !== 'placeholder') {
      return null;
    }

    const outputId = `disabled_output_${requestId()}`;
    const title = config.slotId
      ? `${config.slotId} temporarily unavailable`
      : 'Placement temporarily unavailable';

    return {
      output_id: outputId,
      category: 'fallback',
      surface: {
        type: resolvePlacementComponentType(config) ?? 'banner',
        slot_id: config.slotId,
      },
      content: {
        title,
        header: title,
        body: 'This placement is in safe fallback mode because all configured providers failed.',
        cta_label: 'Retry later',
      },
      rule_id: 'sdk_disabled_provider_failure',
      decision_id: outputId,
      config_version: 'sdk-fallback',
      present_upsell: false,
    };
  }

  /**
   * Whether the integrator explicitly configured an endpoint for `key`.
   *
   * Most SDK endpoints have a working default on `revturbine-web`, so the
   * override is a convenience. A few do not — `placementTypes` is the live
   * example: `/api/sdk/placement-types` was never built, and there is no
   * `placement_types` table behind it. For those, the default is not a
   * fallback but a guaranteed 404, so the call is only meaningful when the
   * integrator has pointed it somewhere real (`custom_endpoints`).
   *
   * @internal
   */
  private hasEndpointOverride(key: keyof RevTurbineEndpointOverrides): boolean {
    const override = this.endpointOverrides[key];
    return typeof override === 'string' && override.trim().length > 0;
  }

  private endpointFor(
    key: keyof RevTurbineEndpointOverrides,
    defaultPath: string,
  ): string {
    const override = this.endpointOverrides[key];
    if (override && override.trim().length > 0) {
      if (/^https?:\/\//i.test(override)) {
        return override;
      }
      return `${this.endpoint}${override.startsWith('/') ? '' : '/'}${override}`;
    }
    return `${this.endpoint}${defaultPath}`;
  }

  /**
   * The `placement_slots[]` entry the loaded Playbook authors for a request.
   *
   * BL-0119. `placement_slots` is the authored registry of surfaces: an entry
   * declares a slot's `id`, `surface_type` and `template`, and a placement
   * targets it through `trigger.slot_id`. Scaffold's headless `LocalRuntime`
   * has always resolved it (`slotRecordForConfig`); the browser SDK never did,
   * so a slot-id lookup had nothing to match against and every caller who had
   * not already driven a decision through that slot got `null` /
   * `placement_not_found` while a by-name lookup worked.
   *
   * The matching rules are kept identical to `LocalRuntime.slotRecordForConfig`
   * on purpose — a slot id wins outright; otherwise the component type matches
   * the slot's `surface_type`. Divergence here is divergence in what the same
   * Playbook decides in the browser versus headless.
   *
   * @internal
   */
  private authoredSurfaceSlotFor(
    config: RevTurbinePlacementRequestConfig,
  ): AuthoredSurfaceSlot | undefined {
    const slots = this.getConfiguredPlaybook()?.placement_slots;
    if (!Array.isArray(slots) || slots.length === 0) return undefined;

    if (config.slotId) {
      return slots.find((slot) => slot?.id === config.slotId);
    }

    const componentType = resolvePlacementComponentType(config);
    if (!componentType) return undefined;
    return slots.find((slot) => slot?.surface_type === componentType);
  }

  /**
   * The surface template ids the Playbook declares for an authored slot id.
   *
   * BL-0119. `surface_template_ids` on the registered record is what drops the
   * shared resolver into its slot branch; without it the resolver falls back to
   * direct lookup, which is keyed by placement name/id and can never match a
   * slot id. An integrator who declared the slot in config should not also have
   * to repeat its template at the `registerSurfaceSlot()` call site.
   *
   * @internal
   */
  private authoredSlotTemplateIds(slotId: string): string[] {
    if (!slotId) return [];
    const slot = this.authoredSurfaceSlotFor({ slotId });
    return slot?.template ? [slot.template] : [];
  }

  /**
   * Resolve a placement request through the Playbook's authored slot registry.
   *
   * BL-0119. Runs only after the local placement cache misses, so an already
   * decided slot keeps its cached output and this path adds no behavior for
   * requests the SDK could already answer. Registration is deliberately local:
   * reading a placement must never write a surface slot back to the control
   * plane.
   *
   * @internal
   */
  private async placementFromAuthoredSlot(
    config: RevTurbinePlacementRequestConfig,
  ): Promise<PlacementOutput | null> {
    const slot = this.authoredSurfaceSlotFor(config);
    if (!slot?.id) return null;

    const record = await this.buildSurfaceSlotRecord({
      id: slot.id,
      // ST-9990: a slot reference may name no placement (absent or empty
      // `placement_handle`); the record is then named by the slot id.
      name: config.placementHandle ?? (slot.placement_handle ? slot.placement_handle : slot.id),
      ...(slot.template ? { surfaceTemplateIds: [slot.template] } : {}),
      metadata: {
        surface_type: slot.surface_type,
        ...(config.entitlementHandle ? { entitlement_handle: config.entitlementHandle } : {}),
        ...(config.fixedOnly ? { fixedOnly: true } : {}),
      },
    });
    this.commitSurfaceSlotRecord(record);

    const decision = await this.getPlacementDecision({
      placementId: record.id,
      userId: this.getUserContext().user_id,
      ...(config.moment ? { moment: config.moment } : {}),
    });
    if (!decision.visible) return null;
    return decision.output ?? null;
  }

  /**
   * @param restoreUserContext - restore the persisted user context over the
   *   one the app supplied. `true` at construction (the init `user` is the
   *   persisted user's own reload); `false` when the runtime starts late, from
   *   `identify()` / `setUserContext()`, where the app has just supplied the
   *   current context and older persisted values must not overwrite it.
   */
  private hydrateLocalRuntimeState(restoreUserContext = true): void {
    if (!this.isLocalOnlyMode()) return;

    const fromInit = this.localRuntime?.initialData;
    if (fromInit?.placementDecisionsByPlacementId) {
      for (const [key, value] of Object.entries(fromInit.placementDecisionsByPlacementId)) {
        this.localDecisionsByPlacementId.set(key, value);
      }
    }
    if (fromInit?.entitlementByHandle) {
      for (const [key, value] of Object.entries(fromInit.entitlementByHandle)) {
        this.localEntitlementsByHandle.set(key, value);
      }
    }
    if (fromInit?.userContextByUserId) {
      for (const [key, value] of Object.entries(fromInit.userContextByUserId)) {
        this.localUserContextsByUserId.set(key, value);
      }
    }
    if (fromInit?.trialStatus) {
      this.writeTrialStatus(fromInit.trialStatus);
    }

    const raw = this.persistentStore.getItem(this.localStorageKey);
    if (!raw) {
      this.persistLocalRuntimeState();
      return;
    }

    try {
      const parsed = JSON.parse(raw) as {
        userContext?: RevTurbineUserContext;
        pageContext?: RevTurbinePageContext;
        usageBalances?: UsageBalances;
        placements?: RevTurbinePlacementRecord[];
        decisions?: Record<string, RevTurbinePlacementDecision>;
        entitlements?: Record<string, EntitlementResult>;
        userContexts?: Record<string, UserTargetingContext>;
        trialStatus?: RevTurbineTrialContext;
        trialStatusSupplied?: boolean;
        trialViewSource?: 'context' | 'status';
        trialTriggerHistory?: unknown; // sdk-ok: boundary-parse — restore validates this app-writable JSON field
      };

      // ST-1837: remove an older SDK's saved address before restoring context.
      // Use the sanitized blob even when this call restores only runtime state.
      if (parsed.userContext && Object.prototype.hasOwnProperty.call(parsed.userContext, 'email')) {
        parsed.userContext = localRuntimeUserContext(parsed.userContext);
        this.persistentStore.setItem(this.localStorageKey, JSON.stringify(parsed));
      }

      // BL-0352 / BL-0381: a state blob persisted before server-assigned keys
      // were dropped at the entry points may still carry them (including an
      // app-set `builtin_dimensions`); purge on restore. Browser storage is
      // app-writable, so a persisted built-in value is never trusted — the
      // next client-context delivery re-supplies the server's values.
      // ST-1416: only the SAME user's persisted context is restored. The blob
      // is keyed by tenant, not by user, so a different (or id-less) persisted
      // user must never lend its identity or traits to this one.
      if (restoreUserContext && parsed.userContext && parsed.userContext.id === this.identifiedUserId) {
        const restored = withoutServerAssignedKeys(parsed.userContext).accepted;
        this.userContext = this.mergeUserContext({
          ...restored,
          email_type: this.userContext.email_type ?? restored.email_type,
        });
      }
      if (parsed.pageContext) this.pageContext = this.mergePageContext(parsed.pageContext);
      if (parsed.usageBalances) this.usageBalances = { ...this.usageBalances, ...parsed.usageBalances };
      for (const placement of parsed.placements || []) {
        this.placements.set(placement.id, placement);
      }
      for (const [key, value] of Object.entries(parsed.decisions || {})) {
        this.localDecisionsByPlacementId.set(key, value);
      }
      for (const [key, value] of Object.entries(parsed.entitlements || {})) {
        this.localEntitlementsByHandle.set(key, value);
      }
      for (const [key, value] of Object.entries(parsed.userContexts || {})) {
        this.localUserContextsByUserId.set(key, value);
      }
      // BL-0403: restore the SDK trial status only when one was actually
      // supplied (a blob written before `trialStatusSupplied` existed counts
      // when it carries trial data) — the persisted `{ in_trial: false }`
      // default must not displace an `initialData.trialStatus` or mask the
      // app's context trial. Then re-establish which source was the newer one
      // when the blob was written, so a reload resolves the same trial view.
      const statusSupplied = parsed.trialStatusSupplied
        ?? (parsed.trialStatus !== undefined && carriesTrialData(parsed.trialStatus));
      if (parsed.trialStatus && statusSupplied) {
        this.writeTrialStatus(parsed.trialStatus);
      }
      if (parsed.trialViewSource === 'context' && isRecord(this.userContext.trial)) {
        this.contextTrialWrittenAt = ++this.trialWriteClock;
      }
      this.trialTriggerHistory.restore(parsed.trialTriggerHistory);
    } catch {
      this.persistentStore.removeItem(this.localStorageKey);
      this.persistLocalRuntimeState();
    }
  }

  private persistLocalRuntimeState(): void {
    if (!this.isLocalOnlyMode()) return;
    // ST-1416: no user, no user-scoped storage.
    if (this.identifiedUserId === undefined) return;
    try {
      const payload = {
        userContext: localRuntimeUserContext(this.userContext,
          this.emailTypeHintSource === 'browser_hint' || this.emailTypeHintSource === 'none'),
        pageContext: this.pageContext,
        usageBalances: this.usageBalances,
        placements: Array.from(this.placements.values()),
        decisions: Object.fromEntries(this.localDecisionsByPlacementId.entries()),
        entitlements: Object.fromEntries(this.localEntitlementsByHandle.entries()),
        userContexts: Object.fromEntries(this.localUserContextsByUserId.entries()),
        trialStatus: this.localTrialStatus,
        // BL-0403: which trial source was supplied / newest, so a reload
        // resolves the same trial view (see hydrateLocalRuntimeState).
        trialStatusSupplied: this.trialStatusWrittenAt > 0,
        trialViewSource: this.resolveTrialView() === this.localTrialStatus ? 'status' : 'context',
        trialTriggerHistory: this.trialTriggerHistory.snapshot(),
      };
      this.persistentStore.setItem(this.localStorageKey, JSON.stringify(payload));
    } catch {
      // Best effort persistence for local-only runtime.
    }
  }

  // ST-1416: user-scoped storage is keyed by the IDENTIFIED user's id (it was
  // keyed by a per-browser anonymous id). With no identified user there is no
  // key (`undefined`) and the hydrate/persist methods below do nothing, so an
  // SDK without a user reads and writes no user-scoped storage at all.
  private userScopedStorageKey(prefix: string): string | undefined {
    const userId = this.identifiedUserId;
    return userId === undefined ? undefined : `${prefix}:${this.tenantNamespace}:${userId}`;
  }

  private decisionCacheStorageKey(): string | undefined {
    // Old persisted answers have no endpoint/credential/environment binding.
    // Connected answers therefore stay in this provider instance's memory;
    // legacy keys remain untouched for local-only/custom-provider callers.
    if (this.configProvider?.deliveryEnvironment) return undefined;
    return this.userScopedStorageKey(DECISION_CACHE_STORAGE_PREFIX);
  }

  private interactionStateStorageKey(): string | undefined {
    return this.userScopedStorageKey(INTERACTION_STATE_STORAGE_PREFIX);
  }

  private presentationCapsStorageKey(): string | undefined {
    return this.userScopedStorageKey(PRESENTATION_CAPS_STORAGE_PREFIX);
  }

  private outputPlacementIndexStorageKey(): string | undefined {
    return this.userScopedStorageKey(OUTPUT_PLACEMENT_INDEX_STORAGE_PREFIX);
  }

  /**
   * Remember which placement an output belonged to.
   *
   * Called from every path that hands a decision to a caller, because any
   * output a caller can see is an output they can later pass to `convert()`.
   */
  private indexDecisionOutput(
    decision: RevTurbinePlacementDecision,
    chain?: PlacementChainOrigin,
    presentationPlacementId = decision.placementId,
  ): void {
    const outputId = decision.output?.output_id;
    if (typeof outputId !== 'string' || outputId.length === 0) return;
    if (typeof presentationPlacementId !== 'string' || presentationPlacementId.length === 0) return;

    // Re-inserting moves the key to the end of the Map's insertion order, so
    // the eviction below drops the least recently decided output rather than
    // whichever one happened to be indexed first.
    this.outputPlacementIndex.delete(outputId);
    this.outputPlacementIndex.set(outputId, {
      playbookReference: this.capturePlaybookReference(),
      ...(chain ? { chain: {
        origin_output_id: chain.origin_output_id,
        ...(chain.origin_placement_id ? { origin_placement_id: chain.origin_placement_id } : {}),
        ...(chain.origin_decision_id ? { origin_decision_id: chain.origin_decision_id } : {}),
      } } : {}),
      placementId: presentationPlacementId,
      category: decision.output?.category,
      treatmentId: decision.output?.rule_id,
      surfaceSlotId: decision.output?.surface?.slot_id,
      surfaceTemplateId: decision.output?.surface?.template,
      decisionId: decision.output?.decision_id,
      experimentId: decision.output?.experiment_id,
      variantKey: decision.output?.variant_key,
      // BL-0182: remembered here so an output-addressed `convert()` /
      // `dismiss()` / `snooze()`, which receives only an output id, can still
      // name the rule it acted on.
      ruleHandle: decision.output?.rule_id,
      // BL-0004: the plan this output's CTA converts onto, for the optimistic
      // half of the post-conversion context refresh.
      targetPlanHandle: outputCtaPlanHandle(decision.output),
      // Plan 282 TASK-9: what a later click on this output needs to emit
      // `checkout_started` honestly, and the segments the interaction row
      // reports. Every decision path resolves the effective context before it
      // reaches here, so these are the sets the decision was made under: the
      // handles (scaffold's `evaluateSegments` plus hosted slugs) and, apart
      // from them, the minted ids a hosted context supplied — absent locally.
      ctaActionType: outputCtaActionType(decision.output),
      segmentHandles: [...this.lastEffectiveSegmentHandles],
      ...(this.lastHostedSegmentIds ? { segmentIds: [...this.lastHostedSegmentIds] } : {}),
    });

    while (this.outputPlacementIndex.size > this.outputPlacementIndexLimit) {
      const oldest = this.outputPlacementIndex.keys().next();
      if (oldest.done) break;
      this.outputPlacementIndex.delete(oldest.value);
    }
    this.persistOutputPlacementIndex();
  }

  private hydrateOutputPlacementIndex(): void {
    const storageKey = this.outputPlacementIndexStorageKey();
    if (storageKey === undefined) return;
    const raw = this.persistentStore.getItem(storageKey);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Record<string, OutputPlacementRef>;
      Object.entries(parsed).forEach(([outputId, ref]) => {
        if (!ref || typeof ref !== 'object') return;
        if (typeof ref.placementId !== 'string' || ref.placementId.length === 0) return;
        this.outputPlacementIndex.set(outputId, ref);
      });
    } catch {
      this.persistentStore.removeItem(storageKey);
    }
  }

  private persistOutputPlacementIndex(): void {
    const storageKey = this.outputPlacementIndexStorageKey();
    if (storageKey === undefined) return;
    try {
      this.persistentStore.setItem(
        storageKey,
        JSON.stringify(Object.fromEntries(this.outputPlacementIndex.entries())),
      );
    } catch {
      // Quota/serialization issues are non-fatal; the in-memory index still works
      // for the rest of this page load.
    }
  }

  private hydrateDecisionCache(): void {
    const storageKey = this.decisionCacheStorageKey();
    if (storageKey === undefined) return;
    const raw = this.sessionStore.getItem(storageKey);
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw) as Record<string, CacheEntry<RevTurbinePlacementDecision>>;
      const now = Date.now();
      Object.entries(parsed).forEach(([key, entry]) => {
        if (!entry || typeof entry !== 'object') return;
        if (!Number.isFinite(entry.expiresAt) || entry.expiresAt <= now) return;
        this.decisionCache.set(key, entry);
      });
    } catch {
      this.sessionStore.removeItem(storageKey);
    }
  }

  private persistDecisionCache(): void {
    const storageKey = this.decisionCacheStorageKey();
    if (storageKey === undefined) return;
    const now = Date.now();
    const payload = Object.fromEntries(
      Array.from(this.decisionCache.entries()).filter(([, value]) => value.expiresAt > now),
    );
    try {
      this.sessionStore.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // Swallow quota/serialization issues and continue with in-memory cache.
    }
  }

  private hydrateInteractionState(): void {
    const storageKey = this.interactionStateStorageKey();
    if (storageKey === undefined) return;
    const raw = this.persistentStore.getItem(storageKey);
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw) as Record<string, InteractionState>;
      Object.entries(parsed).forEach(([key, state]) => {
        if (!state || typeof state !== 'object') return;
        const entry = { ...state };
        if (entry.lastInteractionType === 'cta_completed') delete entry.suppressedUntil;
        // ST-1696 C3b: a bare click starts no cooldown, so a window written by
        // an SDK that used to start one is not honoured.
        if (entry.lastInteractionType === 'cta_clicked') delete entry.suppressedUntil;
        this.interactionState.set(key, entry);
      });
    } catch {
      this.persistentStore.removeItem(storageKey);
    }
  }

  private persistInteractionState(): void {
    const storageKey = this.interactionStateStorageKey();
    if (storageKey === undefined) return;
    const payload = Object.fromEntries(this.interactionState.entries());
    try {
      this.persistentStore.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // Swallow quota/serialization issues and continue with in-memory state.
    }
  }

  /** The Playbook's overall presentation cap rules, memoised per config object. */
  private presentationCapSettings(): PresentationCapSettings | null {
    const config = this.getConfiguredPlaybook();
    if (!this.presentationCapSettingsMemo || this.presentationCapSettingsMemo.config !== config) {
      this.presentationCapSettingsMemo = { config, settings: corePresentationCapSettingsFromPlaybook(config) };
    }
    return this.presentationCapSettingsMemo.settings;
  }

  /** Start of this tab's session, persisted in session storage. */
  private sessionStartedAt(): number {
    if (this.sessionStartedAtMs !== null) return this.sessionStartedAtMs;
    const key = `${SESSION_STARTED_STORAGE_PREFIX}:${this.tenantNamespace}`;
    let started: number | null = null;
    try {
      const raw = Number(this.sessionStore.getItem(key));
      if (Number.isFinite(raw) && raw > 0) started = raw;
    } catch {
      // Session storage unavailable — fall back to this instance's lifetime.
    }
    if (started === null) {
      started = Date.now();
      try {
        this.sessionStore.setItem(key, String(started));
      } catch {
        // Best effort.
      }
    }
    this.sessionStartedAtMs = started;
    return started;
  }

  private presentationCapHistoryKey(): string {
    return `${PRESENTATION_CAP_RULES_STORAGE_PREFIX}:${this.tenantNamespace}:${this.identifiedUserId ?? ''}`;
  }

  /** History for the current user, hydrated lazily and re-read when the user changes. */
  private currentPresentationCapHistory(): PresentationCapHistory {
    const key = this.presentationCapHistoryKey();
    const sessionStartedAt = this.sessionStartedAt();
    if (this.presentationCapHistory?.key === key) {
      return { ...this.presentationCapHistory.history, sessionStartedAt };
    }
    const history = this.storedPresentationCapHistory(key, sessionStartedAt)
      ?? coreEmptyPresentationCapHistory(sessionStartedAt);
    this.presentationCapHistory = { key, history };
    return history;
  }

  /** The overall presentation history as stored, or `null` when none is readable. */
  private storedPresentationCapHistory(key: string, sessionStartedAt: number): PresentationCapHistory | null {
    try {
      const raw = this.persistentStore.getItem(key);
      const parsed: unknown = raw ? JSON.parse(raw) : null; // sdk-ok: boundary-parse
      if (isRecord(parsed) && isRecord(parsed.presentations)) {
        const presentations: Record<string, number[]> = {};
        for (const [ruleId, stamps] of Object.entries(parsed.presentations)) {
          if (Array.isArray(stamps)) {
            presentations[ruleId] = stamps.filter((ts): ts is number => typeof ts === 'number' && Number.isFinite(ts));
          }
        }
        const last = typeof parsed.lastDiscretionaryAt === 'number' ? parsed.lastDiscretionaryAt : null;
        return { presentations, lastDiscretionaryAt: last, sessionStartedAt };
      }
    } catch {
      this.persistentStore.removeItem(key);
    }
    return null;
  }

  /**
   * Fold in the presentations another SDK instance on the same storage (a
   * second tab) has counted since this one last read them. Each instance keeps
   * its counts in memory and writes the whole record back, so without this a
   * tab would both miss the other's count and overwrite it. Called before a
   * presentation is admitted, never on a kept winner's repeat decision.
   * Nothing stored is dropped from memory: a failed write must not lift a cap.
   */
  private syncPresentationCountsFromStore(): void {
    if (!this.placementBehavior.enableClientCapsEnforcement) return;
    const capsKey = this.presentationCapsStorageKey();
    if (capsKey !== undefined) {
      try {
        const raw = this.persistentStore.getItem(capsKey);
        const parsed: unknown = raw ? JSON.parse(raw) : null; // sdk-ok: boundary-parse
        if (isRecord(parsed)) {
          for (const [key, value] of Object.entries(parsed)) {
            if (!isRecord(value)) continue;
            const stored = Array.isArray(value.seenAt)
              ? value.seenAt.filter((ts): ts is number => typeof ts === 'number' && Number.isFinite(ts) && ts > 0)
              : [];
            const storedCooldown = typeof value.cooldownUntil === 'number' && Number.isFinite(value.cooldownUntil)
              ? value.cooldownUntil : undefined;
            const mine = this.presentationCapsByKey.get(key);
            const cooldownUntil = mine?.cooldownUntil === undefined ? storedCooldown
              : storedCooldown === undefined ? mine.cooldownUntil : Math.max(mine.cooldownUntil, storedCooldown);
            this.presentationCapsByKey.set(key, {
              ...mine,
              seenAt: mergePresentationStamps(mine?.seenAt ?? [], stored),
              ...(cooldownUntil === undefined ? {} : { cooldownUntil }),
            });
          }
        }
      } catch {
        // An unreadable record leaves this instance's own counts in force.
      }
    }
    if (!this.presentationCapSettings()) return;
    const key = this.presentationCapHistoryKey();
    const mine = this.currentPresentationCapHistory();
    const stored = this.storedPresentationCapHistory(key, mine.sessionStartedAt);
    if (!stored) return;
    const presentations: Record<string, number[]> = { ...mine.presentations };
    for (const [ruleId, stamps] of Object.entries(stored.presentations)) {
      presentations[ruleId] = mergePresentationStamps(presentations[ruleId] ?? [], stamps);
    }
    const lastDiscretionaryAt = mine.lastDiscretionaryAt === null ? stored.lastDiscretionaryAt
      : stored.lastDiscretionaryAt === null ? mine.lastDiscretionaryAt
        : Math.max(mine.lastDiscretionaryAt, stored.lastDiscretionaryAt);
    this.presentationCapHistory = { key, history: { ...mine, presentations, lastDiscretionaryAt } };
  }

  private presentationCapCandidate(output: PlacementOutput, slotId: string | undefined) {
    return corePresentationCapCandidateForOutput(output, slotId);
  }

  /**
   * Pre-pick presentation policy (D-59), decided by core's candidate gate
   * (`evaluateCandidateGate`, the gate a hosted caller runs over its own
   * store): dismissal suppression, then per-payload caps, then the Playbook's
   * overall presentation cap rules and session cooldown. This method only
   * turns the browser's stored state into the gate's plain history. Reads
   * state only — the presentation is recorded after the decision.
   *
   * One deliberate difference from a plain core call (ST-1772): a target a
   * CTA chain asked for keeps its own per-payload caps but is not held back
   * by the overall presentation cap rules or the session cooldown, so the
   * gate is given no overall settings for it. Core alone would apply them to
   * a chained discretionary payload.
   */
  private candidateCapGate(
    output: PlacementOutput,
    slotId: string | undefined,
    chained = false,
    dismissalOnly = false,
  ): CandidateGateResult {
    const userId = this.getUserContext().user_id;
    const dismissal = userId && output.rule_id
      ? this.interactionState.get(this.interactionStateKey({ placementId: output.rule_id, userId }))
      : undefined;
    const enforceCaps = this.placementBehavior.enableClientCapsEnforcement && !dismissalOnly;
    // Session start and the overall history are read (and the session start
    // first written) only when the gate reaches that layer, as before.
    const presentationCaps = (): PresentationCapHistory => this.currentPresentationCapHistory();
    const history: CandidateGateHistory = {
      dismissals: dismissal && output.rule_id ? { [output.rule_id]: dismissal } : {},
      payloadCaps: enforceCaps ? { [coreCandidateGatePayloadKey(output)]: this.placementCapHistory(output).history } : {},
      get presentationCaps() { return chained ? undefined : presentationCaps(); },
    };
    return coreEvaluateCandidateGate(
      { output, chained, ...(slotId ? { slotId } : {}) },
      { presentationCaps: enforceCaps && !chained ? this.presentationCapSettings() : null, enforceCaps },
      history,
      Date.now(),
    );
  }

  /** @internal Charge a newly displayed slot winner, after resolving the current render race. */
  admitSlotPresentation(decision: RevTurbinePlacementDecision, slotId: string, presentationPlacementId?: string): boolean {
    const output = decision.output;
    if (!decision.visible || !output) return false;
    const chain = 'origin_output_id' in decision && typeof decision.origin_output_id === 'string'
      ? {
          origin_output_id: decision.origin_output_id,
          ...('origin_placement_id' in decision && typeof decision.origin_placement_id === 'string'
            ? { origin_placement_id: decision.origin_placement_id } : {}),
          ...('origin_decision_id' in decision && typeof decision.origin_decision_id === 'string'
            ? { origin_decision_id: decision.origin_decision_id } : {}),
        }
      : undefined;
    this.syncPresentationCountsFromStore();
    if (!this.candidateCapGate(output, slotId, !!chain).allowed) return false;
    this.applyPlacementCapsIfNeeded(output, { chained: !!chain });
    if (!chain) this.recordPresentationCapRules(output, slotId);
    this.indexDecisionOutput(decision, chain, presentationPlacementId);
    const slot = this.placements.get(decision.placementId);
    if (slot?.metadata?.surface_slot_category === 'fixed' && !chain) {
      this.localDecisionsByPlacementId.set(decision.placementId, decision);
    }
    return true;
  }

  private recordPresentationCapRules(output: PlacementOutput, slotId: string | undefined): void {
    if (!this.placementBehavior.enableClientCapsEnforcement) return;
    const settings = this.presentationCapSettings();
    if (!settings) return;
    const before = this.currentPresentationCapHistory();
    const after = coreRecordPresentationCapPresentation(settings, this.presentationCapCandidate(output, slotId), before, Date.now());
    if (after === before) return;
    const key = this.presentationCapHistoryKey();
    this.presentationCapHistory = { key, history: after };
    try {
      this.persistentStore.setItem(
        key,
        JSON.stringify({ presentations: after.presentations, lastDiscretionaryAt: after.lastDiscretionaryAt }),
      );
    } catch {
      // Best effort persistence.
    }
  }

  /**
   * D-60 + D-61: the resolver's gates read the SAME effective entitlements
   * `checkEntitlement` returns — the shared evaluation merged with
   * app-mirrored data — for every handle the Playbook, the user context or an
   * app provider knows. A gate slot's reported `entitlement_status` still
   * wins inside the resolver.
   */
  private withSlotEntitlementStatus(
    providers: ResolvedProviderContext | undefined,
    placement: RevTurbinePlacementRecord,
  ): ResolvedProviderContext | undefined {
    void placement;
    const playbook = this.getConfiguredPlaybook();
    if (!playbook) return providers;
    const handles = new Set<string>([
      ...(playbook.entitlements ?? []).map((entitlement) => entitlement.unique_handle),
      ...Object.keys(this.userContext.entitlements ?? {}),
      ...Object.keys(this.appProviderEntitlements),
    ]);
    const customResolver = this.isLocalOnlyMode() && this.localRuntime?.resolvers?.checkEntitlement;
    const entries: Record<string, EntitlementResult> = {};
    // The all-handles evaluation: core's map carries (and prints) no cost
    // diagnostics, so a bulk read never reports a missing cost for calls nobody
    // made (ST-1696).
    const probe = this.entitlementInputFor('', undefined);
    const appByHandle: Record<string, AppEntitlementInputs> = {};
    for (const handle of handles) {
      const app = this.appEntitlementInputsFor(handle);
      if (app) appByHandle[handle] = app;
    }
    let derived: Record<string, EntitlementResult> = {};
    if (probe) {
      const { handle: _handle, app: _app, ...base } = probe;
      derived = coreDeriveEffectiveEntitlements(base, appByHandle);
    }
    for (const handle of handles) {
      const result = (customResolver ? this.localEntitlementsByHandle.get(handle) : undefined)
        ?? derived[handle];
      if (result) entries[handle] = result;
    }
    return {
      ...providers,
      entitlements: { ...(providers?.entitlements ?? {}), entries, origin: undefined },
    };
  }

  private slotIdForRecord(record: RevTurbinePlacementRecord): string | undefined {
    const metadata = isRecord(record.metadata) ? record.metadata : {};
    return record.placementScopeKey ?? firstStringValue(metadata.surface_slot_id) ?? undefined;
  }

  private hydrateQualifierEpisodes(): void {
    const key = this.userScopedStorageKey(QUALIFIER_EPISODES_STORAGE_PREFIX);
    if (!key) return;
    try {
      const raw = JSON.parse(this.persistentStore.getItem(key) ?? '{}');
      if (!isRecord(raw)) return;
      for (const [rule, episode] of Object.entries(raw)) {
        if (!isRecord(episode) || typeof episode.active !== 'boolean' || !isRecord(episode.counts)) continue;
        const counts: Record<string, number> = Object.create(null);
        for (const [payload, count] of Object.entries(episode.counts)) {
          if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) counts[payload] = count;
        }
        this.qualifierEpisodes.set(rule, { active: episode.active, counts,
          ...(typeof episode.startedAt === 'number' && Number.isFinite(episode.startedAt) ? { startedAt: episode.startedAt } : {}) });
      }
    } catch { /* Storage can be missing or unavailable. */ }
  }

  private persistQualifierEpisodes(): void {
    const key = this.userScopedStorageKey(QUALIFIER_EPISODES_STORAGE_PREFIX);
    if (!key) return;
    try { this.persistentStore.setItem(key, JSON.stringify(Object.fromEntries(this.qualifierEpisodes))); }
    catch { /* Keep the in-memory counts when storage is unavailable. */ }
  }

  private observeQualifier(rule: string, active: boolean): void {
    const previous = this.qualifierEpisodes.get(rule);
    if (!this.identifiedUserId) return;
    if (previous?.active === active) {
      if (active && previous.startedAt !== undefined) this.impressionHistory.rearmDismissal(rule, previous.startedAt);
      return;
    }
    const startedAt = active && previous ? Date.now() : previous?.startedAt;
    if (active && startedAt !== undefined) {
      this.impressionHistory.rearmDismissal(rule, startedAt);
      const key = this.interactionStateKey({ placementId: rule, userId: this.identifiedUserId });
      const state = this.interactionState.get(key);
      if (state?.lastInteractionType === 'dismiss') {
        delete state.suppressedUntil;
        this.persistInteractionState();
      }
    }
    this.qualifierEpisodes.set(rule, { active, startedAt, counts: active ? Object.create(null) : previous?.counts ?? Object.create(null) });
    this.persistQualifierEpisodes();
  }

  private hydratePresentationCaps(): void {
    const storageKey = this.presentationCapsStorageKey();
    if (storageKey === undefined) return;
    const raw = this.persistentStore.getItem(storageKey);
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw) as Record<string, PresentationCapState>;
      for (const [key, value] of Object.entries(parsed)) {
        if (!value || typeof value !== 'object') continue;
        const seenAt = Array.isArray(value.seenAt)
          ? value.seenAt.filter((ts): ts is number => Number.isFinite(ts) && ts > 0)
          : [];
        const cooldownUntil = Number.isFinite(value.cooldownUntil)
          ? value.cooldownUntil
          : undefined;
        this.presentationCapsByKey.set(key, { seenAt, cooldownUntil });
      }
    } catch {
      this.persistentStore.removeItem(storageKey);
    }
  }

  private persistPresentationCaps(): void {
    const storageKey = this.presentationCapsStorageKey();
    if (storageKey === undefined) return;
    try {
      const payload = Object.fromEntries(this.presentationCapsByKey.entries());
      this.persistentStore.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // Best effort persistence.
    }
  }

  /**
   * The single resolver for the user's current plan identity (plan 168 REQ-4,
   * reshaped by plan 191 REQ-1/REQ-2 + the Q-1 amendment): the plan's
   * `unique_handle`, read from the first-class fields alone — flat
   * `plan_handle`, else the plan object's `handle` (there is no plan `id`).
   * `custom` is the customer's namespace — never a source of the SDK's own
   * plan semantics. Returns `''` when no plan is set; callers lowercase as
   * needed.
   */
  private resolveContextPlanRaw(): string {
    const handle = this.userContext.plan_handle;
    if (typeof handle === 'string' && handle.trim()) return handle.trim();
    const plan = this.userContext.plan;
    if (isRecord(plan) && typeof plan.handle === 'string' && plan.handle.trim()) return plan.handle.trim();
    return '';
  }

  /**
   * The set of identifiers (lowercased `unique_handle`) naming the user's
   * CURRENT plan for `entitlement_rule` plan-target matching. Identity is
   * handle-based everywhere (plan 191): rule targets carry handles, and the
   * context supplies the handle via `plan_handle` or `plan.handle`.
   */
  private activePlanIdentifiers(playbook: RevTurbineConfig): Set<string> {
    const raw = this.resolveContextPlanRaw();
    const current = String(raw || '').toLowerCase();
    const ids = new Set<string>();
    if (!current) return ids;
    ids.add(current);
    for (const plan of playbook.plans ?? []) {
      const handle = typeof plan.unique_handle === 'string' ? plan.unique_handle.toLowerCase() : '';
      if (handle === current) {
        ids.add(handle);
      }
    }
    return ids;
  }

  /** Whether a rule's plan targets include the active plan (no plan target = applies to all plans). */
  private ruleTargetsActivePlan(rule: JsonObject, activePlanIds: Set<string>): boolean {
    const targets = Array.isArray(rule.targets) ? rule.targets : [];
    const planTargets = targets.filter((t): t is JsonObject => isRecord(t) && t.kind === 'plan');
    if (planTargets.length === 0) return true;
    return planTargets.some((t) => typeof t.id === 'string' && activePlanIds.has(t.id.toLowerCase()));
  }

  private hydrateUsageLimitRulesFromPlaybook(): void {
    const playbook = this.getConfiguredPlaybook();
    if (!playbook) return;

    // Rebuilt on every context change (via recalculateDerivedUsageTraits), so
    // reset and re-scope to the CURRENT user's plan. Without this, every plan's
    // rule wrote to the same key (last-write-wins → the highest tier's limit
    // leaked to all users), and a plan switch kept the prior plan's limit.
    this.usageLimitByEntitlement.clear();
    const activePlanIds = this.activePlanIdentifiers(playbook);

    const entitlementHandleById = new Map<string, string>();
    const entitlements = playbook.entitlements ?? [];
    const entitlementByHandle = new Map(entitlements.map((item) => [item.unique_handle, item]));
    for (const item of entitlements) {
      const handle = typeof item.unique_handle === 'string' ? item.unique_handle : '';
      if (handle) entitlementHandleById.set(handle, handle);
    }

    const rules = playbook.entitlement_rules ?? [];

    for (const rule of rules) {
      if (!isRecord(rule)) continue;
      const entitlementId = typeof rule.entitlement_id === 'string' ? rule.entitlement_id : '';
      if (!entitlementId) continue;

      // Plan 147 (OQ-6): the wire is flat — read the rule's per-kind fields
      // directly (typed). `kind` / `unit` are derived fields exported configs
      // carry; no nested `type_fields` bag any more.
      const entitlement = entitlementByHandle.get(entitlementId);
      const kind = typeof rule.kind === 'string' ? rule.kind : entitlement?.type;
      const supportsUsageThreshold = kind === 'usage_limit' || kind === 'credits' || kind === 'seat';
      if (!supportsUsageThreshold) continue;

      const entitlementHandle = entitlementHandleById.get(entitlementId) ?? '';

      const rawUsageUnit = typeof rule.unit === 'string' ? rule.unit : entitlement?.unit ?? '';

      const normalizedUsageUnit = sanitizeUsageTokenPrefix(rawUsageUnit);
      const prefix = normalizedUsageUnit && !looksGenericUsageUnit(normalizedUsageUnit)
        ? normalizedUsageUnit
        : usageTokenPrefixFromEntitlementId(entitlementHandle || entitlementId);
      if (prefix) {
        this.usageTokenPrefixByEntitlement.set(entitlementId, prefix);
        if (entitlementHandle) {
          this.usageTokenPrefixByEntitlement.set(entitlementHandle, prefix);
        }
      }

      const limit = Number(kind === 'seat'
        ? rule.included_count ?? rule.max_seats
        : rule.limit_value ?? rule.allowance_value);
      if (!Number.isFinite(limit) || limit <= 0) continue;

      // Only record the limit when the rule applies to the user's current plan.
      // (The usage-unit prefix above is plan-agnostic and stays unconditional.)
      if (!this.ruleTargetsActivePlan(rule, activePlanIds)) continue;

      // The rule-level warning threshold is not carried on the flat wire (it
      // never was), so it defaults.
      const warningPercent = this.defaultUsageWarningPercent;

      this.usageLimitByEntitlement.set(entitlementId, { limit, warningPercent });
      if (entitlementHandle) {
        this.usageLimitByEntitlement.set(entitlementHandle, { limit, warningPercent });
      }
    }
  }

  // @revturbine-graph source:revturbine-sdk-internal:web-sdk/customer-side.ts#recalculateDerivedUsageTraits
  private recalculateDerivedUsageTraits(): void {
    const playbook = this.getConfiguredPlaybook();

    // Re-scope usage limits to the current plan on every context change — the
    // plan may have changed (identify / setUser) since the last hydrate.
    this.hydrateUsageLimitRulesFromPlaybook();

    const usageTokens = recalculateDerivedUsageTokens({
      context: this.userContext,
      playbook,
      usageBalances: this.usageBalances,
      usageTokenPrefixByEntitlement: this.usageTokenPrefixByEntitlement,
      usageThresholdLookup: (entitlement) => {
        // Personalization follows the same explicit limit as placement gating;
        // getUsage keeps its existing plan-allowance reporting contract.
        const limit = this.userContext.usage?.[entitlement]?.limit;
        return typeof limit === 'number' && Number.isFinite(limit) && limit >= 0
          ? { limit, warningPercent: this.defaultUsageWarningPercent }
          : this.usageThresholdForEntitlement(entitlement);
      },
    });

    const recommendationTokens = this.deriveRecommendedPlanTokens(playbook);

    this.userContext = {
      ...this.userContext,
      personalization: { ...usageTokens, ...recommendationTokens },
    };
  }

  /**
   * Resolves `{{recommended_plan_handle}}` and `{{recommended_plan_name}}`
   * tokens against the user's current commercial plan (per Appendix C.3
   * and targeting-studio-ui.md §4.1 — the base plan, NOT the trial-grant
   * overlay). Falls back to empty strings when the user has no current
   * plan, the plan is at the top of the hierarchy, or the exported config
   * has no plans.
   *
   * Q-3 (plan #46) audit: `userContext.plan.id` is the commercial plan;
   * `effectivePlanHandle` (resolved separately in `deriveLocalEntitlement`
   * for reverse-trial grants) is the trial overlay. The spec example
   * "Free user on Pro reverse trial → recommends Pro" works because Free
   * is the base; next-tier-up from Free is Pro.
   */
  private deriveRecommendedPlanTokens(
    playbook: RevTurbineConfig | undefined,
    recommendation?: { strategy: RecommendationStrategy; planOverride?: string },
  ): { recommended_plan_handle: string; recommended_plan_name: string } {
    const empty = { recommended_plan_handle: '', recommended_plan_name: '' };
    if (!playbook?.plans?.length) return empty;

    const currentPlanHandleRaw = this.resolveContextPlanRaw();
    const currentPlanHandle = String(currentPlanHandleRaw || '').toLowerCase();

    const planIRs = playbook.plans.map((p) => ({
      source_id: p.unique_handle,
      unique_handle: p.unique_handle,
      name: p.name,
      tier_position: p.tier_position ?? 0,
      sort_order: p.sort_order ?? 0,
    }));

    // Plan #47 (Q-1, option b): the user-context-time call uses the
    // `next_tier_up` default; per-placement callers (getPersonalizationTokens
    // with a payload) overlay a placement's authored strategy. Dispatch lives
    // in the parity-locked `resolveRecommendedPlanTokens` helper.
    return resolveRecommendedPlanTokens({
      strategy: recommendation?.strategy ?? 'next_tier_up',
      planOverride: recommendation?.planOverride,
      currentPlanHandle,
      plans: planIRs,
    });
  }

  /**
   * Return the SDK-resolved personalization token map.
   *
   * Reads from the transient `personalization` map on the user context,
   * which holds both SDK-derived tokens (plan_name, usage_current, etc.)
   * and app-provided tokens set via `setPersonalization()` or `identify()`.
   *
   * Pass the placement's payload (its `recommendation_strategy` /
   * `recommendation_plan_override` fields) to resolve the
   * `{{recommended_plan_handle}}` / `{{recommended_plan_name}}` tokens for
   * that specific placement (plan #47, Appendix C.3). Without a payload the
   * map carries the user-level `next_tier_up` default; with one, the
   * placement's authored strategy (e.g. a `custom` forced plan) overlays
   * those two tokens. All other tokens are unaffected.
   *
   * @param payload Optional placement payload carrying the per-placement
   *   recommendation strategy. Omit for the user-level default.
   */
  getPersonalizationTokens(payload?: {
    recommendation_strategy?: RecommendationStrategy | null;
    recommendation_plan_override?: string | null;
  }): RevTurbinePersonalizationTokens {
    const tokens: RevTurbinePersonalizationTokens = {};
    const personalization = this.userContext.personalization ?? {};

    for (const [key, value] of Object.entries(personalization)) {
      if (key === 'user_id') continue;
      if (typeof value === 'string' || typeof value === 'number') {
        tokens[key] = value;
      }
    }

    if (tokens.plan_name === undefined) {
      const configuredPlanName = configuredPlanNameFromPlaybook(
        this.getConfiguredPlaybook(),
        this.userContext.plan,
      );
      if (configuredPlanName) {
        tokens.plan_name = configuredPlanName;
      } else if (typeof this.userContext.plan === 'object' && this.userContext.plan?.name) {
        tokens.plan_name = this.userContext.plan.name;
      }
    }

    // Plan #47: when a placement payload is supplied, overlay the
    // placement-specific recommended-plan tokens (dispatched on its authored
    // strategy) on top of the user-level default.
    if (payload?.recommendation_strategy) {
      const recommended = this.deriveRecommendedPlanTokens(this.getConfiguredPlaybook(), {
        strategy: payload.recommendation_strategy,
        planOverride: payload.recommendation_plan_override ?? undefined,
      });
      tokens.recommended_plan_handle = recommended.recommended_plan_handle;
      tokens.recommended_plan_name = recommended.recommended_plan_name;
    }

    const priceTokens = this.priceTokensForProviders();
    if (tokens.plan_price === undefined) tokens.plan_price = priceTokens.plan_price;
    if (tokens.upgrade_plan_price === undefined) tokens.upgrade_plan_price = priceTokens.upgrade_plan_price;

    return tokens;
  }

  /**
   * Return the SDK-resolved entitlement snapshot for the active user.
   *
   * The returned object is keyed by entitlement handle and reflects the
   * latest results from local/runtime checks tracked by the SDK.
   */
  getEntitlements(): Record<string, EntitlementResult> {
    return Object.fromEntries(this.localEntitlementsByHandle.entries());
  }

  /**
   * Return the SDK-resolved usage snapshot for the active user.
   *
   * Keys are usage units (derived from configured usage token prefixes when available),
   * and values include current usage plus optional limit when known.
   *
   * @public
   */
  getUsage(): RevTurbineUsageSnapshot {
    const mergedUsage: Record<string, number> = {
      ...usageAmountsFromEntries(this.userContext.usage),
      ...this.usageBalances,
    };

    const snapshot: RevTurbineUsageSnapshot = {};

    for (const [entitlementId, current] of Object.entries(mergedUsage)) {
      if (!Number.isFinite(current)) continue;

      const usageUnit = this.usageTokenPrefixByEntitlement.get(entitlementId)
        ?? usageTokenPrefixFromEntitlementId(entitlementId)
        ?? entitlementId;
      const threshold = this.usageThresholdForEntitlement(entitlementId);

      snapshot[usageUnit] = {
        current,
        ...(threshold?.limit !== undefined ? { limit: threshold.limit } : {}),
      };
    }

    return snapshot;
  }

  private catalogEligibilityContext(segmentIds?: readonly string[]): {
    segmentIds: readonly string[];
    segmentDimensions: Record<string, string>;
  } {
    const playbook = this.getConfiguredPlaybook();
    // ST-1391: the key is derived from each segment's predicates, so a stored
    // `dimension_id` (the BUG-1389 upload placeholder) cannot decide it.
    const segmentDimensions = segmentDimensionKeys(playbook?.segments ?? []);
    return {
      segmentIds: segmentIds ?? this.getTargeting().segmentIds,
      segmentDimensions,
    };
  }

  private eligiblePlansForSegments(segmentIds?: readonly string[]): EligiblePlan[] {
    const config = this.getConfiguredPlaybook();
    if (!config) return [];
    return coreGetEligiblePlans(
      config.plans ?? [],
      config.plan_variations ?? [],
      this.catalogEligibilityContext(segmentIds),
    );
  }

  private eligibleAddonsForSegments(segmentIds?: readonly string[]): EligibleAddon[] {
    const config = this.getConfiguredPlaybook();
    if (!config) return [];
    return coreGetEligibleAddons(
      config.addons ?? [],
      config.addon_variations ?? [],
      this.catalogEligibilityContext(segmentIds),
    );
  }

  /** Return the public plan variations eligible for the active user. */
  async getEligiblePlans(): Promise<EligiblePlan[]> {
    if (!this.getConfiguredPlaybook() && !this.isLocalOnlyMode()) {
      await this.refreshPlaybookSnapshot();
    }
    const { providers } = await this.resolveEffectiveProviderContext();
    return this.eligiblePlansForSegments(providers?.segments?.segmentIds);
  }

  /** Return the public add-on variations eligible for the active user. */
  async getEligibleAddons(): Promise<EligibleAddon[]> {
    if (!this.getConfiguredPlaybook() && !this.isLocalOnlyMode()) {
      await this.refreshPlaybookSnapshot();
    }
    const { providers } = await this.resolveEffectiveProviderContext();
    return this.eligibleAddonsForSegments(providers?.segments?.segmentIds);
  }

  /** Format a plan's display price; a plan authored with no price variation has none (`''`). */
  private formatEligiblePrice(plan: EligiblePlan): string {
    if (plan.price === null) return '';
    return formatCurrencyMinorUnits(plan.price.price, plan.price.currency, this.locale);
  }

  private priceTokensForProviders(
    providers?: Awaited<ReturnType<DomainProviderRegistry['resolveAll']>>,
  ): { plan_price: string; upgrade_plan_price: string } {
    const eligible = this.eligiblePlansForSegments(providers?.segments?.segmentIds);
    const currentHandle = providers?.plan?.currentPlanHandle || this.resolveContextPlanRaw();
    const billingPeriod = providers?.plan?.billingPeriod;
    const selectVariation = (handle: string | undefined): EligiblePlan | undefined => {
      const candidates = eligible.filter((plan) => plan.handle === handle);
      return candidates.find((plan) => plan.price?.billingPeriod === billingPeriod) ?? candidates[0];
    };
    const current = selectVariation(currentHandle || undefined);
    const recommendation = this.deriveRecommendedPlanTokens(this.getConfiguredPlaybook());
    const upgrade = selectVariation(recommendation.recommended_plan_handle || undefined);
    return {
      // A plan with no price variation has nothing to format; fall back to the
      // provider's price exactly as when the plan is absent from the catalog.
      plan_price: (current ? this.formatEligiblePrice(current) : '')
        || (providers?.plan?.currentPlanPrice ?? ''),
      upgrade_plan_price: upgrade ? this.formatEligiblePrice(upgrade) : '',
    };
  }

  /**
   * The plan-and-recommendation token family the SDK resolves authoritatively
   * from the Playbook, for substitution into decision content.
   *
   * These five are exactly the tokens whose values come from the Playbook's
   * plan catalogue plus the recommendation strategy, so the SDK — not the
   * host app — is the only thing that can fill them in.
   *
   * The usage family (`{{usage_current}}` / `{{usage_limit}}` /
   * `{{usage_remaining}}` / `{{usage_percent}}` and their `<unit>_usage_*`
   * forms) is filled here too, from the SAME provider usage view the
   * threshold gate decided the placement with (BL-0402) — see
   * {@link usageContentTokens}. So are `{{trial_days_remaining}}` and
   * `{{trial_days_total}}`, from the same provider trial state the trial
   * trigger gate read (BL-0403) — see {@link trialContentTokens}. Every other
   * token in the studio table (seats) is resolved on the React render lane by
   * `derivePlacementPersonalizationTokens`, which unknown tokens pass through
   * untouched.
   */
  private derivedContentTokens(
    providers?: Awaited<ReturnType<DomainProviderRegistry['resolveAll']>>,
  ): Record<string, string> {
    const usageTokens = this.usageContentTokens(providers);
    const trialTokens = this.trialContentTokens(providers);
    const prices = this.priceTokensForProviders(providers);
    const playbook = this.getConfiguredPlaybook();
    const recommendation = this.deriveRecommendedPlanTokens(playbook);

    // Plan 191 REQ-1: the plan's matching identity is its `unique_handle`, so
    // the name lookup takes the resolved identity — passing the plan OBJECT
    // (as the imperative token map does) resolves nothing by design.
    const configuredPlanName = configuredPlanNameFromPlaybook(
      playbook,
      this.resolveContextPlanRaw(),
    );
    const contextPlanName = typeof this.userContext.plan === 'object'
      ? this.userContext.plan?.name
      : undefined;

    return {
      ...usageTokens,
      ...trialTokens,
      plan_name: configuredPlanName
        ?? providers?.plan?.currentPlanName
        ?? contextPlanName
        ?? '',
      plan_price: prices.plan_price,
      upgrade_plan_price: prices.upgrade_plan_price,
      recommended_plan_handle: recommendation.recommended_plan_handle,
      recommended_plan_name: recommendation.recommended_plan_name,
    };
  }

  /**
   * Trial personalization tokens for decision content (BL-0403), read from the
   * provider plan state the placement was decided against — the synthesized
   * {@link resolveTrialView} projection unless a registered plan provider
   * supplies its own. Mirrors `derivePlacementPersonalizationTokens`: each
   * token is filled only when its value is a finite number, so an unknown
   * trial length leaves the token untouched rather than rendering `0`.
   */
  private trialContentTokens(
    providers?: Awaited<ReturnType<DomainProviderRegistry['resolveAll']>>,
  ): Record<string, string> {
    const plan = providers?.plan;
    const tokens: Record<string, string> = {};
    if (typeof plan?.trialDaysRemaining === 'number' && Number.isFinite(plan.trialDaysRemaining)) {
      tokens.trial_days_remaining = String(plan.trialDaysRemaining);
    }
    if (typeof plan?.trialDaysTotal === 'number' && Number.isFinite(plan.trialDaysTotal)) {
      tokens.trial_days_total = String(plan.trialDaysTotal);
    }
    return tokens;
  }

  /**
   * Usage personalization tokens for decision content, read from the provider
   * usage view the placement was decided against (BL-0402) — the synthesized
   * {@link resolveUsageView} unless a registered entitlements provider
   * supplies its own.
   *
   * Per entitlement: `<unit>_usage_current` always; `<unit>_usage_limit`,
   * `<unit>_usage_remaining` and `<unit>_usage_percent` only when a positive
   * limit is known (an unknown or unlimited allowance leaves those tokens
   * untouched rather than rendering a misleading `0`). The unit prefix and the
   * choice of entitlement for the unprefixed `usage_*` shorthand (and its
   * `current_usage` / `current_limit` / `remaining_usage` aliases) follow
   * `getPersonalizationTokens()`: handles in sorted order, the `core` unit
   * first, else the first with a limit, else the first. Percent is rounded and
   * capped at 100, as it is there.
   */
  private usageContentTokens(
    providers?: Awaited<ReturnType<DomainProviderRegistry['resolveAll']>>,
  ): Record<string, string> {
    const usage = providers?.entitlements?.usage;
    if (!usage) return {};
    const tokens: Record<string, string> = {};
    const candidates: Array<{ current: number; limit?: number; remaining?: number; percent?: number; prefix: string }> = [];

    for (const handle of Object.keys(usage).sort()) {
      const entry = usage[handle];
      if (!entry || !Number.isFinite(entry.used)) continue;
      const prefix = this.usageTokenPrefixByEntitlement.get(handle)
        ?? usageTokenPrefixFromEntitlementId(handle);
      if (!prefix) continue;
      const current = entry.used;
      const limit = Number.isFinite(entry.limit) && entry.limit > 0 ? entry.limit : undefined;
      const remaining = limit === undefined
        ? undefined
        : (Number.isFinite(entry.remaining) ? entry.remaining : Math.max(0, limit - current));
      const percent = limit === undefined ? undefined : Math.min(100, Math.round((current / limit) * 100));

      tokens[`${prefix}_usage_current`] = String(current);
      if (limit !== undefined) tokens[`${prefix}_usage_limit`] = String(limit);
      if (remaining !== undefined) tokens[`${prefix}_usage_remaining`] = String(remaining);
      if (percent !== undefined) tokens[`${prefix}_usage_percent`] = String(percent);
      candidates.push({ prefix, current, limit, remaining, percent });
    }

    const preferred = candidates.find((candidate) => candidate.prefix === 'core')
      ?? candidates.find((candidate) => candidate.limit !== undefined)
      ?? candidates[0];
    if (preferred) {
      tokens.usage_current = String(preferred.current);
      tokens.current_usage = tokens.usage_current;
      if (preferred.limit !== undefined) {
        tokens.usage_limit = String(preferred.limit);
        tokens.current_limit = tokens.usage_limit;
      }
      if (preferred.remaining !== undefined) {
        tokens.usage_remaining = String(preferred.remaining);
        tokens.remaining_usage = tokens.usage_remaining;
      }
      if (preferred.percent !== undefined) tokens.usage_percent = String(preferred.percent);
    }
    return tokens;
  }

  /** Record that the app has just supplied these custom traits and usage values (ST-11960). */
  private noteAppSuppliedValues(input: {
    custom?: object | null;
    usage?: Parameters<typeof usageAmountsFromEntries>[0] | null;
  }): void {
    const now = Date.now();
    if (input.custom) {
      for (const key of Object.keys(input.custom)) this.appValueReceivedAt.set(`custom:${key}`, now);
    }
    if (input.usage) {
      for (const handle of Object.keys(usageAmountsFromEntries(input.usage))) {
        this.appValueReceivedAt.set(`usage:${handle}`, now);
      }
    }
  }

  /**
   * The declared variables whose value is too old to show (ST-11960).
   *
   * Only a variable the Playbook declares with `max_age_seconds`, and whose
   * value the app supplies, can be stale: a custom trait of the same name, or
   * a usage variable (`<unit>_usage_current`, `_limit`, `_remaining`,
   * `_percent`, and the unprefixed `usage_*` forms). Its age is the time since
   * the app last supplied it in this session. A held value with no such record
   * (restored from storage, or delivered by the control plane) has an unknown
   * age and counts as stale: an unknown age is never read as fresh. Values the
   * SDK works out itself (plan, price, trial, recommendation) and values
   * passed to a component at render are not app-held and never stale.
   */
  private staleContentTokens(now: number = Date.now()): string[] {
    const declared = this.getConfiguredPlaybook()?.personalization_tokens ?? [];
    const stale: string[] = [];
    for (const variable of declared) {
      const maxAgeSeconds = variable.max_age_seconds;
      if (typeof maxAgeSeconds !== 'number' || !(maxAgeSeconds > 0)) continue;
      const sources = this.appValueSourcesForToken(variable.token);
      if (sources.length === 0) continue;
      const isStale = sources.some((source) => {
        const receivedAt = this.appValueReceivedAt.get(source);
        return receivedAt === undefined || now - receivedAt > maxAgeSeconds * 1000;
      });
      if (isStale) stale.push(variable.token);
    }
    return stale;
  }

  /** The app-supplied values a variable is read from; empty when it is not app-held. */
  private appValueSourcesForToken(token: string): string[] {
    const custom = this.userContext.custom;
    if (isRecord(custom) && Object.prototype.hasOwnProperty.call(custom, token)) return [`custom:${token}`];
    const usage = /^(?:(.+)_)?usage_(?:current|limit|remaining|percent)$/.exec(token);
    if (!usage) return [];
    const handles = Object.keys(this.usageBalances);
    const unit = usage[1];
    // The unprefixed forms read whichever entitlement the SDK prefers, so
    // every held balance has to be fresh for them.
    const matching = unit === undefined ? handles : handles.filter((handle) => (
      (this.usageTokenPrefixByEntitlement.get(handle) ?? usageTokenPrefixFromEntitlementId(handle)) === unit
    ));
    return matching.map((handle) => `usage:${handle}`);
  }

  /**
   * Substitute the SDK-resolved plan/price/recommendation tokens into a
   * decision's content.
   *
   * Only the tokens in {@link derivedContentTokens} are substituted; any
   * other `{{token}}` is left verbatim so the render lane (or the host app)
   * can still resolve it. A token the SDK owns but cannot resolve — a
   * top-of-ladder user has no recommended plan — becomes an empty string,
   * which is the spec's documented empty-token convention and is what keeps
   * raw `{{...}}` braces off the end user's screen.
   */
  private applyPriceTokens(
    decision: RevTurbinePlacementDecision,
    providers?: Awaited<ReturnType<DomainProviderRegistry['resolveAll']>>,
  ): RevTurbinePlacementDecision {
    const tokens = this.derivedContentTokens(providers);
    // A value older than its variable's `max_age_seconds` is not written in
    // here (ST-11960): the variable stays as authored, and the renderer gives
    // it its fallback or withholds the message.
    for (const stale of this.staleContentTokens()) delete tokens[stale];
    const replace = (value: string | undefined): string => typeof value === 'string'
      ? value.replace(
        /\{\{\s*(\w+)\s*\}\}/g,
        // An own-property test, not `in`: `in` also matches Object.prototype
        // keys, so an authored `{{constructor}}` would inject a stringified
        // function. (`Object.hasOwn` would need a newer `lib` than this
        // tsconfig targets.)
        (match, key: string) => (
          Object.prototype.hasOwnProperty.call(tokens, key) ? tokens[key]! : match
        ),
      )
      : '';
    return {
      ...decision,
      content: {
        ...decision.content,
        header: replace(decision.content.header),
        body: replace(decision.content.body),
        cta_label: replace(decision.content.cta_label),
        title: replace(decision.content.title),
        cta: replace(decision.content.cta),
      },
      ...(decision.output ? {
        output: {
          ...decision.output,
          content: Object.fromEntries(Object.entries(decision.output.content).map(([key, value]) => [
            key,
            typeof value === 'string' ? replace(value) : value,
          ])),
        },
      } : {}),
    };
  }

  /**
   * Return current SDK policy snapshot.
   */
  getPolicy(): RevTurbinePolicySnapshot {
    const playbook = this.getConfiguredPlaybook();
    return {
      contextPolicy: this.policy,
      placementBehavior: this.placementBehavior,
      runtimeMode: this.runtimeMode,
      ...(typeof playbook?.format_version === 'string' ? { playbookVersion: playbook.format_version } : {}),
    };
  }

  /**
   * Resolve the branding to render with, down the four-rung ladder (plan 118):
   * the explicit `branding` init option → the config's deprecated embedded
   * `theme` (dev-warns) → the `apiBranding` init option → {@link DEFAULT_BRANDING}.
   *
   * Branding is a display concern only — it never affects placement decisions or
   * entitlement checks. The result is always complete, so callers can render
   * unconditionally even when no branding was supplied.
   *
   * @returns The merged branding and the ladder rung it came from.
   * @public
   */
  getBranding(): ResolvedBranding {
    return resolveBranding({
      colorScheme: this.colorScheme,
      explicit: this.branding,
      legacyConfigTheme: this.getConfiguredPlaybook()?.theme,
      apiBranding: this.apiBranding,
    });
  }

  /**
   * Set the resolved display palette without rebuilding the SDK or its caches.
   * Explicit branding retains precedence; this only selects embedded defaults.
   * @param scheme Resolved light or dark preference.
   * @public
   */
  setColorScheme(scheme: 'light' | 'dark'): void {
    if (scheme === 'light' || scheme === 'dark') this.colorScheme = scheme;
  }

  /**
   * Supply the branding-API rung after init.
   *
   * `apiBranding` can be passed at construction when the host fetches branding
   * itself, but with `fetchThemeOverride` the SDK fetches
   * `GET /api/sdk/theme` *after* the instance exists. Without this setter that
   * fetched value reached only the React theme context, so `getBranding()` and
   * `useRevTurbineTheme()` could report different branding for the same tenant
   * (plan 184).
   *
   * @param branding - Branding from the Branding API. Overrides config-embedded
   *   branding but never the explicit `branding` init option.
   * @public
   */
  setApiBranding(branding: BrandingConfig | undefined): void {
    this.apiBranding = branding;
  }

  /**
   * The effective entitlement (D-61): the shared core evaluator decides from
   * the Playbook + user context, then app-mirrored data merges per
   * `entitlementMerge` (default: app wins). The server SDKs run the same
   * function on the same inputs, so a server re-check verifies exactly this.
   * An entitlement nobody knows is denied, warned once and reported.
   */
  private deriveLocalEntitlementFromConfiguredRules(
    handle: string,
    context?: RevTurbineEntitlementContext,
  ): EntitlementResult | null {
    const input = this.entitlementInputFor(handle, context);
    if (!input) return null;
    // A SINGLE-handle check: core attaches the developer `diagnostic` (the
    // per-call `cost` rule, ST-1696) and prints it once per handle + code. The
    // SDK adds no console output of its own, so nothing prints twice. The bulk
    // path (`withSlotEntitlementStatus`) uses core's all-handles map, which
    // carries and prints no diagnostics.
    const effective = coreDeriveEffectiveEntitlement(input);
    if (effective.unknownHandle) this.reportUnknownEntitlement(handle);
    return effective.result;
  }

  /** The app-mirrored and provider data for one handle, or `undefined`. */
  private appEntitlementInputsFor(handle: string): AppEntitlementInputs | undefined {
    const mirrored: MirroredEntitlement | undefined = this.userContext.entitlements?.[handle];
    const provider = this.appProviderEntitlements[handle];
    if (mirrored === undefined && !provider) return undefined;
    return { ...(mirrored !== undefined ? { userContext: mirrored } : {}), ...(provider ? { provider } : {}) };
  }

  /**
   * The shared evaluator's full input for one handle; `null` before a Playbook
   * is configured.
   */
  private entitlementInputFor(
    handle: string,
    context?: RevTurbineEntitlementContext,
  ): EffectiveEntitlementInput | null {
    const playbook = this.getConfiguredPlaybook();
    if (!playbook) return null;

    // D-61: an app plan provider wins over the user-context plan, exactly as
    // a server runtime whose plan comes from the same provider.
    const currentPlanHandle = String(this.appProviderPlanHandle || this.resolveContextPlanRaw() || '').toLowerCase();
    const targeting = this.getTargeting();
    const segmentIds = new Set([...(targeting.segmentIds ?? []), ...this.appProviderSegments]);
    // BL-0403: the shared trial view, so an app-supplied reverse trial grants
    // too; the grant derivation itself is the shared core helper.
    const grants = coreReverseTrialGrants(playbook, this.resolveTrialView());

    const app = this.appEntitlementInputsFor(handle);
    return {
      handle,
      context,
      currentPlanHandle,
      addons: this.appProviderAddons ?? this.userContext.addons,
      billingPeriod: this.appProviderBillingPeriod ?? this.userContext.plan?.billing_period,
      segmentIds,
      usageBalances: { ...this.usageBalances, ...this.appProviderUsage },
      userUsage: this.userContext.usage as Record<string, unknown> | undefined, // sdk-ok: boundary-parse
      playbook,
      ...grants,
      ...(app ? { app } : {}),
      ...(this.entitlementMerge ? { merge: this.entitlementMerge } : {}),
    };
  }

  /**
   * D-61: snapshot what the app's own providers say — plan, entitlement
   * entries, usage — so the browser evaluates on exactly the inputs a server
   * runtime with the same providers would. A static adapter's blanket
   * defaults are not app data.
   */
  private captureAppProviderState(resolved: ResolvedProviderContext | undefined): void {
    const ents = resolved?.entitlements;
    const fromApp = !!ents && ents.origin !== 'playbook_default';
    this.appProviderEntitlements = fromApp ? { ...ents!.entries } : {};
    const usage: Record<string, number> = {};
    if (fromApp) {
      for (const [handle, entry] of Object.entries(ents!.usage ?? {})) {
        if (Number.isFinite(entry.used)) usage[handle] = entry.used;
      }
    }
    this.appProviderUsage = usage;
    const segments = resolved?.segments;
    this.appProviderSegments = [...(segments?.segmentSlugs ?? []), ...(segments?.segmentIds ?? [])];
    const plan = resolved?.plan?.currentPlanHandle;
    this.appProviderPlanHandle = typeof plan === 'string' && plan.trim() ? plan.trim() : undefined;
    this.appProviderAddons = resolved?.plan?.addons;
    this.appProviderBillingPeriod = resolved?.plan?.billingPeriod;
  }

  /** D-61: resolve the app's providers before an entitlement check (cached per provider TTL). */
  private async refreshAppProviderState(): Promise<void> {
    if (this.providerRegistry.size === 0) {
      this.captureAppProviderState(undefined);
      return;
    }
    try {
      const resolved = await this.providerRegistry.resolveAll(this.providerResolutionInput());
      this.captureAppProviderState(resolved);
    } catch {
      // Keep the last snapshot; provider-chain failures are handled on the
      // decision path, which fails closed.
    }
  }

  /** D-61: an unknown entitlement handle is denied; say so once, locally and in telemetry. */
  private reportUnknownEntitlement(handle: string): void {
    if (this.reportedUnknownEntitlements.has(handle)) return;
    this.reportedUnknownEntitlements.add(handle);
    console.warn(
      `[revturbine] entitlement "${handle}" is not in the Playbook and no app data was supplied for it; denying (entitlement_not_in_playbook).`,
    );
    this.emitResolutionFailure({
      reason: 'entitlement_not_in_playbook',
      entitlement_handle: handle,
      plan_handle: this.resolveContextPlanRaw() || undefined,
    });
  }

  /**
   * Return the SDK-resolved targeting snapshot for the active user.
   *
   * Includes user id, segment ids, traits, plan, and merged usage so demo
   * surfaces can display the same context used by placement eligibility.
   */
  getTargeting(): RevTurbineTargeting {
    const userId = this.identifiedUserId ?? '';
    const cachedContext = this.localUserContextsByUserId.get(userId);
    const playbook = this.getConfiguredPlaybook();
    const configuredPlanName = configuredPlanNameFromPlaybook(playbook, this.userContext.plan);
    const effectivePlan = configuredPlanName
      ?? cachedContext?.plan
      ?? (this.resolveContextPlanRaw() || undefined);
    const configuredSegments = [...(playbook?.segments ?? [])];
    const configuredTraitFields = Array.from(new Set(
      configuredSegments.flatMap((segment) => (segment.predicates ?? []).map((predicate) => predicate.field)),
    )).sort();

    const traits: SdkTraits = {
      ...(cachedContext?.traits ?? {}),
      ...(this.userContext.custom ?? {}),
    } as SdkTraits;

    // Flatten entitlements into traits for segment evaluation. A mirrored
    // grant counts unless denied (D-61) — the same rule the core applies.
    for (const [key, value] of Object.entries(this.userContext.entitlements ?? {})) {
      if (traits[key] === undefined) {
        traits[key] = coreMirroredEntitlementTrait(value);
      }
    }

    if (configuredPlanName && traits.plan_name === undefined) {
      traits.plan_name = configuredPlanName;
    }
    if (effectivePlan && traits.plan === undefined) {
      traits.plan = effectivePlan;
    }

    const usage: Record<string, number> = {
      ...(cachedContext?.usage ?? {}),
      ...usageAmountsFromEntries(this.userContext.usage),
      ...this.usageBalances,
    };

    for (const [key, value] of Object.entries(usage)) {
      if (traits[key] === undefined) {
        traits[key] = value;
      }
    }

    // The reserved `rt_*` built-in traits (plan 279 PD-1) come only from the
    // first-class fields, exactly as the decision path's `buildTargetingState`
    // stamps them — so this view's segment membership agrees with the decision
    // for a built-in segment, and a `custom.rt_*` key cannot shadow one (BL-0365).
    for (const key of Object.keys(traits)) {
      if (isReservedTraitKey(key)) delete traits[key];
    }
    for (const [key, value] of Object.entries(this.buildTargetingState(this.userContext).traits)) {
      if (isReservedTraitKey(key)) traits[key] = value;
    }

    const segmentEvaluationTraits: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(traits)) {
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        segmentEvaluationTraits[key] = value;
      }
    }

    if (this.segmentMembershipUserId !== userId) {
      this.segmentMembershipUserId = userId;
      this.markAllSegmentsDirty();
    }

    if (configuredSegments.length > 0 && this.segmentIdsByPredicateField.size === 0) {
      this.rebuildSegmentPredicateFieldIndex();
    }

    if (configuredSegments.length > 0 && this.dirtySegmentIds.size > 0) {
      for (const segmentId of this.dirtySegmentIds) {
        const segment = this.configuredSegmentsById.get(segmentId)
          ?? configuredSegments.find((candidate) => candidate.handle === segmentId);
        if (!segment) {
          this.segmentMembershipBySegmentId.delete(segmentId);
          continue;
        }

        const matched = evaluateSegments(
          [segment],
          segmentEvaluationTraits,
          this.lastEffectiveContext?.userContext.experiments ?? this.userContext.experiments,
        ).length > 0;
        this.segmentMembershipBySegmentId.set(segmentId, matched);
      }
      this.dirtySegmentIds.clear();
    }

    const segmentIds = configuredSegments.length > 0
      ? configuredSegments
        .filter((segment) => this.segmentMembershipBySegmentId.get(segment.handle) === true)
        .map((segment) => segment.handle)
      : [...(cachedContext?.segmentIds ?? [])];

    return {
      userId,
      segmentIds,
      traits,
      ...(effectivePlan ? { plan: effectivePlan } : {}),
      ...(Object.keys(usage).length > 0 ? { usage } : {}),
      configuredSegments,
      configuredTraitFields,
    };
  }

  /**
   * Explain why a placement decision was selected.
   *
   * Returns a structured diagnostic payload that includes:
   * - Segment membership evaluation with predicate-level pass/fail details
   * - Entitlement-rule matching outcomes for current targeting context
   * - Placement decision metadata (`rule_id`, reason codes, suppression)
   *
   * Useful for debuggers, QA tooling, and customer-facing explainability UIs.
   *
   * @public
   */
  async explainPlacementDecision(
    input: RevTurbinePlacementDecisionInput,
  ): Promise<RevTurbinePlacementDecisionExplanation> {
    const decision = await this.getPlacementDecision(input);
    return this.describePlacementDecision(input, decision);
  }

  /** Explain the React inspector's preview without admitting a presentation. @internal */
  async inspectPlacementDecision(
    input: RevTurbinePlacementDecisionInput,
  ): Promise<RevTurbinePlacementDecisionExplanation> {
    const decision = await this.resolvePlacementDecision(input, { allowHydratedDecision: true });
    return this.describePlacementDecision(input, decision);
  }

  private describePlacementDecision(
    input: RevTurbinePlacementDecisionInput,
    decision: RevTurbinePlacementDecision,
  ): RevTurbinePlacementDecisionExplanation {
    const targeting = this.getTargeting();
    const entitlements = this.getEntitlements();
    const policy = this.getPolicy();
    const playbook = this.getConfiguredPlaybook();

    const segmentSet = new Set(targeting.segmentIds);
    const segments: RevTurbineSegmentEvaluation[] = targeting.configuredSegments.map((segment) => {
      const predicates = Array.isArray(segment.predicates)
        ? segment.predicates.map((predicate) => evaluateSegmentPredicateForDiagnostics(predicate, targeting.traits as SdkTraits))
        : [];
      // ST-1391: mirror `evaluateSegments` — a basic segment ORs predicates on
      // the same field and ANDs across fields; an advanced one is a flat AND.
      const sourcePredicates = Array.isArray(segment.predicates) ? segment.predicates : [];
      const matched = predicates.length > 0
        ? classifySegment(segment).mode === 'advanced'
          ? predicates.every((predicate) => predicate.matched)
          : fieldGroupsMatch(sourcePredicates.map((p, i) => [p.field, predicates[i]?.matched === true]))
        : segmentSet.has(segment.handle);

      return {
        segmentId: segment.handle,
        ...(segment.name ? { segmentName: segment.name } : {}),
        matched,
        predicates,
      };
    });

    const entitlementHandleById = new Map<string, string>();
    const entitlementTypeById = new Map<string, string>();
    if (Array.isArray(playbook?.entitlements)) {
      for (const entitlement of playbook.entitlements) {
        const entitlementHandle = firstStringValue(entitlement.unique_handle);
        const entitlementId = entitlementHandle;
        if (entitlementId && entitlementHandle) {
          entitlementHandleById.set(entitlementId, entitlementHandle);
        }
        const entType = firstStringValue(entitlement.type);
        if (entitlementId && entType) {
          entitlementTypeById.set(entitlementId, entType);
        }
      }
    }

    const planHandleById = new Map<string, string>();
    if (Array.isArray(playbook?.plans)) {
      for (const plan of playbook.plans) {
        const planHandle = firstStringValue(plan.unique_handle);
        const planId = planHandle;
        if (planId && planHandle) {
          planHandleById.set(planId, planHandle);
        }
      }
    }

    // Plan identity comes from the first-class fields alone (plan 191 REQ-2):
    // `traits.plan_handle` is core's reserved, impersonation-proof key, and
    // `targeting.plan` is the first-class effectivePlan. Customer `custom`
    // values (`traits.plan`, `traits.plan_id`) never drive plan matching.
    const currentPlanIdOrHandle = firstStringValue(
      targeting.traits.plan_handle,
      targeting.plan,
    ) ?? '';
    const normalizedCurrentPlan = currentPlanIdOrHandle.toLowerCase();

    // Build a segment_id → dimension_id lookup so the diagnostic mirrors
    // scaffold's intra-dimension-OR + cross-dimension-AND evaluator
    // (plan #39 REQ-8 / REQ-28). ST-1391: the dimension is derived from each
    // segment's predicates (`segmentDimensionKeys`); segments with no key fall
    // into the `__no_dim__` bucket inside the helper.
    const segmentDimensionsById = new Map<string, string>(
      Object.entries(
        Array.isArray(playbook?.segments) ? segmentDimensionKeys(playbook.segments) : {},
      ),
    );

    const entitlementRules: RevTurbineEntitlementRuleEvaluation[] = Array.isArray(playbook?.entitlement_rules)
      ? playbook.entitlement_rules
        .map((rule, index) => {
          const ruleId = firstStringValue(rule.id) ?? `entitlement_rule_${index}`;
          const entitlementId = firstStringValue(rule.entitlement_id);
          const entitlementHandle = entitlementId
            ? entitlementHandleById.get(entitlementId)
            : undefined;
          // Plan scoping derives from kind:'plan' targets. `plan_ids` was
          // removed from the canonical RevTurbineConfig entitlement rule in
          // plan 32 (`targets.min(1)`); plan-kind targets carry the same
          // plan ids. Matches the scaffold evaluators (entitlement-check.ts
          // / rules.ts) so the SDK doesn't drift from the reference.
          const planIds = Array.isArray(rule.targets)
            ? rule.targets.filter((t) => t.kind === 'plan').map((t) => t.id)
            : [];
          const planScopes = planIds.map((planId) => planHandleById.get(planId) ?? planId);
          const segmentIds = Array.isArray(rule.segment_ids)
            ? rule.segment_ids.filter((s): s is string => typeof s === 'string')
            : [];
          // Plan 147 (OQ-6): the wire is flat — read the rule's fields directly
          // (typed); `kind` is the derived field exported configs carry.
          const kind = firstStringValue(rule.kind);

          // Canonical targeting is explicit (plan 34 REQ-9 dropped the
          // implicit "empty ⇒ all plans" branch from both scaffold
          // evaluators). The no-plan-context tolerance is unchanged.
          const matchesPlan = !normalizedCurrentPlan
            || planIds.some((planId) => planId.toLowerCase() === normalizedCurrentPlan);
          const matchesSegment = matchesEntitlementRuleSegmentsForDiagnostics(
            segmentIds,
            segmentSet,
            segmentDimensionsById,
          );
          const matched = matchesPlan && matchesSegment;

          const entitlementState = entitlementHandle
            ? entitlements[entitlementHandle]
            : entitlementId
              ? entitlements[entitlementId]
              : undefined;

          const outcome: EntitlementStatus | 'unknown' = matched
            ? (entitlementState?.status ?? 'unknown')
            : 'unknown';

          // Build human-readable outcome description based on the rule's kind
          // and its flat per-kind fields so the inspector shows *what* this rule
          // grants instead of a raw status string.
          let outcomeDescription: string | undefined;
          if (matched) {
            switch (kind) {
              case 'feature':
                outcomeDescription = rule.enabled === false
                  ? 'disables feature'
                  : 'grants access';
                break;
              case 'capability_tier': {
                const tierName = firstStringValue(rule.tier_name);
                outcomeDescription = tierName
                  ? `unlocks ${tierName} tier`
                  : 'unlocks capability tier';
                break;
              }
              case 'usage_limit': {
                const limitVal = typeof rule.limit_value === 'number' ? rule.limit_value : undefined;
                const unit = firstStringValue(rule.unit) ?? '';
                const period = firstStringValue(rule.period_scope) ?? '';
                const periodLabel = period ? ` / ${period.replace('per_', '')}` : '';
                outcomeDescription = limitVal != null
                  ? `sets limit to ${limitVal.toLocaleString()}${unit ? ` ${unit}` : ''}${periodLabel}`
                  : 'sets usage limit';
                break;
              }
              case 'credits': {
                const allowanceRaw = rule.allowance_value;
                const allowance = typeof allowanceRaw === 'number' ? allowanceRaw : undefined;
                const creditUnit = firstStringValue(rule.unit) ?? 'credits';
                const creditPeriod = firstStringValue(rule.reset_period) ?? '';
                const creditPeriodLabel = creditPeriod ? ` / ${creditPeriod.replace('per_', '')}` : '';
                outcomeDescription = allowance != null
                  ? `grants ${allowance.toLocaleString()} ${creditUnit}${creditPeriodLabel}`
                  : 'grants credit allowance';
                break;
              }
              case 'seat': {
                const seatsRaw = rule.included_count;
                const seats = typeof seatsRaw === 'number' ? seatsRaw : undefined;
                outcomeDescription = seats != null
                  ? `includes ${seats} seat${seats === 1 ? '' : 's'}`
                  : 'includes seats';
                break;
              }
              default:
                // Fall back to the entitlement type from the parent entitlement
                // if the rule kind is absent.
                if (entitlementId) {
                  const parentType = entitlementTypeById.get(entitlementId);
                  if (parentType === 'feature') outcomeDescription = 'grants access';
                  else if (parentType) outcomeDescription = `${parentType.replace(/_/g, ' ')} entitlement`;
                }
                break;
            }
          }

          return {
            ruleId,
            ...(entitlementId ? { entitlementId } : {}),
            ...(entitlementHandle ? { entitlementHandle } : {}),
            ...(kind ? { kind } : {}),
            planScopes,
            planIds,
            ...(segmentIds.length > 0 ? { segmentIds } : {}),
            matchesPlan,
            matchesSegment,
            matched,
            outcome,
            ...(outcomeDescription ? { outcomeDescription } : {}),
            ...(entitlementState?.reason ? { reason: entitlementState.reason } : {}),
          };
        })
      : [];

    const selectedPayloadId = firstStringValue(decision.output?.output_id);
    const placementRecord = this.placements.get(input.placementId);
    const inputPlacementName = firstStringValue(placementRecord?.name) ?? '';
    const slotTemplateIds: string[] = Array.isArray(placementRecord?.metadata?.surface_template_ids)
      ? (placementRecord!.metadata!.surface_template_ids as string[])
      : [];
    const slotId = !this.localRuntime?.resolvers?.getPlacementDecision
      ? placementRecord?.metadata?.surface_slot_id
      : undefined;

    // Collect all config placements relevant to this slot.
    // 1. Exact match by decision output rule_id (the selected placement).
    // 2. Name-based match (legacy).
    // 3. Template-based match — any placement with a surface template in the slot's accepted list.
    const candidatePlacements: RevTurbineConfigPlacementItem[] = [];
    const seenPlacementIds = new Set<string>();

    if (Array.isArray(playbook?.placements)) {
      for (const configPlacement of playbook.placements) {
        if (!configPlacement || typeof configPlacement !== 'object') continue;
        const configId = firstStringValue(configPlacement.id) ?? '';
        const configName = firstStringValue(configPlacement.name) ?? '';
        if (seenPlacementIds.has(configId)) continue;

        // Match by decision output (selected placement)
        const decisionRuleId = firstStringValue(decision.output?.rule_id);
        if (decisionRuleId && configId === decisionRuleId) {
          seenPlacementIds.add(configId);
          candidatePlacements.push(configPlacement);
          continue;
        }

        // Legacy name match
        if (inputPlacementName && (
          configId === inputPlacementName
          || configName === inputPlacementName
          || configId === `pl_${inputPlacementName}`
          || configName === `pl_${inputPlacementName}`
        )) {
          seenPlacementIds.add(configId);
          candidatePlacements.push(configPlacement);
          continue;
        }

        // Template-based match: any config placement with an active payload
        // whose surface template overlaps the slot's accepted templates.
        if (slotTemplateIds.length > 0) {
          const payloads = configPlacement.payloads ?? [];
          const matchesTemplate = payloads.some((payload) => {
            const surfaces = payload.surfaces ?? [];
            return surfaces.some((surface) => {
              const tid = firstStringValue(surface.template_id);
              return tid ? slotTemplateIds.includes(tid) : false;
            });
          });
          if (matchesTemplate) {
            seenPlacementIds.add(configId);
            candidatePlacements.push(configPlacement);
          }
        }
      }
    }

    const eligiblePayloads: RevTurbinePlacementPayloadEvaluation[] = candidatePlacements.flatMap((configPlacement) => {
      const payloads = configPlacement.payloads ?? [];
      const trigger = configPlacement.trigger;
      const triggerSlotId = trigger && 'slot_id' in trigger && typeof trigger.slot_id === 'string'
        ? trigger.slot_id
        : undefined;
      return payloads.map((payload) => {
        const target = payload.target;
        const payloadPlanIds: string[] = target?.plan_ids ?? [];
        const payloadPlanScopes = payloadPlanIds.map((planId: string) => planHandleById.get(planId) ?? planId);
        const segmentChips: string[] = target?.segment_chips ?? [];
        const surfaces = payload.surfaces ?? [];
        const surfaceTemplateIds = surfaces
            .map((surface) => firstStringValue(surface.template_id))
            .filter((item: string | undefined): item is string => typeof item === 'string');

        // Plan-targeted payloads fail closed for a user with no plan
        // (scaffold 0.1.558, ST-1696 C1), the same as the resolver.
        // Core's own predicate, so the inspector and the resolver cannot
        // disagree: an EXACT plan-handle compare (a case-different handle does
        // not match). Only the plan check is asked: no billing period, no category.
        const matchesPlan = evaluatePlanEligibility(
          { target_plan_ids: payloadPlanIds, target_billing_periods: [] },
          {
            currentPlanId: currentPlanIdOrHandle || undefined,
            planHandle: currentPlanIdOrHandle || undefined,
            billingPeriod: undefined,
          },
        ).eligible;
        const matchesSegment = evaluateSegmentEligibility(
          { target_segment_chips: segmentChips },
          { segmentIds: targeting.segmentIds },
        ).eligible;
        // DEC-11931: a nonempty list excludes the payload from every other slot.
        const listedSlots = payload.surface_slot_ids ?? [];
        const matchesSlot = typeof slotId !== 'string' || slotId.length === 0
          || (listedSlots.length > 0 ? listedSlots.includes(slotId) : !triggerSlotId || triggerSlotId === slotId);
        // Plan 76: the stored payload status was removed — presence in a live
        // config means released, so a payload's status is always 'active'
        // (runtime status is derived control-plane side).
        const status: 'draft' | 'active' | 'disabled' = 'active';
        const eligible = status === 'active' && matchesPlan && matchesSegment && matchesSlot;

        return {
          payloadId: String(payload.id ?? ''),
          placementId: String(configPlacement.id ?? ''),
          placementName: String(configPlacement.name ?? ''),
          status,
          planIds: payloadPlanIds,
          planScopes: payloadPlanScopes,
          segmentChips,
          surfaceTemplateIds,
          matchesPlan,
          matchesSegment,
          eligible,
          selected: !!selectedPayloadId && selectedPayloadId === String(payload.id ?? ''),
        };
      });
    });

    const capPolicies = decision.output
      ? this.extractPlacementCapPolicies(decision.output).flatMap((policy) => {
        if (policy.rules.length === 0 && policy.cooldownMs === undefined) {
          return [];
        }

        if (policy.rules.length === 0) {
          return [{ count: 0, period: 'session' as const, cooldownMs: policy.cooldownMs }];
        }

        return policy.rules.map((rule) => ({
          count: rule.count,
          period: rule.period,
          ...(policy.cooldownMs !== undefined ? { cooldownMs: policy.cooldownMs } : {}),
        }));
      })
      : [];

    const placementRules: RevTurbinePlacementRuleEvaluation = {
      ruleId: decision.output?.rule_id,
      decisionId: decision.output?.decision_id,
      category: decision.output?.category,
      suppressionReason: decision.suppressionReason,
      reasonCodes: decision.reasonCodes,
      capPolicies,
    };

    return {
      generatedAt: new Date().toISOString(),
      input,
      decision,
      targeting,
      policy,
      entitlements,
      segments,
      entitlementRules,
      eligiblePayloads,
      placementRules,
    };
  }

  private usageThresholdForEntitlement(entitlement: string): { limit: number; warningPercent: number } | null {
    return coreUsageThreshold(
      entitlement,
      this.usageLimitByEntitlement,
      this.localEntitlementsByHandle,
      this.usageBalances,
      this.defaultUsageWarningPercent,
    );
  }

  // @revturbine-graph source:revturbine-sdk-internal:web-sdk/customer-side.ts#evaluateUsageThresholdCrossings
  private evaluateUsageThresholdCrossings(prevUsage: Record<string, number>, nextUsage: Record<string, number>): Array<Promise<void>> {
    const crossings = coreEvaluateUsageCrossings(
      prevUsage,
      nextUsage,
      (entitlement) => this.usageThresholdForEntitlement(entitlement),
    );
    // @revturbine-graph event:customer:usage_limit_approaching
    return crossings.map((crossing) => this.emitTrigger(crossing.type, {
      entitlement_handle: crossing.entitlement_handle,
      current_usage: crossing.current_usage,
      usage_limit: crossing.usage_limit,
      usage_percent: crossing.usage_percent,
      threshold: crossing.threshold,
    }));
  }

  // @revturbine-graph source:revturbine-sdk-internal:web-sdk/customer-side.ts#evaluateTrialLifecycleTriggers
  private async evaluateTrialLifecycleTriggers(status: RevTurbineTrialContext): Promise<void> {
    if (!this.placementBehavior.enableTrialAutoTriggers) return;
    const nextStage = this.trialTriggerHistory.observe(status, this.defaultTrialExpiringDays);
    // Persist before emission: a reload must not repeat a stage already sent.
    this.persistLocalRuntimeState();
    if (!nextStage) return;

    if (nextStage === 'midpoint') {
      // @revturbine-graph event:customer:trial_midpoint
      await this.emitTrigger('trial_midpoint', { days_remaining: status.days_remaining });
      return;
    }
    if (nextStage === 'expiring') {
      // @revturbine-graph event:customer:trial_expiring
      await this.emitTrigger('trial_expiring', { days_remaining: status.days_remaining });
      return;
    }
    if (nextStage === 'expired') {
      // @revturbine-graph event:customer:clickstream_trial_expired
      await this.emitTrigger('trial_expired', { days_remaining: 0 });
    }
  }

  private installBridge(): void {
    const bridge: RevTurbineBridge = {
      getSnapshot: () => ({
        tenantId: this.tenantId ?? '',
        user: this.userContext,
        page: this.pageContext,
        placements: Array.from(this.placements.values()),
      }),
      setPageContext: (context) => {
        this.setPageContext(context);
      },
      setUserContext: (context) => {
        this.setUserContext(context);
      },
    };

    (window as Window & { __RT_SDK_BRIDGE__?: RevTurbineBridge }).__RT_SDK_BRIDGE__ = bridge;
  }

  private installRouteTracking(): void {
    if (isServer()) return;
    const historyRef = window.history as HistoryWithPatchMarker;
    if (historyRef.__rtPatched) {
      return;
    }

    const emitRouteChange = () => {
      window.dispatchEvent(new CustomEvent(ROUTE_CHANGE_EVENT, {
        detail: {
          path: window.location.pathname,
          title: document.title,
        },
      }));
    };

    const originalPushState = historyRef.pushState.bind(historyRef);
    historyRef.pushState = ((...args: Parameters<History['pushState']>) => {
      originalPushState(...args);
      emitRouteChange();
    }) as History['pushState'];

    const originalReplaceState = historyRef.replaceState.bind(historyRef);
    historyRef.replaceState = ((...args: Parameters<History['replaceState']>) => {
      originalReplaceState(...args);
      emitRouteChange();
    }) as History['replaceState'];

    window.addEventListener('popstate', emitRouteChange);
    window.addEventListener(ROUTE_CHANGE_EVENT, (event) => {
      const detail = (event as CustomEvent<{ path: string; title?: string; tags?: string[] }>).detail;
      this.onRouteChange({
        path: detail.path,
        title: detail.title,
        tags: detail.tags,
      });
    });

    historyRef.__rtPatched = true;
  }

  /**
   * Merge a caller-supplied patch into the current user context.
   *
   * The single choke point every context entry point flows through
   * (identify / setUserContext / update / rehydrate), so it is also where the
   * removed `plan.id` key is rejected — see {@link rejectLegacyPlanId}.
   *
   * @param next The caller's patch.
   * @param verb Which entry point supplied it, for the rejection diagnostic.
   */
  private mergeUserContext(
    next: Partial<HeldUserContext>,
    verb: 'identify' | 'setUserContext' | 'update' = 'setUserContext',
  ): HeldUserContext {
    const guarded = 'plan' in next
      ? { ...next, plan: this.rejectLegacyPlanId(verb, next.plan) as RevTurbineUserContext['plan'] }
      : next;
    // BL-0403: a patch that CHANGES the context trial is the newest trial
    // write (see resolveTrialView). Re-sending an identical trial is not.
    if (next.trial !== undefined
      && this.stableStringify(next.trial) !== this.stableStringify(this.userContext.trial ?? null)) {
      this.contextTrialWrittenAt = ++this.trialWriteClock;
    }
    const input = guarded.email === undefined && guarded.email_type !== undefined
      ? { ...guarded, email: this.userContext.email }
      : guarded;
    return coreMergeUserContext(this.userContext, normalizeEmailType(input)) as HeldUserContext;
  }

  private mergePageContext(next: RevTurbinePageContext): RevTurbinePageContext {
    return {
      ...this.pageContext,
      ...next,
      tags: ensureArray(next.tags || this.pageContext.tags),
    };
  }

  private collectPageContextIssues(): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const resolvedPage = {
      ...(this.policy.inferPage ? inferPageContext() : {}),
      ...this.pageContext,
    };

    const resolvedUrl = String(resolvedPage.url || '').trim();
    if (!resolvedUrl) {
      issues.push({ code: 'invalid_page_context_url', reason: 'Page context URL is missing.' });
    } else {
      try {
        new URL(resolvedUrl);
      } catch {
        issues.push({
          code: 'invalid_page_context_url',
          reason: 'Page context URL is not a valid absolute URL.',
          details: { value: resolvedUrl },
        });
      }
    }

    if (resolvedPage.tags && !Array.isArray(resolvedPage.tags)) {
      issues.push({ code: 'invalid_page_context_tags', reason: 'Page tags must be an array of strings.' });
    }

    return issues;
  }

  private collectPayloadIssues(payload: unknown): ValidationIssue[] { // sdk-ok: boundary-parse
    const issues: ValidationIssue[] = [];

    if (!isRecord(payload)) {
      issues.push({ code: 'invalid_event_payload', reason: 'Event payload must be a plain object.' });
      return issues;
    }

    const semanticPayload = semanticBagOf(payload);
    const placementId = (typeof payload.placement_id === 'string' && payload.placement_id.trim())
      ? payload.placement_id
      : (typeof semanticPayload?.placement_id === 'string' ? semanticPayload.placement_id : null);
    if (typeof placementId === 'string' && placementId.trim()) {
      if (!this.placements.has(placementId)) {
        issues.push({
          code: 'unknown_placement_id',
          reason: 'Payload placement_id is not registered in SDK runtime.',
          details: { placement_id: placementId },
        });
      }
    }

    return issues;
  }

  // @revturbine-graph source:revturbine-sdk-internal:web-sdk/customer-side.ts#buildValidationWarningEvent
  private buildValidationWarningEvent(
    normalizedEventType: string,
    issues: ValidationIssue[],
    payload: unknown, // sdk-ok: boundary-parse
  ): RevTurbineEventEnvelope {
    return this.toEventEnvelope(SDK_WARNING_EVENT_TYPE, {
      // `message` is the payload contract's required field (plan 228 TASK-1).
      message: `${issues.length} validation warning(s) for ${normalizedEventType}`,
      source_event_type: normalizedEventType,
      warning_count: issues.length,
      warning_codes: issues.map((issue) => issue.code),
      warnings: issues as unknown as JsonValue, // sdk-ok: boundary-parse
      page_context: {
        url: this.pageContext.url ?? null,
        title: this.pageContext.title ?? null,
      },
      payload_snapshot: isRecord(payload) ? payload : null,
    });
  }

  private capturePlaybookReference(): CapturedReference | undefined {
    const info = this.getPlaybookDeliveryInfo();
    if (!info) return undefined;
    if (info.source.kind === 'draft') {
      return { playbook_version: null, playbook_provenance: {
        kind: 'draft', draft_id: info.source.draft_id, content_sha256: info.sha256,
      } };
    }
    return { playbook_version: info.versionId };
  }

  private toEventEnvelope(type: string, properties: SdkEventProperties, reference?: CapturedReference): CapturedEnvelope {
    const evaluated = type === 'placement_interaction' && typeof properties.payload_id === 'string'
      ? this.outputPlacementIndex.get(properties.payload_id)?.playbookReference : undefined;
    const captured = reference ?? evaluated ?? this.capturePlaybookReference();
    const resolvedPage = {
      ...(this.policy.inferPage ? inferPageContext() : {}),
      ...this.pageContext,
    };

    const url = resolvedPage.url || (isBrowser() ? window.location.href : '');
    const path = (() => {
      try {
        return new URL(url).pathname;
      } catch {
        return isBrowser() ? window.location.pathname : '/';
      }
    })();

    const experimentAssignments = this.lastEffectiveContext?.userContext.experiments;
    const withAssignments = experimentAssignments && Object.keys(experimentAssignments).length > 0
      ? { ...properties, experiment_assignments: { ...experimentAssignments } }
      : properties;
    // Effective segment memberships, stamped exactly as experiment
    // assignments are (plan 228 TASK-4 / REQ-11a): as-of-event truth on the
    // envelope, so segment cuts never need a mutable config join.
    //
    // Not for `placement_interaction`: it is the full presentation record and
    // carries its own `segment_handles` (the join key) and, only when a hosted
    // context supplied minted ids, `segment_ids`, both resolved AT the
    // interaction. The envelope stamp is the latest resolution and, in local
    // mode, holds HANDLES under the legacy `segment_ids` name; stamping it
    // here would overwrite the interaction's own ids or put handles in the
    // minted-ids column of the derived presentation row.
    const effectiveProperties = this.lastEffectiveSegmentIds.length > 0 && type !== 'placement_interaction'
      ? { ...withAssignments, segment_ids: [...this.lastEffectiveSegmentIds] }
      : withAssignments;

    return {
      ...(captured ? { [capturedPlaybook]: captured } : {}),
      // Empty until a key-only integration's Playbook loads (BL-0335); the
      // wire row omits it then and the control plane stamps the key's tenant.
      tenant_id: this.tenantId ?? '',
      type,
      level: 'INFO',
      message: `${type} captured by ${this.mode} runtime`,
      url,
      path,
      page_title: resolvedPage.title || (isBrowser() ? document.title : ''),
      event_time: new Date().toISOString(),
      // The core envelope contract still carries `anonymous_id`; it holds the
      // per-instance correlation id, never a user id (ST-1416).
      anonymous_id: this.correlationId,
      user_id: this.identifiedUserId ?? null,
      session_id: this.sessionId,
      tags: ensureArray(resolvedPage.tags),
      identity: {
        tenant_id: this.tenantId ?? '',
        user_id: this.identifiedUserId ?? null,
        anonymous_id: this.correlationId,
        // The field-names signal (plan 114 TASK-4) is names-only: it must never
        // carry the custom VALUES that other events attach as traits (AC-9).
        traits: type === USER_CONTEXT_FIELDS_EVENT ? {} : { ...(this.userContext.custom || {}) },
      },
      properties: effectiveProperties,
    };
  }

  /**
   * Emit the one-time PII-redaction notice (plan 106 REQ-7). Idempotent per
   * SDK instance so a noisy event stream never floods the console.
   */
  private warnPiiRedactedOnce(): void {
    if (this.piiRedactionWarned) return;
    this.piiRedactionWarned = true;
    console.warn(
      '[RevTurbine] Detected and redacted PII-shaped values (emails / card numbers) ' +
        'from event data before sending. Do not put PII in event properties or traits; ' +
        'this is best-effort redaction, not a guarantee.',
    );
  }

  // ── Anonymous SDK init and error telemetry (plan 95 TASK-7; 0.16.0) ───────
  //
  // The SDK reports a minimal, anonymous signal to the non-authed
  // /api/sdk/meta endpoint: config-shape COUNTS, closed reason codes and a
  // one-way hashed config id, never any user context or PII (REQ-6/REQ-7/
  // REQ-9). Since 0.16.0 it is sent from keyed, connected installs as well as
  // keyless ones, and independent of `analytics` and `telemetry.consent`: it
  // is not behavior data. On by default, opt out via `anonymousTelemetry:
  // false` (REQ-8); a one-time console notice names the flag (REQ-8b). It
  // fires in every runtime mode — `local_only` included — and is suppressed
  // only for non-install `previewMode` renders (docs examples, playground).
  // The app's own `sdkTelemetryProviders` receive the same events, alongside
  // or (with `anonymousTelemetry: false`) instead of RevTurbine.

  /** True when anonymous SDK telemetry should be built and delivered somewhere. */
  private anonymousTelemetryActive(): boolean {
    return (
      (this.anonymousTelemetryEnabled || this.sdkTelemetryProviders.length > 0) &&
      !this.previewMode && // docs/playground renders are not installs
      isBrowser()
    );
  }

  /**
   * Session-scoped dedup for `resolution_failure` diagnostics (plan 144 Q-4
   * disposition): one emit per `(reason, primary handle)` pair, capped per
   * session so a render loop can never flood the channel.
   */
  private readonly emittedResolutionDiagnostics = new Set<string>();
  /** Session dedup for {@link reportSdkError}, keyed by `reason`. */
  private readonly emittedSdkErrors = new Set<string>();
  /** Session dedupe for the unrecognized-context-key report (plan 191 Q-5). */
  private readonly reportedUnrecognizedContextKeys = new Set<string>();

  /**
   * Listeners for user-context changes (plan 194 REQ-3).
   *
   * The user context is a private field on this instance, and the instance's
   * identity never changes — so a React tree had no way to learn that
   * `update()` or `identify()` had happened. Mounted gates kept rendering a
   * decision made against the previous context: the SDK returned `denied`
   * while `<Gate>` still rendered its granted children, through an effect
   * flush and a forced parent re-render. Only a remount or a manual
   * `recheck()` fixed it, and `useCan` has no `recheck`.
   *
   * This is the missing half. It is on the SDK rather than in the hooks so the
   * headless controllers get it too — `EntitlementGate.onChange` consumers are
   * not all React.
   */
  private readonly qualifierListeners = new Set<() => void>();
  private qualifierTimer?: ReturnType<typeof setInterval>;
  private readonly actionGateListeners = new Set<(handle: string, status: 'denied' | 'limited') => void>();
  private readonly markedMomentProperties = new WeakSet<SdkEventProperties>();
  private chainedPlacementClick = 0;
  private readonly unpresentedChainedOutputs = new WeakMap<OutputPlacementRef, PlacementOutput>();
  private readonly chainedPlacementListeners = new Set<(decision: RevTurbineChainedPlacementDecision, moment: string) => void>();
  private readonly momentListeners = new Set<(name?: string, excludedFollowOn?: string) => void>();
  private readonly userContextListeners = new Set<() => void>();
  private static readonly RESOLUTION_DIAGNOSTIC_SESSION_CAP = 20;

  /**
   * Gate for `resolution_failure` and `sdk_error` diagnostics (plan 144
   * TASK-21). Since 0.16.0 only `anonymousTelemetry` (and the providers)
   * govern them: they carry no behavior data, so `analytics: false` and
   * `telemetry.consent` no longer silence them (Kent, 2026-11-11). Keyed
   * production installs emit them too (124 Q-7). `previewMode`
   * (docs/playground renders) still suppresses, and the channel is
   * browser-only for now (server-side diagnostics are a named follow-up).
   */
  private diagnosticTelemetryActive(): boolean {
    return this.anonymousTelemetryActive();
  }

  /**
   * Emit one `resolution_failure` diagnostic (plan 144 TASK-21 — the plan-124
   * "silent failure" channel): a placement that resolved to the fallback, or
   * an entitlement denied for infrastructure reasons, becomes observable on
   * the keyless meta channel. Field values are author-defined handles and
   * closed reason codes only (TASK-20 allow-list); deduped per
   * `(reason, primary handle)` for the session and capped.
   */
  private emitResolutionFailure(
    diag: {
      reason: string;
      placement_handle?: string;
      slot_handle?: string;
      surface?: string;
      plan_handle?: string;
      entitlement_handle?: string;
    },
  ): void {
    if (!this.diagnosticTelemetryActive()) return;
    const key = `${diag.reason}|${diag.placement_handle ?? diag.entitlement_handle ?? ''}`;
    if (this.emittedResolutionDiagnostics.has(key)) return;
    if (
      this.emittedResolutionDiagnostics.size >=
      RevTurbineCustomerSdk.RESOLUTION_DIAGNOSTIC_SESSION_CAP
    ) {
      return;
    }
    this.emittedResolutionDiagnostics.add(key);
    void this.postAnonMeta('resolution_failure', diag);
  }

  /**
   * Report that the SDK itself failed (plan 182 TASK-5).
   *
   * `sdk_error` was declared in the meta taxonomy with no emitter. This is the
   * "the SDK malfunctioned" signal — distinct from `resolution_failure`, which
   * means a *decision* produced nothing. It rides the same anonymous
   * `events_sdk_meta` lane: no tenant, no user, no placement identity.
   *
   * Deduped on `reason` for the session and capped, mirroring
   * {@link emitResolutionFailure} — an SDK failing inside a render loop must
   * not become a telemetry flood. Best-effort and never throwing: this is
   * called from `catch` blocks, so it must not manufacture a second failure.
   *
   * @param reason Stable, categorical cause (e.g. `provider_init_failed`) —
   *   what dashboards group by.
   * @param message Human-readable detail for triage, sent on the same footing
   *   as `sdk_validation_warning`'s message, which already ships on this lane.
   *   It is forwarded as given (up to 500 characters) to RevTurbine and to any
   *   `sdkTelemetryProviders`, **without regard to `analytics` and
   *   `telemetry.consent`**: it must be a fixed string and must never contain
   *   user data, a caught exception's text, an id, an email or a URL.
   */
  reportSdkError(reason: string, message?: string): void {
    this.emitSdkError(reason, message, reason);
  }

  /**
   * The shared tail of {@link reportSdkError} and the missing-user report.
   * `message` must be a fixed vocabulary string: nothing a customer value can
   * flow into. `connectedOnly` withholds the RevTurbine copy in `local_only`
   * (providers still receive it).
   */
  private emitSdkError(
    reason: string,
    message: string | undefined,
    dedupeKey: string,
    connectedOnly = false,
  ): void {
    if (!this.diagnosticTelemetryActive()) return;
    if (this.emittedSdkErrors.has(dedupeKey)) return;
    if (this.emittedSdkErrors.size >= RevTurbineCustomerSdk.RESOLUTION_DIAGNOSTIC_SESSION_CAP) {
      return;
    }
    this.emittedSdkErrors.add(dedupeKey);
    try {
      // `void` alone swallows a rejected promise but NOT a synchronous throw,
      // and this runs inside customer catch blocks — a telemetry failure here
      // must never manufacture a second one.
      // @revturbine-graph source:revturbine-sdk-internal:web-sdk/customer-side.ts#reportSdkError
      const extra = message ? { reason, message } : { reason };
      if (connectedOnly) void this.postAnonMeta('sdk_error', extra, { connectedOnly: true });
      else void this.postAnonMeta('sdk_error', extra);
    } catch {
      // Best-effort by contract.
    }
  }

  /** Fire the one anonymous `sdk_init` adoption beacon at startup. */
  private async emitSdkInitTelemetry(): Promise<void> {
    if (!this.anonymousTelemetryActive()) return;
    await this.emitAnonMeta('sdk_init', { config_shape: this.computeConfigShape() });
  }

  /**
   * Config-shape COUNTS only (REQ-6) — number of plans/entitlements/rules/etc.
   * No names, ids, or user context. Returns undefined when no config is loaded.
   */
  private computeConfigShape(): SdkConfigShapeBody | undefined {
    const cfg = this.getConfiguredPlaybook();
    if (!cfg) return undefined;
    const placements = cfg.placements ?? [];
    const placementPayloads = placements.reduce(
      (total, placement) => total + (placement.payloads?.length ?? 0),
      0,
    );
    return {
      plans: cfg.plans?.length ?? 0,
      entitlements: cfg.entitlements?.length ?? 0,
      entitlement_rules: cfg.entitlement_rules?.length ?? 0,
      // Tenant-authored segments only: the built-in `rt.*` definitions are
      // RevTurbine's catalogue (appended at export, or at load for a local
      // Playbook — BL-0365), not a property of this config's shape.
      segments: (cfg.segments ?? []).filter((segment) => !isReservedSegmentHandle(segment.handle)).length,
      placements: placements.length,
      placement_payloads: placementPayloads,
      content_ui_paths: cfg.content_ui_paths?.length ?? 0,
      surface_templates: cfg.surface_templates?.length ?? 0,
    };
  }

  /**
   * Build + POST one allowlisted anonymous meta event to /api/sdk/meta.
   * No tenant or user in the body (REQ-9); a PUBLIC key, when configured, rides
   * as a bearer for tenant attribution only. Best-effort and non-throwing. Stamps SDK/schema versions + a one-way hashed config id.
   */
  private async emitAnonMeta(
    eventType: components['schemas']['SdkMetaEventType'],
    extra: Pick<SdkMetaEventBody, 'config_shape' | 'message'> = {},
  ): Promise<void> {
    if (!this.anonymousTelemetryActive()) return;

    this.showAnonTelemetryNoticeOnce();
    await this.postAnonMeta(eventType, extra);
  }

  /**
   * Ungated build + delivery of one allowlisted meta event — the shared tail of
   * {@link emitAnonMeta} (the `sdk_init` beacon) and the `resolution_failure`
   * and `sdk_error` diagnostics (plan 144 TASK-21). Delivery goes to RevTurbine
   * (unless `anonymousTelemetry: false`, or `connectedOnly` in `local_only`) and
   * to every {@link SdkTelemetryProvider}, each independently. Callers gate;
   * this never throws.
   */
  private async postAnonMeta(
    eventType: components['schemas']['SdkMetaEventType'],
    extra: Partial<
      Pick<
        SdkMetaEventBody,
        | 'config_shape'
        | 'message'
        | 'reason'
        | 'placement_handle'
        | 'slot_handle'
        | 'surface'
        | 'plan_handle'
        | 'entitlement_handle'
      >
    > = {},
    delivery: { connectedOnly?: boolean } = {},
  ): Promise<void> {
    // ST-1416: an SDK without an identified user makes no request — the
    // `sdk_init` beacon and the diagnostics included. The ONE exception is
    // `sdk_error` (0.16.0): the missing-user error itself has to be reportable
    // by the SDK that has no user. It carries a reason and a fixed-vocabulary
    // message only, never anything user-derived.
    if (this.identifiedUserId === undefined && eventType !== 'sdk_error') return;
    // Whole body is best-effort: hashing, serialization, AND delivery must
    // never throw into the host app (REQ-3/REQ-4).
    try {
      const cfg = this.getConfiguredPlaybook();
      const bundleVersion = cfg?.format_version != null ? String(cfg.format_version) : undefined;
      // One-way, non-reversible attribution so distinct deployments can be
      // counted without exposing the real id (REQ-7). The tenant handle is an
      // explicitly-sanctioned, non-secret input; hashing it is the point.
      const tenantForHash = this.tenantId ?? this.tenantNamespace;
      const hashInput = bundleVersion ? `${tenantForHash}:${bundleVersion}` : tenantForHash;
      const configHashId = (await sha256Base64Url(hashInput)).slice(0, 64);

      const event: SdkMetaEventBody = {
        event_type: eventType,
        occurred_at: new Date().toISOString(),
        request_id: requestId(),
        config_hash_id: configHashId,
        sdk_version: SDK_VERSION,
        runtime_mode: this.runtimeMode,
        // schema_version is intentionally omitted: the only source
        // (@revt-eng/core/bundle SCHEMA_VERSION) drags the bundle compiler
        // into the client SDK. bundle_version (the RevTurbineConfig version)
        // and sdk_version already carry the meaningful version signal.
        ...(bundleVersion ? { bundle_version: bundleVersion } : {}),
        ...(extra.config_shape ? { config_shape: extra.config_shape } : {}),
        ...(extra.message ? { message: extra.message.slice(0, 500) } : {}),
        // Diagnostic allow-list (plan 144 TASK-20/21): author-defined handles
        // and closed reason codes only — length-capped to match the contract.
        ...(extra.reason ? { reason: extra.reason.slice(0, 64) } : {}),
        ...(extra.placement_handle ? { placement_handle: extra.placement_handle.slice(0, 64) } : {}),
        ...(extra.slot_handle ? { slot_handle: extra.slot_handle.slice(0, 64) } : {}),
        ...(extra.surface ? { surface: extra.surface.slice(0, 64) } : {}),
        ...(extra.plan_handle ? { plan_handle: extra.plan_handle.slice(0, 64) } : {}),
        ...(extra.entitlement_handle ? { entitlement_handle: extra.entitlement_handle.slice(0, 64) } : {}),
      };
      const body: SdkMetaIngestBatchBody = { events: [event] };

      // The app's own sinks first, each isolated: a provider that throws or
      // rejects must not affect RevTurbine's copy or another provider.
      for (const provider of this.sdkTelemetryProviders) this.deliverToTelemetryProvider(provider, event);

      const toRevTurbine = this.anonymousTelemetryEnabled
        && !(delivery.connectedOnly === true && this.isLocalOnlyMode());
      if (!toRevTurbine) return;
      // With a PUBLIC key configured the request carries it as a bearer, only
      // so the server can attribute the row to the tenant (it appears in the
      // tenant's SDK health view). Never a server key, and never in `local_only`
      // (where the key is a placeholder). It is NOT passed to providers. The
      // header makes the request non-simple (a CORS preflight), which is why
      // this is `fetch` + `keepalive` rather than `sendBeacon`, and a failed
      // preflight stays silent: no retry.
      const attributionKey = !this.isLocalOnlyMode() && hasValue(this.publicKey) ? this.publicKey : undefined;
      await fetch(this.endpointFor('ingestSdkMeta', SDK_META_GATEWAY_PATH), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(attributionKey ? { authorization: `Bearer ${attributionKey}` } : {}),
        },
        body: JSON.stringify(body),
        keepalive: true,
        // Never a cookie, even when the endpoint is same-origin: these events
        // are anonymous.
        credentials: 'omit',
      });
    } catch {
      // Best-effort: anonymous telemetry must never throw into the host app.
    }
  }

  /** Hand one event to one provider; never throws, warns at most once per provider. */
  private deliverToTelemetryProvider(provider: SdkTelemetryProvider, event: SdkMetaEventBody): void {
    const warn = (): void => {
      if (this.warnedTelemetryProviders.has(provider)) return;
      this.warnedTelemetryProviders.add(provider);
      console.warn(`[RevTurbine] SDK telemetry provider "${String(provider.name)}" failed; its events are dropped.`);
    };
    try {
      const result = provider.send([{ ...event }]);
      if (isThenable(result)) {
        // `isThenable` is typed for the user promise; any thenable works here.
        (result as PromiseLike<unknown>).then(undefined, warn); // sdk-ok: boundary-parse — app provider result
      }
    } catch {
      warn();
    }
  }

  /** One-time info notice that keyless telemetry is active + how to disable it (REQ-8b). */
  private showAnonTelemetryNoticeOnce(): void {
    if (this.anonTelemetryNoticeShown) return;
    this.anonTelemetryNoticeShown = true;
    console.info(
      '[RevTurbine] Sending anonymous SDK telemetry (config-shape counts and SDK ' +
        'version only — no user data or PII). Disable it by setting ' +
        '`anonymousTelemetry: false` in your initRevTurbine() options.',
    );
  }
// @revturbine-graph source:revturbine-sdk-internal:web-sdk/customer-side.ts#sendEvents

  private async sendEvents(events: CapturedEnvelope[]): Promise<void> {
    if (events.length === 0 || this.disposed) return;
    const admission = this.configProvider?.deliveryEnvironment;
    if (admission && (!admission.admitted || admission.failure)) {
      if (admission.failure) {
        this.telemetryCounters.dropped += events.length;
      } else {
        // Use the existing bounded queue; no guessed production events escape.
        const space = Math.max(0, this.maxBatchSize - this.events.length);
        this.events.push(...events.slice(0, space));
        this.telemetryCounters.dropped += Math.max(0, events.length - space);
      }
      return;
    }

    // Consent safety net (plan 144 TASK-8 / AC-3): `capture` already gates
    // the common path, but a direct-send path (e.g. a placement validation
    // warning built outside `capture`) also funnels here. Returning before
    // redaction, fan-out, and the ingest call guarantees a `denied` / `pending`
    // consent lets NOTHING reach a consumer, an integration, or ingest.
    if (!this.telemetryConsented()) {
      this.telemetryCounters.dropped += events.length;
      return;
    }

    // Redact BEFORE fan-out, not just before the ingest call. Consumers get
    // the envelope too, so redacting only inside the /api/track mapping let a
    // third-party mirror receive raw emails/cards that RevTurbine's own
    // pipeline would have scrubbed. One pass, one sanitized envelope, every
    // destination.
    let valuesRedacted = 0;
    const sanitized = events.map((event) => {
      const result = redactEnvelope(event);
      valuesRedacted += result.redactions;
      return result.value;
    });

    // Warn only when the event actually had somewhere to go. Redaction now
    // runs even with the clickstream disabled (consumers still receive the
    // envelope), so warning unconditionally would fire for events that never
    // left the browser — keeping plan 106 AC-7's "opted out, stayed quiet"
    // while still warning the consumer-only integration that used to leak.
    const hasDestination =
      this.providerRegistry.has('events') || (!this.isLocalOnlyMode() && this.analyticsEnabled);
    if (valuesRedacted > 0 && hasDestination) this.warnPiiRedactedOnce();
    this.telemetryCounters.redacted += valuesRedacted;

    // Fan out to registered EventConsumer providers (analytics adapters, etc.)
    this.dispatchToEventConsumers(sanitized);

    if (this.isLocalOnlyMode()) {
      this.persistLocalRuntimeState();
      return;
    }

    // Analytics opt-out (plan 106 REQ-8): when disabled, emit NOTHING to
    // /api/track across every path. Consumer dispatch + local state above
    // are intentionally unaffected — this flag governs only the RevTurbine
    // ingest network call. Use `telemetry.consent: 'denied'` to stop every
    // destination.
    if (!this.analyticsEnabled) return;

    // ST-1416: an event with no user id is never sent. `capture` already
    // refuses to create one without an identified user; this is the wire-side
    // backstop, so no anonymous id can ever stand in as `user_id`.
    const identifiedEvents = sanitized.filter((event) => hasValue(event.user_id));
    if (identifiedEvents.length === 0) return;

    const rid = requestId();
    // Map each envelope to the canonical scaffold `TrackEvent`
    // (`@revt-eng/schema`). The SDK has no first-class environment /
    // account concept, so: `environment_id` comes from the init option
    // (default `'default'`) and `user_id` is the identified user's id.
    // `account_id` carries the PREFIXED user-derived fallback
    // (`user-fallback:<user_id>`) when the integration identified no account —
    // see {@link resolveAccountIdentity}. The full SDK property
    // bag (level/message/url/traits/raw payload) is preserved as the
    // optional `properties` JSON string; `experiment_id`/`variant_key`
    // are lifted out so they survive end-to-end (plan 41 REQ-7).
    // The Playbook version that produced the current experience — the same for
    // every event in this batch, resolved once (plan 144 TASK-10 / REQ-8). This
    // is the config *release* id (`playbook_version_id`), NOT the immutable
    // `format_version` constant — the latter would stamp the same value on
    // every event forever and correlate nothing.
    const playbookVersion = this.getConfiguredPlaybook()?.playbook_version_id;
    const trackEvents: TrackEvent[] = identifiedEvents.map((event) => {
      // `user_id` and the property bag were already scrubbed by
      // `redactEnvelope` above. `account_id` is not carried on the envelope,
      // so it is the one identity field redacted here.
      const userId = event.user_id ?? '';
      const accountId = this.resolveAccountIdentity();
      // Idempotent second pass: the envelope is already clean, so this only
      // covers the SDK-generated fields assembled here. Already-redacted
      // values no longer match, so the count does not double up.
      const redactedProps = redactPii({
        level: event.level,
        message: event.message,
        path: event.path,
        url: event.url,
        page_title: event.page_title,
        session_id: event.session_id,
        anonymous_id: event.anonymous_id,
        tags: event.tags,
        traits: event.identity.traits ?? null,
        payload: event.properties,
        source: SDK_EVENT_SOURCE,
      });
      valuesRedacted += redactedProps.redactions + (accountId?.redacted ? 1 : 0);
      // A `placement_interaction` carries the account and Playbook release it
      // was resolved under AT THE INTERACTION; those win over the send-time
      // values so a batch that outlives an `identify()` keeps the identity the
      // user acted under. Only this platform event: the generic `track()` lane
      // namespaces a colliding name, so a customer property can never steer
      // the wire columns of any other event.
      const interactionLift = event.type === 'placement_interaction'
        ? {
            account_id: pickClickstreamField(event.properties, 'account_id'),
            playbook_version: pickClickstreamField(event.properties, 'playbook_version'),
          }
        : { account_id: null, playbook_version: null };
      return {
        environment_id: this.environmentId,
        user_id: userId,
        // `events_clickstream.account_id` is the account map
        // `monetization_funnel` joins on. When the integration identified no
        // account this carries the PREFIXED user-derived fallback
        // (`user-fallback:<user_id>`), never a bare user id: the row stays
        // countable and joinable, and read-time guards can exclude a
        // fabricated key from account denominators (Kent's D-13, BL-0117).
        account_id: interactionLift.account_id ?? accountId.value,
        event_name: normalizeEventType(event.type).slice(0, 120),
        event_ts: event.event_time,
        properties: JSON.stringify(redactedProps.value),
        // Lifted to named columns from the single CLICKSTREAM_LIFTED_FIELDS
        // source of truth (plan 144 TASK-6). Same per-field resolution as
        // before — top-level wins, else the nested `payload` bag.
        ...liftClickstreamFields(event.properties),
        // Decision + Playbook provenance (plan 144 TASK-10 / REQ-8): `decision_id`
        // is lifted from the event's payload (the placement lifecycle emits it);
        // `origin` is classified from the event name; `playbook_version` is the
        // config that produced the experience. Values left null when absent.
        ...liftProvenanceFields(event.properties),
        origin: classifyEventOrigin(event.type),
        ...(event[capturedPlaybook]?.playbook_provenance ? { playbook_provenance: event[capturedPlaybook].playbook_provenance } : {}),
        playbook_version: event[capturedPlaybook] ? event[capturedPlaybook].playbook_version :
          interactionLift.playbook_version
          ?? (typeof playbookVersion === 'string' && playbookVersion.length > 0 ? playbookVersion : null),
        // Sortable, unique id minted here at the wire boundary (plan 144
        // TASK-7 / REQ-7). It lives on the flat `TrackEvent`, not the
        // in-memory `RevTurbineEventEnvelope` (a closed core interface) —
        // matching TASK-1's ruling that the queryable contract is the wire
        // row. Minted exactly once per event (each envelope is sent once) and
        // captured inside the built row below, so a retry resends the same id.
        event_id: eventIds.next(),
        request_id: requestId(),
        // Omitted until a key-only integration's Playbook names the tenant
        // (BL-0335) — the control plane stamps the key's tenant regardless,
        // and ignores (with a warning) a tenant_id that differs from it.
        ...(event.tenant_id || this.tenantId ? { tenant_id: event.tenant_id || this.tenantId } : {}),
        // Caller-declared test traffic (plan 164): stamped only when the
        // integration passed `test: true` at init — omitted otherwise, so a
        // production instance's wire shape is unchanged.
        ...(this.testTraffic ? { test: true } : {}),
      };
    });

    // One-time warning when redaction fired (plan 106 REQ-7): tell the
    // developer that PII-shaped values were stripped and how to avoid it.
    // Once per SDK instance — never per event, never when nothing redacted.
    if (valuesRedacted > 0) this.warnPiiRedactedOnce();

    // `/api/track` takes the `public` ingest key from a browser, or the tenant
    // server key from a backend (ST-455); the tenant is derived from the
    // verified token, never a header (plan 41 REQ-13), so no `x-tenant-id` is
    // sent. Best-effort: ingest failures must
    // never throw into the customer app, and there is no legacy fallback
    // sink (plan 41 Q-3 — `/api/telemetry` retired in TASK-4b).
    //
    // The body is serialized ONCE here; `deliverWithRetry` re-sends these exact
    // bytes on a transient failure rather than rebuilding them (plan 144 TASK-7
    // / REQ-4). Each row's `request_id` is fixed in that body, so a retry
    // collapses into a single `events_clickstream` row via the storage-layer
    // ReplacingMergeTree instead of manufacturing a duplicate (AC-23). Delivery
    // never throws — a failed send can't crash the app or block a mirror.
    let url: string;
    try {
      url = credentialDestination(this.endpointFor('ingestEvents', INGEST_GATEWAY_PATH));
    } catch {
      this.telemetryCounters.failed += trackEvents.length;
      return;
    }
    const init: RequestInit = {
      method: 'POST',
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.ingestBearer}`,
        'x-request-id': rid,
      },
      body: JSON.stringify({ events: trackEvents }),
      // keepalive lets a page-unload flush (pagehide / visibilitychange)
      // complete after the document starts tearing down (plan 95 TASK-6).
      keepalive: true,
    };
    const outcome = await deliverWithRetry(() => {
      if (this.disposed || this.configProvider?.deliveryEnvironment?.failure) {
        return Promise.reject(new Error('SDK event delivery was cancelled'));
      }
      return fetch(url, init);
    });
    // Diagnostic tallies (plan 144 TASK-8) — one per delivered/failed row.
    if (outcome.delivered) this.telemetryCounters.sent += trackEvents.length;
    else this.telemetryCounters.failed += trackEvents.length;
  }

  private dispatchToEventConsumers(events: RevTurbineEventEnvelope[]): void {
    if (!this.providerRegistry.has('events')) return;
    void this.resolveEffectiveProviderContext().then(({ providers }) => {
      const resolved = providers?.events;
      const consumers = (resolved as { consumers?: Array<{ consume(events: RevTurbineEventEnvelope[]): void | Promise<void> }> } | undefined)?.consumers;
      if (!consumers || consumers.length === 0) return;
      for (const consumer of consumers) {
        try {
          // Isolate BOTH a synchronous throw and a rejected async `consume`:
          // a throwing consumer/integration must never block RevTurbine ingest
          // (plan 144 TASK-7 / AC-17), and it runs before the ingest call so
          // an ingest failure likewise can't stop a mirror.
          Promise.resolve(consumer.consume(events)).catch(() => {});
        } catch {
          // Never let a consumer error crash the SDK event pipeline.
        }
      }
    }).catch(() => {
      // Registry resolution failed — that's fine, don't block event flow.
    });
  }

  /**
   * True when behavior telemetry may be created and delivered — i.e. consent is
   * `granted` (plan 144 TASK-8 / REQ-11). `denied` and `pending` both return
   * false; `pending` drops rather than persists in MVP.
   */
  private telemetryConsented(): boolean {
    return this.telemetryConsent === 'granted';
  }

  /**
   * Update behavior-telemetry consent at runtime (plan 144 TASK-8 / REQ-12).
   *
   * Takes effect on the next event with **no** provider remount: `denied` /
   * `pending` stop event creation immediately, so nothing reaches ingest,
   * registered consumers, or integrations; `granted` resumes emission. Does not
   * affect the keyless anonymous SDK-init beacon, which has its own
   * {@link RevTurbineInitOptions.anonymousTelemetry} switch (REQ-13).
   *
   * @param consent - the new consent state
   *
   * @public
   */
  setTelemetryConsent(consent: TelemetryConsent): void {
    this.telemetryConsent = consent;
  }

  /** The current behavior-telemetry consent state (plan 144 TASK-8). */
  getTelemetryConsent(): TelemetryConsent {
    return this.telemetryConsent;
  }

  /**
   * A snapshot of the telemetry pipeline counters (plan 144 TASK-8) —
   * created / dropped / redacted / sampled / deduped / queued / sent / failed.
   * A cheap diagnostic for "why did my events not arrive?". Returns a copy, so
   * mutating it never touches the SDK's live tallies.
   */
  getTelemetryCounters(): TelemetryCounters {
    return { ...this.telemetryCounters };
  }

  // @revturbine-graph source:revturbine-sdk-internal:web-sdk/customer-side.ts#capture
  async capture(eventName: string, properties: SdkEventProperties, options?: RevTurbineEventOptions): Promise<void> {
    // The GENERIC string lane (plan 228 TASK-4): any name that collides with
    // platform vocabulary is namespaced `clickstream_*`, so platform events
    // are unforgeable from untyped paths — track()/trackEvent()/
    // emitSemantic()/emitTrigger() all land here. The typed surfaces
    // ({@link emitPlatformEvent}, {@link trackControlPlaneEvent}) go through
    // {@link captureRaw} instead and keep their names raw.
    // @revturbine-graph event:customer:*
    let payload = properties;
    if ('moment' in properties && 'moment_source' in properties && !this.markedMomentProperties.has(properties)) {
      payload = { ...properties };
      delete payload.moment_source;
    }
    await this.captureRaw(namespacePlatformCollision(normalizeEventType(eventName)), payload, options);
  }

  /**
   * Emit a typed platform event (plan 228 TASK-4).
   *
   * The sanctioned first-party path for every platform event OUTSIDE the
   * control plane — SDK lifecycle, gates, placements, milestones, growth
   * signals, and the R-2 billing vocabulary (a billing fact consumed from
   * Stripe is equally emittable here; the ingest path dedupes on the
   * contract's identity keys, e.g. `billing_ref`). The payload parameter type
   * is inferred from the event's payload contract, so the API cannot drift
   * from the schema the payload is validated against.
   *
   * The name is sent RAW — no `clickstream_*` namespacing — which is exactly
   * what distinguishes this from {@link track}: the generic lane namespaces
   * platform collisions, the typed lane IS the platform.
   *
   * In development/test builds the payload is validated against its contract
   * at emit time; a violation emits an `sdk_validation_warning` alongside
   * (never a throw — telemetry must not break the host app). Production
   * builds skip validation; the ingest boundary re-validates authoritatively.
   *
   * @public
   */
  async emitPlatformEvent<K extends EmittablePlatformEventName>(
    eventName: K,
    payload: EventPayloadInput<K>,
    options?: RevTurbineEventOptions,
  ): Promise<void> {
    if (IS_DEV_ENV) {
      const verdict = validateEventPayload(eventName, payload);
      // `in`-narrowing rather than the `ok` discriminant: the docs-examples
      // gate compiles this file under `strict: false`, where boolean-literal
      // discriminant narrowing does not apply.
      if ('reason' in verdict) {
        this.emitSdkWarning(`typed emit payload violates the ${eventName} contract`, {
          source_event_type: eventName,
          violation: verdict.reason,
          ...(verdict.detail ? { detail: verdict.detail } : {}),
        });
      }
    }
    await this.captureRaw(eventName, payload as SdkEventProperties, options, options && this.assignmentReferences.get(options));
  }

  /**
   * Emit an `sdk_validation_warning` conforming to its own payload contract
   * (`message` is the contract's required field; `reason` rides along for
   * pre-228 consumers). Fire-and-forget — never throws into the host app.
   */
  private emitSdkWarning(message: string, extra: SdkEventProperties = {}): void {
    try {
      void this.captureRaw(SDK_WARNING_EVENT_TYPE, { message, reason: message, ...extra });
    } catch {
      // Telemetry must never break the calling app.
    }
  }

  private async captureRaw(eventName: string, properties: SdkEventProperties, options?: RevTurbineEventOptions, reference?: CapturedReference): Promise<void> {
    // Consent gate (plan 144 TASK-8 / REQ-11, AC-3): `denied` / `pending`
    // prevent event CREATION — no envelope is built, buffered, or delivered to
    // any destination. Checked live, so a `setTelemetryConsent('granted')`
    // resumes emission on the very next call without a remount (REQ-12).
    if (!this.telemetryConsented()) {
      this.telemetryCounters.dropped += 1;
      return;
    }

    // ST-1416: no identified user, no event — nothing is created, buffered or
    // delivered, and no anonymous id stands in as `user_id`.
    if (this.identifiedUserId === undefined) {
      this.telemetryCounters.dropped += 1;
      return;
    }

    if (this.configProvider?.deliveryEnvironment?.draft && !this.getPlaybookDeliveryInfo()) {
      this.telemetryCounters.dropped += 1;
      return;
    }

    const normalizedEventType = normalizeEventType(eventName);
    const primaryEnvelope = this.toEventEnvelope(normalizedEventType, properties, reference);

    const issues = [
      ...this.collectPageContextIssues(),
      ...this.collectPayloadIssues(properties),
    ];

    const envelopesToQueue = [primaryEnvelope];
    if (issues.length > 0) {
      envelopesToQueue.push(this.buildValidationWarningEvent(normalizedEventType, issues, properties));
    }
    this.telemetryCounters.created += envelopesToQueue.length;

    if (options?.immediate) {
      await this.sendEvents(envelopesToQueue);
      return;
    }

    this.events.push(...envelopesToQueue);
    this.telemetryCounters.queued += envelopesToQueue.length;
    if (this.events.length >= this.maxBatchSize) {
      await this.flushEvents();
    }
  }

  /**
   * Emit a typed control-plane semantic event (plan 112).
   *
   * The dogfood-faithful surface for RevTurbine's own product activity:
   * `eventType` is constrained to the canonical {@link ControlPlaneEventType}
   * taxonomy and the `system`/`workflow` source classification is stamped
   * automatically. Forwards through the same ingest + consumer path as
   * {@link capture} — so the event lands in clickstream AND any registered
   * analytics resolver (e.g. a PostHog provider from
   * {@link createPostHogAnalyticsProvider}).
   *
   * Identity comes from the active user context set via {@link identify} /
   * {@link setUserContext}: the operator is `user_id` and the acting RevTurbine
   * customer tenant is `account_id`. `tenant_id` is stamped server-side and is
   * never carried on the event (plan 112 REQ-3/REQ-4). When no account has been
   * identified, `account_id` carries the labelled fallback
   * `user-fallback:<user_id>` — a bare, unlabelled user id is never stamped
   * into an account column (BL-0117, Kent's D-13). Classify it with
   * {@link isFallbackAccountId}.
   *
   * @param eventType - A canonical control-plane event type.
   * @param payload - Optional event-specific properties (e.g. `{ resource, resource_id }`).
   * @param options - Emit options, e.g. `{ immediate: true }` to bypass batching.
   *
   * @example
   * ```ts
   * sdk.identify('operator_42', { account_id: 'tn_acme' });
   * await sdk.trackControlPlaneEvent('playbook_version_deployed', { change_set_id: 'cs_9' });
   * ```
   */
  async trackControlPlaneEvent(
    eventType: ControlPlaneEventType,
    payload: SdkEventProperties = {},
    options?: RevTurbineEventOptions,
  ): Promise<void> {
    const { eventName, properties } = buildControlPlaneEvent(eventType, payload);
    // Typed lane: the name is already constrained to the CP taxonomy, so it
    // bypasses the generic lane's collision namespacing (plan 228 TASK-4).
    await this.captureRaw(eventName, properties, options);
  }

  /**
   * Flush any buffered clickstream events to `POST /api/track` immediately.
   *
   * Called on the size threshold, the {@link RevTurbineEventBatchingOptions}
   * interval timer, and page-unload. Best-effort and non-throwing — delivery
   * failures are swallowed (plan 95 REQ-3). Safe to call when the buffer is
   * empty (no-op).
   *
   * @public
   */
  async flushEvents(): Promise<void> {
    if (this.events.length === 0) return;
    const batch = [...this.events];
    this.events.length = 0;
    await this.sendEvents(batch);
  }

  /**
   * Install the interval timer + page-unload listeners that flush buffered
   * clickstream events (plan 95 TASK-6). Browser-only and skipped in
   * `local_only` mode (no network sink). Listeners are released by
   * {@link dispose}.
   */
  private startEventBatchFlushing(): void {
    if (!isBrowser() || this.isLocalOnlyMode()) return;

    if (this.flushIntervalMs > 0) {
      this.flushTimer = setInterval(() => {
        void this.flushEvents();
      }, this.flushIntervalMs);
      // Don't keep a (non-browser) event loop alive purely for the flush tick.
      (this.flushTimer as { unref?: () => void }).unref?.();
    }

    const flushOnHide = () => {
      void this.flushEvents();
    };
    const flushOnVisibilityHidden = () => {
      if (document.visibilityState === 'hidden') void this.flushEvents();
    };
    window.addEventListener('pagehide', flushOnHide);
    document.addEventListener('visibilitychange', flushOnVisibilityHidden);
    this.batchingTeardown.push(
      () => window.removeEventListener('pagehide', flushOnHide),
      () => document.removeEventListener('visibilitychange', flushOnVisibilityHidden),
    );
  }

  /**
   * Stop background clickstream flushing and release page-unload listeners.
   * Flushes any buffered events one last time. Call when tearing down an SDK
   * instance (e.g. SPA unmount) to avoid a dangling interval/listeners.
   */
  dispose(): void {
    if (this.disposed) return;
    const admission = this.configProvider?.deliveryEnvironment;
    if (!admission || admission.admitted && !admission.failure) void this.flushEvents();
    this.disposed = true;
    this.momentListeners.clear();
    this.chainedPlacementListeners.clear();
    this.actionGateListeners.clear();
    this.qualifierListeners.clear();
    clearInterval(this.qualifierTimer);
    this.configProvider?.dispose?.();
    this.resetEmailTypeSync();
    this.clientContextGeneration += 1;
    this.settlePendingUser?.();
    this.events.length = 0;
    // A user promise still pending must apply nothing to a disposed SDK.
    this.pendingUserToken = undefined;
    this.unbridgeUiPathCtaResolvers();
    this.unregisterBuiltinSnoozeResolver();
    this.unregisterServerActionResolvers();
    if (this.flushTimer !== undefined) {
      clearInterval(this.flushTimer);
      this.flushTimer = undefined;
    }
    for (const teardown of this.batchingTeardown.splice(0)) {
      try {
        teardown();
      } catch {
        // Listener removal is best-effort.
      }
    }
  }

  /**
   * Emit a semantic event through the GENERIC string lane.
   *
   * Since plan 228 TASK-4 this is a customer-lane API, not a platform one: it
   * rides {@link capture}, so a name colliding with platform vocabulary is
   * namespaced `clickstream_*` — platform events cannot be forged from here.
   * The SDK's own platform emissions use {@link emitPlatformEvent}, whose
   * payloads are typed and contract-validated.
   *
   * The fields are passed to {@link capture} DIRECTLY, exactly as a customer's
   * own `capture(name, {...})` call would. Anything else double-wraps them.
   *
   * This used to send `{semantic: true, payload: fields}`. The wire mapping
   * already stores an envelope's properties under the key `payload`, so that
   * inner wrapper landed the fields at `properties.payload.payload.<field>` in
   * `events_clickstream` — one level deeper than every `capture()` event and
   * than the canonical carrier this SDK documents. Readers that followed the
   * documented shape (`user_context_fields`, any analytics pipe) found nothing
   * on a semantic event, which is why gate telemetry was invisible to the
   * entitlement metrics despite being emitted correctly.
   *
   * The `semantic: true` marker went with it: it was written here and read
   * nowhere in the SDK, the web app, or any pipe. It marked nothing and cost a
   * whole nesting level.
   *
   * `liftClickstreamFields` / `pickClickstreamField` are unaffected — they
   * resolve top-level first and fall back to the nested bag, so they read the
   * fields either way. Only the STORED JSON changes shape, and it changes to
   * the shape everything else already expects.
   */
  async emitSemantic(eventType: string, payload: SdkEventProperties, options?: RevTurbineEventOptions): Promise<void> {
    await this.capture(eventType, isRecord(payload) ? payload : {}, options);
  }


  /**
   * Optimized routine to evaluate segment membership and usage thresholds.
   * Should be called on every user context or usage update.
   *
   * @param update - Partial user context or usage update payload
   * @param isUsageUpdate - If true, also check usage thresholds
   */
  private async evaluateUserSegmentsAndUsage(update: Partial<RevTurbineUserContext>, isUsageUpdate = false): Promise<void> {
    const prevContext = await this.fetchUserContext(this.userContext.id || '');
    // Merge update into current context
    const nextContext: RevTurbineUserContext = {
      ...this.userContext,
      ...update,
      custom: {
        ...(this.userContext.custom || {}),
        ...(update.custom || {}),
      },
    };
    // Fetch new segment membership from backend (or local resolver)
    const newContext = await this.fetchUserContext(nextContext.id || '');
    // Compare segments
    const prevSegments = new Set(prevContext.segmentIds || []);
    const newSegments = new Set(newContext.segmentIds || []);
    // Find enrollments and unenrollments
    const enrolled = Array.from(newSegments).filter(s => !prevSegments.has(s));
    const unenrolled = Array.from(prevSegments).filter(s => !newSegments.has(s));
    // Fire events for changes
    for (const seg of enrolled) {
      await this.emitPlatformEvent('segment_enrolled', { segment_id: seg, user_id: nextContext.id ?? null });
    }
    for (const seg of unenrolled) {
      await this.emitPlatformEvent('segment_unenrolled', { segment_id: seg, user_id: nextContext.id ?? null });
    }
    // If usage update, check for threshold triggers
    if (isUsageUpdate) {
      const prevUsage = prevContext.usage || {};
      const newUsage = { ...prevUsage, ...this.usageBalances };
      const emissions = this.evaluateUsageThresholdCrossings(prevUsage, newUsage);
      await Promise.all(emissions);
    }
  }

  /**
   * Emit the NAMES of the custom user-context fields set in this identify /
   * setUserContext call — names only, never values (plan 114 TASK-4). `custom`
   * is `Pii`-classified, so only its keys are recorded (PII-safe, AC-9), under
   * the reserved {@link USER_CONTEXT_FIELDS_EVENT} clickstream event, giving the
   * control plane a per-`(tenant_id, field_name)` last-seen signal. Best-effort:
   * routes through the normal clickstream path and never throws into the app.
   */
  private emitObservedContextFields(custom: SdkTraits | undefined): void {
    // @revturbine-graph source:revturbine-sdk-internal:web-sdk/customer-side.ts#emitObservedContextFields
    const fieldNames = Object.keys(custom ?? {})
      .filter((name) => name.length > 0)
      .sort();
    if (fieldNames.length === 0) return;
    // context_fields is an array of field NAMES only — no values are included.
    void this.emitPlatformEvent(USER_CONTEXT_FIELDS_EVENT, { context_fields: fieldNames });
  }

  /**
   * Merge fields into the session-bound user context. Recognized fields
   * upsert; an omitted field never clobbers a previously-set value. See the
   * advertised {@link update} alias for the full recognized-field contract.
   *
   * Server-assigned fields (`seat_type_handle`, `activity_score`,
   * `activity_score_computed_at`) are dropped and reported, never merged:
   * they are written only by the tenant's backend or RevTurbine's
   * enrichment (D-36, BL-0352). Since 0.12.0 the parameter is
   * {@link Exact}, like {@link identify} and {@link update}: a key
   * `RevTurbineUserContext` does not declare is a compile error even when the
   * object arrives through a variable. Free-form values belong under `custom`.
   *
   * @public
   */
  setUserContext<T extends RevTurbineUserContext>(userContext: Exact<RevTurbineUserContext, T>): void {
    // Exact<> maps excess keys to `never`; the value itself is a
    // RevTurbineUserContext (same boundary as update()).
    const { accepted, dropped } = withoutServerAssignedKeys(userContext as RevTurbineUserContext);
    this.reportServerAssignedContextKeys('setUserContext', dropped);
    this.mergeAcceptedUserContext(accepted);
  }

  /** {@link setUserContext}'s merge, on a patch already cleared of server-assigned keys. */
  private mergeAcceptedUserContext(patch: RevTurbineUserContext): void {
    let userContext = patch;
    this.noteAppSuppliedValues(patch);
    // ST-1416: a patch cannot blank the identity. An explicit blank / non-string
    // `id` is refused exactly as `identify('')` is — dropped from the patch,
    // one typed diagnostic — so the held user stays identified.
    if (userContext.id !== undefined && !hasValue(userContext.id)) {
      this.reportUserRequired('setUserContext');
      // `mergeUserContext` skips undefined values, so this leaves `id` as held.
      userContext = { ...userContext, id: undefined };
    }
    // BL-0131 (D-19): the same email-shaped-identity warning as `identify()`.
    // This is the other way an app sets identity, so guarding only `identify()`
    // would leave the diagnostic trivially avoidable — and `update()` routes
    // through here too, so a later `account_id` still gets checked.
    if (typeof userContext.id === 'string') {
      warnOnEmailShapedIdentity('user id', userContext.id);
    }
    if (typeof userContext.account_id === 'string') {
      warnOnEmailShapedIdentity('account_id', userContext.account_id);
    }
    const previousContext = this.userContext;
    // BL-0417 / BL-0421: a `setUserContext({ id })` naming a different user is
    // a user switch too — see identify().
    const switched = this.isIdentifiedUserSwitch(userContext.id);
    if (switched) this.dropPreviousUserState();
    this.userContext = this.mergeUserContext(userContext);
    const emailTypeChanged = this.captureEmailTypeIntent(userContext);
    // ST-1416: `setUserContext({ id })` is the other way to name the user, so
    // it follows the user like `identify()` does: user-scoped storage and
    // impression history move to the new id, and the first valid id after an
    // init without one starts the user-scoped runtime.
    const identifiedUserId = this.identifiedUserId;
    if (identifiedUserId !== undefined && previousContext.id !== identifiedUserId) {
      this.rehydrateUserScopedStorage();
      this.impressionHistory.setUserId(identifiedUserId);
      void this.impressionHistory.hydrate();
    }
    this.startUserRuntime();
    // A client-session token is minted for one user; the switched-to user
    // gets a fresh one, exactly as identify() does.
    if (switched) this.remintClientContextForSwitch();
    else if (emailTypeChanged) this.autoFetchClientContext(true);
    this.recalculateDerivedUsageTraits();
    this.markSegmentsDirtyFromContextChange(previousContext, this.userContext);
    this.persistLocalRuntimeState();
    void this.evaluateUserSegmentsAndUsage(userContext, false);
    this.emitObservedContextFields(userContext.custom);
    this.notifyUserContextChanged();
  }

  /**
   * Subscribe to user-context changes — `identify()`, `setUserContext()`,
   * `update()`, `updateUsage()`, and `resetIdentity()` (plan 194 REQ-3).
   *
   * Returns an unsubscribe function. Listeners must never throw; one that does
   * is caught here rather than allowed to break the verb that fired it.
   *
   * @example
   * ```ts
   * const unsubscribe = rt.onUserContextChange(() => refreshMyUi());
   * ```
   */
  onUserContextChange(listener: () => void): () => void {
    this.userContextListeners.add(listener);
    return () => {
      this.userContextListeners.delete(listener);
    };
  }

  /**
   * Tell subscribers the user context changed.
   *
   * Fired from the mutating verbs rather than from `persistLocalRuntimeState`,
   * which several non-context paths also call — over-notifying would re-run
   * every mounted gate's check on an interaction record.
   */
  private notifyUserContextChanged(): void {
    this.invalidateEffectiveContext();
    // BL-0417: every user-context change can move the resolved trial view.
    this.syncTrialLifecycleWithView();
    this.fireUserContextListeners();
  }

  /** Run every user-context subscriber; one that throws never breaks the host app. */
  private fireUserContextListeners(): void {
    for (const listener of [...this.userContextListeners]) {
      try {
        listener();
      } catch {
        // A subscriber must never break identify()/update() for the host app.
      }
    }
  }

  setPageContext(pageContext: RevTurbinePageContext): void {
    this.pageContext = this.mergePageContext(pageContext);
    this.persistLocalRuntimeState();
  }

  refreshPageContext(): void {
    this.pageContext = this.mergePageContext(inferPageContext());
  }

  /**
   * Hydrate the SDK with a server-evaluated payload.
   *
   * Call this on the client after receiving a `ServerEvaluationPayload`
   * from the server-side SDK. Applies entitlements, trial status, usage,
   * and user context. Placement decisions are evaluated locally against
   * the current UserContext and Playbook: legacy payloads do not bind their
   * decisions to the producer's complete evaluation context.
   *
   * @example
   * ```ts
   * // In your React component / page hydration:
   * const session = await initRevTurbine({ publicKey, mode: 'react' });
   * session.sdk.hydrate(serverPayload);
   * ```
   */
  hydrate(payload: ServerEvaluationHydrationPayload): void {
    if (payload.version !== '1.0.0') {
      console.warn(`[RevTurbine] Unknown hydration payload version: ${payload.version}. Skipping.`);
      return;
    }

    const previousContext = this.userContext;

    // Merge user context
    if (payload.user) {
      // BL-0417: a payload for a different user replaces, not extends, the
      // previous user's trial and usage (its own `trial_status` /
      // `usage_balances` are applied below).
      if (this.isIdentifiedUserSwitch(payload.user.id)) this.dropPreviousUserState();
      this.userContext = this.mergeUserContext({
        id: payload.user.id,
        custom: payload.user.traits as SdkTraits | undefined,
        usage: {},
      });
      this.recalculateDerivedUsageTraits();
    }

    // BUG-1127: legacy decisions lack a producer context/Playbook binding.
    // Recompute through getPlacementDecision rather than inserting an unbound
    // answer into the context-keyed cache. Slot handles also need not equal
    // the browser's registered placement IDs.

    // Pre-populate entitlements
    if (payload.entitlements && !this.configProvider?.deliveryEnvironment) {
      for (const [handle, result] of Object.entries(payload.entitlements)) {
        this.localEntitlementsByHandle.set(handle, {
          status: result.status,
          allowed: result.allowed,
          reason: result.reason,
          current_tier: result.current_tier,
          placement: result.placement,
        });
      }
    }

    // Pre-populate trial status
    if (payload.trial_status) {
      this.writeTrialStatus({
        in_trial: payload.trial_status.in_trial,
        trial_type: payload.trial_status.trial_type,
        plan_handle: payload.trial_status.plan_handle,
        day_number: payload.trial_status.day_number,
        days_remaining: payload.trial_status.days_remaining,
        instance_id: payload.trial_status.instance_id,
        started_at: payload.trial_status.started_at,
        state: payload.trial_status.state,
      });
    }

    // Pre-populate usage balances from user context
    if (payload.user_context?.usage_balances) {
      this.usageBalances = { ...this.usageBalances, ...payload.user_context.usage_balances };
      this.recalculateDerivedUsageTraits();
    }

    this.markSegmentsDirtyFromContextChange(previousContext, this.userContext);
    this.invalidateEffectiveContext();
    // BL-0417: a hydrated trial status moves the trial view like any other write.
    this.syncTrialLifecycleWithView();
  }

  async generatePlacementId(input: {
    placementName: string;
    placementScopeKey?: string;
    normalizedPageRoute?: string;
  }): Promise<string> {
    return coreGeneratePlacementId(
      {
        tenantId: this.tenantNamespace,
        placementName: input.placementName,
        placementScopeKey: input.placementScopeKey,
        pageRoute: input.normalizedPageRoute || this.currentPathname(),
      },
      { sha256Base64Url, randomHex: secureRandomHex },
    );
  }

  /**
   * Every surface slot this SDK instance currently has mounted.
   *
   * Plan 233 TASK-10. `verify-integration` names the gap this closes in its own
   * text: *"A placement targeting a slot no code renders can never show, and
   * nothing reports this; there is no probe, so walk the Playbook's placement
   * triggers against your inventory of rendered slots."* There was no way to
   * obtain that inventory at runtime — the registry is private and keyed by a
   * hashed id, not by the slot id the author wrote.
   *
   * `slotId` is the author-facing identity (what a Playbook's
   * `trigger.slot_id` must match), not the internal hash. That distinction is
   * the whole point: a diff against authored config is meaningless in hash
   * space.
   *
   * @public
   */
  getRegisteredSlots(): RevTurbineRegisteredSlot[] {
    const slots = new Map<string, RevTurbineRegisteredSlot>();
    for (const record of this.placements.values()) {
      const metadata = isRecord(record.metadata) ? record.metadata : {};
      const templateIds = Array.isArray(metadata.surface_template_ids)
        ? metadata.surface_template_ids.filter((value): value is string => typeof value === 'string')
        : [];
      const slotId = record.placementScopeKey ?? firstStringValue(metadata.surface_slot_id) ?? record.name;
      // A legacy name lookup and a concrete slot can have separate decision
      // IDs while referring to the same discovered surface. Prefer the slot.
      const key = record.placementScopeKey
        ? JSON.stringify([slotId.toLowerCase(), record.name.toLowerCase(), record.route])
        : record.id;
      if (!slots.has(key) || firstStringValue(metadata.surface_slot_id)) {
        slots.set(key, {
          slotId,
          name: record.name,
          route: record.route,
          internalId: record.id,
          surfaceTemplateIds: templateIds,
        });
      }
    }
    return Array.from(slots.values());
  }

  /**
   * Diff the authored Playbook against what this app actually mounted, in both
   * directions.
   *
   * Plan 233 TASK-10 / AC-12. Both directions matter and they fail differently:
   *
   * - **authoredButUnmounted** — a placement targets a slot no code renders. It
   *   can never show. Nothing reports this today; the decision path is never
   *   even asked about a slot that was never mounted, so there is no error, no
   *   warning, and no reason code. This is the silent one.
   * - **mountedButUnauthored** — a slot is mounted that no placement targets. It
   *   renders its fallback forever, which usually means a typo in the slot id
   *   or config that was never deployed.
   *
   * This is a diagnostic and deliberately reports rather than throws: it is run
   * against a live app, and an integration with a stale slot should keep
   * working while someone reads the output.
   *
   * A config-side audit **cannot** produce this. That is the lesson from the
   * August diagnosis of the escalated integration, which concluded the fixed
   * slots were unmounted: they were mounted, and the call sites passed slot ids
   * that no placement targeted. Only the running app knows what it mounted.
   *
   * @public
   */
  diagnoseSlotInventory(): RevTurbineSlotInventoryDiagnosis {
    const mounted = this.getRegisteredSlots();
    const mountedIds = new Set(mounted.map((slot) => slot.slotId).filter((id) => id.length > 0));

    const authored: RevTurbineAuthoredSlotRef[] = [];
    const playbook = this.getConfiguredPlaybook();
    const placements = Array.isArray(playbook?.placements) ? playbook.placements : [];
    for (const placement of placements) {
      if (!isRecord(placement)) continue;
      const trigger: Record<string, unknown> = isRecord(placement.trigger) // sdk-ok: boundary-parse
        ? placement.trigger
        : {};
      // `trigger.slot_id` is the field the resolvers match against
      // (server-python `local_resolver.py` compares it to the registered
      // record's `surface_slot_id`). A placement with no slot_id is not
      // slot-targeted at all, so it is not a candidate for either direction.
      const slotId = firstStringValue(trigger.slot_id);
      if (!slotId) continue;
      authored.push({
        slotId,
        placementId: firstStringValue(placement.id) ?? slotId,
        ...(firstStringValue(placement.category) ? { category: firstStringValue(placement.category) as string } : {}),
      });
    }

    const authoredIds = new Set(authored.map((entry) => entry.slotId));

    return {
      mounted,
      authored,
      authoredButUnmounted: authored.filter((entry) => !mountedIds.has(entry.slotId)),
      mountedButUnauthored: mounted.filter((slot) => slot.slotId.length > 0 && !authoredIds.has(slot.slotId)),
      // A config the SDK never received cannot be diffed. Saying so is not the
      // same as reporting "nothing authored", which is what an empty list would
      // imply to a caller — and is exactly the both-look-the-same trap this
      // plan keeps running into.
      configAvailable: playbook !== undefined,
    };
  }

  /**
   * @deprecated Use `registerSurfaceSlot`.
   *
   * @public
   */
  async registerPlacement(config: RevTurbinePlacementConfig): Promise<string> {
    const metadata = isRecord(config.metadata) ? config.metadata : undefined;
    const slotId = firstStringValue(config.placementScopeKey, metadata?.surface_slot_id);
    return this.registerSlot({
      id: slotId ?? String(config.name || 'surface_slot').trim(),
      name: config.name,
      metadata,
    }, !slotId);
  }

  /**
   * Mirror a registered surface slot to an explicitly configured backend.
   *
   * **Requires an explicit `surfaceSlots` endpoint override** (BL-0197).
   * There is no default route for this verb and there never was a correct
   * one: the previous default pointed at `/api/placements`, RevTurbine's
   * *authored-config* CRUD. That route validates against `PlacementSchema`
   * (which requires `handle` and `category`), so the legacy surface-slot body
   * this method sends could only ever be rejected — in production every
   * non-`local_only` registration failed with
   * `surface_slot_create_failed:422` and the React runtime turned that into a
   * `slot_error`.
   *
   * It was also wrong in principle. On a same-origin integration the signed-in
   * user's session cookie authenticates the request, so a body the route *did*
   * accept would have let merely loading a gated page create a draft placement
   * in the tenant's Playbook. Only the 422 prevented that.
   *
   * Surface-slot **discovery is ingestion-driven**: the SDK emits its
   * `slot_*` / `placement_*` telemetry through `/api/track` and the pipeline
   * derives discovered slots from it. Registration itself is client-local.
   *
   * @internal
   */
  private async upsertSurfaceSlot(record: RevTurbinePlacementRecord): Promise<void> {
    if (this.isLocalOnlyMode() || this.identifiedUserId === undefined) {
      return;
    }

    // No default route exists for this verb. Never fall back to
    // `/api/placements` — that is the authored-config CRUD, not a slot sink.
    if (!this.hasEndpointOverride('surfaceSlots')) {
      return;
    }

    const fingerprint = this.stableStringify(record);
    if (this.syncedSurfaceSlotFingerprints.get(record.id) === fingerprint) return;

    const requestIdValue = requestId();
    const baseUrl = this.endpointFor('surfaceSlots', '').replace(/\/+$/, '');
    const slug = sanitizeSlug(record.placementScopeKey || record.id || record.name);
    const metadata = {
      ...(isRecord(record.metadata) ? record.metadata : {}),
      surface_slot_id: record.placementScopeKey || record.id,
      registration_source: 'sdk_surface_slot',
      route: record.route,
    };

    const payload = {
      name: record.name,
      slug,
      description: `Surface slot ${record.placementScopeKey || record.id}`,
      slot_type: 'custom' as const,
      status: 'active' as const,
      targeting_rules: {},
      content: {},
      priority: 0,
      metadata,
    };

    const headers = {
      'content-type': 'application/json',
      authorization: `Bearer ${this.publicKey}`,
      ...this.tenantHeader(),
      'x-request-id': requestIdValue,
    };

    const putResponse = await fetch(`${baseUrl}/${encodeURIComponent(record.id)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    });

    if (putResponse.ok) {
      this.syncedSurfaceSlotFingerprints.set(record.id, fingerprint);
      return;
    }

    if (putResponse.status !== 404) {
      throw new Error(`surface_slot_upsert_failed:${putResponse.status}`);
    }

    const postResponse = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!postResponse.ok) {
      throw new Error(`surface_slot_create_failed:${postResponse.status}`);
    }

    this.syncedSurfaceSlotFingerprints.set(record.id, fingerprint);
  }

  /**
   * Build the internal placement record for a surface-slot config.
   *
   * Shared by `registerSurfaceSlot` and the BL-0119 authored-slot resolution
   * path so both produce byte-identical records — a second hand-rolled record
   * shape is how the two would drift into deciding differently.
   *
   * When the caller passes no `surfaceTemplateIds`, the ids the Playbook
   * declares for this slot are adopted (BL-0119). An explicit list from the
   * call site always wins: the mounting code knows what it actually renders.
   *
   * @internal
   */
  private async buildSurfaceSlotRecord(
    config: RevTurbineSurfaceSlotConfig,
  ): Promise<RevTurbinePlacementRecord> {
    const route = normalizedRoute(this.currentPathname());
    const slotId = String(config?.id || '').trim();
    const slotName = String(config?.name || slotId).trim();

    const templateIds = Array.isArray(config.surfaceTemplateIds) && config.surfaceTemplateIds.length > 0
      ? config.surfaceTemplateIds
      : this.authoredSlotTemplateIds(slotId);

    const id = await this.generatePlacementId({
      placementName: slotName || slotId || 'invalid_surface_slot',
      placementScopeKey: slotId || undefined,
      normalizedPageRoute: route,
    });

    return {
      id,
      route,
      name: slotName || 'invalid_surface_slot',
      placementScopeKey: slotId || undefined,
      metadata: {
        ...(isRecord(config.metadata) ? config.metadata : {}),
        surface_slot_id: slotId || null,
        ...(templateIds.length > 0 ? { surface_template_ids: templateIds } : {}),
      },
    };
  }

  /**
   * Store a surface-slot record in the local registry without a remote write.
   *
   * @internal
   */
  private commitSurfaceSlotRecord(record: RevTurbinePlacementRecord): void {
    const existing = this.placements.get(record.id);
    const existingFingerprint = existing ? this.stableStringify(existing) : null;
    if (existingFingerprint === this.stableStringify(record)) return;

    this.placements.set(record.id, record);
    this.persistLocalRuntimeState();
  }

  /**
   * Register a surface slot with the local runtime and return its placement id.
   *
   * **Client-local by default** (BL-0197): this performs no network write. The
   * slot is recorded in the in-process registry, and the pipeline discovers it
   * from the `slot_*` / `placement_*` telemetry the SDK emits through
   * `/api/track`. A write happens only when `custom_endpoints.surfaceSlots`
   * points at a slot-inventory service you run; there is no fallback to
   * `/api/placements`.
   *
   * @public
   */
  async registerSurfaceSlot(config: RevTurbineSurfaceSlotConfig): Promise<string> {
    return this.registerSlot(config);
  }

  private async registerSlot(config: RevTurbineSurfaceSlotConfig, nameOnly = false): Promise<string> {
    const route = normalizedRoute(this.currentPathname());
    const slotId = String(config?.id || '').trim();
    const slotName = String(config?.name || slotId).trim();
    const placementIssues: ValidationIssue[] = [];

    if (!slotId) {
      placementIssues.push({
        code: 'invalid_surface_slot_id',
        reason: 'SurfaceSlot id is required and must be a non-empty string.',
      });
    }

    if (!slotName) {
      placementIssues.push({
        code: 'invalid_placement_name',
        reason: 'SurfaceSlot name is missing or empty.',
      });
    }

    if (config?.metadata !== undefined && !isRecord(config.metadata)) {
      placementIssues.push({
        code: 'invalid_placement_metadata',
        reason: 'Placement metadata must be a plain object when provided.',
      });
    }

    const inventoryRecord = await this.buildSurfaceSlotRecord(config);
    // Keep the existing discovery identity. A synthesized scope is for
    // tracking, and the name-only decision must have its own registration ID.
    const record = nameOnly ? {
      ...inventoryRecord,
      id: await this.generatePlacementId({
        placementName: inventoryRecord.name,
        normalizedPageRoute: inventoryRecord.route,
      }),
      metadata: { ...config.metadata, surface_slot_id: null },
    } : inventoryRecord;
    const id = record.id;

    this.commitSurfaceSlotRecord(record);
    await this.upsertSurfaceSlot(inventoryRecord);

    if (placementIssues.length > 0) {
      await this.sendEvents([
        this.buildValidationWarningEvent('placement_registered', placementIssues, {
          surface_slot_id: slotId || null,
          placement_id: id,
          route,
          placement_name: slotName || null,
        }),
      ]);
    }

    return id;
  }

  /**
   * Persist authored placement types to a configured backend.
   *
   * **Requires an explicit `placementTypes` endpoint override.** RevTurbine
   * hosts no `/api/sdk/placement-types` route — the default path was never
   * built, and there is no table behind it — so without an override this
   * method is a no-op rather than a guaranteed 404. It previously threw
   * `persist_placement_types_failed:404` in every non-`local_only` mode, which
   * made a documented method unusable on the documented default path.
   *
   * Supply `endpointOverrides.placementTypes` (or override the provider hook of
   * the same name) to send these somewhere real.
   */
  async persistPlacementTypes(types: RevTurbinePlacementTypeEntity[]): Promise<void> {
    if (this.isLocalOnlyMode() || this.identifiedUserId === undefined) return;

    // No default route exists for this verb, so an unconfigured call can only
    // 404. Fail silent-but-visible instead of throwing (plan 208, F-88).
    if (!this.hasEndpointOverride('placementTypes')) {
      if (isDevelopmentBuild()) {
        console.warn(
          '[RevTurbine] persistPlacementTypes() was called but no `endpointOverrides.placementTypes` is configured. ' +
            'RevTurbine hosts no default route for this verb, so the call was skipped. ' +
            'Configure an endpoint if you need placement types persisted.',
        );
      }
      return;
    }

    const normalizedTypes = (Array.isArray(types) ? types : [])
      .map((entry) => normalizePlacementTypeEntity(entry))
      .filter((entry): entry is RevTurbinePlacementTypeEntity => entry !== null);

    if (normalizedTypes.length === 0) return;

    const rid = requestId();
    const response = await fetch(this.endpointFor('placementTypes', '/api/sdk/placement-types'), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.publicKey}`,
        ...this.tenantHeader(),
        'x-request-id': rid,
      },
      body: JSON.stringify({
        request_id: rid,
        tenant_id: this.tenantId,
        types: normalizedTypes,
      }),
    });

    if (!response.ok) {
      throw new Error(`persist_placement_types_failed:${response.status}`);
    }
  }

  private stableStringify(value: unknown): string { // sdk-ok: boundary-parse
    return stableStringify(value);
  }

  private decisionCacheKey(
    input: RevTurbinePlacementDecisionInput,
    runtimeContextFingerprint?: string,
  ): string {
    return coreDecisionCacheKey({
      tenantId: this.tenantNamespace,
      placementId: input.placementId,
      userId: input.userId,
      contextMode: input.contextMode ?? 'auto',
      overrides: (input.overrides ?? {}) as Record<string, unknown>, // sdk-ok: boundary-parse
      traits: (input.traits ?? {}) as Record<string, unknown>, // sdk-ok: boundary-parse
      route: this.currentPathname(),
      ...(runtimeContextFingerprint ? { runtimeContextFingerprint } : {}),
    });
  }

  private interactionStateKey(input: { placementId: string; userId: string; treatmentId?: string }): string {
    return coreInteractionStateKey({ tenantId: this.tenantNamespace, ...input });
  }

  private readDecisionCache(key: string): RevTurbinePlacementDecision | null {
    const admission = this.configProvider?.deliveryEnvironment;
    if (admission && (!admission.admitted || admission.failure || this.disposed)) return null;
    if (this.playbookAdmissionRefused || this.configProvider?.hasUnreadablePayload?.()) return null;
    const cached = this.decisionCache.get(key);
    if (!cached) return null;
    if (cached.expiresAt <= Date.now()) {
      this.decisionCache.delete(key);
      this.persistDecisionCache();
      return null;
    }
    return {
      ...cached.value,
      decisionSource: 'cache',
    };
  }

  private writeDecisionCache(key: string, value: RevTurbinePlacementDecision, ttlMs?: number): void {
    const expiresAt = Date.now() + Math.max(5_000, ttlMs ?? this.defaultDecisionTtlMs);
    this.decisionCache.set(key, { expiresAt, value });
    this.indexDecisionOutput(value);
    this.persistDecisionCache();
  }

  private gateDecisionByInteraction(
    decision: RevTurbinePlacementDecision,
    input: RevTurbinePlacementDecisionInput,
  ): RevTurbinePlacementDecision {
    if (!decision.visible) return decision;
    const key = this.interactionStateKey({ placementId: decision.output?.rule_id || input.placementId, userId: input.userId });
    const legacyKey = this.interactionStateKey({ placementId: input.placementId, userId: input.userId });
    const suppression = coreSuppression(this.interactionState.get(key) ?? this.interactionState.get(legacyKey), Date.now(), decision.output?.category);
    if (!suppression.suppressed) return decision;
    return {
      ...decision,
      visible: false,
      reasonCodes: suppression.reason ? [suppression.reason] : [],
      suppressionReason: suppression.reason,
    };
  }

  private placementCapKey(output: PlacementOutput): string {
    return [
      this.tenantNamespace,
      this.identifiedUserId ?? '',
      output.surface.type,
      output.output_id,
    ].join(':');
  }

  private extractPlacementCapPolicies(output: PlacementOutput): PlacementCapPolicy[] {
    return coreExtractPlacementCapPolicies(output);
  }

  /** One payload's stored presentation state for the current user, as core's cap checks read it. */
  private placementCapHistory(output: PlacementOutput) {
    const key = this.placementCapKey(output);
    const existing = this.presentationCapsByKey.get(key);
    const episode = this.qualifierEpisodes.get(output.rule_id);
    const episodeCount = episode?.counts[output.output_id] ?? 0;
    const history: PresentationCapState = { seenAt: [], ...existing, episodeCount };
    return { key, episode, episodeCount, history };
  }

  private applyPlacementCapsIfNeeded(
    output: PlacementOutput,
    options: { tick?: boolean; chained?: boolean } = {},
  ): { allowed: boolean; reason?: string } {
    if (!this.placementBehavior.enableClientCapsEnforcement) {
      return { allowed: true };
    }
    const tick = options.tick ?? true;

    const { key, episode, episodeCount, history } = this.placementCapHistory(output);
    const result = checkPlacementCaps(output, key, history, Date.now(), 'impression', { chained: options.chained });

    if (result.updatedState && tick && result.allowed) {
      this.presentationCapsByKey.set(key, result.updatedState);
      this.persistPresentationCaps();
      if (episode && typeof result.updatedState.episodeCount === 'number' && result.updatedState.episodeCount !== episodeCount) {
        episode.counts[output.output_id] = result.updatedState.episodeCount;
        this.persistQualifierEpisodes();
      }
    }

    return { allowed: result.allowed, reason: result.reason };
  }

  private sameWinner(a: PlacementOutput | undefined, b: PlacementOutput | undefined): boolean {
    return !!a && !!b && a.rule_id === b.rule_id && a.output_id === b.output_id;
  }

  /** Whether the app-drawn slot already holds this winner, counted (DEC-11935). */
  private keepsAppDrawnWinner(placementId: string, output: PlacementOutput): boolean {
    return this.sameWinner(this.appDrawnWinners.get(placementId), output);
  }

  /** The app-drawn slot shows nothing now: the next winner there, even the same one, is a new presentation. */
  private releaseAppDrawnWinner(placementId: string): void {
    this.appDrawnWinners.delete(placementId);
    this.unreportedAppDrawnDecisions.delete(placementId);
  }

  /**
   * Count a decision the app draws itself (DEC-11935, ST-557).
   *
   * A winner the slot already holds passes untouched: it was counted when it
   * arrived, so it is neither charged again nor checked against a limit its
   * own record has reached. A new winner is checked against its per-payload
   * limits, then counted once, here, unless render reporting is on
   * (`placementBehavior.enableRenderReporting`), in which case it waits,
   * uncounted, for {@link reportAppDrawnRender}. A decision that shows nothing
   * releases the slot. A prefetch (`preloadPlacementDecisions`,
   * `bootstrapPlacementDecisions`) only warms the cache: the decision is
   * counted when a later call hands it to the app.
   */
  private settleAppDrawnDecision(
    decision: RevTurbinePlacementDecision,
    placement: RevTurbinePlacementRecord,
    prefetch = false,
  ): RevTurbinePlacementDecision {
    const placementId = decision.placementId;
    const output = decision.visible ? decision.output : undefined;
    // A prefetch shows nothing: it reads the limits, counts nothing and
    // leaves whatever the slot holds as it is.
    if (prefetch) {
      return output && !this.keepsAppDrawnWinner(placementId, output)
        ? this.gateDecisionByCaps(decision, { tick: false }) : decision;
    }
    if (!output) {
      this.releaseAppDrawnWinner(placementId);
      return decision;
    }
    if (this.keepsAppDrawnWinner(placementId, output)) return decision;
    const reported = this.placementBehavior.enableRenderReporting === true;
    const gated = this.gateDecisionByCaps(decision, { tick: !reported });
    // The slot moved on from whatever it held, whether or not this winner is counted yet.
    this.releaseAppDrawnWinner(placementId);
    if (!gated.visible) return gated;
    if (reported) {
      this.unreportedAppDrawnDecisions.set(placementId, gated);
      return gated;
    }
    this.recordPresentationCapRules(output, this.slotIdForRecord(placement));
    this.appDrawnWinners.set(placementId, output);
    return gated;
  }

  /**
   * The app reports that it rendered a decision it drew itself. With render
   * reporting on, this is where that decision is counted: once, for the slot
   * it was decided for. A repeat report for a winner the slot keeps, a report
   * with render reporting off, and a report naming no waiting decision all
   * count nothing.
   *
   * A registered `placementId` limits the report to that slot; without one the
   * first waiting decision for the payload (or, with no payload id, the rule)
   * is taken, so one report is one presentation.
   *
   * @internal
   */
  reportAppDrawnRender(outputId: string | undefined, ruleId?: string, placementId?: string): void {
    if ((!outputId && !ruleId) || this.unreportedAppDrawnDecisions.size === 0) return;
    const matches = (decision: RevTurbinePlacementDecision | undefined): decision is RevTurbinePlacementDecision =>
      !!decision?.output && (!outputId || decision.output.output_id === outputId)
      && (!ruleId || decision.output.rule_id === ruleId);
    // A report that names a registered slot is for that slot alone: an
    // SDK-drawn slot's own impression must not count a decision waiting elsewhere.
    const named = placementId ? this.unreportedAppDrawnDecisions.get(placementId) : undefined;
    const decision = placementId && this.placements.has(placementId)
      ? (matches(named) ? named : undefined)
      : [...this.unreportedAppDrawnDecisions.values()].find(matches);
    const output = decision?.output;
    if (!decision || !output) return;
    this.unreportedAppDrawnDecisions.delete(decision.placementId);
    const placement = this.placements.get(decision.placementId);
    const slotId = placement ? this.slotIdForRecord(placement) : undefined;
    // Another tab may have used the allowance between the decision and the
    // render. The app has drawn it already, so nothing more is counted.
    this.syncPresentationCountsFromStore();
    if (!this.candidateCapGate(output, slotId).allowed) return;
    this.applyPlacementCapsIfNeeded(output);
    this.recordPresentationCapRules(output, slotId);
    this.appDrawnWinners.set(decision.placementId, output);
  }

  /**
   * Plan 43 TASK-14 — gate a getPlacementDecision result on `cap.v1` policies.
   *
   * With `tick: true` (the default) the cap state is ticked when the cap
   * allows firing — so a placement with
   * `max_per_period: { count: 1, period: 'lifetime' }` is consumed once.
   * With `tick: false` the cap state is only read. A capped decision flips to
   * `visible: false` with a `cap_exceeded` reason. When
   * `enableClientCapsEnforcement` is false, this helper is a no-op.
   */
  private gateDecisionByCaps(
    decision: RevTurbinePlacementDecision,
    options: { tick?: boolean } = {},
  ): RevTurbinePlacementDecision {
    if (!this.placementBehavior.enableClientCapsEnforcement) return decision;
    if (!decision.visible) return decision;
    if (!decision.output) return decision;

    const cap = this.applyPlacementCapsIfNeeded(decision.output, { tick: options.tick ?? true });
    if (cap.allowed) return decision;

    const reason = cap.reason ?? 'cap_exceeded';
    return {
      ...decision,
      visible: false,
      reasonCodes: [...(decision.reasonCodes ?? []), reason],
      suppressionReason: reason,
    };
  }

  private normalizeDecisionFromResponse(
    placementId: string,
    rid: string,
    placementName: string,
    payload: unknown, // sdk-ok: boundary-parse
  ): RevTurbinePlacementDecision {
    return coreNormalizeDecisionFromResponse(placementId, rid, placementName, payload);
  }

  /**
   * Run the config-driven resolver and apply the standard post-passes —
   * price tokens, interaction suppression, presentation caps, cache write.
   *
   * Extracted so the first-pass resolve and the post-config-wait resolve
   * (BL-0177) cannot drift apart: a second copy of this sequence is how a
   * retry ends up skipping a cap tick or a cache write.
   */
  private async resolveDecisionLocally(
    resolver: NonNullable<RevTurbineLocalRuntimeResolvers['getPlacementDecision']>,
    input: RevTurbinePlacementDecisionInput,
    placement: RevTurbinePlacementRecord,
    cacheKey: string,
    legacyCtx: JsonObject | undefined,
    providerCtx: ResolvedProviderContext | undefined,
    inspect = false,
    prefetch = false,
  ): Promise<RevTurbinePlacementDecision> {
    const ctx = {
      ...legacyCtx,
      ...(providerCtx ? { __providers: providerCtx } : {}),
    } as JsonObject;
    const resolved = this.applyPriceTokens(await resolver(input, placement, ctx), providerCtx);
    const interacting = this.gateDecisionByInteraction(resolved, input);
    if (inspect) {
      // Impression history may have removed a dismissed winner before ranking.
      // Keep the dismissal reason when no replacement is eligible, so the
      // rendered slot doesn't fall back to content the user already closed.
      if (!interacting.visible && interacting.reasonCodes[0] === 'no_eligible_candidate') {
        const last = this.localDecisionsByPlacementId.get(input.placementId);
        if (last?.visible) {
          const previous = this.gateDecisionByInteraction(last, input);
          if (!previous.visible) {
            return { ...interacting, reasonCodes: previous.reasonCodes, suppressionReason: previous.suppressionReason };
          }
        }
      }
      return interacting;
    }
    // Interaction suppression is temporary; do not cache it as a resolver
    // result or consume presentation budget for a hidden decision.
    if (resolved.visible && !interacting.visible) {
      if (!prefetch) this.releaseAppDrawnWinner(input.placementId);
      return interacting;
    }
    const decision = this.settleAppDrawnDecision(interacting, placement, prefetch);
    if (input.moment) {
      this.indexDecisionOutput(decision);
      return decision;
    }
    this.localDecisionsByPlacementId.set(input.placementId, decision);
    this.writeDecisionCache(cacheKey, decision, input.ttlMs);
    this.persistLocalRuntimeState();
    return decision;
  }

  /**
   * Resolve the placement decision for a registered surface slot — the
   * evaluated payload (or lack of one), its reason, and the metadata needed
   * to report the interaction lifecycle ({@link trackTreatmentInteraction},
   * {@link dismiss}, {@link snooze}, {@link convert}).
   *
   * @public
   */
  async getPlacementDecision(input: RevTurbinePlacementDecisionInput, inspection?: {
    current?: PlacementOutput; retainedOnly?: boolean; excludedFollowOn?: string; allowHydratedDecision?: boolean;
  }): Promise<RevTurbinePlacementDecision> {
    return this.resolvePlacementDecision(input, inspection);
  }

  /** Inspect a legacy slot without charging a presentation. @internal */
  inspectLegacySlot(
    input: RevTurbinePlacementDecisionInput,
    current?: PlacementOutput,
    safeMoment = false,
  ): Promise<RevTurbinePlacementDecision> {
    return this.resolvePlacementDecision(input, {
      current,
      excludeNewOverlays: !safeMoment,
      allowHydratedDecision: safeMoment,
    });
  }

  private scheduledEmailSlotDecision(
    placement: RevTurbinePlacementRecord,
    requestId: string,
  ): RevTurbinePlacementDecision | undefined {
    if (this.localRuntime?.resolvers?.getPlacementDecision) return undefined;
    const slotId = this.slotIdForRecord(placement);
    if (!slotId || this.authoredSurfaceSlotFor({ slotId })?.channel?.kind !== 'email') return undefined;

    // Scheduled Email belongs to the channel runner. Suppress the browser
    // decision before evaluating it, charging a cap, or reading a cached winner.
    return {
      placementId: placement.id,
      requestId,
      visible: false,
      decisionSource: 'fallback',
      reasonCodes: ['scheduled_email_slot'],
      suppressionReason: 'scheduled_email_slot',
      content: decisionContent('', '', ''),
    };
  }

  private async resolvePlacementDecision(
    input: RevTurbinePlacementDecisionInput,
    inspection?: { current?: PlacementOutput; retainedOnly?: boolean; excludeNewOverlays?: boolean;
      placement?: RevTurbinePlacementRecord; chainedModal?: boolean; excludedFollowOn?: string; allowHydratedDecision?: boolean },
    prefetch = false,
  ): Promise<RevTurbinePlacementDecision> {
    const placement = inspection?.placement ?? this.placements.get(input.placementId);
    const rid = requestId();

    if (this.isSdkDisabled()) {
      return this.disabledDecisionForPlacement(input.placementId, placement?.name);
    }

    if (!placement) {
      // The motivating plan-124 case: a payload authored against a placement
      // the app never registered resolves to nothing, silently. Make it heard.
      this.emitResolutionFailure({
        reason: 'placement_not_registered',
        placement_handle: input.placementId,
      });
      return {
        placementId: input.placementId,
        requestId: rid,
        visible: false,
        decisionSource: 'fallback',
        reasonCodes: ['placement_not_registered'],
        suppressionReason: 'placement_not_registered',
        content: decisionContent(
          'Placement not found',
          'Register the placement before requesting a decision.',
          'Register placement',
        ),
      };
    }

    let runtimeContextFingerprint: string | undefined;

    // Context synthesis runs in EVERY mode now (plan 159 TASK-4): the static
    // resolver needs plan/usage provider context whether the config came from
    // localRuntime or the Server-mode fetch. `getContext` stays localRuntime-
    // specific.
    const legacyCtx = await this.localRuntime?.getContext?.();
    const { providers: resolvedProviderCtx } = await this.resolveEffectiveProviderContext();
    // D-60: a gate slot's entitlement status decides whether its gate fires,
    // so it is part of the resolver input and of the decision-cache key.
    const providerCtx = this.withSlotEntitlementStatus(resolvedProviderCtx, placement);
    const slotEntitlementStatus = isRecord(placement.metadata) ? placement.metadata.entitlement_status : undefined;
    if (legacyCtx || providerCtx || slotEntitlementStatus !== undefined) {
      runtimeContextFingerprint = this.stableStringify({
        legacyCtx: legacyCtx ?? {},
        providerCtx: providerCtx ?? {},
        ...(slotEntitlementStatus !== undefined ? { slotEntitlementStatus } : {}),
      });
    }

    // A hydrated answer cannot race ahead of compatibility admission.
    if (this.getPlaybookLoadState() === 'loading') await this.whenPlaybookSettled();
    const emailSlotDecision = this.scheduledEmailSlotDecision(placement, rid);
    if (emailSlotDecision) return emailSlotDecision;
    const key = this.decisionCacheKey(input, runtimeContextFingerprint);
    const cached = inspection || input.moment ? undefined : this.readDecisionCache(key);
    if (cached && !cached.reasonCodes.includes('placement_retired')
      && !cached.reasonCodes.includes('retired_by_conversion')) {
      // Plan 43 TASK-14: re-evaluate caps on cache hits with `tick: false`
      // (the resolver pass already ticked). Without this, a placement with
      // `max_per_period: 1 lifetime` would stay visible on every subsequent
      // call because the cache short-circuits the resolver path.
      const interacted = this.gateDecisionByInteraction(cached, input);
      if (prefetch) return interacted;
      if (!interacted.visible || !interacted.output) {
        this.releaseAppDrawnWinner(input.placementId);
        return interacted;
      }
      const slotId = this.slotIdForRecord(placement);
      if (this.keepsAppDrawnWinner(input.placementId, interacted.output)) {
        // DEC-11935: the winner this slot already holds was counted when it
        // arrived. A repeat call returns it as it is: no charge, and no limit
        // its own record could fail. A dismissal still takes it away.
        if (this.candidateCapGate(interacted.output, slotId, false, true).allowed) return interacted;
      } else {
        // D-59: a cached winner the slot does not hold yet is a new
        // presentation, so it passes the same pre-pick gate the resolver uses
        // (per-payload caps + overall presentation cap rules) and is counted.
        this.syncPresentationCountsFromStore();
        if (this.candidateCapGate(interacted.output, slotId).allowed) {
          const settled = this.settleAppDrawnDecision(interacted, placement);
          if (settled.visible) return settled;
        }
      }
      // A winner that is capped or dismissed must not blank the slot — fall
      // through and re-resolve, so the next-ranked candidate is considered.
    }

    // A caller that draws its own UI passes no inspection: the winner its slot
    // holds stands in for the mounted slot's on-screen payload, so its own
    // record cannot push it out on a later pass (ST-557).
    const direct = !inspection;
    const held = direct ? this.appDrawnWinners.get(input.placementId) : undefined;
    if (direct) this.syncPresentationCountsFromStore();

    {
      const resolver = this.getOrBuildPlacementResolver(inspection?.current, inspection?.retainedOnly, inspection?.excludeNewOverlays, inspection?.chainedModal, inspection?.excludedFollowOn, held);
      if (resolver) {
        return this.resolveDecisionLocally(resolver, input, placement, key, legacyCtx, providerCtx, !!inspection, prefetch);
      }

      const localDecision = (!inspection || inspection.allowHydratedDecision) && !input.moment
        ? this.localDecisionsByPlacementId.get(input.placementId) : undefined;
      if (localDecision && !this.configProvider?.deliveryEnvironment
        && !this.playbookAdmissionRefused && !this.configProvider?.hasUnreadablePayload?.()) {
        const resolved = { ...localDecision, decisionSource: 'fallback' as const };
        const interacting = this.gateDecisionByInteraction(resolved, input);
        if (inspection) return interacting;
        if (resolved.visible && !interacting.visible) {
          if (!prefetch) this.releaseAppDrawnWinner(input.placementId);
          return interacting;
        }
        const decision = this.settleAppDrawnDecision(interacting, placement, prefetch);
        this.writeDecisionCache(key, decision, input.ttlMs);
        this.persistLocalRuntimeState();
        return decision;
      }
    }

    // No config YET. Before failing closed, wait out an in-flight load
    // (BL-0177): on a cold Server-mode start the first decision routinely beats
    // the two-hop bootstrap → /api/sdk/config chain by milliseconds, and
    // returning `config_unavailable` there made every consumer hand-roll a
    // retry — or, far more often, render its fallback permanently. `loading`
    // means a later decision can succeed, so wait for it here, once, and
    // re-resolve. `unavailable` (no provider, or the load already settled
    // empty) skips the wait and fails closed immediately, as before.
    if (this.getPlaybookLoadState() === 'loading') {
      await this.whenPlaybookSettled();
      const emailSlotDecision = this.scheduledEmailSlotDecision(placement, rid);
      if (emailSlotDecision) return emailSlotDecision;
      const settledResolver = this.getOrBuildPlacementResolver(inspection?.current, inspection?.retainedOnly, inspection?.excludeNewOverlays, inspection?.chainedModal, inspection?.excludedFollowOn, held);
      if (settledResolver) {
        return this.resolveDecisionLocally(settledResolver, input, placement, key, legacyCtx, providerCtx, !!inspection, prefetch);
      }
    }

    // Still no config (Server mode whose fetch failed or outran the bound, or a
    // configless init): FAIL CLOSED with a distinct reason — the remote
    // per-decision path (/api/sdk/decide-context) is retired per Q-2/Q-4,
    // exactly as TASK-3 retired check-entitlement. The next call after the
    // config arrives resolves locally via getOrBuildPlacementResolver().
    this.emitResolutionFailure({
      reason: 'config_unavailable',
      placement_handle: input.placementId,
    });
    const configUnavailable: RevTurbinePlacementDecision = {
      placementId: input.placementId,
      requestId: rid,
      visible: false,
      decisionSource: 'fallback',
      reasonCodes: ['config_unavailable'],
      suppressionReason: 'config_unavailable',
      content: decisionContent(
        `${placement.name} unavailable`,
        'Playbook config not yet available; placement decisions resolve locally once it loads.',
        'Continue',
      ),
    };
    // Kick the plan-159 config fetch so the NEXT call resolves locally
    // (fire-and-forget — this call still fails closed deterministically).
    void this.refreshPlaybookSnapshot();
    // Deliberately NOT cached: the config may arrive milliseconds later and
    // a cached fail-closed decision would mask it for the TTL window.
    return configUnavailable;
  }

  /**
   * Warm the decision cache for placements the app is about to ask for. A
   * preloaded decision is not a presentation: it counts toward no frequency
   * limit until `getPlacementDecision()` hands it to the app (or, with
   * `placementBehavior.enableRenderReporting`, until the app reports the render).
   */
  async preloadPlacementDecisions(inputs: RevTurbinePlacementDecisionInput[]): Promise<void> {
    const uniqueByKey = new Map<string, RevTurbinePlacementDecisionInput>();
    for (const input of inputs) {
      uniqueByKey.set(this.decisionCacheKey(input), input);
    }
    await Promise.allSettled(Array.from(uniqueByKey.values()).map((input) => this.resolvePlacementDecision(input, undefined, true)));
  }

  async bootstrapPlacementDecisions(inputs: RevTurbinePlacementDecisionInput[]): Promise<void> {
    if (this.isSdkDisabled()) {
      await Promise.all(inputs.map(async (input) => {
        const decision = await this.getPlacementDecision(input);
        const cacheKey = this.decisionCacheKey(input);
        this.writeDecisionCache(cacheKey, decision, input.ttlMs);
      }));
      return;
    }

    const grouped = new Map<string, RevTurbineBootstrapDecisionInput>();
    for (const input of inputs) {
      const placement = this.placements.get(input.placementId);
      if (!placement || !input.userId) continue;
      const key = this.stableStringify({
        userId: input.userId,
        contextMode: input.contextMode ?? 'auto',
        overrides: input.overrides ?? {},
        traits: input.traits ?? {},
        ttlMs: input.ttlMs ?? null,
      });
      const existing = grouped.get(key);
      if (existing) {
        existing.placementIds.push(input.placementId);
        continue;
      }
      grouped.set(key, {
        userId: input.userId,
        contextMode: input.contextMode,
        overrides: input.overrides,
        traits: input.traits,
        ttlMs: input.ttlMs,
        placementIds: [input.placementId],
      });
    }

    // Plan 159 TASK-4: the batch bootstrap-context POST is retired with the
    // rest of the remote decision path. Every grouped input routes through
    // getPlacementDecision, which resolves locally against the config (or
    // fails closed with `config_unavailable` until the fetch lands) — the
    // grouping still deduplicates identical (user, context) requests.
    for (const group of grouped.values()) {
      const groupInputs = inputs.filter(
        (item) => group.placementIds.includes(item.placementId) && item.userId === group.userId,
      );
      await Promise.allSettled(groupInputs.map((item) => this.resolvePlacementDecision(item, undefined, true)));
    }
  }

  /**
   * The authored suppression windows for a payload, in milliseconds.
   *
   * Plan 233 TASK-8b/8c. `caps.cooldown_days` and `remind_later_minutes` are
   * authored per payload and round-trip through export/import (plan 167 AC-8,
   * AC-11), but nothing ever read them back: the only consumer was the
   * `hasAuthoredCaps` feature-flag derivation, which uses their PRESENCE to
   * switch caps enforcement on and discards their values. So a Playbook saying
   * `cooldown_days: 7` flipped a boolean and otherwise did nothing.
   *
   * The decision's `output_id` is the payload id (the resolver sets
   * `output_id: payload.id`), so the authored values are recoverable from the
   * loaded config at interaction time.
   */
  private authoredSuppressionWindows(
    payloadId?: string,
    ruleHandle?: string,
  ): { cooldownMs?: number; remindMs?: number } {
    if (!payloadId && !ruleHandle) return {};
    const config = this.getConfiguredPlaybook();
    if (!config) return {};

    // The two payload lanes key their id differently — `placements[].payloads[]`
    // uses `id`, the top-level `placement_payloads[]` uses `payload_id` — while
    // both carry `caps` and `remind_later_minutes`. Matching only `id` would
    // silently skip every payload authored in the second lane.
    const parent = (config.placements ?? []).find(placement => placement.id === ruleHandle
      || placement.payloads?.some(payload => payload.id === payloadId));
    const defaultWindow = parent?.moment?.type === 'named' ? { cooldownMs: 0 } : {};
    const payload = parent?.payloads?.find(item => item.id === payloadId)
      ?? (config.placement_payloads ?? []).find(item => item.payload_id === payloadId);
    if (!payload) return defaultWindow;

    const cooldownDays = Number(payload.caps?.cooldown_days);
    const remindMinutes = Number(payload.remind_later_minutes);

    return {
      ...(payload.caps?.cooldown_days !== undefined && payload.caps?.cooldown_days !== null
        && Number.isFinite(cooldownDays) && cooldownDays >= 0
        ? { cooldownMs: cooldownDays * 24 * 60 * 60 * 1000 }
        : defaultWindow),
      ...(Number.isFinite(remindMinutes) && remindMinutes > 0
        ? { remindMs: remindMinutes * 60 * 1000 }
        : {}),
    };
  }

  private updateInteractionState(input: RevTurbineTreatmentInteractionInput): void {
    // Plan 233 TASK-8a: NO `treatmentId`. The read side at decision time cannot
    // know which treatment will be selected — it is deciding whether to show
    // anything at all — so including it here wrote to a key the reader never
    // looked at, and dismissal suppression was a no-op for every React
    // integration (the controllers always populate `treatmentId`).
    //
    // Omitting it is also the right semantics: dismissing a placement suppresses
    // THE PLACEMENT for that user. Keyed per treatment, "No thanks" would just
    // show a different payload variant, which is the opposite of what the user
    // asked for. The interaction QUEUE still carries `treatmentId` for
    // attribution — this is only the local suppression key.
    const key = this.interactionStateKey({
      placementId: input.ruleHandle || input.placementId,
      userId: input.userId,
    });
    const now = Date.now();
    const metadata = input.metadata ?? {};
    const existing = { ...(this.interactionState.get(key) ?? { updatedAt: new Date(now).toISOString() }) };
    if (existing.lastInteractionType === 'cta_completed') delete existing.suppressedUntil;
    if (existing.lastInteractionType === 'suppress') {
      existing.explicitSuppressedUntil ??= existing.suppressedUntil;
    }
    const next: InteractionState = {
      ...existing,
      lastInteractionType: input.interactionType === 'cta_completed' && existing.suppressedUntil
        ? existing.lastInteractionType : input.interactionType,
      updatedAt: input.interactionAt ?? new Date(now).toISOString(),
    };

    // Resolution order for every window (plan 233 REQ-9b): an explicit
    // caller-supplied value, then the AUTHORED config, then the SDK default.
    // The authored rung is new — it was written, exported and imported, and
    // never read (plan 167 follow-up #1).
    const authored = this.authoredSuppressionWindows(input.payloadId, input.ruleHandle);

    if (input.interactionType === 'dismiss') {
      // An authored or explicit `0` means NO cooldown (ST-1696 C3a): it is a
      // value, not "unset", so it must not fall through to the 7-day default.
      const explicitMs = typeof metadata.cooldown_ms === 'number' && Number.isFinite(metadata.cooldown_ms) && metadata.cooldown_ms >= 0
        ? metadata.cooldown_ms
        : undefined;
      const cooldownMs = explicitMs ?? authored.cooldownMs ?? this.dismissCooldownDefaultMs;
      if (cooldownMs > 0) next.suppressedUntil = now + cooldownMs;
      else delete next.suppressedUntil;
    }

    if (input.interactionType === 'remind_me_later') {
      // Plan 233 TASK-8c: remind-me-later is its own window, resolved from its
      // own authored field. Falling back to the dismiss window would make
      // "remind me" mean "hide for a week".
      const explicitSeconds = Number(metadata.remind_after_seconds);
      next.suppressedUntil = now + (Number.isFinite(explicitSeconds) && explicitSeconds > 0
        ? explicitSeconds * 1000
        : authored.remindMs ?? this.defaultRemindLaterMs);
    }

    // A bare `cta_clicked` starts NO cooldown (ST-1696 C3b;
    // placement-decision-rules.md §5 "Dismissal": "Bare CTA clicks create no
    // cooldown"). Only a dismiss, a remind-me-later or a suppress does.

    if (input.interactionType === 'suppress') {
      // Time-based suppression — honour metadata.suppress_duration_ms or default to dismiss cooldown.
      const suppressMs = Number(metadata.suppress_duration_ms);
      next.explicitSuppressedUntil = now + (Number.isFinite(suppressMs) && suppressMs > 0
        ? suppressMs
        : this.defaultDismissCooldownMs);
      next.lastInteractionType = existing.lastInteractionType;
      if (existing.lastInteractionType === 'suppress') delete next.suppressedUntil;
    }

    const category = input.payloadId ? this.outputPlacementIndex.get(input.payloadId)?.category : undefined;
    if (categoryBucket(category ?? '') === 0 && input.interactionType !== 'suppress') {
      delete next.suppressedUntil;
    }
    this.interactionState.set(key, next);
    this.persistInteractionState();
  }

  /**
   * The exposure stamp for one interaction row (ST-912 TASK-1), read from the
   * slot record the interaction's placement was registered under.
   *
   * `trigger_source: 'gate'` + `entitlement_handle` when the slot was requested
   * through a gate (`entitlement_handle` metadata, or `surface_slot_category:
   * 'gated'`); `playbook_version` is the configured release id. Each key is
   * omitted when unknown. `threshold` / `trial` sources are not stamped: the
   * SDK has no such request concept.
   */
  private exposureStampFor(placementId: string): {
    trigger_source?: 'gate';
    entitlement_handle?: string;
    playbook_version?: string;
  } {
    const metadata = this.placements.get(placementId)?.metadata;
    const handle = metadata?.entitlement_handle;
    const entitlementHandle = typeof handle === 'string' && handle.length > 0 ? handle : undefined;
    const gated = entitlementHandle !== undefined || metadata?.surface_slot_category === 'gated';
    const playbookVersion = this.getPlaybookDeliveryInfo()?.source.kind === 'draft' ? undefined : this.getConfiguredPlaybook()?.playbook_version_id;
    return {
      ...(gated ? { trigger_source: 'gate' as const } : {}),
      ...(entitlementHandle ? { entitlement_handle: entitlementHandle } : {}),
      ...(playbookVersion ? { playbook_version: playbookVersion } : {}),
    };
  }

  /**
   * The account identity to stamp on a treatment interaction — the identified
   * account, or the prefixed user-derived fallback when none was identified.
   *
   * Two rules make this a usable join key rather than a label:
   *
   * 1. **Redacted identically to every other wire payload.** The account id
   *    runs through {@link redactIdentityField}, so an email-shaped account id
   *    becomes the SAME hash on the `placement_interaction` event and on every
   *    other clickstream row. Hashing on one only would produce a hash on one
   *    side and a raw email on the other, and `monetization_funnel` would join
   *    nothing (identity keys are hashed, not sentinelled — the contract is
   *    byte-identical across repos).
   * 2. **A user-derived key is labelled as one.** A bare user id in an account
   *    column is indistinguishable from a real account. The fallback is
   *    `user-fallback:<user_id>` instead, so the warehouse can exclude it from
   *    account denominators (Kent's D-13, BL-0117).
   */
  private interactionAccountId(): string {
    return this.resolveAccountIdentity().value;
  }

  /**
   * The account identity to stamp on any wire payload — the clickstream lane
   * (`/api/track` → `events_clickstream.account_id`) and the interaction lane
   * (`placement_presentations.account_id`).
   *
   * Both lanes resolve it HERE so they are byte-identical: `monetization_funnel`
   * joins one against the other, and a divergence in trimming, hashing or
   * fallback derivation joins nothing. The rules:
   *
   * 1. **An identified account is sent verbatim**, PII-redacted through
   *    {@link redactIdentityField} — the same hash on both lanes and in every
   *    repo that writes an identity key. A blank/whitespace `account_id` is
   *    not an account; it falls through to rule 2.
   * 2. **No identified account yields a labelled fallback**, never a bare user
   *    id and never a sentinel: {@link fallbackAccountId} prefixes the acting
   *    user's (already-redacted) id with
   *    `FALLBACK_ACCOUNT_ID_PREFIX`. The row stays countable and joinable while
   *    being unmistakably fabricated, which is precisely what BL-0117's
   *    poisoned account map lacked — `monetization_funnel` and `cohort_rollup`
   *    filter these out of account denominators at read time.
   *
   *    Absence stays valid **on the wire** (`TrackEvent.account_id` is optional
   *    as of `@revt-eng/schema` 0.1.325 / scaffold #375) for producers that
   *    have no user identity to derive from; the browser SDK always has one,
   *    so it always sends the fallback rather than a hole.
   *
   * The fallback is derived from the identified `userContext.id` — the SAME
   * source both lanes' `user_id` resolves from — and redacted the same way, so
   * `user-fallback:<x>` on one lane matches `user-fallback:<x>` on the other.
   *
   * @returns The account id to send, whether a hash was applied, and whether
   *   the value is the fabricated fallback rather than an identified account.
   */
  private resolveAccountIdentity(): { value: string; redacted: boolean; fallback: boolean } {
    const raw = this.userContext.account_id;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed.length > 0) {
        return { ...redactIdentityField(trimmed), fallback: false };
      }
    }
    const identity = redactIdentityField(this.identifiedUserId ?? '');
    return { value: fallbackAccountId(identity.value), redacted: identity.redacted, fallback: true };
  }

  // @revturbine-graph source:revturbine-sdk-internal:web-sdk/customer-side.ts#trackTreatmentInteraction
  /**
   * Report a treatment interaction directly by placement/treatment id — the
   * lower-level counterpart to {@link dismiss}/{@link snooze}/{@link convert},
   * which key off a decision's `output_id` instead.
   *
   * The interaction is reported exactly once, as a `placement_interaction`
   * clickstream event carrying the full record (user, account, placement,
   * treatment, interaction type and time, surface slot and template, payload,
   * message block, experiment, variant, rule, exposure stamp, decision,
   * segments, metadata). There is no second lane: it inherits the clickstream
   * gates, so with `telemetry.consent` other than `granted` or with
   * `analytics: false` nothing is sent. Suppression state, local runtime
   * persistence and the impression history (cooldowns, caps) are updated
   * first and unconditionally, so behaviour never depends on reporting.
   *
   * `decisionId`, `segmentHandles` and `segmentIds` (plan 282 TASK-9) ride
   * the interaction onto the event as `decision_id` / `segment_handles` /
   * `segment_ids`. All optional: given, they win; otherwise the SDK fills
   * them from the output it indexed for `payloadId` (`segment_ids` only when
   * a hosted context supplied minted ids — never in local mode); a caller
   * that supplies none and names no indexed output sends exactly what it
   * sent before.
   *
   * A `cta_clicked` on an indexed output whose CTA opens a plan picker or
   * pricing page ({@link CHECKOUT_STARTED_CTA_ACTION_TYPES}) also emits
   * `checkout_started` — never for a CTA that opens checkout directly.
   *
   * @public
   */
  async trackTreatmentInteraction(input: RevTurbineTreatmentInteractionRequest): Promise<void> {
    // ST-1416: an interaction belongs to an identified user. Without one it
    // writes no state, no history and no request.
    if (this.identifiedUserId === undefined) return;
    // Plan 282 TASK-9: the decision context the presentation row joins on.
    // Explicit input wins, then the plan-144 `metadata.decision_id`
    // convention, then what this SDK indexed for the output — `payloadId` is
    // the output id on every SDK-originated interaction. Left absent, never
    // nulled, when none of those holds a value: absence means no decision was
    // in scope, and the wire reads `[]` as "segments resolved, none matched",
    // a claim only a decision this SDK made can back.
    const indexed = typeof input.payloadId === 'string'
      ? this.outputPlacementIndex.get(input.payloadId)
      : undefined;
    const metadataDecisionId = input.metadata?.decision_id;
    const decisionId = input.decisionId
      ?? (typeof metadataDecisionId === 'string' && metadataDecisionId.length > 0 ? metadataDecisionId : undefined)
      ?? indexed?.decisionId;
    const segmentHandles = input.segmentHandles ?? indexed?.segmentHandles;
    const segmentIds = input.segmentIds ?? indexed?.segmentIds;

    // Resolved HERE, not at flush: a queued batch can outlive an `identify()`
    // that switched the acting account. Always defined — the prefixed
    // user-derived fallback when the integration identified no account.
    const normalized: QueuedTreatmentInteraction = {
      ...input,
      ...(indexed?.chain ? { metadata: { ...input.metadata, ...indexed.chain } } : {}),
      ...(decisionId ? { decisionId } : {}),
      ...(segmentHandles ? { segmentHandles: [...segmentHandles] } : {}),
      ...(segmentIds ? { segmentIds: [...segmentIds] } : {}),
      interactionAt: input.interactionAt ?? new Date().toISOString(),
      accountId: this.interactionAccountId(),
    };

    // Behaviour first, unconditionally: suppression state, local runtime
    // persistence and impression history never depend on consent, `analytics`
    // or any network send. Only the `placement_interaction` event below is
    // reporting, and it inherits the clickstream gates.
    this.updateInteractionState(normalized);
    if (this.isLocalOnlyMode()) this.persistLocalRuntimeState();
    // An impression is the app's render report for a decision it drew itself
    // (DEC-11935). A controller's resolution-time impression is not a render:
    // its `markRendered()` reports that.
    if (normalized.interactionType === 'impression' && normalized.metadata?.exposure_basis !== 'legacy_resolution') {
      this.reportAppDrawnRender(normalized.payloadId, normalized.ruleHandle, normalized.placementId);
    }

    // Record interactions into the impression history (plan 167 Q-1):
    // - dismiss → time-boxed cooldown (re-shows after it); an explicit or
    //   authored `0` means none.
    // - cta_clicked (bare click) → no cooldown (ST-1696 C3b).
    // - cta_completed (confirmed conversion) → analytics only.
    // - suppress → hidden for a configurable duration.
    const placementId = normalized.ruleHandle || normalized.placementId;
    const treatmentId = normalized.treatmentId;
    const meta = normalized.metadata ?? {};
    const explicitCooldownMs = typeof meta.cooldown_ms === 'number' && Number.isFinite(meta.cooldown_ms) && meta.cooldown_ms >= 0
      ? meta.cooldown_ms
      : undefined;
    const resolvedCooldownMs = explicitCooldownMs ?? this.authoredSuppressionWindows(normalized.payloadId, normalized.ruleHandle).cooldownMs;

    // @revturbine-graph derived_item:revturbine-sdk-internal:impression_history
    if (normalized.interactionType === 'dismiss') {
      void this.impressionHistory.recordDismissal(placementId, treatmentId, undefined, undefined, resolvedCooldownMs);
    } else if (normalized.interactionType === 'cta_completed') {
      // Conversion analytics do not change future eligibility.
      void this.impressionHistory.recordConversion(placementId, treatmentId);
    } else if (normalized.interactionType === 'suppress') {
      const durationMs = Number(meta.suppress_duration_ms);
      void this.impressionHistory.recordSuppression(
        placementId,
        treatmentId,
        undefined,
        meta,
        Number.isFinite(durationMs) && durationMs > 0 ? durationMs : undefined,
      );
    }

    const rule = normalized.ruleHandle ?? indexed?.ruleHandle;
    if (rule && (normalized.interactionType === 'cta_clicked' || normalized.interactionType === 'dismiss')) {
      const suffix = normalized.interactionType === 'dismiss' ? 'dismissed' : 'cta_clicked';
      this.emitMoment(`${rule}_${suffix}`, undefined, 'revturbine',
        normalized.interactionType === 'cta_clicked' && typeof normalized.metadata?.cta_follow_on === 'string'
          ? normalized.metadata.cta_follow_on : undefined);
    }

    // The ONE report of this interaction: the full record rides the clickstream
    // lane (`/api/track`), so it inherits the consent and `analytics` gates and
    // the pipeline derives the presentation row from it.
    // @revturbine-graph event:sdk:treatment_interaction
    await this.emitPlatformEvent('placement_interaction', this.placementInteractionPayload(normalized), { immediate: false });

    // Plan 282 TASK-8/9: the step between a CTA click and checkout. Only for
    // an output this SDK decided, and only when its CTA opens a plan picker
    // or pricing page — a CTA that opens checkout directly ("on click") has
    // no separate step, so it emits nothing here and its started count is its
    // clicked count. `placement_id` is the one required key; the rest are
    // `null` when the decision held no value, per the contract.
    // @revturbine-graph event:platform:checkout_started
    const clickedAction = typeof normalized.metadata?.cta_target === 'string'
      ? normalized.metadata.cta_target : indexed?.ctaActionType;
    if (normalized.interactionType === 'cta_clicked' && indexed && isCheckoutStartedCtaAction(clickedAction)) {
      await this.emitPlatformEvent('checkout_started', {
        placement_id: normalized.placementId,
        payload_id: input.payloadId ?? null,
        decision_id: indexed.decisionId ?? null,
        plan_handle: indexed.targetPlanHandle ?? null,
        rule_handle: indexed.ruleHandle ?? null,
      }, { immediate: false });
    }
  }

  /**
   * Report a server-action CTA click. A registered resolver fully handles the
   * click (`dispatchCtaClick` does not also call the `onCtaClick` fallback that
   * leads to `trackTreatmentInteraction`), so this is the ONE
   * `placement_interaction` for that click and carries the full record, built
   * by the same builder as every other interaction, plus the action facts
   * (`action_type`, `action_success`, `action_outcome`). Suppression state and
   * cooldowns are untouched, as before. An output this SDK never decided has no
   * indexed placement, so it keeps the slot id as before.
   */
  private async trackServerActionClick(
    context: ServerActionContext,
    success: boolean,
    error?: Error,
  ): Promise<void> {
    const output = context.placement;
    const action = {
      action_type: context.actionType,
      action_success: success,
      action_outcome: error ? 'rejected' : success ? 'success' : 'failure',
    };
    if (context.cta?.recordInteraction) {
      context.cta.recordInteraction(action);
      return;
    }
    const ref = this.outputPlacementIndex.get(output.output_id);
    if (ref && this.identifiedUserId !== undefined) {
      const normalized: QueuedTreatmentInteraction = {
        userId: this.identifiedUserId,
        placementId: ref.placementId,
        treatmentId: ref.treatmentId,
        interactionType: 'cta_clicked',
        surfaceSlotId: ref.surfaceSlotId,
        surfaceTemplateId: ref.surfaceTemplateId,
        payloadId: output.output_id,
        experimentId: ref.experimentId,
        variantKey: ref.variantKey,
        ruleHandle: ref.ruleHandle,
        decisionId: ref.decisionId,
        segmentHandles: ref.segmentHandles,
        segmentIds: ref.segmentIds,
        interactionAt: new Date().toISOString(),
        accountId: this.interactionAccountId(),
      };
      await this.emitPlatformEvent(
        'placement_interaction',
        { ...this.placementInteractionPayload(normalized), ...action },
        { immediate: false },
      );
      return;
    }
    await this.emitPlatformEvent('placement_interaction', {
      interaction_type: 'cta_clicked',
      ...action,
      payload_id: output.output_id,
      placement_id: output.surface?.slot_id ?? null,
      decision_id: output.decision_id ?? null,
      user_id: this.userContext.id ?? null,
      interaction_at: new Date().toISOString(),
      rule_handle: output.rule_id ?? null,
    }, { immediate: false });
  }

  /**
   * The full `placement_interaction` record for one interaction — the single
   * builder both `trackTreatmentInteraction` and the server-action CTA result
   * use, so the field list exists once.
   */
  private placementInteractionPayload(normalized: QueuedTreatmentInteraction): EventPayloadInput<'placement_interaction'> {
    const interactionMeta = (normalized.metadata ?? {}) as Record<string, JsonValue>;
    return {
      user_id: normalized.userId,
      // The account the user acted on behalf of, resolved at call time (a
      // queued event can outlive an `identify()` that swapped the account):
      // the identified account, or the prefixed `user-fallback:<user_id>`.
      account_id: normalized.accountId,
      placement_id: normalized.placementId,
      treatment_id: normalized.treatmentId ?? null,
      interaction_type: normalized.interactionType,
      interaction_at: normalized.interactionAt ?? null,
      // Presentation context → `placement_presentations`. Absent, never
      // null/empty, when the caller supplied none.
      ...(normalized.surfaceSlotId ? { surface_slot_id: normalized.surfaceSlotId } : {}),
      ...(normalized.surfaceTemplateId ? { surface_template_id: normalized.surfaceTemplateId } : {}),
      ...(normalized.payloadId ? { payload_id: normalized.payloadId } : {}),
      ...(normalized.messageBlockHandle ? { message_block_handle: normalized.messageBlockHandle } : {}),
      // The exposure stamp (ST-912 TASK-1): `trigger_source` (`gate` only),
      // `entitlement_handle` and the Playbook release as `playbook_version`.
      ...this.exposureStampFor(normalized.placementId),
      // The segment HANDLES the user was in (the join key) and, only when a
      // hosted context supplied minted ids, `segment_ids`. Absent when no
      // decision was in scope; `[]` only when segments resolved to none.
      ...(normalized.segmentHandles ? { segment_handles: [...normalized.segmentHandles] } : {}),
      ...(normalized.segmentIds ? { segment_ids: [...normalized.segmentIds] } : {}),
      // Top level so it lifts to the wire `decision_id` column (plan 144
      // TASK-10 / REQ-8); resolved above from the input, the metadata
      // convention or the output index.
      ...(normalized.decisionId ? { decision_id: normalized.decisionId } : {}),
      // Siblings of `placement_id`, NOT inside `metadata` — CLICKSTREAM_LIFTED_FIELDS
      // lifts from the payload's top level, so anything buried in the metadata bag
      // never reaches the `experiment_id` / `variant_key` columns (plan 183).
      ...(normalized.experimentId ? { experiment_id: normalized.experimentId } : {}),
      ...(normalized.variantKey ? { variant_key: normalized.variantKey } : {}),
      // BL-0182: the placement rule whose treatment was acted on. #389 stamped
      // this on exposure and outcome through `placementLifecycleBase`, which
      // `placement_interaction` does not share, so the click between them was
      // the one step of the funnel with no rule key — and the step CTR is
      // computed over. Spread rather than set: ABSENT when no decision was in
      // scope, never an empty string, because absence is what keeps the rule
      // slice's coverage honest.
      ...(normalized.ruleHandle ? { rule_handle: normalized.ruleHandle } : {}),
      ...(typeof interactionMeta.cta_index === 'number' ? { cta_index: interactionMeta.cta_index } : {}),
      ...(typeof interactionMeta.cta_label === 'string' ? { cta_label: interactionMeta.cta_label } : {}),
      ...(typeof interactionMeta.cta_target === 'string' ? { cta_target: interactionMeta.cta_target } : {}),
      ...(typeof interactionMeta.cta_role === 'string' ? { cta_role: interactionMeta.cta_role } : {}),
      ...(typeof interactionMeta.cta_role_overridden === 'boolean' ? { cta_role_overridden: interactionMeta.cta_role_overridden } : {}),
      ...(typeof interactionMeta.action_type === 'string' ? { action_type: interactionMeta.action_type } : {}),
      ...(typeof interactionMeta.action_success === 'boolean' ? { action_success: interactionMeta.action_success } : {}),
      ...(typeof interactionMeta.action_outcome === 'string' ? { action_outcome: interactionMeta.action_outcome } : {}),
      metadata: interactionMeta,
    };
  }

  async getPlacementContent(placementId: string, request?: JsonObject): Promise<RevTurbinePlacementContent> {
    const placement = this.placements.get(placementId);
    const rid = requestId();

    if (this.isSdkDisabled()) {
      const disabledDecision = this.disabledDecisionForPlacement(placementId, placement?.name);
      return {
        placementId,
        requestId: rid,
        decisionSource: 'fallback',
        content: disabledDecision.content,
      };
    }

    if (!placement) {
      return {
        placementId,
        requestId: rid,
        decisionSource: 'fallback',
        content: decisionContent(
          'Placement not found',
          'Register the placement before requesting content.',
          'Register placement',
        ),
      };
    }

    // Plan 159 TASK-4: the /api/sdk/decide POST is retired — content resolves
    // through the local decision path (config-driven resolver, or the
    // fail-closed `config_unavailable` decision until the fetch lands).
    const userId = this.identifiedUserId ?? '';
    const decision = await this.getPlacementDecision({ placementId, userId });
    return {
      placementId,
      requestId: rid,
      // The content type's source domain is 'remote' | 'fallback': any
      // DECISIONED result (resolver or cache) reads as 'remote'; only a true
      // fallback stays 'fallback'.
      decisionSource: decision.decisionSource === 'fallback' ? 'fallback' : 'remote',
      content: decision.content ?? decisionContent(
        `${placement.name} treatment`,
        'Fallback treatment active while no decision content is available.',
        'Continue',
      ),
    };
  }

  /**
   * Report user-context keys the SDK does not recognize, then let the caller
   * strip them (plan 191 REQ-3 / Q-5 ruling).
   *
   * TypeScript rejects these at compile time via {@link Exact}, but plain-JS
   * callers get no such guard — and the previous dev-only warning was
   * compiled out of production builds, which is exactly how the
   * `user: { id, context: { plan_handle } }` shape shipped silently. So this
   * is prod-visible: one `console.warn` per session per distinct key set
   * (never a per-render flood), plus an `sdk_validation_warning` beacon so
   * integration mistakes surface in dashboards instead of only in a console
   * nobody is reading. Never throws — a monetization SDK must not take down
   * the host app over a bad key.
   */
/**
   * Detect and reject the removed `plan.id` identity key (plan 191 Q-1).
   *
   * Plan identity is the `unique_handle`; `plan.id` was removed from the user
   * context. TypeScript rejects it at compile time via {@link Exact}, but a
   * plain-JS caller — or a stale build — passes it happily, and the failure is
   * SILENT and consequential: {@link resolveContextPlanRaw} finds no handle, so
   * the user reads as having no plan.
   *
   * This comment used to say the result was "fail-closed, with no signal".
   * That was wrong, and wrong in the dangerous direction — until plan 194
   * REQ-1 an unresolvable plan identity made the evaluator SKIP the plan
   * filter, so every plan-targeted rule matched and a plan-gated entitlement
   * came back `allowed`. The core now denies with `no_plan_identity`, which is
   * what makes the fail-closed claim true; both halves are load-bearing, so
   * this guard and that early return should move together.
   *
   * So the legacy shape is rejected rather than tolerated: the offending `id`
   * is stripped from the plan object, the caller gets a prod-visible console
   * error (once per session, mirroring
   * {@link reportUnrecognizedContextKeys}), and an `sdk_validation_warning`
   * rides the anonymous meta lane so the control plane can see integrations
   * still sending it.
   *
   * A plan object carrying BOTH `handle` and `id` keeps the handle — the `id`
   * is simply dropped, since the handle is the identity.
   *
   * @param verb Which entry point received it, for the message and dedupe key.
   * @param plan The caller-supplied plan object, unvalidated.
   * @returns The plan object with any legacy `id` removed, or the input
   *   unchanged when it carries none.
   */
  private rejectLegacyPlanId(
    verb: 'identify' | 'setUserContext' | 'update',
    plan: RevTurbineUserContext['plan'],
  ): RevTurbineUserContext['plan'] {
    if (!isRecord(plan) || !('id' in plan)) return plan;

    const { id: legacyId, ...rest } = plan as PlanContextWithLegacyId;
    const hasHandle = typeof rest.handle === 'string' && rest.handle.trim() !== '';
    const dedupeKey = `${verb}:plan.id`;
    if (!this.reportedUnrecognizedContextKeys.has(dedupeKey)) {
      this.reportedUnrecognizedContextKeys.add(dedupeKey);
      console.error(
        `[RevTurbine] ${verb}() received a removed \`plan.id\` key and dropped it. ` +
          'Plan identity is the unique_handle: pass { plan: { handle: "…" } } ' +
          '(or the flat plan_handle). ' +
          (hasHandle
            ? 'A handle was also supplied, so plan matching is unaffected.'
            : 'No handle was supplied, so this user has NO plan for entitlement-rule matching ' +
              'and plan-targeted rules will not match.'),
      );
      // Key name only — never the value, which is customer data.
      this.emitSdkWarning(`${verb} received removed plan.id key`, {
        unrecognized_keys: 'plan.id',
        plan_handle_present: hasHandle ? '1' : '0',
      });
    }
    void legacyId;
    return rest as RevTurbineUserContext['plan'];
  }

  private reportUnrecognizedContextKeys(
    verb: 'identify' | 'update',
    unrecognized: string[],
    recognizedKeys: readonly string[],
    extraGuidance?: string,
  ): void {
    if (unrecognized.length === 0) return;
    const dedupeKey = `${verb}:${[...unrecognized].sort().join(',')}`;
    if (this.reportedUnrecognizedContextKeys.has(dedupeKey)) return;
    this.reportedUnrecognizedContextKeys.add(dedupeKey);

    const guidance = extraGuidance ? ` ${extraGuidance}` : '';
    console.warn(
      `[RevTurbine] ${verb}() dropped unrecognized user-context key(s): ${unrecognized.join(', ')}. ` +
        `Recognized keys: ${recognizedKeys.join(', ')}. Pass free-form values under { custom: { … } }.${guidance}`,
    );
    // Key NAMES only — never their values, which are customer data.
    this.emitSdkWarning(`${verb} received unrecognized user-context key(s)`, {
      unrecognized_keys: unrecognized.join(','),
    });
  }

  /**
   * Report server-assigned keys a browser entry point dropped (D-36,
   * BL-0351, BL-0352). Same once-per-session dedupe and anonymous
   * `sdk_validation_warning` lane as {@link reportUnrecognizedContextKeys},
   * with guidance that names the actual writer instead of pointing the caller
   * at `custom` — moving a server-assigned value under `custom` would not make
   * it any less browser-supplied.
   */
  private reportServerAssignedContextKeys(
    verb: 'identify' | 'update' | 'setUserContext' | 'init',
    dropped: string[],
  ): void {
    if (dropped.length === 0) return;
    const dedupeKey = `${verb}:server-assigned:${[...dropped].sort().join(',')}`;
    if (this.reportedUnrecognizedContextKeys.has(dedupeKey)) return;
    this.reportedUnrecognizedContextKeys.add(dedupeKey);

    console.warn(
      `[RevTurbine] ${verb}() dropped server-assigned user-context key(s): ${dropped.join(', ')}. ` +
        'Omit these fields from the user context supplied by your app.',
    );
    // Key NAMES only — never their values, which are customer data.
    this.emitSdkWarning(`${verb} received server-assigned user-context key(s)`, {
      unrecognized_keys: dropped.join(','),
    });
  }

  private normalizePlacementOutput(data: unknown): PlacementOutput | null { // sdk-ok: boundary-parse
    const result = coreNormalizePlacementOutput(data, requestId);
    if (result && isRecord(data) && typeof data.decision_id !== 'string') {
      this.emitSdkWarning('placement response missing decision_id; generated synthetic', {
        output_id: result.output_id,
        synthetic_decision_id: result.decision_id,
      });
    }
    return result;
  }

  private validateTrialStatusShape(data: unknown): RevTurbineTrialContext { // sdk-ok: boundary-parse
    return validateTrialStatusShape(data) as RevTurbineTrialContext;
  }

  /**
   * Resolve the legacy placement payload for a request config. Prefer
   * {@link getPlacementDecision} for new integrations; kept for the
   * documented legacy request-config path.
   *
   * @public
   */
  async getPlacement(config: RevTurbinePlacementRequestConfig): Promise<PlacementOutput | null>;
  async getPlacement(
    config: RevTurbinePlacementRequestConfig,
  ): Promise<PlacementOutput | null> {

    if (this.isSdkDisabled()) {
      return this.disabledPlacementOutputForConfig(config);
    }

    const slotId = config.slotId;
    const componentType = resolvePlacementComponentType(config);

    // Runtime check is required: the SDK is exposed as window.RevTurbine for plain JS callers
    // who bypass TypeScript's compile-time guarantees. The spec requires the SDK reject unknown values.
    if (componentType && !VALID_COMPONENT_TYPES.has(componentType)) {
      this.emitSdkWarning(`getPlacement called with unknown componentType: ${String(componentType)}`, {
        slot_id: slotId ?? null,
      });
      return null;
    }

    const rid = requestId();

    // local_only custom resolver takes precedence, exactly as before.
    if (this.isLocalOnlyMode() && this.localRuntime?.resolvers?.getPlacement) {
      const resolved = await this.localRuntime.resolvers.getPlacement(config);
      if (!resolved) return null;
      const capDecision = this.applyPlacementCapsIfNeeded(resolved);
      return capDecision.allowed ? resolved : null;
    }

    // Plan 159 TASK-4: the /api/sdk/get-placement POST is retired — every
    // mode answers from the local placement state once a config is present
    // (the same lookup semantics local_only has always had; decisions cached
    // by getPlacementDecision feed it). Configless Server mode kicks the
    // config fetch and returns null this call.
    if (!this.getConfiguredPlaybook() && !this.isLocalOnlyMode()) {
      void this.refreshPlaybookSnapshot();
      void rid; // request id reserved for parity with the decision path
      return null;
    }
    // D-39 / BL-0379: getPlacement is a pure function of (user context,
    // Playbook) — the authored slot resolves through the SAME decision path
    // getPlacementDecision and the server runtimes use (scaffold
    // LocalRuntime.getPlacement). No cached lane of previously decided
    // outputs, and no separate selection layer.
    return this.placementFromAuthoredSlot(config);
  }

  /**
   * Evaluate one handle against the configured Playbook and record the result.
   *
   * Extracted so the first-pass evaluation and the post-config-wait evaluation
   * (BL-0179) cannot drift apart: a second copy of this sequence is how a
   * re-evaluation ends up skipping the local cache write or the persist.
   * Returns `null` when no Playbook rule covers the handle — which, before a
   * config has loaded, is every handle.
   */
  private resolveEntitlementLocally(
    handle: string,
    context?: RevTurbineEntitlementContext,
  ): EntitlementResult | null {
    const derived = this.deriveLocalEntitlementFromConfiguredRules(handle, context);
    if (!derived) return null;
    this.localEntitlementsByHandle.set(handle, derived);
    this.persistLocalRuntimeState();
    return derived;
  }

  /**
   * Evaluate a single entitlement handle for the active user, purely from the
   * loaded UserContext and Playbook. The advertised {@link can} alias wraps
   * this with the friendly verb name.
   *
   * A check that lands before the Playbook does waits out the in-flight load,
   * bounded, and re-evaluates (BL-0179); it fails CLOSED only once nothing more
   * is coming. See {@link RevTurbinePlaybookLoadState}.
   *
   * @public
   */
  async checkEntitlement(handle: string, context?: RevTurbineEntitlementContext): Promise<EntitlementResult> {
    if (this.isSdkDisabled()) {
      // Fail-closed: a disabled SDK cannot affirm the grant, so it must not
      // leak access. The reason is preserved so callers can distinguish this
      // from a rule-based denial.
      this.emitResolutionFailure({
        reason: this.sdkDisabledByProviderFailure ? 'sdk_disabled_provider_failure' : USER_REQUIRED_REASON,
        entitlement_handle: handle,
        plan_handle: this.resolveContextPlanRaw() || undefined,
      });
      return { status: 'denied', allowed: false, reason: this.disabledReason() };
    }

    // local_only: a custom resolver takes precedence.
    if (this.isLocalOnlyMode()) {
      const resolver = this.localRuntime?.resolvers?.checkEntitlement;
      if (resolver) {
        const result = await resolver(handle, context);
        this.localEntitlementsByHandle.set(handle, result);
        this.persistLocalRuntimeState();
        return result;
      }
    } else {
      // Server mode (plan 159): fetch the launched Playbook from the control
      // plane so entitlements evaluate LOCALLY — no per-check round-trip. The
      // A startup seed can answer while the hosted request is still pending.
      const refresh = this.refreshPlaybookSnapshot();
      const scope = this.configProvider?.deliveryEnvironment;
      if (!scope || scope.admitted || !this.getConfiguredPlaybook()) await refresh;
    }

    // Proven local evaluation against the configured Playbook (both modes),
    // on the same inputs a server runtime would see (D-61): resolve the app's
    // own providers first.
    await this.refreshAppProviderState();
    const derived = this.resolveEntitlementLocally(handle, context);
    if (derived) return derived;

    const existing = this.localEntitlementsByHandle.get(handle);
    if (existing && !this.configProvider?.deliveryEnvironment
      && !this.playbookAdmissionRefused && !this.configProvider?.hasUnreadablePayload?.()) return existing;

    // No config YET. Before failing closed, wait out an in-flight load
    // (BL-0179 — the entitlement half of BL-0177). A gate that mounts on a cold
    // start routinely beats the two-hop bootstrap → /api/sdk/config chain by
    // milliseconds, and the fail-closed deny it got back is indistinguishable
    // from a rule denial: `useCan` / `useEntitlement` render the paywall and
    // never re-evaluate. `loading` means a later check can succeed, so wait for
    // it here, once, and re-derive. `unavailable` (no provider, or the load
    // already settled empty) skips the wait and fails closed immediately, as
    // before — the terminal contract is unchanged.
    if (this.getPlaybookLoadState() === 'loading') {
      await this.whenPlaybookSettled();
      const settled = this.resolveEntitlementLocally(handle, context);
      if (settled) return settled;
    }

    // Fail-closed: no configured Playbook means no basis to grant access. In
    // Server mode this fires only when the launched config could not be fetched.
    if (!this.isLocalOnlyMode()) {
      // Infrastructure denial (plan 144 Q-3 scope): the check denied because
      // the config never arrived, not because a rule said no. The local-mode
      // default reason stays out of scope — it is a configuration choice.
      this.emitResolutionFailure({
        reason: 'config_unavailable',
        entitlement_handle: handle,
        plan_handle: this.resolveContextPlanRaw() || undefined,
      });
    }
    return {
      status: 'denied',
      allowed: false,
      // Plan 191 Q-4 — hard rename, no deprecated alias. The old string was
      // `local_runtime_default_allow`, which named a verdict this result does
      // not have (it denies), AND was the same string the headless
      // `LocalRuntime` emitted on an *allowed* result — one reason code
      // meaning opposite things on two surfaces. The new code names the cause.
      reason: this.isLocalOnlyMode() ? 'entitlement_not_in_playbook' : 'config_unavailable',
    };
  }

  /**
   * Set absolute usage balances for the active user and emit any
   * threshold-crossing triggers. See the advertised {@link update} alias's
   * `usage` key for the same contract via the general patch verb.
   *
   * @public
   */
  updateUsage(balances: UsageBalances): void {
    const previousContext = this.userContext;
    // Plan 194 REQ-5. `init` takes usage as ENTRY objects
    // (`{ entitlement_handle, unit, amount }`); `update()` types it as
    // `Record<string, number>`. A caller who reaches for the init shape here
    // used to be worse off than one who passed nothing: the objects landed in
    // `usageBalances`, `getUsage()` skipped them as non-finite (so the meter
    // read empty) while the decision kept evaluating the OLD balance — meter
    // and gate silently disagreeing, which is the one outcome ruled out.
    // `usageAmountsFromEntries` already accepts both shapes for
    // `userContext.usage`, so reusing it here makes the two paths agree
    // instead of adding a second rule.
    const normalized = usageAmountsFromEntries(balances);
    this.reportUnusableUsageValues(balances, normalized);
    this.reportUnmatchedUsageKeys(Object.keys(normalized));
    this.usageBalances = { ...this.usageBalances, ...normalized };
    this.noteAppSuppliedValues({ usage: normalized });
    this.recalculateDerivedUsageTraits();
    this.markSegmentsDirtyFromContextChange(previousContext, this.userContext);
    this.persistLocalRuntimeState();
    void this.evaluateUserSegmentsAndUsage({}, true);
    this.notifyUserContextChanged();
  }

  /**
   * Report usage values that are neither a number nor an entry object, so a
   * dropped balance is visible rather than silent (plan 194 REQ-5).
   *
   * `usageAmountsFromEntries` keeps what it understands and drops the rest.
   * Dropping quietly is what let a mis-shaped report leave the meter empty
   * while the gate kept deciding on a stale balance.
   */
  private reportUnusableUsageValues(
    supplied: UsageBalances,
    normalized: Record<string, number>,
  ): void {
    const unusable = Object.keys(supplied).filter((key) => !(key in normalized));
    if (unusable.length === 0) return;

    const dedupeKey = `usage:unusable:${[...unusable].sort().join(',')}`;
    if (this.reportedUnrecognizedContextKeys.has(dedupeKey)) return;
    this.reportedUnrecognizedContextKeys.add(dedupeKey);

    console.warn(
      `[RevTurbine] updateUsage() dropped usage value(s) it could not read: ${unusable.join(', ')}. ` +
        'A usage balance is a number — `update({ usage: { <entitlement_handle>: 42 } })` — ' +
        'or an entry object carrying a numeric `amount`. The reported balance was NOT applied, ' +
        'so any limit on these entitlements is still evaluating the previous value.',
    );
    // Key NAMES only — never their values, which are customer data.
    this.emitSdkWarning('updateUsage received unusable usage value(s)', {
      unrecognized_keys: unusable.join(','),
    });
  }

  /**
   * Report reported usage keys that match no entitlement handle in the
   * Playbook (plan 194 REQ-2 / Kent's Q-2 ruling: warn, never deny).
   *
   * A one-letter typo — `generatons` for `generations` — reads as zero
   * consumed at any real consumption, so the limit never bites and the check
   * grants forever. Nothing on the path noticed, and the mistake survives
   * review because the correctly-keyed entitlement works in the same session.
   *
   * Deliberately warn-only. Usage reporting is optional, so the SDK cannot
   * tell "used: 0" from "never reported"; denying on an unmatched key would
   * break every legitimately-zero user. The narrow, certain case is the one
   * caught here: a key naming an entitlement the Playbook does not contain.
   *
   * Silent when no Playbook has loaded yet — validating against a config we
   * do not have would warn on every correct key in Server mode's startup
   * window, which trains people to ignore the warning.
   */
  private reportUnmatchedUsageKeys(keys: string[]): void {
    if (keys.length === 0) return;
    const config = this.getConfiguredPlaybook();
    const entitlements = config?.entitlements;
    if (!Array.isArray(entitlements) || entitlements.length === 0) return;

    const known = new Set(
      entitlements
        .map((e) => (isRecord(e) && typeof e.unique_handle === 'string' ? e.unique_handle : null))
        .filter((h): h is string => h !== null),
    );
    if (known.size === 0) return;

    const unmatched = keys.filter((key) => !known.has(key));
    if (unmatched.length === 0) return;

    const dedupeKey = `usage:unmatched:${[...unmatched].sort().join(',')}`;
    if (this.reportedUnrecognizedContextKeys.has(dedupeKey)) return;
    this.reportedUnrecognizedContextKeys.add(dedupeKey);

    console.warn(
      `[RevTurbine] updateUsage() received usage key(s) matching no entitlement in the Playbook: ` +
        `${unmatched.join(', ')}. The balance is stored but nothing reads it, so any limit on the ` +
        'entitlement you meant is still evaluating zero consumed. Usage keys are entitlement ' +
        `unique_handles — check for a typo. Known handles: ${[...known].sort().join(', ')}.`,
    );
    // Key NAMES only — never their values, which are customer data.
    this.emitSdkWarning('updateUsage received usage key(s) matching no entitlement handle', {
      unrecognized_keys: unmatched.join(','),
    });
  }

  /**
   * `getUserContext()`'s `trial` (BL-0417): the resolved trial view, copied,
   * or nothing when neither trial source was ever supplied (the SDK's
   * `{ in_trial: false }` default is not a fact about the user).
   */
  private userContextTrialProjection(): { trial?: RevTurbineTrialContext } {
    if (this.trialStatusWrittenAt === 0 && !isRecord(this.userContext.trial)) return {};
    return { trial: { ...this.resolveTrialView() } };
  }

  /**
   * Build the app-visible {@link RevTurbineHeldUserContext} from the current
   * SDK state. Includes `tenant_id` and `user_id` required for API storage.
   *
   * Also projects the decision-driving fields — `plan_handle`,
   * `builtin_dimensions`, `trial` (the resolved trial view), `tiers`,
   * `payment_failed`, `payment_at_risk` and `instances` — when held. The snapshot is a copy: changing it changes nothing in the SDK;
   * write through `update()` / `setUserContext()`.
   *
   * @public
   */
  getUserContext(): RevTurbineHeldUserContext {
    // `''` only while the SDK has no identified user (it is then disabled);
    // never an anonymous stand-in (ST-1416).
    const userId = this.identifiedUserId ?? '';
    const now = new Date().toISOString();
    return {
      id: userId,
      // Empty only before a key-only integration's first Playbook load.
      tenant_id: this.tenantId ?? '',
      user_id: userId,
      created_at: now,
      updated_at: now,
      retired_at: null,
      // The held context is the identified app user, never an observation-only row.
      observed_only: false,
      account_id: this.userContext.account_id,
      email: this.userContext.email,
      ...(this.userContext.email_type !== undefined ? { email_type: this.userContext.email_type } : {}),
      // BL-0421: the plan matching identity and the delivered built-in
      // dimensions, read-only (copies), as the RevTurbineUserContext TSDoc
      // promises.
      ...(this.userContext.plan_handle !== undefined ? { plan_handle: this.userContext.plan_handle } : {}),
      ...(this.userContext.builtin_dimensions !== undefined
        ? { builtin_dimensions: { ...this.userContext.builtin_dimensions } }
        : {}),
      plan: this.userContext.plan,
      usage: this.userContext.usage ?? {},
      entitlements: this.userContext.entitlements ?? {},
      experiments: {
        ...(this.lastEffectiveContext?.userContext.experiments ?? this.userContext.experiments ?? {}),
      },
      custom: Object.fromEntries(
        Object.entries(this.userContext.custom ?? {}).filter(
          ([, v]) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v === null,
        ),
      ) as Record<string, string | number | boolean | null>,
      personalization: Object.fromEntries(
        Object.entries(this.userContext.personalization ?? {}).filter(
          ([, v]) => typeof v === 'string' || typeof v === 'number',
        ),
      ) as Record<string, string | number>,
      // BL-0417: the decision-driving UserContextSchema fields, as a read-only
      // projection (copies — mutating the snapshot never changes SDK state).
      // `trial` is the resolved trial view placements and grants decide with
      // (see resolveTrialView), present only once a trial source was supplied.
      ...this.userContextTrialProjection(),
      ...(this.userContext.tiers !== undefined ? { tiers: { ...this.userContext.tiers } } : {}),
      ...(this.userContext.payment_failed !== undefined ? { payment_failed: this.userContext.payment_failed } : {}),
      ...(this.userContext.payment_at_risk !== undefined ? { payment_at_risk: this.userContext.payment_at_risk } : {}),
      ...(this.userContext.instances !== undefined
        ? { instances: this.userContext.instances.map((instance) => ({ ...instance })) }
        : {}),
      // Server-computed cache stamp (plan 74); the SDK does not compute it
      // locally, so the persisted snapshot carries null until the control
      // plane populates it.
      derived_computed_at: null,
    };
  }

  /**
   * Fetch the resolved user context from the decision API.
   * Returns the user's matched segments, traits, plan, and usage — used
   * to determine which placement payloads are eligible for display.
   *
   * @public
   */
  async fetchUserContext(userId: string): Promise<UserTargetingContext> {
    const rid = requestId();

    if (this.isLocalOnlyMode()) {
      const resolver = this.localRuntime?.resolvers?.fetchUserContext;
      if (resolver) {
        const context = await resolver(userId);
        this.localUserContextsByUserId.set(userId, context);
        this.persistLocalRuntimeState();
        return context;
      }
      const existing = this.localUserContextsByUserId.get(userId);
      if (existing) return existing;
      return { userId, segmentIds: [], traits: {}, plan: undefined, usage: this.usageBalances };
    }

    // ST-1416: no identified user, no request.
    if (this.identifiedUserId === undefined) return { userId, segmentIds: [], traits: {} };

    // ST-1447 (BUG-1185): the hosted control plane has no singular
    // `/api/sdk/user-context` route (only the server-key `user-contexts`
    // upsert), so the default call is a guaranteed 404 on every identify()
    // and update(). Only call it when the integrator pointed `userContext` at
    // a real endpoint through `custom_endpoints`.
    if (!this.hasEndpointOverride('userContext')) return { userId, segmentIds: [], traits: {} };

    try {
      const response = await fetch(this.endpointFor('userContext', '/api/sdk/user-context'), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.publicKey}`,
          ...this.tenantHeader(),
          'x-request-id': rid,
        },
        body: JSON.stringify({
          request_id: rid,
          tenant_id: this.tenantId,
          user_id: userId,
          context: {
            user: this.userContext,
            page: this.pageContext,
          },
        }),
      });

      if (!response.ok) {
        return { userId, segmentIds: [], traits: {} };
      }

      const data = await response.json() as JsonObject;
      const normalized = {
        userId,
        segmentIds: Array.isArray(data.segment_ids)
          ? (data.segment_ids as unknown[]).filter((id): id is string => typeof id === 'string') // sdk-ok: boundary-parse
          : [],
        traits: isRecord(data.traits) ? data.traits : {},
        plan: typeof data.plan === 'string' ? data.plan : undefined,
        usage: isRecord(data.usage) ? Object.fromEntries(
          Object.entries(data.usage).filter(([, v]) => typeof v === 'number'),
        ) as Record<string, number> : undefined,
      };
      this.localUserContextsByUserId.set(userId, normalized);
      this.persistLocalRuntimeState();
      return normalized;
    } catch {
      return { userId, segmentIds: [], traits: {} };
    }
  }

  /**
   * Lazily create + register the `traits:server` provider (plan 165 TASK-4).
   * Registered once on the first successful client-context fetch; later fetches
   * only refresh its snapshot.
   */
  private ensureServerUserContextProvider(): ServerUserContextProvider {
    if (!this.serverUserContextProvider) {
      this.serverUserContextProvider = new ServerUserContextProvider();
      this.providerRegistry.register(this.serverUserContextProvider);
    }
    return this.serverUserContextProvider;
  }

  /**
   * Enrich the held UserContext with the user's server-known CLIENT-SAFE context
   * (plan 157). Fetches `GET /api/sdk/client-context` with the provided client
   * token (`rt_client_`, minted by the customer's backend via the server SDK's
   * `clientSessions.create`), maps the client-safe fields (trial state, coarse
   * billing health) into the UserContext, and merges them in — these fields are
   * RevTurbine-authoritative, so they refresh the held context. An explicitly
   * writable email-type grant also synchronizes the current app-supplied enum.
   *
   * The token is held in memory only (never storage / URL / logs). Enrichment is
   * best-effort: a network error or non-200 never throws into the app; on 401
   * (expired / revoked) the held token is cleared. Server-side entitlement checks
   * remain authoritative regardless of what the browser sees.
   *
   * @param clientToken the `rt_client_` token; when omitted, reuses the last one.
   */
  fetchClientContext(clientToken?: string): Promise<void> {
    const environment = this.configProvider?.deliveryEnvironment?.admitted;
    const generation = this.clientContextGeneration;
    const previous = this.clientContextRequest;
    if (previous?.generation === generation && previous.environment === environment) {
      if (!clientToken || previous.token === clientToken || this.clientContextToken === clientToken) return previous.task;
      return previous.task.then(() => {
        if (this.clientContextGeneration === generation && this.configProvider?.deliveryEnvironment?.admitted === environment) {
          return this.fetchClientContext(clientToken);
        }
      });
    }

    const initialIntent = this.emailTypeIntent;
    const task = this.fetchClientContextOnce(clientToken).finally(() => {
      if (this.clientContextRequest?.task !== task) return;
      this.clientContextRequest = undefined;
      if (this.emailTypeIntent && this.emailTypeIntent !== initialIntent
        && this.clientContextGeneration === generation && this.configProvider?.deliveryEnvironment?.admitted === environment) {
        // An edit during I/O queues only the newest intent. A failed request with
        // no new edit never schedules a retry.
        void this.fetchClientContext();
      }
    });
    this.clientContextRequest = { generation, environment, token: clientToken, task };
    return task;
  }

  private resetEmailTypeSync(): void {
    this.emailTypeIntent = undefined;
    this.emailTypeHintSource = undefined;
    this.emailTypeHintDisabledToken = undefined;
    this.emailTypeRetry = undefined;
    this.lastServerContextHash = undefined;
  }

  private captureEmailTypeIntent(input: Pick<RevTurbineUserContext, 'email' | 'email_type'>): boolean {
    if (this.identifiedUserId === undefined || (input.email === undefined && input.email_type === undefined)) return false;
    const value = this.userContext.email_type;
    const environment = this.configProvider?.deliveryEnvironment?.admitted;
    if (value === undefined || (this.emailTypeIntent?.value === value && this.emailTypeIntent?.environment === environment)) return false;
    this.emailTypeIntent = { value, environment };
    return true;
  }

  private async fetchClientContextOnce(clientToken?: string, retried = false): Promise<void> {
    const admission = this.configProvider?.deliveryEnvironment;
    if (this.disposed || admission && (!admission.admitted || admission.failure)) return;
    const requestedUser = this.identifiedUserId;
    const admittedEnvironment = admission?.admitted;
    const generation = this.clientContextGeneration;
    const isCurrent = (): boolean => !this.disposed
      && this.identifiedUserId === requestedUser && this.clientContextGeneration === generation
      && (!admission || !admission.failure && admission.admitted === admittedEnvironment);
    // ST-1416: a client-session token is minted for a user; without one there
    // is nothing to mint or fetch.
    if (this.identifiedUserId === undefined) return;
    if (typeof clientToken === 'string' && clientToken.length > 0) {
      this.clientContextToken = clientToken;
    }
    // Plan 191 REQ-5: with a minter configured the SDK sources its own token,
    // so the app never has to hold (or refresh) one.
    if (!this.clientContextToken) {
      const minted = await this.mintClientSessionToken();
      if (!isCurrent()) return;
      this.clientContextToken = minted;
    }
    const token = this.clientContextToken;
    if (!token || !isCurrent()) return;

    try {
      const destination = credentialDestination(this.endpointFor('clientContext', '/api/sdk/client-context'));
      const read = () => fetch(admission ? admission.selector(destination) : destination, {
        redirect: 'error',
        method: 'GET',
        headers: { authorization: `Bearer ${token}`, accept: CLIENT_EMAIL_TYPE_CONTEXT_ACCEPT },
      });
      const isLive = () => isCurrent() && this.clientContextToken === token;
      const remint = async () => {
        if (!isLive()) return;
        this.clientContextToken = undefined;
        if (retried || !this.clientSessionProvider) return;
        const fresh = await this.mintClientSessionToken();
        if (fresh && isCurrent() && !this.clientContextToken) await this.fetchClientContextOnce(fresh, true);
      };
      const hasCurrentScope = (value: ClientSafeContextResponse) => isRecord(value)
        && (!admission?.scoped || value.environment_id === admission.admitted)
        && (!admission || !('environment_id' in value) || value.environment_id === admission.admitted);

      let response = await read();
      if (!isLive()) return;
      if (!response.ok) {
        const scopeCode = await environmentResponseCode(response);
        if (scopeCode) {
          if (isLive() && !this.contextScopeWarnings.has(scopeCode)) {
            this.contextScopeWarnings.add(scopeCode);
            warnInDevelopmentBuild(`[RevTurbine] Optional client context is unavailable (${scopeCode}); the admitted Playbook remains active.`);
          }
        } else if (response.status === 401) await remint();
        return;
      }
      let data = (await response.json()) as ClientSafeContextResponse; // sdk-ok: boundary-parse — legacy client-context response
      if (!isLive() || !hasCurrentScope(data)) return;
      let negotiated = isEmailTypeContextResponse(response);
      if (negotiated && data.subject !== requestedUser) return;
      let hint = negotiated ? readEmailTypeHintState(data) : undefined;
      const environment = admittedEnvironment ?? 'production';
      const pendingIntent = this.emailTypeIntent;
      if (pendingIntent && pendingIntent.environment === undefined) pendingIntent.environment = environment;
      const retryAt = this.emailTypeRetry?.environment === environment ? this.emailTypeRetry.at : 0;
      // The write always goes to the configured SDK host, never a URL returned
      // by the server. An overridden legacy read endpoint remains read-only.
      if (hint?.writable && pendingIntent?.environment === environment && this.emailTypeHintDisabledToken !== token
        && Date.now() >= retryAt && !this.hasEndpointOverride('clientContext')) {
        const writeDestination = credentialDestination(`${this.endpoint}/api/sdk/client-email-type`);
        const url = admission ? admission.selector(writeDestination) : writeDestination;
        for (let attempt = 0; attempt < 2 && hint?.writable && isLive(); attempt += 1) {
          const intent = this.emailTypeIntent;
          if (!intent || (intent.environment !== undefined && intent.environment !== environment)) break;
          intent.environment = environment;
          const result = await writeEmailTypeHint(url, token, hint, intent.value).catch(() => ({ kind: 'unavailable' }) as const);
          if (!isLive()) return;
          if (result.kind === 'expired') { await remint(); return; }
          if (result.kind === 'disabled') this.emailTypeHintDisabledToken = token;
          if (result.kind === 'limited') this.emailTypeRetry = { environment, at: result.retryAt };
          if (result.kind !== 'acknowledged' && (result.kind !== 'conflict' || attempt > 0)) break;
          if (result.kind === 'acknowledged' && this.emailTypeIntent === intent) this.emailTypeIntent = undefined;

          response = await read();
          if (!isLive()) return;
          if (response.status === 401) { await remint(); return; }
          if (!response.ok) break;
          const refreshed = (await response.json()) as ClientSafeContextResponse; // sdk-ok: boundary-parse — legacy client-context response
          if (!isLive() || !hasCurrentScope(refreshed) || refreshed.subject !== requestedUser) return;
          data = refreshed;
          negotiated = isEmailTypeContextResponse(response);
          hint = negotiated ? readEmailTypeHintState(data) : undefined;
          if (result.kind === 'acknowledged') break;
        }
      }
      const patch = this.dropStalePostConversionPlan(this.mapClientSafeContext(data, !negotiated || hint !== undefined));
      if (Object.keys(patch).length === 0) return;

      // Surface the token-authenticated server signals into the `traits:server`
      // evaluation namespace (plan 165 TASK-4). Auto-wired lazily on first fetch
      // and fed ONLY from this authenticated response — the app cannot forge
      // server-authoritative traits (plan 157 client-session token model).
      this.ensureServerUserContextProvider().setSnapshot({
        trial: patch.trial
          ? {
              in_trial: patch.trial.in_trial,
              state: patch.trial.state,
              days_remaining: patch.trial.days_remaining,
            }
          : undefined,
        payment_at_risk: patch.payment_at_risk,
      });

      // Hash-skip (plan 165 REQ-4; plan 279 PD-3/AC-4): re-apply — which
      // triggers segment re-evaluation — only when the fetch actually
      // changed the evaluation-relevant inputs. A redundant fetch that
      // hashes the same as the last applied context is dropped.
      //
      // `computeUserContextHash` (from `@revt-eng/core`) does NOT hash
      // whatever object it is given — it re-projects its input through
      // `canonicalHashProjection`, which keeps only a fixed key set
      // (`plan_handle`, `plan`, `addons`, `usage`, `custom`, `trial`, `instances`) and
      // silently drops everything else. `builtin_dimensions` is not in that
      // set, so adding it to `serverHashInput` below would be a no-op — the
      // premise this task set out to verify. The coarse `payment_at_risk`
      // signal has the same problem and is already folded into the skip key
      // as a literal suffix rather than hashed; `builtin_dimensions` is
      // folded in the same way, via the SDK's own `stableStringify` (stable
      // key order, so leaf order in the response can't defeat the compare).
      const serverHashInput = JSON.parse(
        JSON.stringify({
          trial: patch.trial ?? null,
          plan_handle: patch.plan_handle ?? null,
          plan: patch.plan ?? null,
          // Omitted, never null: the core projection validates `addons`, and
          // null is not "no holdings" — it throws, and the catch below would
          // silently drop the whole fetch.
          ...(patch.addons !== undefined ? { addons: patch.addons } : {}),
        }),
      );
      const nextHash =
        (await computeUserContextHash(serverHashInput)) +
        `:${patch.payment_at_risk === true ? 1 : 0}` +
        `:${this.stableStringify(patch.builtin_dimensions ?? null)}`;
      if (!isLive()) return;
      // A sparse or malformed refresh carries no replacement for the last
      // accepted email value or its provenance.
      const source = patch.builtin_dimensions?.email_type !== undefined
        ? hint?.source
        : this.emailTypeHintSource;
      const sourceChanged = this.emailTypeHintSource !== source;
      this.emailTypeHintSource = source;
      if (nextHash === this.lastServerContextHash && !sourceChanged) return;
      if (sourceChanged) this.markSegmentsDirtyForFields(['rt_email_type']);
      this.lastServerContextHash = nextHash;
      this.applyUserContextPatch(patch);
    } catch {
      // Best-effort enrichment — never surface to the app.
    }
  }

  /**
   * Ask the app's `clientSession` minter for a token (plan 191 Q-6).
   *
   * Returns undefined when no minter is configured, when it throws, or when
   * it yields a non-string/empty value — enrichment then simply does not
   * happen. A minter that rejects (backend down, user signed out mid-flight)
   * must never surface as an SDK error in the host app.
   */
  private async mintClientSessionToken(): Promise<string | undefined> {
    if (!this.clientSessionProvider) return undefined;
    try {
      const minted = await this.clientSessionProvider();
      return typeof minted === 'string' && minted.length > 0 ? minted : undefined;
    } catch {
      // Best-effort: a failed mint leaves the SDK on app-supplied context.
      return undefined;
    }
  }

  /** The auto client-context fetch in flight, so overlapping triggers share one mint. */
  private clientContextFetchInFlight: Promise<void> | null = null;

  private autoFetchClientContext(useHeldToken = false): void {
    if (!this.clientSessionProvider && !(useHeldToken && this.clientContextToken)) return;
    // One fetch (and so at most one mint) at a time: init kicks one from the
    // constructor and `initRevTurbine({ user })` identifies straight after,
    // which used to mint a second token for the same session.
    if (this.clientContextFetchInFlight) return;
    const fetching = this.fetchClientContext().catch(() => {
      // `fetchClientContext` already swallows its own failures; this guards
      // the promise itself so a rejection never becomes unhandled.
    }).finally(() => {
      if (this.clientContextFetchInFlight === fetching) this.clientContextFetchInFlight = null;
    });
    this.clientContextFetchInFlight = fetching;
  }

  /**
   * Re-mint the client-session token for a DIFFERENT user (a switch): the held
   * one was minted for the previous user. If a fetch is still in flight, its
   * token is discarded once it lands and a fresh one is minted.
   */
  private remintClientContextForSwitch(): void {
    this.clientContextGeneration += 1;
    this.clientContextToken = undefined;
    if (!this.clientSessionProvider) return;
    const pending = this.clientContextFetchInFlight;
    if (!pending) {
      this.autoFetchClientContext();
      return;
    }
    const generation = this.clientContextGeneration;
    void pending.then(() => {
      if (this.clientContextGeneration === generation && !this.clientContextToken) this.autoFetchClientContext();
    });
  }

  /** Map the client-safe context response into a UserContext patch (plan 157). */
  private mapClientSafeContext(data: ClientSafeContextResponse, acceptEmailType: boolean): Partial<HeldUserContext> {
    const patch: Partial<HeldUserContext> = {};

    const states = ['active', 'running_out', 'expired', 'converted', 'none'] as const;
    const state = states.find((s) => s === data.trial?.status);
    if (state) {
      patch.trial = {
        in_trial: state === 'active' || state === 'running_out',
        state,
        ...(typeof data.trial?.instance_id === 'string' ? { instance_id: data.trial.instance_id } : {}),
        ...(typeof data.trial?.started_at === 'string' ? { started_at: data.trial.started_at } : {}),
        ...(typeof data.trial?.days_remaining === 'number'
          ? { days_remaining: data.trial.days_remaining }
          : {}),
      };
    }

    if (data.billing?.health === 'attention_required') {
      // Coarse signal → the soft retention trigger. Raw failed-payment detail is
      // server_only and never crosses the boundary, so the SDK sees only this.
      patch.payment_at_risk = true;
    }

    // Server-derived plan (plan 179 TASK-1, Q-2 shape { handle, name }):
    // patched natively as the first-class `plan_handle` — THE matching
    // identity `resolveContextPlanRaw()` reads (plan 191 REQ-1; the old
    // "canonical plan.id form" shim is gone). Server truth (Stripe webhook)
    // overlays the app-supplied plan by design. The display name rides along
    // as `plan` metadata.
    const planHandle = data.plan?.handle;
    if (typeof planHandle === 'string' && planHandle.length > 0) {
      patch.plan_handle = planHandle;
      patch.plan = {
        handle: planHandle,
        name:
          typeof data.plan?.name === 'string' && data.plan.name.length > 0
            ? data.plan.name
            : planHandle,
      };
    }

    if (data.addons !== undefined) patch.addons = validatePurchasedAddons(data.addons);

    // Server-evaluated built-in segment dimensions (plan 279 PD-3). This is
    // the ONLY browser source of `builtin_dimensions` (D-46, BL-0381): every
    // app-facing entry point drops the key. Passed through as-is —
    // `coreMergeUserContext` overlays this field per key (a leaf a prior
    // delivery set and this fetch did not evaluate survives), so this
    // function does not merge against the held context. Skipped entirely when
    // the server evaluated nothing, so a context that never carried
    // `builtin_dimensions` keeps its exact shape.
    if (data.builtin_dimensions) {
      // An older control plane may still deliver the retired Email Type
      // `unknown`; it reads as `business` (ST-1810).
      const { email_type, ...otherDimensions } = data.builtin_dimensions;
      const dimensions = acceptEmailType ? readBuiltinDimensions(data.builtin_dimensions) : otherDimensions;
      if (Object.keys(dimensions).length > 0) patch.builtin_dimensions = dimensions;
    }

    return patch;
  }

  /**
   * Apply a UserContext patch — mirrors setUserContext but accepts a partial.
   * RevTurbine-authoritative fields (trial, billing signals, server plan)
   * overlay the held context; undefined fields are skipped by the merge, so
   * app-set values are never nulled.
   *
   * Two callers: the server client-context fetch (plan 157) and the optimistic
   * post-conversion plan move (BL-0004). Both notify subscribers, which is what
   * makes mounted slots and gates re-resolve.
   */
  private applyUserContextPatch(patch: Partial<HeldUserContext>): void {
    const previousContext = this.userContext;
    this.userContext = this.mergeUserContext(patch, 'update');
    this.recalculateDerivedUsageTraits();
    this.markSegmentsDirtyFromContextChange(previousContext, this.userContext);
    this.persistLocalRuntimeState();
    void this.evaluateUserSegmentsAndUsage(this.userContext, false);
    this.notifyUserContextChanged();
  }

  /**
   * Record that a placement was rendered to the user. Plan 43 TASK-9.
   *
   * Writes an `impressed` record to the SDK's `ImpressionHistory`,
   * which persists to `localStorage` via `StorageImpressionStore`
   * (or in-memory storage in non-browser environments). The
   * impression contributes to:
   *
   *   - **Frequency caps (`cap.v1`)** — once-per-period limits
   *     count this impression against the user's quota for the
   *     placement.
   *   - **Trial milestone supersession analytics** — for trial_progress
   *     ladders, the supersession diagnostic uses delivery state
   *     to distinguish "replaced an undelivered placement" (counts
   *     in `superseded_placement_ids`) from "lower threshold was
   *     already shown" (NOT counted — spec §3.5 "supersession only
   *     applies to undelivered placements").
   *   - **Generic milestone supersession (`content.milestone_order`)**
   *     — the order-based variant in `applyContentMilestoneSupersession`.
   *
   * Call this from consumer code when the placement is actually
   * shown to the user (e.g., from a React component's `useEffect`
   * on mount, or after the rendering call returns). The SDK does
   * NOT auto-record impressions — surfaces are rendered by consumer
   * code, so only the consumer knows when a placement was actually
   * presented (vs. fetched but not displayed).
   *
   * Safe to call multiple times for the same placement — duplicates
   * append additional impression records (used by frequency caps to
   * count delivery events).
   *
   * @param placementId - The placement's stable rule_id (e.g.
   *   `'pl_trial_progress_70'`). Match `decision.output.rule_id`
   *   from `getPlacementDecision`.
   * @param payloadId - Optional payload variant id, for
   *   variant-level analytics.
   * @param surfaceTemplateId - Optional surface template id, for
   *   per-surface cap accounting.
   * @param metadata - Optional metadata persisted with the record.
   *
   * @example
   * ```ts
   * const decision = await sdk.getPlacementDecision({ placementId: 'slot_trial_modal' });
   * if (decision.visible && decision.output?.rule_id) {
   *   renderBanner(decision.output);
   *   await sdk.recordImpression(decision.output.rule_id, decision.output.output_id);
   * }
   * ```
   */
  async recordImpression(
    placementId: string,
    payloadId?: string,
    surfaceTemplateId?: string,
    metadata?: RevTurbineImpressionMetadata,
  ): Promise<void> {
    if (this.identifiedUserId === undefined) return; // ST-1416: no user, no history.
    const ref = payloadId ? this.outputPlacementIndex.get(payloadId) : undefined;
    const pending = ref && this.unpresentedChainedOutputs.get(ref);
    if (ref && pending?.rule_id === placementId) {
      this.applyPlacementCapsIfNeeded(pending, { chained: true });
      this.unpresentedChainedOutputs.delete(ref);
    }
    // The render report for a decision the app drew itself (DEC-11935).
    this.reportAppDrawnRender(payloadId, placementId);
    await this.impressionHistory.recordImpression(
      placementId,
      payloadId,
      surfaceTemplateId,
      metadata,
    );
  }

  /**
   * Record a placement dismissal — the user explicitly closed it ("No thanks").
   * Time-boxed: the placement is hidden for the dismiss cooldown
   * (`cooldown_after_dismiss_days`, default 7 days) and re-shows once it elapses
   * (plan 167). NOT permanent — for a confirmed conversion use
   * {@link recordConversion}.
   *
   * @param placementId - The placement's stable rule_id.
   * @param payloadId - Optional payload variant id.
   * @param surfaceTemplateId - Optional surface template id.
   * @param metadata - Optional metadata persisted with the record.
   * @param cooldownMs - Optional explicit cooldown window (ms). Defaults to 7 days.
   */
  async recordDismissal(
    placementId: string,
    payloadId?: string,
    surfaceTemplateId?: string,
    metadata?: RevTurbineImpressionMetadata,
    cooldownMs?: number,
  ): Promise<void> {
    if (this.identifiedUserId === undefined) return; // ST-1416: no user, no history.
    await this.impressionHistory.recordDismissal(
      placementId,
      payloadId,
      surfaceTemplateId,
      metadata,
      cooldownMs,
    );
  }

  /**
   * Record a bare placement click-through — the user clicked the CTA but did
   * not confirm the conversion (e.g. abandoned checkout). Since `0.16.0` a
   * bare click starts **no cooldown**: the record is kept for history only and
   * the placement stays eligible. For a confirmed conversion use
   * {@link recordConversion}.
   *
   * @param placementId - The placement's stable rule_id.
   * @param payloadId - Optional payload variant id.
   * @param surfaceTemplateId - Optional surface template id.
   * @param metadata - Optional metadata persisted with the record.
   * @param _cooldownMs - Ignored since `0.16.0` (a click starts no cooldown); kept so existing calls compile.
   */
  async recordClickThru(
    placementId: string,
    payloadId?: string,
    surfaceTemplateId?: string,
    metadata?: RevTurbineImpressionMetadata,
    _cooldownMs?: number,
  ): Promise<void> {
    if (this.identifiedUserId === undefined) return; // ST-1416: no user, no history.
    await this.impressionHistory.recordClickThru(
      placementId,
      payloadId,
      surfaceTemplateId,
      metadata,
      0,
    );
  }

  /**
   * Record a confirmed conversion — the user completed the CTA action. The
   * record is retained for analytics. Future eligibility is evaluated from
   * the current UserContext and Playbook.
   *
   * @param placementId - The placement's stable rule_id.
   * @param payloadId - Optional payload variant id.
   * @param surfaceTemplateId - Optional surface template id.
   * @param metadata - Optional metadata persisted with the record.
   */
  async recordConversion(
    placementId: string,
    payloadId?: string,
    surfaceTemplateId?: string,
    metadata?: RevTurbineImpressionMetadata,
  ): Promise<void> {
    if (this.identifiedUserId === undefined) return; // ST-1416: no user, no history.
    await this.impressionHistory.recordConversion(
      placementId,
      payloadId,
      surfaceTemplateId,
      metadata,
    );
  }

  /**
   * Return the active user's trial status, derived from their trial
   * instances and the configured reverse-trial rules.
   *
   * @public
   */
  async getTrialStatus(): Promise<RevTurbineTrialContext> {
    const rid = requestId();

    if (this.isLocalOnlyMode()) {
      const resolver = this.localRuntime?.resolvers?.getTrialStatus;
      if (resolver) {
        const status = await resolver();
        this.writeTrialStatus(status);
        await this.evaluateTrialLifecycleTriggers(status);
        this.persistLocalRuntimeState();
        return status;
      }
      // BL-0403: with no resolver, report the trial view placements decide
      // with — an app-supplied `user.trial` / `update({ trial })` included.
      const view = this.resolveTrialView();
      await this.evaluateTrialLifecycleTriggers(view);
      return view;
    }

    // ST-1416: no identified user, no request.
    if (this.identifiedUserId === undefined) return { in_trial: false };

    // ST-1447 (BUG-1470): the hosted control plane has no `/api/sdk/trial-status`
    // route, so the default call is a guaranteed 404. Like `userContext`, only
    // call it when the integrator pointed `trialStatus` at a real endpoint
    // through `custom_endpoints`; otherwise the trial view comes from the
    // Playbook and the context the app supplied.
    if (!this.hasEndpointOverride('trialStatus')) return this.resolveTrialView();

    try {
      const response = await fetch(this.endpointFor('trialStatus', '/api/sdk/trial-status'), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.publicKey}`,
          ...this.tenantHeader(),
          'x-request-id': rid,
        },
        body: JSON.stringify({
          request_id: rid,
          tenant_id: this.tenantId,
          user_id: this.userContext.id,
        }),
      });
      if (!response.ok) return { in_trial: false };
      const data = await response.json();
      const validated = this.validateTrialStatusShape(data);
      this.writeTrialStatus(validated);
      await this.evaluateTrialLifecycleTriggers(validated);
      this.persistLocalRuntimeState();
      return validated;
    } catch {
      return { in_trial: false };
    }
  }

  /**
   * Derive and push the user's trial status from their {@link TrialInstance}
   * records, resolving the matching free/reverse trial rule straight from the
   * initialized RevTurbineConfig's `free_trial_rules` / `reverse_trial_rules`.
   *
   * The config-driven counterpart to {@link setTrialStatus}: instead of the
   * host app pre-deriving a `UserTrialStatus`, the SDK evaluates the tenant's
   * trial rules against the supplied instances via `@revt-eng/core`'s
   * `evaluateTrialStatus` and pushes the result into the local trial context
   * that gates `trial_progress` / `trial_ending` / `trial_ended` /
   * `trial_converted` placements. The same evaluator runs in the Python server
   * SDK, so both decide identically.
   *
   * Requires an initialized Playbook (static mode, or any mode with a
   * config provider). Returns the derived status, or `{ in_trial: false }`
   * when no active trial instance applies.
   *
   * @param instances - The user's trial instance records.
   * @param options - Optional `nowIso` clock pin (defaults to the current
   *   time) and `basePlanHandle` (the base plan a reverse-trial user reverts
   *   to, surfaced as `plan_handle`).
   *
   * @public
   */
  async setTrialInstances(
    instances: readonly TrialInstance[],
    options?: { nowIso?: string; basePlanHandle?: string },
  ): Promise<RevTurbineTrialContext> {
    const playbook = this.getConfiguredPlaybook();
    const nowIso = options?.nowIso ?? new Date().toISOString();
    const { trial } = coreEvaluateTrialStatus({
      ...(playbook?.free_trial_rules !== undefined
        ? { freeTrialRules: playbook.free_trial_rules }
        : {}),
      ...(playbook?.reverse_trial_rules !== undefined
        ? { reverseTrialRules: playbook.reverse_trial_rules }
        : {}),
      instances: instances.map(projectSdkTrialInstance),
      nowIso,
      usageBalances: this.usageBalances,
      ...(options?.basePlanHandle !== undefined ? { basePlanHandle: options.basePlanHandle } : {}),
    });
    const status: RevTurbineTrialContext = trial ?? { in_trial: false };
    this.writeTrialStatus(status);
    await this.evaluateTrialLifecycleTriggers(status);
    this.persistLocalRuntimeState();
    // Ruling D-21: the app just told the SDK about its trials, and without a
    // trial provider (or an explicit `recordTrialRevision` call) not one of
    // them will ever be recorded anywhere. This is the moment the integrator
    // can act on, so it is where the nudge fires — once, at info level.
    if (instances.length > 0) this.noteMissingTrialProviderOnce();
    return status;
  }

  /**
   * Record one app-owned trial-episode revision (plan 276 R-1(b), TASK-13).
   *
   * **Trial execution and ownership stay with your app.** RevTurbine runs no
   * trial, enrols nobody and decides nothing about when a trial ended; it
   * records the fact your app states. Pass the episode's facts — including the
   * `evidence` that proves the revision — and the SDK runs the same pure
   * classifier every RevTurbine port runs, then emits one `trial_revision` on
   * the typed platform lane if, and only if, the evidence supports one.
   *
   * The classifier reads **no clock**. An episode whose scheduled end has
   * merely passed emits nothing and comes back `pending_unknown`: an elapsed
   * deadline proves only that the time passed, never that your app ended
   * anything. Supply `actual_end_at` and an `end_evidence` when it did.
   *
   * In `local_only` mode the SDK makes no server calls, so the fact reaches any
   * registered event consumer and never RevTurbine; the result says
   * `recorded_locally` rather than pretending otherwise.
   *
   * Never throws, and never blocks a decision.
   *
   * @param episode - The episode's facts, as your app holds them.
   * @param labels - Playbook vocabulary that rides along for grouping:
   *   `rule_handle`, `plan_handle`, `trial_type`, `provider_ref`. None of it
   *   affects the classification (plan 276 R-1(c)).
   *
   * @public
   */
  async recordTrialRevision(
    episode: TrialEpisodeFacts,
    labels: TrialRevisionLabels = {},
  ): Promise<TrialRevisionRecordResult> {
    const { classification, payload } = resolveTrialRevision(episode, labels);
    if (!payload) return { status: 'pending_unknown', classification, payload: null };
    await this.emitPlatformEvent('trial_revision', payload);
    return {
      status: this.isLocalOnlyMode() ? 'recorded_locally' : 'recorded',
      classification,
      payload,
    };
  }

  /**
   * Record every revision the registered trial provider currently states.
   *
   * Resolves the `'trial'` domain provider, classifies each episode it returns
   * and records the ones whose evidence supports a revision. An episode that
   * resolves to `pending_unknown` is reported and emits nothing.
   *
   * With **no trial provider registered** this records nothing, logs the
   * one-time notice naming the gap, and returns a single
   * `no_trial_provider` result — never an error (ruling D-21). Call
   * {@link RevTurbineCustomerSdk.recordTrialRevision} directly if you would
   * rather push episodes than have them pulled.
   *
   * @public
   */
  async syncTrialRevisions(labels: TrialRevisionLabels = {}): Promise<TrialRevisionRecordResult[]> {
    const { providers } = await this.resolveEffectiveProviderContext();
    const episodes = providers?.trial?.episodes;
    if (!episodes) {
      this.noteMissingTrialProviderOnce();
      return [{ status: 'no_trial_provider', classification: null, payload: null }];
    }
    const results: TrialRevisionRecordResult[] = [];
    for (const episode of episodes) {
      results.push(await this.recordTrialRevision(episode, labels));
    }
    return results;
  }

  /**
   * Record that a customer account came into existence (plan 276 REQ-3).
   *
   * Requires the account grain, the creation time, the creating act and the
   * evidence that proves it. A **user** signup is not account creation
   * (plan 276 R-2) — emit `user_signed_up` for that; a payload whose `source`
   * names a user-grain act is rejected without emitting, and the result says so.
   *
   * Pass `email_type` (`business` or `personal`) to say what kind of address
   * the creating user signed up with, or pass their `email` and the SDK works
   * it out. Your own `email_type` wins. Only the type is sent; the address
   * never is (ST-1810). With neither, the event carries no email type and
   * analytics reads it as `business`.
   *
   * @public
   */
  async recordAccountCreated(payload: AccountCreatedPayload): Promise<{ recorded: boolean; reason: string | null }> {
    if (USER_GRAIN_SIGNUP_SOURCES.includes(payload.source)) {
      this.emitSdkWarning(
        'recordAccountCreated received a user-grain source; a user signup is not account creation',
        { source_event_type: 'account_created', violation: payload.source },
      );
      return { recorded: false, reason: 'user_grain_signup_is_not_account_creation' };
    }
    // ST-1810: only the email type goes on the wire, never the address.
    await this.emitPlatformEvent('account_created', stampSignupEmailType(payload));
    return { recorded: true, reason: null };
  }

  /**
   * The D-21 nudge: one info-level console line per SDK runtime when trials
   * exist but nothing will record their revisions. Never an error, never a
   * throw, and it changes no decision.
   */
  private noteMissingTrialProviderOnce(): void {
    if (this.trialProviderNoticeShown) return;
    if (this.providerRegistry.has('trial')) return;
    this.trialProviderNoticeShown = true;
    console.info(NO_TRIAL_PROVIDER_NOTICE);
  }

  /**
   * Returns the Playbook snapshot loaded at initialization.
   *
   * Canonical consumers should retain their own Playbook or use
   * {@link normalizeConfigArtifactOrThrow} at their ingestion boundary rather
   * than reading it back out of the SDK.
   */
  getPlaybook(): RevTurbineConfig | undefined {
    return this.getConfiguredPlaybook();
  }

  /**
   * Validate that each configured UI path action has a resolver implementation.
   *
  * By default this validates `localRuntime.playbook.content_ui_paths` (when present)
   * against:
   * - `uiPathResolvers` passed at SDK init
   * - optional `resolvers` passed to this method
   * - CTA handlers from domain providers (`domain: 'cta'`), unless disabled
   *
   * It also validates the CTA paths authored on the Playbook's placements
   * (`open_checkout`, `view_plans`, `extend_trial`, …): each needs a resolver,
   * a server action or a `registerCtaResolver()` entry, except actions the
   * SDK handles: `dismiss`, `snooze`, and `open_rt_placement`. Gaps are reported with
   * `source: 'cta_path'` and the owning `placementId`. The deprecated names
   * `open_checkout_modal` and `navigate_to_plans` count as `open_checkout` and
   * `view_plans`.
   *
   * @public
   */
  async validateUiPathResolvers(
    options: RevTurbineUiPathResolverValidationOptions = {},
  ): Promise<RevTurbineUiPathResolverValidationReport> {
    await this.refreshPlaybookSnapshot();
    const playbook = this.getConfiguredPlaybook();
    const sourceUiPaths = Array.isArray(options.uiPaths)
      ? options.uiPaths
      : (isRecord(playbook) && Array.isArray(playbook.content_ui_paths)
        ? playbook.content_ui_paths
        : []);

    const includeProviderHandlers = options.includeProviderHandlers ?? true;
    const optionResolvers = sanitizeUiPathResolverMap(
      options.resolvers,
      'validateUiPathResolvers(options.resolvers)',
    );
    const mergedResolvers: Record<string, unknown> = { // sdk-ok: type-definition
      ...this.uiPathResolvers,
      ...optionResolvers,
    };

    if (includeProviderHandlers && this.providerRegistry.has('cta')) {
      try {
        const { providers: ctx } = await this.resolveEffectiveProviderContext();
        if (isRecord(ctx?.cta) && isRecord(ctx.cta.handlers)) {
          Object.assign(mergedResolvers, ctx.cta.handlers);
        }
      } catch {
        // Validation should remain best-effort and non-throwing.
      }
    }

    // One vocabulary (BUG-1192): a resolver registered under a deprecated name
    // (`open_checkout_modal`, `navigate_to_plans`) covers its authored name too.
    const resolverKeys = new Set(
      Object.entries(mergedResolvers)
        .filter(([, resolver]) => typeof resolver === 'function')
        .map(([key]) => canonicalCtaActionType(key)),
    );
    const hasResolverFor = (actionType: string): boolean =>
      resolverKeys.has(canonicalCtaActionType(actionType));

    const issues: RevTurbineUiPathResolverValidationIssue[] = [];
    let resolvedUiPaths = 0;

    for (const raw of sourceUiPaths) {
      const uiPath: JsonObject = isRecord(raw) ? raw : {};
      const actionType = typeof uiPath.action_type === 'string'
        ? uiPath.action_type.trim()
        : '';

      if (!actionType) {
        issues.push({
          actionType: 'unknown',
          reason: 'missing_action_type',
          ...(typeof uiPath.id === 'string' ? { uiPathId: uiPath.id } : {}),
          ...(typeof uiPath.name === 'string' ? { name: uiPath.name } : {}),
        });
        continue;
      }

      if (hasResolverFor(actionType)) {
        resolvedUiPaths += 1;
        continue;
      }

      issues.push({
        actionType,
        reason: 'missing_resolver',
        source: 'content_ui_path',
        ...(typeof uiPath.id === 'string' ? { uiPathId: uiPath.id } : {}),
        ...(typeof uiPath.name === 'string' ? { name: uiPath.name } : {}),
      });
    }

    // BUG-1192: placement CTAs dispatch through the same resolver registry, so
    // an authored CTA path with no resolver is a gap too. Built-in placement
    // actions need no app handler; an app server action, an init
    // resolver or an explicit registerCtaResolver() entry all count as covered.
    const ctaRegistry = getDefaultCtaResolverRegistry();
    let totalCtaPaths = 0;
    let resolvedCtaPaths = 0;
    for (const cta of this.authoredPlacementCtas(playbook)) {
      if (cta.path === 'dismiss' || cta.path === 'snooze' || cta.path === 'open_rt_placement') continue;
      totalCtaPaths += 1;
      if (
        hasResolverFor(cta.path)
        || typeof this.serverActions[cta.path] === 'function'
        || ctaRegistry.has(cta.path)
      ) {
        resolvedCtaPaths += 1;
        continue;
      }
      issues.push({
        actionType: cta.path,
        reason: 'missing_resolver',
        source: 'cta_path',
        ...(cta.placementId !== undefined ? { placementId: cta.placementId } : {}),
      });
    }

    const report = {
      valid: issues.length === 0,
      totalUiPaths: sourceUiPaths.length,
      resolvedUiPaths,
      totalCtaPaths,
      resolvedCtaPaths,
      issues,
    };

    if (!report.valid && options.throwOnMissing) {
      const missingActionTypes = report.issues
        .filter((issue) => issue.reason === 'missing_resolver')
        .map((issue) => issue.actionType);
      const missingActionTypeMessage = missingActionTypes.length > 0
        ? ` Missing resolver(s) for action_type: ${Array.from(new Set(missingActionTypes)).join(', ')}.`
        : '';
      throw new Error(
        `[RevTurbine] UI path resolver validation failed with ${report.issues.length} issue(s).${missingActionTypeMessage}`,
      );
    }

    return report;
  }

  /** Every authored placement CTA path in the Playbook, with its owning placement. */
  private authoredPlacementCtas(
    playbook: RevTurbineConfig | undefined,
  ): Array<{ path: string; placementId?: string }> {
    const found: Array<{ path: string; placementId?: string }> = [];
    for (const placement of playbook?.placements ?? []) {
      for (const payload of placement.payloads ?? []) {
        for (const surface of payload.surfaces ?? []) {
          for (const cta of surface.ctas ?? []) {
            if (typeof cta.path !== 'string' || cta.path.length === 0) continue;
            found.push({
              path: cta.path,
              ...(typeof placement.id === 'string' ? { placementId: placement.id } : {}),
            });
          }
        }
      }
    }
    return found;
  }

  /**
   * Init-time `uiPathResolvers` coverage check. A gap used to throw and take
   * the whole app down for what is, in effect, an unwired button; per plan 174
   * Q-2 (= plan 168 Q-2, decided 2026-08-10) it now warns and leaves the
   * affected CTAs on the no-op path — the click is tracked and falls back to
   * `onCtaClick`, nothing else happens. `validateUiPathResolvers({
   * throwOnMissing: true })` remains the strict opt-in.
   */
  private warnOnUiPathResolverCoverageGaps(): void {
    // ST-1447 (BUG-817): a headless/server instance renders no CTA, so a
    // missing resolver is not something its author can or should fix there.
    // Only an instance with a UI surface (a browser) reports the gap.
    if (!isBrowser()) return;
    const playbook = this.getConfiguredPlaybook();
    const uiPaths = isRecord(playbook) && Array.isArray(playbook.content_ui_paths)
      ? playbook.content_ui_paths
      : [];

    if (uiPaths.length === 0) {
      return;
    }

    const missingActionTypes: string[] = [];
    let missingActionTypeCount = 0;

    for (const raw of uiPaths) {
      const uiPath: JsonObject = isRecord(raw) ? raw : {};
      const rawActionType = uiPath['action_type'];
      const actionType = typeof rawActionType === 'string'
        ? rawActionType.trim()
        : '';

      if (!actionType) {
        missingActionTypeCount += 1;
        continue;
      }

      // A resolver under a deprecated name covers its authored name (BUG-1192).
      const covered = Object.entries(this.uiPathResolvers).some(
        ([key, resolver]) => typeof resolver === 'function'
          && canonicalCtaActionType(key) === canonicalCtaActionType(actionType),
      );
      if (!covered) {
        missingActionTypes.push(actionType);
      }
    }

    if (missingActionTypeCount === 0 && missingActionTypes.length === 0) {
      return;
    }

    const dedupedMissingActionTypes = Array.from(new Set(missingActionTypes));
    const details: string[] = [];
    if (dedupedMissingActionTypes.length > 0) {
      details.push(`missing resolvers for action_type: ${dedupedMissingActionTypes.join(', ')}`);
    }
    if (missingActionTypeCount > 0) {
      details.push(`content_ui_paths with missing action_type: ${missingActionTypeCount}`);
    }

    console.warn(
      `[RevTurbine] uiPathResolvers coverage gap: ${details.join('; ')}. ` +
        'Affected CTAs will track the click and fall back to onCtaClick until a resolver is supplied.',
    );
  }

  // Plan 144 TASK-10 — `placement_interaction` is the ONE canonical placement
  // event, discriminated by `interaction_type`. These three convenience methods
  // used to emit standalone `placement_dismissed`/`_snoozed`/`_converted`
  // events, which had no consumer anywhere (plan 144 Q-3); the standalone names
  // are retired.
  //
  /** Route output-addressed callbacks through the canonical interaction/analytics path. */
  private async trackOutputInteraction(
    outputId: string,
    interactionType: 'dismiss' | 'remind_me_later' | 'cta_completed',
    metadata: SdkMetadata = {},
  ): Promise<void> {
    const ref = this.outputPlacementIndex.get(outputId);

    if (!ref) {
      console.warn(
        `[RevTurbine] ${interactionType} for unknown output "${outputId}": no decision from this SDK `
          + 'produced it, so the interaction was reported but no suppression state was written. '
          + 'Pass the `output_id` from a `getPlacementDecision` result on this instance, or call '
          + '`trackTreatmentInteraction` with the placement id directly.',
      );
      await this.emitPlatformEvent('placement_interaction', {
        interaction_type: interactionType,
        payload_id: outputId,
        user_id: this.userContext.id ?? null,
        interaction_at: new Date().toISOString(),
        ...metadata,
      }, { immediate: false });
      return;
    }

    // `trackTreatmentInteraction` emits the canonical event itself, so this must
    // NOT also emit one — that would double-count every interaction.
    await this.trackTreatmentInteraction({
      userId: this.identifiedUserId ?? '',
      placementId: ref.placementId,
      treatmentId: ref.treatmentId,
      interactionType,
      surfaceSlotId: ref.surfaceSlotId,
      surfaceTemplateId: ref.surfaceTemplateId,
      payloadId: outputId,
      experimentId: ref.experimentId,
      variantKey: ref.variantKey,
      // BL-0182. The unknown-output branch above deliberately stamps nothing:
      // no decision from this SDK produced that output, so there is no rule to
      // name and guessing one would be worse than the gap.
      ruleHandle: ref.ruleHandle,
      // Plan 282 TASK-9: the decision and the presentation-time segments the
      // index remembered for this output.
      decisionId: ref.decisionId,
      segmentHandles: ref.segmentHandles,
      segmentIds: ref.segmentIds,
      metadata: ref.decisionId ? { ...metadata, decision_id: ref.decisionId } : metadata,
    });
  }

  /**
   * The Stripe Checkout `revturbine_*` metadata bag for a rendered output
   * (plan 282 REQ-5; research §6.2), keyed by the `output_id` of a decision
   * this SDK produced — what the customer's server passes when it creates the
   * Checkout Session the output's CTA leads to.
   *
   * Pass `metadata` as the session's `metadata` AND as
   * `subscription_data.metadata`. The session copy is what
   * `checkout.session.completed` carries; the subscription copy is what every
   * later `customer.subscription.*` event carries and what each invoice
   * snapshots under `parent.subscription_details.metadata`, so renewals,
   * failures and recoveries stay attributable without a `customers` row. Pass
   * `client_reference_id` as the session's `client_reference_id`, Stripe's own
   * caller-side key, which the identity bridge also reads as the user id.
   *
   * Checkout cannot set Customer metadata inline: if you let Checkout create
   * the Customer, follow up with `customers.update({ metadata })` — see the
   * billing guide.
   *
   * Every value is one this SDK holds; nothing is minted. The user id is the
   * one `identify()` set, as this SDK's own telemetry carries it (an
   * email-shaped id is hashed the same way on every lane, so the purchase
   * joins the click). The account id is present only when an account was
   * identified — never the user-derived fallback. A key the SDK does not hold
   * is absent, not empty.
   *
   * @returns `null` when no decision from this SDK produced `outputId`.
   * @public
   */
  checkoutMetadata(outputId: string): RevTurbineCheckoutMetadata | null {
    const ref = this.outputPlacementIndex.get(outputId);
    if (!ref) return null;

    const identifiedUserId = typeof this.userContext.id === 'string' ? this.userContext.id.trim() : '';
    const userId = identifiedUserId.length > 0 ? redactIdentityField(identifiedUserId).value : undefined;
    const account = this.resolveAccountIdentity();

    const metadata: RevTurbineCheckoutMetadataBag = {
      revturbine_output_id: outputId,
      revturbine_placement_id: ref.placementId,
      ...(ref.chain ? {
        revturbine_origin_output_id: ref.chain.origin_output_id,
        ...(ref.chain.origin_placement_id ? { revturbine_origin_placement_id: ref.chain.origin_placement_id } : {}),
        ...(ref.chain.origin_decision_id ? { revturbine_origin_decision_id: ref.chain.origin_decision_id } : {}),
      } : {}),
      ...(userId ? { revturbine_user_id: userId } : {}),
      ...(account.fallback ? {} : { revturbine_account_id: account.value }),
      ...(ref.decisionId ? { revturbine_decision_id: ref.decisionId } : {}),
      ...(ref.ruleHandle ? { revturbine_rule_id: ref.ruleHandle } : {}),
      ...(ref.targetPlanHandle ? { revturbine_plan_handle: ref.targetPlanHandle } : {}),
    };

    return {
      ...(userId ? { client_reference_id: userId } : {}),
      metadata,
    };
  }

  /**
   * Suppress a decision's placement for its authored dismiss cooldown.
   * Terminal for the window: `getPlacementDecision` will not return it again
   * until the cooldown lapses.
   *
   * @public
   */
  async dismiss(outputId: string): Promise<void> {
    await this.trackOutputInteraction(outputId, 'dismiss');
  }

  /**
   * Suppress a decision's placement for a "remind me later" window —
   * `seconds` overrides the authored default.
   *
   * @public
   */
  async snooze(outputId: string, seconds?: number): Promise<void> {
    await this.trackOutputInteraction(outputId, 'remind_me_later',
      seconds === undefined ? {} : { remind_after_seconds: seconds });
  }

  /**
   * Record a confirmed CTA completion, then reload the UserContext so every
   * mounted surface re-decides against the plan the user just converted to.
   *
   * Conversion is **not** a suppression: it writes no cooldown and no permanent
   * retirement (spec §"interaction" table; Kent's plan 254 D-9 ruling). What
   * makes a converted upgrade banner leave the screen is the user no longer
   * matching it — so a conversion that did not refresh the context left the
   * placement mounted until something else happened to re-resolve it. Kent,
   * 2026-09-25 (BL-0004): *"Converting should trigger a reloading of UserContext
   * with the new plan/billing state the user has converted to."*
   *
   * Ordering, and why it is this way round:
   *
   * 1. The interaction is recorded (analytics + attribution), as before.
   * 2. **Optimistically**, locally: when the converted output's CTA names a
   *    target plan (`cta_path.plan_handle`), the held context moves to that plan
   *    immediately. Billing truth arrives by Stripe webhook, so
   *    `GET /api/sdk/client-context` can still report the OLD plan for seconds
   *    after a successful checkout — waiting for it would leave the upgrade
   *    prompt on screen exactly when the user has just paid.
   * 3. Subscribers are notified either way — a conversion whose CTA names no
   *    plan still re-decides mounted slots and re-checks mounted gates, which is
   *    what turns a plan change the host applied itself into a re-render.
   * 4. **Then** the server refresh (`fetchClientContext()`), which overlays the
   *    RevTurbine-authoritative trial / billing-health / plan fields and
   *    notifies again if it changed anything. It is best-effort and never
   *    throws, so awaiting it cannot fail a conversion; with no client-session
   *    minter configured it is a no-op and the optimistic state stands.
   *
   * Mounted `PlacementController`s re-decide and mounted `EntitlementGate`s
   * re-check through their `watchUserContext()` subscriptions — which the React
   * bindings attach for you. Re-resolution emits the normal lifecycle events
   * once per final decision; the transient states emit nothing.
   * `PlacementController.ctaComplete()` is unchanged and remains the
   * component-level path.
   *
   * @public
   */
  async convert(outputId: string): Promise<void> {
    await this.trackOutputInteraction(outputId, 'cta_completed');
    await this.reloadUserContextAfterConversion(outputId);
  }

  /**
   * The BL-0004 post-conversion context reload: optimistic local plan move,
   * then the server refresh. See {@link convert} for the ordering rationale.
   */
  private async reloadUserContextAfterConversion(outputId: string): Promise<void> {
    const targetPlanHandle = this.outputPlacementIndex.get(outputId)?.targetPlanHandle;

    if (targetPlanHandle && targetPlanHandle !== this.userContext.plan_handle) {
      this.pendingConversionPlan = { from: this.userContext.plan_handle, to: targetPlanHandle };
      this.applyUserContextPatch({
        plan_handle: targetPlanHandle,
        plan: { handle: targetPlanHandle, name: this.planNameForHandle(targetPlanHandle) },
      });
    } else {
      // No plan move to make locally, but the conversion still has to reach
      // mounted surfaces: the host may have changed the plan itself, and a
      // re-decide against the unchanged context is the honest answer either way.
      this.notifyUserContextChanged();
    }

    await this.fetchClientContext();
  }

  /**
   * Keep a stale server plan from undoing an optimistic conversion (BL-0004).
   *
   * Billing truth arrives by Stripe webhook, so a `client-context` read that
   * races the webhook reports the PRE-conversion plan — and the server plan
   * deliberately overlays the app-supplied one (plan 179 TASK-1), so applying
   * that read verbatim would put the upgrade prompt straight back on screen
   * seconds after the user paid.
   *
   * So while a conversion is pending, a server plan equal to the plan converted
   * AWAY from is dropped — only the plan fields, never the trial or billing-health
   * signals, which are authoritative regardless. Any other value (the new plan,
   * or a third one the user was moved to out-of-band) clears the pending state
   * and applies, so this can suppress at most the one value it was created for
   * and cannot outlive the lag it exists to cover.
   */
  private dropStalePostConversionPlan(
    patch: Partial<HeldUserContext>,
  ): Partial<HeldUserContext> {
    const pending = this.pendingConversionPlan;
    if (!pending) return patch;
    if (patch.plan_handle === undefined) return patch;
    if (patch.plan_handle !== pending.from) {
      this.pendingConversionPlan = undefined;
      return patch;
    }
    const { plan_handle: _planHandle, plan: _plan, ...rest } = patch;
    return rest;
  }

  /**
   * The display name the loaded Playbook gives a plan handle, else the handle.
   * Keeps an optimistic plan move from putting a raw handle in front of a user
   * when the Playbook already knows the plan's name.
   */
  private planNameForHandle(handle: string): string {
    const plans = this.getConfiguredPlaybook()?.plans ?? [];
    for (const plan of plans) {
      if (plan.unique_handle === handle && typeof plan.name === 'string' && plan.name.length > 0) {
        return plan.name;
      }
    }
    return handle;
  }

  /**
   * Emit a canonical trigger event. There is no in-SDK consumer that matches
   * on trigger names — the shipped behavior is ingest to `events_clickstream`
   * only (plan 250's wire/consumer matrix); a decision-engine placement
   * trigger matches `trigger.slot_id` against registered slots, not this
   * event's name.
   *
   * Convenience wrapper over {@link emitSemantic} that constrains the event
   * name to {@link RevTurbineTriggerEvent} and attaches standard context
   * (user_id, plan, timestamp) automatically.
   *
   * **Three trigger names land namespaced on the wire.** This rides the
   * generic emit lane, which prefixes `clickstream_` to any name the platform
   * taxonomy already declares — the rule that stops a client forging a
   * first-party fact by naming an event after one. `trial_expired`,
   * `payment_failed` and `feature_gated` collide, so they are stored as
   * `clickstream_trial_expired`, `clickstream_payment_failed` and
   * `clickstream_feature_gated`. Query those names, not the raw ones. The
   * remaining triggers are unaffected, and the platform's own versions of the
   * three are emitted first-party through the typed surface. Pinned by
   * `trigger-namespacing-parity.test.ts` (plan 231 REQ-4).
   *
   * @example
   * ```ts
   * await sdk.emitTrigger('usage_limit_approaching', { usage_percent: 85, threshold: 80 });
   * await sdk.emitTrigger('trial_expiring', { days_remaining: 2 });
   * // stored as `clickstream_feature_gated` — see the collision note above
   * await sdk.emitTrigger('feature_gated', { feature: 'advanced_automation' });
   * ```
   *
   * @public
   * @deprecated Use moment() for safe presentation opportunities, or track() for analytics.
   */
  async emitTrigger(
    trigger: RevTurbineTriggerEvent,
    payload?: RevTurbineTriggerPayload,
    options?: RevTurbineEventOptions,
  ): Promise<void> {
    await this.emitSemantic(trigger, {
      ...payload,
      user_id: this.userContext.id ?? null,
      plan_handle: this.userContext.personalization?.plan_name ?? null,
      triggered_at: new Date().toISOString(),
      source: 'sdk',
    }, options);
  }

  async trackEvent(name: string, data?: SdkEventProperties): Promise<void> {
    await this.capture(name, data ?? {});
  }

  /**
   * Identify the current user and (optionally) supply their context.
   *
   * Accepts the canonical {@link IdentifyContextInput} — recognized by the
   * presence of `account_id` / `email` / `plan` / `plan_handle` / `usage` /
   * `entitlements` / `custom` — or a legacy plain-traits object, which is
   * stored under `custom` unchanged. `plan_handle` is THE plan matching
   * identity (the plan's `unique_handle`, plan 191 REQ-1); the `plan` object
   * is display metadata and never participates in matching, and nothing in
   * `custom` ever drives plan resolution (REQ-2).
   *
   * Guardrails: an empty id rejects the call; an email-shaped id warns in dev
   * (ids stay opaque — pass emails as `{ email }`); unrecognized top-level
   * keys are named in a dev warning instead of being dropped or routed
   * silently. Legacy-traits behavior is unchanged beyond the diagnostic.
   *
   * `account_id` is OPTIONAL. Identify no account and every event this SDK
   * emits carries `user-fallback:<user_id>` instead — the acting user's id
   * behind the {@link FALLBACK_ACCOUNT_ID_PREFIX} namespace marker, never a
   * bare user id (BL-0117, Kent's D-13). `events_clickstream.account_id` and
   * `placement_presentations.account_id` are the join keys
   * `monetization_funnel` matches accounts on, so the prefix is what lets the
   * warehouse keep a fabricated key out of an account denominator instead of
   * counting it as a real account. Identify an account when you have one.
   *
   * @example
   * ```ts
   * rt.identify('user_123', { plan_handle: 'pro' }); // THE matching identity
   * rt.identify('user_123', { plan_handle: 'pro', plan: { handle: 'pro', name: 'Professional' } });
   * ```
   *
   * @public
   */
  identify<T extends IdentifyContextInput>(userId: string, context?: Exact<IdentifyContextInput, T>): void {
    if (!hasValue(userId)) {
      // The same refusal and the same typed diagnostic as an init without a
      // user (ST-1416). The call is ignored, so a previously identified user
      // stays identified.
      this.reportUserRequired('identify');
      return;
    }
    // An explicit identity wins over a user promise still pending.
    this.pendingUserToken = undefined;
    this.settlePendingUser?.();
    warnOnEmailShapedIdentity('user id', userId);
    // BL-0131 (D-19): `account_id` is the OTHER identity key, and the one the
    // account-map joins are built from, so an email there is at least as
    // consequential as one in `user_id` — and until now it was the silent case.
    const accountIdInput = isRecord(context) ? context.account_id : undefined;
    if (typeof accountIdInput === 'string') {
      warnOnEmailShapedIdentity('account_id', accountIdInput);
    }
    const previousContext = this.userContext;
    // BL-0417: identifying a DIFFERENT user without a reset must not carry the
    // previous user's trial or usage into this one's decisions.
    const switchedUser = this.isIdentifiedUserSwitch(userId);
    if (switchedUser) this.dropPreviousUserState();
    // Plan 191 REQ-3 (Q-2 ruling): there is no legacy traits overload — a
    // plain traits object no longer routes into `custom` silently. Free-form
    // values are passed explicitly under `custom`. Unrecognized keys are
    // stripped and reported (prod-visible, once per session) rather than
    // dropped invisibly: TypeScript rejects them at compile time via
    // {@link Exact}, but plain-JS callers get no such guard.
    const ctx = (isRecord(context) ? context : {}) as IdentifyContextInput;
    if (isRecord(context)) {
      const unmerged = Object.keys(context).filter((key) => !RECOGNIZED_IDENTIFY_KEY_SET.has(key));
      this.reportServerAssignedContextKeys(
        'identify',
        unmerged.filter((key) => SERVER_ASSIGNED_USER_CONTEXT_KEY_SET.has(key)),
      );
      this.reportUnrecognizedContextKeys(
        'identify',
        unmerged.filter((key) => !SERVER_ASSIGNED_USER_CONTEXT_KEY_SET.has(key)),
        RECOGNIZED_IDENTIFY_KEYS,
      );
    }

    this.noteAppSuppliedValues(ctx);
    if (ctx.usage) {
      this.usageBalances = { ...this.usageBalances, ...usageAmountsFromEntries(ctx.usage) };
    }
    // `plan_handle` is THE plan matching identity (plan 191 Q-1/REQ-1); the
    // `plan` object is display metadata and never participates in matching.
    // The SDK writes nothing into `custom` for its own semantics (REQ-2) —
    // that namespace belongs to the customer.
    this.userContext = this.mergeUserContext({
      id: userId,
      account_id: ctx.account_id,
      email: ctx.email,
      email_type: ctx.email_type,
      plan_handle:
        typeof ctx.plan_handle === 'string' && ctx.plan_handle.trim() !== ''
          ? ctx.plan_handle.trim()
          : undefined,
      plan: ctx.plan,
      usage: ctx.usage,
      addons: ctx.addons,
      entitlements: ctx.entitlements,
      custom: ctx.custom,
      personalization: ctx.personalization,
    }, 'identify');
    const emailTypeChanged = this.captureEmailTypeIntent(ctx);
    this.recalculateDerivedUsageTraits();
    this.markSegmentsDirtyFromContextChange(previousContext, this.userContext);
    // ST-1416: user-scoped storage follows the identified user. Moving to a
    // different id (including from "no user" after a reset) drops the previous
    // user's in-memory copies and reads the new user's.
    if (previousContext.id !== userId) this.rehydrateUserScopedStorage();
    this.decisionCache.clear();
    this.persistDecisionCache();
    this.persistLocalRuntimeState();
    // Switch impression history to the new user and re-hydrate retired cache.
    this.impressionHistory.setUserId(userId);
    void this.impressionHistory.hydrate();
    // The first valid id after an init that had none starts the user-scoped
    // runtime (storage, Playbook load, telemetry) that init withheld.
    this.startUserRuntime();
    // A client-session token is minted FOR a specific user, so a DIFFERENT
    // identity invalidates the held one and re-mints (plan 191 REQ-5); a reset
    // drops it too. Identifying the session's first user, or the same user
    // again, keeps the held (or in-flight) token and only refreshes the
    // context — init used to mint twice: once from the constructor and once
    // from `initRevTurbine({ user })`'s identify.
    if (switchedUser) {
      this.remintClientContextForSwitch();
    } else {
      this.autoFetchClientContext(emailTypeChanged);
    }
    // A pending optimistic conversion belongs to the identity that converted
    // (BL-0004) — carrying it across an identify would suppress the new user's
    // real plan.
    this.pendingConversionPlan = undefined;
    // Only the customer's own `custom` map is observed (plan 114 TASK-4); the
    // legacy traits-as-custom path is gone (plan 191 Q-2).
    this.emitObservedContextFields(ctx.custom);
    this.notifyUserContextChanged();
  }

  /**
   * Sign the current user out: clear their context and user-scoped state. The
   * SDK then has no identified user, so it is disabled (no requests, no
   * evaluation, fallbacks only) until the next {@link identify}. There is no
   * anonymous user to fall back to. Also available as the advertised
   * {@link reset} alias.
   *
   * @public
   */
  resetIdentity(): void {
    // A sign-out supersedes a user promise still pending.
    this.pendingUserToken = undefined;
    this.clearAllUserState({ reinfer: true });
  }

  /**
   * Hard-reset the user context to a blank slate — removes EVERY user-context
   * value (`id`, `plan`, `email`, `account_id`, `custom`, `usage`,
   * `entitlements`, `personalization`) plus usage balances, and clears the
   * decision cache, interaction state, and impression history.
   *
   * Unlike {@link resetIdentity} (a sign-out that re-infers user traits
   * when the `inferUser` policy is on), this performs **no** inference, so the
   * resulting context is guaranteed empty. Mostly for demo / fixture flows that
   * reset cleanly between scenarios.
   *
   * @example
   * // Between demo personas:
   * rt.resetUserContext();
   * rt.identify('demo_pro', { plan_handle: 'pro' });
   */
  resetUserContext(): void {
    this.clearAllUserState({ reinfer: false });
  }

  /**
   * Shared teardown for {@link resetIdentity} / {@link resetUserContext}:
   * blanks the user context and usage balances, recomputes derived traits, and
   * clears the decision cache, interaction state, and impression history.
   * `reinfer` controls whether user traits are re-inferred (sign-out) or
   * the context is left fully empty (hard reset).
   */
  private clearAllUserState({ reinfer }: { reinfer: boolean }): void {
    this.resetEmailTypeSync();
    const previousContext = this.userContext;
    this.userContext = {
      usage: {},
      ...(reinfer && this.policy.inferUser ? inferUserContext() : {}),
      id: undefined,
      custom: {},
      entitlements: {},
      personalization: {},
    };
    this.usageBalances = {};
    this.appValueReceivedAt.clear();
    // BL-0417: so is the SDK-held trial status (server-derived / hydrated) and
    // which trial source was newest — the next user starts with no trial.
    this.clearTrialState();
    // BL-0004: the pending optimistic conversion is this user's, not the next one's.
    this.pendingConversionPlan = undefined;
    // The client-session token was minted for the signed-out user; the next
    // identify mints a fresh one.
    this.clientContextToken = undefined;
    this.clientContextGeneration += 1;
    this.recalculateDerivedUsageTraits();
    this.markSegmentsDirtyFromContextChange(previousContext, this.userContext);
    this.decisionCache.clear();
    this.interactionState.clear();
    // User-scoped storage is keyed by the user that just left (ST-1416); the
    // in-memory copies go with them. The stored copies stay for that user's
    // next session — with no identified user the persist calls below are no-ops.
    this.outputPlacementIndex.clear();
    this.presentationCapsByKey.clear();
    this.qualifierEpisodes.clear();
    this.appDrawnWinners.clear();
    this.unreportedAppDrawnDecisions.clear();
    this.persistDecisionCache();
    this.persistInteractionState();
    this.persistLocalRuntimeState();
    // No identified user remains, so impression history holds no user either
    // (ST-1416): it is detached from the previous user and not re-hydrated.
    // The next `identify()` attaches and hydrates it for the new user.
    this.impressionHistory.setUserId('');
    // A sign-out is the most consequential context change there is — a mounted
    // gate must not keep rendering the signed-out user's entitlements.
    this.notifyUserContextChanged();
  }

  // ── Advertised hero-API aliases (plan 84) ──────────────────────────────────
  // Thin, additive aliases for the friendly verb surface in the SDK
  // developer-experience spec (§3 table / §5 happy path). They delegate to the
  // canonical methods above; the canonical names remain fully supported.

  /**
   * Check whether the user can do something — the advertised alias of
   * {@link checkEntitlement}. Returns the rich {@link EntitlementResult}
   * (`allowed`, `status`, `reason`, and `limit`/`used`/`remaining` for
   * limit-bearing entitlements). This client check is a UX convenience — for
   * billing-critical or abuse-sensitive actions, re-run the same check on your
   * server before granting access.
   *
   * @example
   * const access = await rt.can('generate_image');
   * if (!access.allowed) showUpgrade();
   *
   * @public
   */
  can(handle: string, context?: RevTurbineEntitlementContext): Promise<EntitlementResult> {
    return this.checkEntitlement(handle, context);
  }

  /** @internal Subscribe a mounted UI adapter to action gates that need a presentation. */
  onActionGate(listener: (handle: string, status: 'denied' | 'limited') => void): () => void {
    this.actionGateListeners.add(listener);
    return () => { this.actionGateListeners.delete(listener); };
  }

  /**
   * Gate an action behind an entitlement — the advertised `gate(action, fn)` verb.
   * Checks the entitlement for `action`; if allowed, runs `fn` and returns its
   * result; otherwise does NOT run `fn` and returns the entitlement so the caller
   * can surface a paywall (e.g. render an `<RTSlot>`). See {@link RevTurbineGateResult}.
   *
   * @example
   * const gated = await rt.gate('export_pdf', () => exportPdf());
   * if (!gated.ran) openPaywall(gated.entitlement);
   *
   * @public
   */
  async gate<T>(
    action: string,
    fn: () => T | Promise<T>,
    context?: RevTurbineEntitlementContext,
    emitAction?: (name: string, data: SdkEventProperties, lane: 'track' | 'moment') => void,
  ): Promise<RevTurbineGateResult<T>> {
    // Active gate sequence (plan 144 TASK-10/14): a user-invoked gate emits
    // `gate_attempted`, then `gate_allowed` or `gate_denied` — distinct from the
    // passive `gate_evaluated` a rendered <Gate> emits. The React `useGatedAction`
    // delegates here rather than forking this sequence. Best-effort.
    void this.emitPlatformEvent('gate_attempted', { entitlement_handle: action }, { immediate: false });
    const entitlement = await this.checkEntitlement(action, context);
    if (!entitlement.allowed || entitlement.status === 'limited') {
      for (const listener of this.actionGateListeners) {
        try { listener(action, entitlement.allowed ? 'limited' : 'denied'); }
        catch { warnInDevelopmentBuild('Unable to present the action gate.'); }
      }
    }
    if (entitlement.allowed) {
      // BL-0062 (gap G3): name the rule that granted, not merely that
      // something did. `checkEntitlement` now returns it — scaffold's §2.6.5
      // selection used to drop the winner after using its fields.
      void this.emitPlatformEvent(
        'gate_allowed',
        { entitlement_handle: action, rule_handle: entitlement.rule_handle ?? null },
        { immediate: false },
      );
      const emit = emitAction ?? ((name: string, data: SdkEventProperties, lane: 'track' | 'moment') => {
        if (lane === 'moment') this.moment(name, data);
        else void this.track(name, data).catch(() => {});
      });
      emit(`${action}_started`, {}, 'track');
      try {
        const result = await fn();
        emit(`${action}_completed`, {}, 'moment');
        return { ran: true, result, entitlement };
      } catch (error) {
        emit(`${action}_failed`, { error_category: categorizeActionError(error) }, 'track');
        throw error;
      }
    }
    void this.emitPlatformEvent(
      'gate_denied',
      {
        entitlement_handle: action,
        reason: entitlement.reason ?? null,
        // BL-0062: null on the identity-shaped denials (`no_plan_identity`,
        // `no_matching_entitlement_rule`) and on the fail-closed
        // SDK-disabled path — in each of those no rule matched at all, which
        // is a different fact from "a rule denied you".
        rule_handle: entitlement.rule_handle ?? null,
      },
      { immediate: false },
    );
    return { ran: false, entitlement };
  }

  /**
   * Track an event — the advertised alias of {@link trackEvent}. Powers
   * analytics, frequency caps, attribution, and experiments.
   *
   * Identity comes from the active user context ({@link identify} /
   * {@link setUserContext}). `account_id` carries the identified account when
   * there is one and the labelled fallback `user-fallback:<user_id>` when there
   * is not — never a bare, unlabelled user id (BL-0117, Kent's D-13).
   *
   * @example
   * rt.track('ai_generation_completed', { credits: 3 });
   *
   * @public
   */
  track(name: string, data?: SdkEventProperties): Promise<void> {
    return this.trackEvent(name, data);
  }

  /** Subscribe to the shared one-minute cadence for time-sensitive qualifiers. */
  onQualifierTick(listener: () => void): () => void {
    this.qualifierListeners.add(listener);
    if (!this.qualifierTimer) {
      this.qualifierTimer = setInterval(() => {
        for (const refresh of [...this.qualifierListeners]) {
          try { refresh(); } catch { warnInDevelopmentBuild('A slot could not refresh its qualifiers.'); }
        }
      }, 60_000);
    }
    return () => {
      this.qualifierListeners.delete(listener);
      if (!this.qualifierListeners.size) {
        clearInterval(this.qualifierTimer);
        this.qualifierTimer = undefined;
      }
    };
  }

  /** Subscribe a mounted inline or overlay slot to safe presentation moments. */
  onMoment(listener: (name?: string, excludedFollowOn?: string) => void): () => void {
    this.momentListeners.add(listener);
    return () => { this.momentListeners.delete(listener); };
  }

  private notifyMomentListeners(momentName?: string, excludedFollowOn?: string): void {
    for (const listener of [...this.momentListeners]) {
      try {
        if (excludedFollowOn) listener(momentName, excludedFollowOn);
        else listener(momentName);
      } catch {
        warnInDevelopmentBuild('A slot could not evaluate the moment.');
      }
    }
  }

  /**
   * Tell mounted slots that now is safe to present and record one marked track
   * event. With no mounted slots the event is still sent for moment discovery.
   * @public
   */
  moment(name?: string, properties?: SdkEventProperties): void {
    this.emitMoment(name, properties, 'app');
  }

  /** @internal The single mounted overlay modal lane consumes follow-on decisions. */
  onChainedPlacement(listener: (decision: RevTurbineChainedPlacementDecision, moment: string) => void): () => void {
    this.chainedPlacementListeners.add(listener);
    return () => { this.chainedPlacementListeners.delete(listener); };
  }

  private emitMoment(
    name: string | undefined,
    properties: SdkEventProperties | undefined,
    source: 'app' | 'revturbine',
    excludedFollowOn?: string,
  ): void {
    if (this.disposed) return;
    const momentName = name ? namespacePlatformCollision(normalizeEventType(name)) : undefined;
    const playbook = isDevelopmentBuild() && momentName ? this.getConfiguredPlaybook() : undefined;
    if (playbook?.placements && !playbook.placements.some(placement => placement.moment?.type === 'named'
      && placement.moment.names.includes(momentName ?? ''))) {
      warnInDevelopmentBuild('No placement in the current Playbook uses this named moment.');
    }
    if (!this.momentListeners.size) warnInDevelopmentBuild('A moment was sent with no mounted inline or overlay slot.');
    this.notifyMomentListeners(momentName, excludedFollowOn);
    const marker = momentName || 'rt_moment';
    const marked = { ...properties, moment: marker, moment_source: source };
    this.markedMomentProperties.add(marked);
    void this.track(marker, marked).catch(() => {});
  }

  /**
   * Patch the session-bound user context — the advertised `update(patch)` verb.
   * Accepts every session-scoped {@link RevTurbineUserContext} field except the
   * identity handle `id` (see {@link RevTurbineUpdateInput}); to (re)establish
   * identity use {@link identify}.
   *
   * `usage` routes through {@link updateUsage} (absolute balances + usage
   * threshold-crossing events); every other recognized field routes through
   * {@link setUserContext}, which merges with upsert semantics — an omitted field
   * never clobbers a previously-set value. Both stores are updated independently,
   * so `update({ plan, usage })` applies each without interference. Keys outside
   * the recognized set are dropped with a dev-only warning — they never reach
   * the context, and `update({ <handle>: n })` is not a usage report.
   *
   * @example
   * // Bump reported usage:
   * rt.update({ usage: { generations: 25 } });
   *
   * @example
   * // Reflect a plan change and new traits in one call (identity unchanged):
   * rt.update({ plan_handle: 'pro', custom: { role: 'admin' } });
   *
   * @public
   */
  update<T extends RevTurbineUpdateInput>(patch: Exact<RevTurbineUpdateInput, T>, options?: { moment?: boolean }): void {
    const { usage, ...context } = (patch ?? {}) as RevTurbineUpdateInput;
    // Non-usage session fields (plan / email / custom / entitlements /
    // personalization / trial / billing signals / tiers / …) merge through the
    // same path as setUserContext — filtered to the recognized key set, so a JS
    // caller's junk key (the docs-taught bare entitlement handle) warns instead
    // of polluting the context. Skip the merge (and its segment re-evaluation)
    // when the patch carries no recognized context fields.
    const recognized = Object.entries(context).filter(([key]) => RECOGNIZED_UPDATE_KEY_SET.has(key));
    const unmerged = Object.keys(context).filter((key) => !RECOGNIZED_UPDATE_KEY_SET.has(key));
    // Server-assigned keys (D-36, BL-0352) are never in the recognized set;
    // they get their own diagnostic naming the backend as the writer.
    this.reportServerAssignedContextKeys(
      'update',
      unmerged.filter((key) => SERVER_ASSIGNED_USER_CONTEXT_KEY_SET.has(key)),
    );
    this.reportUnrecognizedContextKeys(
      'update',
      unmerged.filter((key) => !SERVER_ASSIGNED_USER_CONTEXT_KEY_SET.has(key)),
      RECOGNIZED_UPDATE_KEYS,
      'A bare entitlement handle is not a usage report — use update({ usage: { <unit>: n } }); ' +
        'to (re)establish identity use identify().',
    );
    if (recognized.length > 0) {
      // Annotated (not cast) so setUserContext's Exact<> infers T as the
      // declared shape; the entries are already filtered to recognized keys.
      const patch: RevTurbineUserContext = Object.fromEntries(recognized);
      this.setUserContext(patch);
    }
    // Usage keeps the dedicated balances path so the original `update({ usage })`
    // contract — absolute Record<string, number> + threshold crossings — is preserved.
    if (usage) this.updateUsage(usage);
    if (options?.moment) this.moment();
  }

  /**
   * Clear the current user — the advertised alias of {@link resetIdentity}
   * (e.g. on sign-out).
   *
   * @public
   */
  reset(): void {
    this.resetIdentity();
  }

  onRouteChange(change: { path: string; title?: string; tags?: string[] }): void {
    this.setPageContext({
      url: `${isBrowser() ? window.location.origin : ''}${change.path}`,
      title: change.title,
      tags: change.tags,
    });

    this.notifyMomentListeners();
    // @revturbine-graph source:revturbine-sdk-internal:web-sdk/customer-side.ts#routerPageView
    void this.capture('page_view', {
      source: 'router_auto_track',
      path: change.path,
    });
  }
}

/**
 * Initialize the synchronous RevTurbine core SDK.
 *
 * Available as `window.RevTurbine.init()` for non-module environments.
 * The package entrypoints expose the asynchronous session initializer instead:
 * `const session = await initRevTurbine(options); const sdk = session.sdk;`.
 *
 * @param options - SDK initialization options
 * @returns A configured SDK instance
 *
 * @example
 * ```ts
 * const sdk = window.RevTurbine?.init({
 *   publicKey: 'rtk_…',
 *   mode: 'snippet',
 *   // Required: the user the Playbook is evaluated for. Initialise after login.
 *   user: { id: 'user_123' },
 * });
 * ```
 */
export function initRevTurbine<T extends RevTurbineInitInputOptions>(
  options: T & ExactInitOptions<T>,
): RevTurbineCustomerSdk {
  const normalizedOptions = normalizeInitOptions(options);
  const sdk = new RevTurbineCustomerSdk(normalizedOptions);

  if (!normalizedOptions.provider) {
    return sdk;
  }

  const resolveProvider = (
    candidate: RevTurbineSdkProvider | RevTurbineProviderFactory,
    chainIndex: number,
  ): RevTurbineSdkProvider | null => {
    try {
      return typeof candidate === 'function'
        ? candidate(normalizedOptions)
        : candidate;
    } catch (error) {
      console.warn(`[RevTurbine] Provider factory failed at chain index ${chainIndex}.`, error);
      return null;
    }
  };

  const providerChain = [
    resolveProvider(normalizedOptions.provider, 0),
    ...(normalizedOptions.providerFallbacks ?? []).map((candidate, index) => resolveProvider(candidate, index + 1)),
  ].filter((candidate): candidate is RevTurbineSdkProvider => candidate !== null);

  if (providerChain.length === 0) {
    sdk.disableForProviderFailure('provider_factory_chain_failed');
    return sdk;
  }

  const executeProviderChain = async <T>(
    methodName: 'getPlacement' | 'checkEntitlement' | 'persistPlacementTypes',
    args: unknown[], // sdk-ok: boundary-parse
    originalCall: () => Promise<T>,
  ): Promise<T> => {
    const attemptedProviders: number[] = [];

    for (let index = 0; index < providerChain.length; index += 1) {
      const candidate = providerChain[index];
      const method = candidate[methodName];
      if (!method) {
        continue;
      }

      attemptedProviders.push(index);
      try {
        return await (method as (...values: unknown[]) => Promise<T>)(...args); // sdk-ok: boundary-parse
      } catch (error) {
        const nextFallback = providerChain.slice(index + 1).some((next) => typeof next[methodName] === 'function');
        if (index === 0 && nextFallback) {
          console.warn(`[RevTurbine] Primary provider ${methodName} failed; trying configured fallbacks.`, error);
        } else {
          console.warn(`[RevTurbine] Provider ${methodName} failed at chain index ${index}.`, error);
        }
      }
    }

    if (attemptedProviders.length === 0) {
      return originalCall();
    }

    sdk.disableForProviderFailure(`provider_${methodName}_chain_failed`);
    return originalCall();
  };

  const originalGetPlacement = sdk.getPlacement.bind(sdk);
  const originalCheckEntitlement = sdk.checkEntitlement.bind(sdk);
  const originalPersistPlacementTypes = sdk.persistPlacementTypes.bind(sdk);
  const originalIdentify = sdk.identify.bind(sdk);

  sdk.getPlacement = async (config: RevTurbinePlacementRequestConfig) => (
    executeProviderChain('getPlacement', [config], () => originalGetPlacement(config))
  );

  sdk.checkEntitlement = async (handle: string, context?: RevTurbineEntitlementContext) => (
    executeProviderChain('checkEntitlement', [handle, context], () => originalCheckEntitlement(handle, context))
  );

  sdk.persistPlacementTypes = async (types: RevTurbinePlacementTypeEntity[]) => (
    executeProviderChain('persistPlacementTypes', [types], () => originalPersistPlacementTypes(types))
  );

  sdk.identify = (userId: string, context?: IdentifyContextInput) => {
    // ST-1416: a blank id is refused before any provider sees it, with the
    // same diagnostic as the SDK's own identify.
    if (!hasValue(userId)) {
      originalIdentify(userId, context);
      return;
    }
    let attempted = 0;
    for (let index = 0; index < providerChain.length; index += 1) {
      const candidate = providerChain[index];
      if (!candidate.identify) {
        continue;
      }
      attempted += 1;
      try {
        candidate.identify(userId, context);
        return;
      } catch (error) {
        const nextFallback = providerChain.slice(index + 1).some((next) => typeof next.identify === 'function');
        if (index === 0 && nextFallback) {
          console.warn('[RevTurbine] Primary provider identify failed; trying configured fallbacks.', error);
        } else {
          console.warn(`[RevTurbine] Provider identify failed at chain index ${index}.`, error);
        }
      }
    }

    if (attempted > 0) {
      sdk.disableForProviderFailure('provider_identify_chain_failed');
      originalIdentify(userId, context);
      return;
    }

    originalIdentify(userId, context);
  };

  return sdk;
}

const LOCAL_ONLY_INIT_DEFAULTS: Pick<RevTurbineInitOptions, 'tenantId' | 'publicKey' | 'endpoint' | 'mode'> = {
  tenantId: 'local',
  publicKey: 'local-only',
  endpoint: 'https://api.revturbine.local',
  mode: 'react',
};

function hasValue(input: unknown): input is string { // sdk-ok: boundary-parse
  return typeof input === 'string' && input.trim().length > 0;
}

/** A thenable (promise-like) value — the `user` option's async form. */
function isThenable(input: unknown): input is RevTurbineInitUserPromise { // sdk-ok: boundary-parse
  return typeof input === 'object' && input !== null && typeof Reflect.get(input, 'then') === 'function';
}

/**
 * The local key namespace (BL-0335). The configured tenant id when there is
 * one — every persisted key an existing integration wrote stays byte-for-byte
 * the same — else a short FNV-1a hash of the public key, so a key-only
 * integration gets a namespace that is stable across page loads without
 * writing the key itself into storage keys. Rotating the key starts a fresh
 * local namespace (anonymous id, caps, decision cache), exactly as changing
 * `tenantId` always did.
 *
 * Throws when neither exists: without a public key nothing can identify the
 * tenant, which is the one case `tenantId` is still required.
 *
 * @internal
 */
function resolveTenantNamespace(configuredTenantId: string | undefined, publicKey: string): string {
  if (configuredTenantId !== undefined) return configuredTenantId;
  if (!hasValue(publicKey)) {
    throw new Error(
      '[RevTurbine] init needs a key that identifies your tenant — `publicKey` in a browser, the server key as '
        + '`apiKey` on a backend — or a `tenantId`. '
        + 'In `local_only` mode, pass `tenantId` or supply `localRuntime.playbook` (the SDK then defaults it).',
    );
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < publicKey.length; i += 1) {
    hash ^= publicKey.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `pk-${hash.toString(36)}`;
}

/** The one name the browser credential arrives under (BL-0113). */
type BrowserKeyOptions = Pick<RevTurbineInitOptions, 'publicKey'>;

/**
 * The credential the SDK authenticates its Playbook delivery
 * (`/api/sdk/bootstrap`, `/api/sdk/config`) and event ingest (`/api/track`)
 * with.
 *
 * On a backend (no `window` / `document`, and not a browser Web Worker or
 * service worker — see {@link isServerKeyContext}) the SERVER key (`apiKey`) wins when
 * supplied: the control plane refuses a public key that arrives without a
 * browser `Origin`, and accepts a server key only from a non-browser caller,
 * scoped to the key's own tenant. That is what makes a hosted
 * `RuntimeMode.Server` instance work in a Node server — one long-lived
 * instance per process loading and refreshing the launched Playbook and
 * reporting events.
 *
 * In a browser — worker scopes included — the server key is NEVER used, whatever was passed: only
 * `publicKey` is read. The theme API and the other browser routes always use
 * the public key ({@link resolveBrowserPublicKey}).
 *
 * @internal
 */
export function resolveSdkDeliveryCredential(
  options: Pick<RevTurbineInitOptions, 'publicKey' | 'apiKey'>,
): { token: string; kind: 'public' | 'server' } | undefined {
  if (isServerKeyContext() && hasValue(options.apiKey)) return { token: options.apiKey, kind: 'server' };
  const publicKey = resolveBrowserPublicKey(options);
  return publicKey ? { token: publicKey, kind: 'public' } : undefined;
}

/**
 * Resolve the browser credential.
 *
 * `publicKey` is the ONLY name. Returns `undefined` when it was not supplied,
 * so callers apply their own default (local-only mode) or fail init.
 *
 * **The `0.10.0` alias window closed in `0.11.0` (BL-0113).** `ingestPublicKey`
 * is gone from {@link RevTurbineInitOptions} entirely — passing it is a type
 * error — and `apiKey` is no longer read here: it means the secret **server**
 * key, for `RevTurbineServer` (exported from `@revturbine/sdk/headless`), and
 * a browser init that supplies only `apiKey` now resolves nothing and fails at
 * init. Plan 257's CHANGELOG entry promised removal "one minor later"; this is
 * that minor.
 *
 * Kept as a function rather than inlined at the three read sites (the SDK
 * class, the React provider, the controllers) so there stays exactly ONE place
 * that decides what the browser credential is — the property that made this
 * removal a three-line change instead of an audit.
 *
 * @internal
 */
export function resolveBrowserPublicKey(options: BrowserKeyOptions): string | undefined {
  return hasValue(options.publicKey) ? options.publicKey : undefined;
}

/**
 * Normalizes initialization options so local-only mode can be bootstrapped from
 * `localRuntime.playbook` without requiring transport credentials.
 *
 * A Playbook with no `runtimeMode` defaults to `local_only`, and only then are
 * the local placeholders (`tenantId`, `publicKey`, `endpoint`) applied. With an
 * explicit connected `runtimeMode`, the SDK keeps the supplied credentials and
 * endpoint. A key-only browser init uses the hosted default endpoint and
 * learns its tenant from authenticated delivery.
 */
function normalizeInitOptions(options: RevTurbineInitInputOptions): RevTurbineInitWithProviderOptions {
  // Either config key counts: a Playbook supplied via the canonical `playbook`
  // key (or the legacy `playbook`) is what makes this a local-only init.
  // Reading only `playbook` here meant a `playbook`-only caller never got
  // the local-only defaults, so the SDK stayed in server mode and hung on init.
  const hasPlaybook = resolveLocalPlaybook(options.localRuntime) !== undefined;
  const runtimeMode = options.runtimeMode ?? RuntimeMode.LocalOnly;
  if (!hasPlaybook || runtimeMode !== RuntimeMode.LocalOnly) {
    return options as RevTurbineInitWithProviderOptions;
  }

  return {
    ...options,
    tenantId: hasValue(options.tenantId) ? options.tenantId : LOCAL_ONLY_INIT_DEFAULTS.tenantId,
    publicKey: resolveBrowserPublicKey(options) ?? LOCAL_ONLY_INIT_DEFAULTS.publicKey,
    endpoint: hasValue(options.endpoint) ? options.endpoint : LOCAL_ONLY_INIT_DEFAULTS.endpoint,
    mode: options.mode ?? LOCAL_ONLY_INIT_DEFAULTS.mode,
    runtimeMode,
  };
}

function normalizePlacementTypeEntity(value: unknown): RevTurbinePlacementTypeEntity | null { // sdk-ok: boundary-parse
  if (!isRecord(value)) return null;

  const toCompactString = (input: unknown, maxLen: number): string => ( // sdk-ok: boundary-parse
    String(input ?? '').trim().slice(0, maxLen)
  );

  const id = toCompactString(value.id, 256);
  const label = toCompactString(value.label, 256);
  const description = toCompactString(value.description, 1024);
  const surfaceTypeRaw = toCompactString(value.surfaceType, 64);

  if (!id || !label || !description || !VALID_COMPONENT_TYPES.has(surfaceTypeRaw as RevTurbineComponentType)) {
    return null;
  }

  const rawPriority = Number(value.priority);
  const priority = Number.isFinite(rawPriority) ? Math.max(0, Math.floor(rawPriority)) : 0;

  return {
    id,
    label,
    description,
    surfaceType: surfaceTypeRaw as RevTurbineSurfaceType,
    priority,
  };
}

// The plain-script global (`window.RevTurbine.init()`). Installed without a
// `declare global` Window augmentation (BUG-711): the root and headless
// entries are separate declaration bundles, each carrying its own
// `initRevTurbine`, so a project importing both met two augmentations of
// `Window.RevTurbine` with different types — TS2717 for every customer with
// library checking on. Module consumers import `initRevTurbine` instead.
if (typeof window !== 'undefined') {
  Object.assign(window, { RevTurbine: { init: initRevTurbine } });
}
