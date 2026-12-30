/**
 * Headless SDK controllers — framework-agnostic orchestration.
 *
 * These classes encapsulate the register → decide → track → interact lifecycle
 * that the React hooks implement via `useState`/`useEffect`. Use them from
 * Vue, Svelte, Angular, vanilla JS, or server-side code.
 *
 * @example
 * ```ts
 * import { initRevTurbine, PlacementController, EntitlementGate } from '@revturbine/sdk/headless';
 *
 * const session = await initRevTurbine({
 *   tenantId: 'tenant_abc',
 *   publicKey: 'rtk_…',
 *   endpoint: 'https://edge.example.com',
 *   mode: 'snippet',
 *   user: { id: 'user_123', plan_handle: 'pro' },
 * });
 *
 * const banner = session.placement({ surfaceSlot: { id: 'upsell_banner' } });
 * await banner.load();
 * if (banner.visible) { ... }
 * await banner.dismiss();
 *
 * const gate = session.entitlement({ handle: 'brand_kit', autoGate: true });
 * await gate.check();
 * if (gate.denied) { // show gate.gatedPlacement }
 * ```
 */

import { isOverlayProtected } from './placements/overlay-protection';
import type { EventPayloadInput } from '@revt-eng/schema';
import type {
  RevTurbineCustomerSdk,
  RevTurbineInitInputOptions,
  RevTurbinePlacementConfig,
  RevTurbineSurfaceSlotConfig,
  RevTurbinePlacementDecision,
  RevTurbinePlacementContent,
  RevTurbinePlacementDecisionOverrides,
  RevTurbinePlacementRequestConfig,
  RevTurbineContextMode,
  RevTurbineEntitlementContext,
  RevTurbineUserContext,
  RevTurbineInitUser,
  RevTurbineInitUserPromise,
  Exact,
  IdentifyContextInput,
  SdkMetadata,
  EntitlementResult,
  PlacementOutput,
  UserTargetingContext,
  RevTurbineUsageSnapshot,
  RevTurbineTrialContext,
  RevTurbineUpdateInput,
  UsageBalances,
  JsonObject,
  SdkEventProperties,
  RevTurbinePlaybookLoadState,
} from './customer-side';
import {
  DEFAULT_HOSTED_ENDPOINT,
  initRevTurbine as initRevTurbineCore,
  resolveBrowserPublicKey,
} from './customer-side';
import { exposureManager } from './telemetry';
import type { ExposureBasis } from './telemetry';
import type { RevTurbineTheme, RevTurbineThemeInput } from './theme/types';
import { baseThemeForScheme, mergeTheme } from './theme/defaults';
import { loadTheme } from './theme/theme-loader';
import { normalizeSlotRoute } from './slot-route';
import { GATED_SURFACE_TEMPLATE_IDS, isModalOrToast } from './placements/surface-slot-constants';

// ── Change listener type ────────────────────────────────────────────────────

/** Callback used to subscribe to state changes in controllers. */
export type ChangeListener = () => void;

/**
 * Additive decision provenance introduced after this SDK's current core pin.
 * Keep the compatibility shape local until the normal dependency cascade
 * reaches the matching core release; the runtime decision may already carry
 * these optional fields without making older decisions invalid.
 */
type MessageBlockDecisionProvenance = PlacementOutput & {
  message_block_handle?: string;
  message_block_id?: string;
};

// ── Placement controller ────────────────────────────────────────────────────

/**
 * Options for creating a {@link PlacementController}.
 */
export interface PlacementControllerOptions {
  /** Mounted slot policy. Omit for the legacy, imperative controller lifecycle. */
  slotKind?: 'inline' | 'overlay' | 'legacy';
  /** The SDK owns the visual root for this controller. @internal */
  renderAdmission?: boolean;
  /** Placement configuration (name, scope key, metadata). */
  placement?: RevTurbinePlacementConfig;
  /** Canonical surface slot configuration (preferred over `placement`). */
  surfaceSlot?: RevTurbineSurfaceSlotConfig;
  /** Target user ID. Falls back to the SDK's current user context. */
  userId?: string;
  /** Context resolution mode. Default `'auto'`. */
  contextMode?: RevTurbineContextMode;
  /** Override segment, plan, or usage for testing. */
  overrides?: RevTurbinePlacementDecisionOverrides;
  /** Custom traits to include in the decision request. */
  traits?: Record<string, string | number | boolean>;
  /** Decision cache TTL in milliseconds. */
  ttlMs?: number;
  /** Whether to track an impression automatically when the decision is visible. Default `true`. */
  autoTrackImpression?: boolean;
  /**
   * When the presentation-writing `impression` fires (plan 144 TASK-11 / REQ-17).
   * - `legacy_resolution` (default) — at decision resolution, exactly as today.
   * - `render` — when the placement's visual root renders.
   * - `viewport` — when the root scrolls into the viewport; if
   *   `IntersectionObserver` is unavailable it falls back to resolution
   *   (Q-8 ruling), tagged `render_fallback`.
   *
   * Only `viewport` (with `IntersectionObserver` present) moves the
   * `placement_presentations` denominator — a deliberate metric-definition
   * change (see the plan's Q-8 / REQ-17b). The default keeps the denominator and
   * its history unchanged.
   */
  placementExposure?: PlacementExposureMode;
  /**
   * The app route this slot renders on, stamped onto every slot lifecycle
   * event as `route` (BL-0207 / D-30) so ingestion-driven discovery can
   * persist it on the discovered surface slot.
   *
   * A string, or a getter read at emission time (so a slot that outlives a
   * client-side navigation reports the route it was evaluated on). Either is
   * normalized by {@link normalizeSlotRoute}: origin, query string and
   * fragment are dropped and identifier-like segments templated to `:id`.
   * The React `usePlacement()` hook supplies this automatically — the nearest
   * `<RevTurbineRoute>` pattern, else `window.location.pathname`. Omitted, a
   * headless controller emits `route: null`.
   */
  route?: string | (() => string | null | undefined);
}

/**
 * When the presentation-writing `impression` fires relative to a placement's
 * lifecycle (plan 144 TASK-11). See {@link PlacementControllerOptions.placementExposure}.
 */
export type PlacementExposureMode = 'legacy_resolution' | 'render' | 'viewport';

/**
 * The lifecycle point an `impression` was credited to, recorded on the
 * presentation row's `exposure_basis` (plan 144 TASK-11). `render_fallback` marks
 * a `viewport`-mode impression that fell back to resolution because
 * `IntersectionObserver` was unavailable (AC-10).
 */
export type PresentationBasis = 'legacy_resolution' | 'render' | 'viewport' | 'render_fallback';

/**
 * The slot delivery-diagnostics lifecycle (plan 144 TASK-10 / spec §10.1).
 * `slot_evaluated` fires on every resolution; then exactly one terminal —
 * `slot_filled` / `slot_empty` / `slot_suppressed` — or `slot_error` when
 * resolution fails. These are funnel-denominator signals, not engagement.
 */
export type SlotLifecycleEvent =
  | 'slot_evaluated'
  | 'slot_filled'
  | 'slot_empty'
  | 'slot_suppressed'
  | 'slot_error';

/**
 * How many times one load cycle re-decides after a Playbook load settles
 * (BL-0177).
 *
 * Small on purpose: the SDK already waits out an in-flight load inside
 * `getPlacementDecision`, so this budget only covers a load that outran that
 * bound or a first attempt that failed and a second that succeeded. It is what
 * keeps a provider that never yields a config from re-deciding forever.
 */
const MAX_CONFIG_RETRIES = 2;

/**
 * Entitlement reasons that mean "no Playbook rule covered this handle"
 * (BL-0179).
 *
 * One fact, two mode-specific names: Server mode reports
 * `config_unavailable`, local mode `entitlement_not_in_playbook`. Either one
 * seen while the load state is still `loading` is a race, not a verdict — the
 * load-state check is what keeps `entitlement_not_in_playbook` the honest
 * terminal verdict it has always been once a Playbook IS loaded.
 */
const CONFIG_MISS_REASONS: ReadonlySet<string> = new Set([
  'config_unavailable',
  'entitlement_not_in_playbook',
]);

/**
 * Read-only snapshot of a {@link PlacementController}'s state.
 */
export interface PlacementControllerState {
  readonly isLoading: boolean;
  readonly error: string;
  readonly placementId: string;
  readonly visible: boolean;
  readonly decision: RevTurbinePlacementDecision | null;
  readonly content: RevTurbinePlacementContent['content'] | null;
  /**
   * How the placement's visual root came to be considered exposed, or `null`
   * before {@link PlacementController.markVisible} is called (plan 144 TASK-9).
   * `'render_fallback'` when `IntersectionObserver` was unavailable (AC-10).
   */
  readonly exposureBasis: ExposureBasis | null;
}

/**
 * Framework-agnostic placement lifecycle controller.
 *
 * Encapsulates the same register → decide → impression-track → interact flow
 * that the React `usePlacement()` hook provides, but without any framework dependency.
 *
 * Subscribe to state changes with {@link onChange} and read the current state
 * with {@link state}, or just `await load()` for a one-shot pattern.
 *
 * @example
 * ```ts
 * const ctrl = new PlacementController(sdk, { surfaceSlot: { id: 'upsell_banner' } });
 * ctrl.onChange(() => updateUI(ctrl.state));
 * await ctrl.load();
 * ```
 */
export class PlacementController {
  private readonly sdk: RevTurbineCustomerSdk;
  private readonly options: PlacementControllerOptions;
  private readonly listeners = new Set<ChangeListener>();

  private _placementId = '';
  private _decision: RevTurbinePlacementDecision | null = null;
  private _presentingMoment?: string;
  private _dismissedRule?: string;
  private _isLoading = false;
  private _error = '';
  private _impressionTracked = false;
  private _loadSeq = 0;
  private _rendered = false;
  private _needsRenderAdmission = false;
  private _renderAdmissionRetry?: {
    moment?: string;
    cause: 'safe' | 'qualifier';
    excludedFollowOn?: string;
    rejectedOutputs?: ReadonlySet<string>;
  };
  private _exposed = false;
  private _exposureBasis: ExposureBasis | null = null;
  // Dedup key for the slot lifecycle diagnostics (plan 144 TASK-10 / spec §10.1).
  // Re-emits only when the resolved decision identity or outcome changes, so a
  // re-render against the same cached decision stays silent.
  private _lastSlotKey: string | null = null;
  // BL-0177 — a `config_unavailable` decision taken while the Playbook is still
  // in flight is not an answer, it is a race the slot lost. The controller waits
  // for the load to settle and re-decides itself, so no consumer has to.
  private _awaitingConfig = false;
  private _configRetries = 0;
  private _pendingMoment?: string;
  private _pendingCause: 'safe' | 'qualifier' = 'safe';
  private _playbookUnsubscribe: (() => void) | null = null;
  // BL-0004 — the user-context subscription is a MOUNT-lifetime concern, so it is
  // held separately from the Playbook one. The Playbook subscription is torn down
  // and re-established inside a single load cycle; if the two shared a field, the
  // first successful load would silently cancel the context watch.
  private _userContextUnsubscribe: (() => void) | null = null;

  constructor(sdk: RevTurbineCustomerSdk, options: PlacementControllerOptions) {
    this.sdk = sdk;
    this.options = options;
  }

  /**
   * Stop listening for Playbook loads and user-context changes. Idempotent; call
   * it when the owning component unmounts (`usePlacement` does).
   */
  dispose(): void {
    this._loadSeq++;
    this.unsubscribePlaybook();
    this._userContextUnsubscribe?.();
    this._userContextUnsubscribe = null;
  }

  /**
   * Drop only the Playbook-load subscription — the within-load-cycle teardown
   * (BL-0177). A mounted controller keeps watching the user context (BL-0004).
   */
  private unsubscribePlaybook(): void {
    this._playbookUnsubscribe?.();
    this._playbookUnsubscribe = null;
    this._awaitingConfig = false;
  }

  /**
   * Re-decide whenever the user context changes (BL-0004).
   *
   * The counterpart to {@link EntitlementGate.watchUserContext}, and the reason
   * `sdk.convert()` now removes a converted placement in place: conversion writes
   * no suppression — eligibility is a function of the user's CURRENT plan and
   * targeting — so the only thing that can take a converted upgrade banner off
   * screen is a re-decide against the reloaded context. Without this the
   * placement stayed mounted until something else happened to re-resolve it, and
   * the host had to call `refresh()` itself or use the component's
   * `ctaComplete()` (the limitation plan 236 TASK-13 recorded).
   *
   * Only re-decides a controller that has already resolved something: before the
   * first `load()` there is nothing on screen to be stale, and firing then would
   * turn every startup `identify()` into a duplicate decision.
   *
   * Calls `load()` rather than `refresh()` on purpose — `refresh()` clears
   * impression/exposure tracking, so a context change would re-credit a
   * presentation the user never saw again.
   *
   * Returns an unsubscribe function; {@link dispose} also drops it.
   */
  watchUserContext(): () => void {
    // Idempotent: a second call must not orphan the first subscription.
    const existing = this._userContextUnsubscribe;
    if (existing) return existing;
    // Same tolerance as `EntitlementGate.watchUserContext`: consumers hand-roll
    // test doubles for `RevTurbineCustomerSdk`, and one built against an older
    // surface must not throw from inside a React effect.
    const subscribe = (this.sdk as Partial<RevTurbineCustomerSdk>).onUserContextChange;
    if (typeof subscribe !== 'function') return () => {};

    const inner = subscribe.call(this.sdk, () => {
      if (this._decision === null && !this._isLoading) return;
      void this.load(undefined, 'qualifier');
    });
    const unsubscribe = () => {
      inner();
      this._userContextUnsubscribe = null;
    };
    this._userContextUnsubscribe = unsubscribe;
    return unsubscribe;
  }

  /**
   * Is this decision a race against a Playbook load rather than a verdict?
   *
   * `config_unavailable` carries both meanings (see
   * `RevTurbinePlaybookLoadState`). Only the transient one is retried, and only
   * while the retry budget holds — a provider that never produces a config must
   * settle into the honest fallback instead of re-deciding forever.
   */
  private isTransientConfigMiss(decision: RevTurbinePlacementDecision): boolean {
    if (!decision.reasonCodes?.includes('config_unavailable')) return false;
    if (this._configRetries >= MAX_CONFIG_RETRIES) return false;
    return this.sdk.getPlaybookLoadState() === 'loading';
  }

  /**
   * Re-decide once a Playbook load attempt settles, if the decision we are
   * holding was only a config race and a config is now available.
   *
   * Bounded three ways: only while the held decision says
   * `config_unavailable`, only when the settled state is `ready`, and never
   * more than {@link MAX_CONFIG_RETRIES} times per load cycle. A successful
   * re-decide clears the reason, which ends the cycle on its own.
   */
  private handlePlaybookSettled(): void {
    if (!this._decision?.reasonCodes?.includes('config_unavailable')) {
      this.unsubscribePlaybook();
      return;
    }
    if (this._configRetries >= MAX_CONFIG_RETRIES || this.sdk.getPlaybookLoadState() !== 'ready') {
      // Nothing more is coming — finalize the fallback we already hold so the
      // slot stops reporting "loading" (and emits its diagnostics honestly).
      if (this.sdk.getPlaybookLoadState() !== 'loading') this.finalizeAwaitedConfig();
      return;
    }
    this._configRetries += 1;
    this.unsubscribePlaybook();
    void this.load(this._pendingMoment, this._pendingCause);
  }

  /**
   * Give up waiting: publish the `config_unavailable` decision as the answer,
   * with the lifecycle + slot diagnostics that were withheld while a retry was
   * still expected.
   */
  private finalizeAwaitedConfig(): void {
    if (!this._awaitingConfig) return;
    this._awaitingConfig = false;
    this._isLoading = false;
    this.unsubscribePlaybook();
    this.emitPlacementLifecycle('placement_resolved', null);
    this.emitSlotResolution();
    this.notify();
  }

  /** Current state snapshot. */
  get state(): PlacementControllerState {
    return {
      isLoading: this._isLoading,
      error: this._error,
      placementId: this._placementId,
      visible: Boolean(this._decision?.visible),
      decision: this._decision,
      content: this._decision?.content ?? null,
      exposureBasis: this._exposureBasis,
    };
  }

  /** The configured exposure mode (plan 144 TASK-11). Defaults to `legacy_resolution`. */
  private get exposureMode(): PlacementExposureMode {
    return this.options.placementExposure ?? 'legacy_resolution';
  }

  /** Whether the current occurrence passed its render admission. @internal */
  get hasRendered(): boolean {
    return this._rendered;
  }

  private get usesRenderAdmission(): boolean {
    return this.options.renderAdmission === true || this.options.slotKind !== undefined;
  }

  /**
   * Called when the placement's visual root renders (plan 144 TASK-11). Emits
   * `placement_rendered` once, and under `placementExposure: 'render'` credits
   * the presentation now. Idempotent.
   *
   * For a controller whose decision the app draws itself, this is also the
   * render report: with `placementBehavior.enableRenderReporting` on, the
   * decision counts toward frequency limits here and not before.
   */
  markRendered(): void {
    if (this._rendered) return;
    if (this.usesRenderAdmission) {
      const decision = this._decision;
      if (!decision?.visible) return;
      if (this._needsRenderAdmission) {
        this._needsRenderAdmission = false;
        const protectedOverlay = this.options.slotKind === 'overlay' && isOverlayProtected(this.sdk);
        if (protectedOverlay) {
          this.hidePresentation();
          return;
        }
        if (!this.sdk.admitSlotPresentation(decision, this.options.surfaceSlot?.id ?? '', this._placementId)) {
          const retry = this._renderAdmissionRetry;
          this.hidePresentation();
          // A different slot can use the allowance between selection and
          // commit. Rank backups at the same opportunity without redrawing a
          // rejected payload if a custom resolver keeps returning it.
          const outputId = decision.output?.output_id;
          if (retry && outputId && !retry.rejectedOutputs?.has(outputId)) {
            const seq = this._loadSeq;
            const rejectedOutputs = new Set(retry.rejectedOutputs).add(outputId);
            queueMicrotask(() => {
              if (seq === this._loadSeq) void this.load(retry.moment, retry.cause, {
                excludedFollowOn: retry.excludedFollowOn,
                rejectedOutputs,
              });
            });
          }
          return;
        }
        this._renderAdmissionRetry = undefined;
      }
    } else if (this._decision?.visible) {
      // The app draws this decision. With render reporting on, this is its
      // render report, and where the presentation is counted (DEC-11935).
      this.sdk.reportAppDrawnRender(this._decision.output?.output_id, this._decision.output?.rule_id, this._placementId);
    }
    this._rendered = true;
    this.emitPlacementLifecycle('placement_rendered', null);
    if (this.exposureMode === 'render' || (this.usesRenderAdmission && this.exposureMode === 'legacy_resolution')) {
      this.fireImpression('render');
    } else if (this.usesRenderAdmission && this.exposureMode === 'viewport' && !exposureManager.supported) {
      this.fireImpression('render_fallback');
    }
    this.notify();
  }

  /**
   * Called by the viewport-exposure substrate when the placement's visual root
   * first enters the viewport — or immediately with `'render_fallback'` when
   * `IntersectionObserver` is unavailable (plan 144 TASK-9/11 / AC-9, AC-10).
   * Emits `placement_exposed` once with the basis, and under
   * `placementExposure: 'viewport'` a viewport exposure credits the presentation
   * here (Q-8). Idempotent.
   *
   * @param basis - how exposure was established; defaults to `'viewport'`
   */
  markVisible(basis: ExposureBasis = 'viewport'): void {
    if (this._exposed || (this.usesRenderAdmission && !this._rendered)) return;
    this._exposed = true;
    this._exposureBasis = basis;
    this.emitPlacementLifecycle('placement_exposed', basis);
    // A true viewport exposure moves the impression here (Q-8); a
    // `render_fallback` does not — the resolution-time fallback already fired it.
    if (this.exposureMode === 'viewport' && basis === 'viewport') {
      this.fireImpression('viewport');
    }
    this.notify();
  }

  /**
   * Fire the presentation-writing `impression` (→ `placement_presentations`)
   * once, tagged with the lifecycle basis it was credited at (plan 144 TASK-11).
   * Honors `autoTrackImpression: false` and only fires for a visible decision.
   * Best-effort — telemetry never breaks a placement.
   */
  private fireImpression(basis: PresentationBasis): void {
    const decision = this._decision;
    if (!decision?.visible || this._impressionTracked) return;
    if (this.options.autoTrackImpression === false) return;
    const userId = this.options.userId || this.sdk.getUserContext().user_id;
    if (!userId) return;
    this._impressionTracked = true;
    const output = decision.output as MessageBlockDecisionProvenance | undefined;
    void this.sdk.trackTreatmentInteraction({
      userId,
      placementId: this._placementId,
      interactionType: 'impression',
      // Presentation context from the decision → placement_presentations (plan 114).
      surfaceSlotId: decision.output?.surface?.slot_id,
      surfaceTemplateId: decision.output?.surface?.template,
      payloadId: decision.output?.output_id,
      // Message attribution (plan 182). The resolver stamps the canonical
      // handle, plus a version id only when it genuinely knows one.
      messageBlockHandle: output?.message_block_handle,
      messageBlockId: output?.message_block_id,
      // Experiment attribution (plan 183). Read off the decision that produced
      // this treatment, so `experiment_perf` / `message_impact_by_variant` key
      // correctly without customer code supplying anything. Undefined when the
      // user is not enrolled — which stays distinct from being in control.
      experimentId: decision.output?.experiment_id,
      variantKey: decision.output?.variant_key,
      // BL-0182: the impression is an interaction like the rest, and the
      // decision that produced it is right here. `emitPlacementLifecycle`
      // beside this already stamps the same `rule_id` (BL-0062 / #389); the
      // interaction path was the one that did not.
      ruleHandle: decision.output?.rule_id,
      metadata: {
        decision_source: decision.decisionSource,
        exposure_basis: basis,
        decision_id: decision.output?.decision_id ?? null,
      },
    });
  }

  /**
   * Emit a placement lifecycle signal (`placement_rendered` / `placement_exposed`)
   * with decision provenance (plan 144 TASK-11). Best-effort.
   */
  private emitPlacementLifecycle(
    event: 'placement_resolved' | 'placement_rendered' | 'placement_exposed',
    basis: ExposureBasis | null,
  ): void {
    const decision = this._decision;
    try {
      void this.sdk.emitPlatformEvent(event, {
        placement_id: this._placementId,
        surface_slot_id: decision?.output?.surface?.slot_id ?? null,
        payload_id: decision?.output?.output_id ?? null,
        // Lifted to the wire `decision_id` column so every event caused by one
        // decision correlates (plan 144 TASK-10 / REQ-8).
        decision_id: decision?.output?.decision_id ?? null,
        decision_source: decision?.decisionSource ?? null,
        // BL-0062 (gap G3): the placement rule that won. It has been sitting on
        // `decision.output.rule_id` since plan 138 — the resolver selects it and
        // `customer-side.ts` already reads it as the treatment id — and was
        // never projected onto the event recording the verdict. Attribution
        // stamps the winning touch's rule key onto a movement, so exposure and
        // outcome need it, not just the resolve.
        rule_handle: decision?.output?.rule_id ?? null,
        ...(basis ? { exposure_basis: basis } : {}),
      }, { immediate: false });
    } catch {
      // Best-effort telemetry — never surface a placement error from this.
    }
  }

  /**
   * Shared slot-lifecycle context (plan 144 TASK-10 / spec §10.1): the slot
   * identity, resolved decision facts, and the lifted `decision_id`. Best-effort
   * fields default to `null` before a decision resolves.
   */
  private slotContext(): EventPayloadInput<'slot_evaluated'> {
    const decision = this._decision;
    const slot = this.options.surfaceSlot;
    const mountedKind = this.options.slotKind;
    const slotKind = mountedKind === 'inline' || mountedKind === 'overlay' ? mountedKind
      : slot?.metadata?.surface_slot_category === 'gated' ? 'gate' : undefined;
    return {
      surface_slot_id: slot?.id ?? decision?.output?.surface?.slot_id ?? null,
      ...(slotKind === undefined ? {} : { slot_kind: slotKind }),
      slot_name: slot?.name ?? null,
      template_ids: slot?.surfaceTemplateIds ?? null,
      template_id: decision?.output?.surface?.template ?? null,
      surface_type: decision?.output?.surface?.type ?? null,
      category: decision?.output?.category ?? null,
      decision_source: decision?.decisionSource ?? null,
      reason_codes: decision?.reasonCodes ?? [],
      // Lifted → wire `decision_id` column so slot diagnostics correlate to the
      // decision that produced them (plan 144 TASK-10 / REQ-8).
      decision_id: decision?.output?.decision_id ?? null,
      // BL-0062 (gap G3): which placement rule won this slot. `slot_filled`
      // names it; `slot_empty` / `slot_suppressed` leave it null, because
      // nothing won. `reason_codes` beside it says WHY a slot resolved as it
      // did and never WHOSE rule it was.
      rule_handle: decision?.output?.rule_id ?? null,
      // BL-0207 / D-30: the route the slot rendered on, computed by the React
      // layer (or the headless host) and read at emission time. A path only —
      // never a query string or origin; `null` when none was supplied.
      route: this.resolveRoute(),
    };
  }

  /** The slot's route for this emission, normalized; `null` when unknown. Never throws. */
  private resolveRoute(): string | null {
    const source = this.options.route;
    if (source === undefined) return null;
    try {
      return normalizeSlotRoute(typeof source === 'function' ? source() : source);
    } catch {
      // A throwing host getter must never break slot diagnostics.
      return null;
    }
  }

  /**
   * Emit the slot resolution diagnostics (plan 144 TASK-10 / spec §10.1): always
   * `slot_evaluated`, then exactly one terminal — `slot_filled` (visible),
   * `slot_suppressed` (a cap/cooldown/explicit suppression), or `slot_empty`
   * (nothing matched). Deduped for the decision-cache lifetime and best-effort:
   * these are funnel-denominator signals, not engagement, and must never break a
   * placement. `slot_error` is emitted separately from `load()`'s catch.
   */
  private emitSlotResolution(): void {
    const decision = this._decision;
    const terminal: SlotLifecycleEvent = decision?.visible
      ? 'slot_filled'
      : decision?.suppressionReason
        ? 'slot_suppressed'
        : 'slot_empty';
    // Dedup on slot + resolved-decision identity + outcome, so re-loading the
    // same cached decision (same requestId) stays silent, but a fresh decision
    // or a changed outcome re-emits (spec §10.1 dedup-within-cache-lifetime).
    const key = `${this._placementId}|${decision?.output?.decision_id ?? decision?.requestId ?? ''}|${terminal}`;
    if (this._lastSlotKey === key) return;
    this._lastSlotKey = key;
    const context = this.slotContext();
    this.emitSlotEvent('slot_evaluated', context);
    this.emitSlotEvent(terminal, context);
  }

  /**
   * Emit `slot_error` when resolution fails and the additive fallback is used
   * (plan 144 TASK-10 / spec §10.1). Deduped per slot so a retrying loop does not
   * flood. Best-effort.
   */
  private emitSlotError(message: string): void {
    const key = `${this._placementId}|slot_error`;
    if (this._lastSlotKey === key) return;
    this._lastSlotKey = key;
    this.emitSlotEvent('slot_error', { ...this.slotContext(), error: message });
  }

  /** Emit one slot lifecycle event with the shared context. Best-effort. */
  private emitSlotEvent(event: SlotLifecycleEvent, context: EventPayloadInput<SlotLifecycleEvent>): void {
    try {
      // Typed platform lane (plan 228 TASK-4): slot diagnostics are taxonomy
      // vocabulary and must land raw, not through the namespacing generic lane.
      void this.sdk.emitPlatformEvent(event, context, { immediate: false });
    } catch {
      // Best-effort diagnostics — never surface a placement error from this.
    }
  }

  /**
   * Emit `placement_outcome` — the intended CTA outcome completed (plan 144
   * TASK-10 / spec §10.3). A treatment-attribution signal distinct from the
   * `cta_completed` interaction: it marks the terminal funnel step with decision
   * provenance. Best-effort.
   */
  private emitPlacementOutcome(ctaTarget: string | null): void {
    const decision = this._decision;
    try {
      void this.sdk.emitPlatformEvent('placement_outcome', {
        placement_id: this._placementId,
        surface_slot_id: decision?.output?.surface?.slot_id ?? null,
        payload_id: decision?.output?.output_id ?? null,
        decision_id: decision?.output?.decision_id ?? null,
        decision_source: decision?.decisionSource ?? null,
        // BL-0062: the outcome fact is what attribution reads, so it carries
        // the winning rule like the rest of the lifecycle.
        rule_handle: decision?.output?.rule_id ?? null,
        outcome: 'cta_completed',
        cta_target: ctaTarget,
      }, { immediate: false });
    } catch {
      // Best-effort telemetry — never surface a placement error from this.
    }
  }

  /** Convenience: `true` when the current decision says the placement is visible. */
  get visible(): boolean {
    return Boolean(this._decision?.visible);
  }

  /** Current resolved content, or `null` if no decision has been loaded. */
  get content(): RevTurbinePlacementContent['content'] | null {
    return this._decision?.content ?? null;
  }

  /** Current decision, or `null` if not yet loaded. */
  get decision(): RevTurbinePlacementDecision | null {
    return this._decision;
  }

  /** Registered placement ID, or empty string before first `load()`. */
  get placementId(): string {
    return this._placementId;
  }

  /**
   * Register the placement (if needed) and fetch a decision.
   *
   * When `autoTrackImpression` is true (default), a visible decision
   * automatically records an impression event.
   */
  async load(
    moment?: string,
    cause: 'safe' | 'qualifier' = 'safe',
    options?: { followOn?: RevTurbinePlacementDecision; excludedFollowOn?: string; rejectedOutputs?: ReadonlySet<string> },
  ): Promise<RevTurbinePlacementDecision | null> {
    const opts = this.options;
    const followOn = options?.followOn;
    const current = this._decision?.visible ? this._decision.output : undefined;
    const passiveOverlay = opts.slotKind === 'overlay' && cause === 'qualifier';
    const passiveLegacySlot = opts.slotKind === 'legacy' && cause === 'qualifier';
    const mountedSlot = this.usesRenderAdmission;
    const evaluationMoment = passiveOverlay || passiveLegacySlot ? this._presentingMoment : moment;
    const resolvedUserId = opts.userId || this.sdk.getUserContext().user_id;

    if (!resolvedUserId) {
      this._error = 'Cannot load placement: no userId available.';
      this.notify();
      return null;
    }

    const seq = ++this._loadSeq;
    this._isLoading = true;
    this._error = '';
    this.notify();

    try {
      // Register if we don't already have a placement ID
      if (!this._placementId) {
        if (opts.surfaceSlot) {
          this._placementId = await this.sdk.registerSurfaceSlot(opts.surfaceSlot);
        } else if (opts.placement) {
          this._placementId = await this.sdk.registerPlacement(opts.placement);
        } else {
          this._error = 'Either placement or surfaceSlot must be provided.';
          this._isLoading = false;
          this.notify();
          return null;
        }
      }
      if (seq !== this._loadSeq) return this._decision;

      // Fetch decision
      const input = {
        placementId: this._placementId,
        userId: resolvedUserId,
        contextMode: opts.contextMode,
        overrides: opts.overrides,
        traits: opts.traits,
        ttlMs: opts.ttlMs,
        ...(evaluationMoment ? { moment: evaluationMoment } : {}),
      };
      const inspection = {
        current,
        retainedOnly: passiveOverlay,
        ...(opts.slotKind === undefined && mountedSlot ? { allowHydratedDecision: true } : {}),
        ...(options?.excludedFollowOn ? { excludedFollowOn: options.excludedFollowOn } : {}),
      };
      const decision = followOn ?? (opts.slotKind === 'legacy'
        ? await this.sdk.inspectLegacySlot(input, current, !passiveLegacySlot)
        : await this.sdk.getPlacementDecision(input, ...(mountedSlot ? [inspection] : [])));
      if (seq !== this._loadSeq) return this._decision;
      if (decision.output && options?.rejectedOutputs?.has(decision.output.output_id)) return this._decision;
      if (mountedSlot) {
        const next = decision.visible ? decision.output : undefined;
        const same = !followOn && !!current && !!next && current.rule_id === next.rule_id && current.output_id === next.output_id;
        if (next && this._dismissedRule === next.rule_id &&
            (cause === 'qualifier' || moment === `${next.rule_id}_dismissed`)) return this._decision;
        if (cause === 'safe') this._dismissedRule = undefined;
        if (!same && (passiveOverlay || (passiveLegacySlot && isModalOrToast(next?.surface.type)))) {
          if (current && (passiveOverlay || isModalOrToast(current.surface.type))) this.hidePresentation();
          return this._decision;
        }
        if (current && opts.slotKind === 'overlay' && !same && !((moment || followOn) && next?.category === 'fixed')) return this._decision;
        if (decision.visible && !same) {
          if (opts.slotKind === 'overlay' && isOverlayProtected(this.sdk)) return this._decision;
          this._needsRenderAdmission = next !== undefined;
          this._renderAdmissionRetry = followOn ? undefined : {
            moment: evaluationMoment,
            cause,
            excludedFollowOn: options?.excludedFollowOn,
            rejectedOutputs: options?.rejectedOutputs,
          };
          this._impressionTracked = false;
          this._rendered = false;
          this._exposed = false;
          this._exposureBasis = null;
          this._presentingMoment = moment;
        }
      }
      if (opts.slotKind === 'legacy' && cause === 'safe') this._presentingMoment = moment;
      this._decision = decision;

      // BL-0177 — the Playbook is still loading and this decision only says so.
      // Stay in `isLoading`, withhold the lifecycle + slot diagnostics (a
      // transient race is not a resolution and must not land in the funnel as
      // `slot_empty`), and re-decide when the load settles.
      if (this.isTransientConfigMiss(decision)) {
        this._pendingMoment = moment;
        this._pendingCause = cause;
        this._awaitingConfig = true;
        this._playbookUnsubscribe ??= this.sdk.onPlaybookSettled(() => { this.handlePlaybookSettled(); });
        return decision;
      }
      this._awaitingConfig = false;
      this.unsubscribePlaybook();

      // A decision resolved — emit the lifecycle marker once per load, with
      // decision provenance, regardless of visibility (plan 144 TASK-10).
      this.emitPlacementLifecycle('placement_resolved', null);
      // Slot delivery diagnostics: slot_evaluated + the terminal outcome
      // (filled / empty / suppressed), deduped for the cache lifetime (spec §10.1).
      this.emitSlotResolution();

      // Preserve resolution-time telemetry for callers drawing their own
      // surfaces. SDK slots confirm admission at the visual root first.
      const mode = this.exposureMode;
      if (!mountedSlot) {
        if (mode === 'legacy_resolution') this.fireImpression('legacy_resolution');
        else if (mode === 'viewport' && !exposureManager.supported) this.fireImpression('render_fallback');
      }

      return decision;
    } catch (err) {
      if (seq === this._loadSeq) {
        this._error = err instanceof Error ? err.message : 'Failed to load placement decision.';
        // Resolution failed and the additive fallback is used → slot_error (spec §10.1).
        this.emitSlotError(this._error);
      }
      return null;
    } finally {
      if (seq === this._loadSeq) {
        // Still `isLoading` while a config-race retry is pending (BL-0177):
        // reporting a settled `config_unavailable` is what made slots paint a
        // permanent fallback.
        this._isLoading = this._awaitingConfig;
        this.notify();
      }
    }
  }

  /** Re-fetch the placement decision (clears impression + render + exposure tracking). */
  async refresh(): Promise<RevTurbinePlacementDecision | null> {
    if (!this.usesRenderAdmission) {
      this._impressionTracked = false;
      this._rendered = false;
      this._exposed = false;
      this._exposureBasis = null;
    }
    // An explicit refresh is a fresh load cycle, so the config-race budget
    // resets with it (BL-0177).
    this._configRetries = 0;
    return this.load();
  }

  /** Hide an expired presentation without recording a dismissal or starting a cooldown. */
  hidePresentation(): void {
    this._loadSeq++;
    this._isLoading = false;
    this._needsRenderAdmission = false;
    this._renderAdmissionRetry = undefined;
    if (this._decision?.visible) {
      this._decision = { ...this._decision, visible: false };
      this.notify();
    }
  }

  /** Record a dismiss interaction and hide the placement. */
  /**
   * Record a dismissal.
   *
   * @param cooldownMs - Optional explicit window. Omit it — which is the normal
   *   case — and the SDK resolves the payload's authored `caps.cooldown_days`,
   *   falling back to the 7-day default. This used to default to 24h here and
   *   pass it ALWAYS, so the authored value and the 7-day default were both
   *   unreachable from React (plan 233 TASK-8b).
   */
  async dismiss(cooldownMs?: number): Promise<void> {
    await this.trackInteraction(
      'dismiss',
      cooldownMs === undefined ? {} : { cooldown_ms: cooldownMs },
    );
  }

  /** Record a snooze/remind-me-later interaction and hide the placement. */
  /**
   * Record a snooze / remind-me-later.
   *
   * @param seconds - Optional explicit window. Omit it and the SDK resolves the
   *   payload's authored `remind_later_minutes`, falling back to the tenant
   *   default (plan 233 TASK-8c). Remind-later is a DIFFERENT window from
   *   dismiss and resolves independently.
   * @param ctaIndex - Optional authored CTA index for a button-driven reminder.
   */
  async snooze(seconds?: number, ctaIndex?: number): Promise<void> {
    const ctaMetadata = ctaIndex === undefined ? {} : this.ctaInteractionMetadata(ctaIndex);
    if (ctaMetadata === undefined) return;
    await this.trackInteraction(
      'remind_me_later',
      { ...ctaMetadata, ...(seconds === undefined ? {} : { remind_after_seconds: seconds }) },
    );
  }

  /** Alias for {@link snooze}. */
  async remindMeLater(seconds?: number): Promise<void> {
    await this.snooze(seconds);
  }

  /** Record a CTA by authored index, or retain the legacy target-only interaction. Dismiss paths/roles dismiss this occurrence. */
  async ctaClick(ctaTarget?: string | number, metadata?: SdkMetadata): Promise<void> {
    if (typeof ctaTarget === 'number') {
      if (!Number.isInteger(ctaTarget) || ctaTarget < 0) return;
      const cta = this._decision?.output?.ctas?.[ctaTarget];
      const ctaMetadata = this.ctaInteractionMetadata(ctaTarget);
      if (!cta || !ctaMetadata) return;
      await this.trackInteraction(cta.path.type === 'dismiss' || cta.role === 'dismiss' ? 'dismiss' : 'cta_clicked', {
        ...metadata,
        ...ctaMetadata,
      });
      return;
    }
    await this.trackInteraction('cta_clicked', { cta_target: ctaTarget || null });
  }

  /** Record a CTA completion interaction and hide the placement. */
  async ctaComplete(ctaTarget?: string): Promise<void> {
    await this.trackInteraction('cta_completed', { cta_target: ctaTarget || null });
    // The intended CTA outcome completed → terminal treatment-attribution signal
    // (plan 144 TASK-10 / spec §10.3), distinct from the cta_completed interaction.
    this.emitPlacementOutcome(ctaTarget || null);
  }

  /**
   * Subscribe to state changes. Returns an unsubscribe function.
   *
   * @example
   * ```ts
   * const unsub = ctrl.onChange(() => console.log(ctrl.state));
   * // later...
   * unsub();
   * ```
   */
  onChange(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Reset the controller state (clears decision, placement ID, etc.). */
  reset(): void {
    this._placementId = '';
    this._decision = null;
    this._isLoading = false;
    this._error = '';
    this._impressionTracked = false;
    this._rendered = false;
    this._exposed = false;
    this._exposureBasis = null;
    this._lastSlotKey = null;
    this._needsRenderAdmission = false;
    this._renderAdmissionRetry = undefined;
    this._loadSeq++;
    this.notify();
  }

  private ctaInteractionMetadata(index: number): SdkMetadata | undefined {
    if (!Number.isInteger(index) || index < 0) return undefined;
    const cta = this._decision?.output?.ctas?.[index];
    if (!cta) return undefined;
    return {
      cta_index: index, cta_label: cta.label,
      cta_target: typeof cta.path.type === 'string' ? cta.path.type : 'dismiss',
      ...(cta.path.type === 'open_rt_placement' && typeof cta.path.placement_handle === 'string'
        ? { cta_follow_on: cta.path.placement_handle } : {}),
      ...(cta.role === undefined ? {} : { cta_role: cta.role }), cta_role_overridden: cta.role_overridden,
    };
  }

  private async trackInteraction(
    interactionType: 'dismiss' | 'remind_me_later' | 'cta_clicked' | 'cta_completed',
    metadata: SdkMetadata,
  ): Promise<void> {
    const resolvedUserId = this.options.userId || this.sdk.getUserContext().user_id;
    if (!this._placementId || !resolvedUserId) return;

    // decision_id correlates the interaction to its decision → wire provenance
    // column (plan 144 TASK-10). Added only when the decision carries one, so
    // interactions without a decision keep their bare metadata shape.
    const decisionId = this._decision?.output?.decision_id ?? null;
    const output = this._decision?.output as MessageBlockDecisionProvenance | undefined;

    if (interactionType === 'dismiss') this._dismissedRule = this._decision?.output?.rule_id;
    if (interactionType !== 'cta_clicked') this.hidePresentation();
    await this.sdk.trackTreatmentInteraction({
      userId: resolvedUserId,
      placementId: this._placementId,
      treatmentId: this._decision?.placementId,
      interactionType,
      // Presentation context from the decision → placement_presentations (plan 114).
      surfaceSlotId: this._decision?.output?.surface?.slot_id,
      surfaceTemplateId: this._decision?.output?.surface?.template,
      payloadId: this._decision?.output?.output_id,
      messageBlockHandle: output?.message_block_handle,
      messageBlockId: output?.message_block_id,
      experimentId: this._decision?.output?.experiment_id,
      variantKey: this._decision?.output?.variant_key,
      // BL-0182: dismiss / remind_me_later / cta_clicked / cta_completed all
      // arrive here, so this one line puts every React and headless click into
      // the rule slice. Undefined when the controller holds no decision —
      // absent, not empty.
      ruleHandle: this._decision?.output?.rule_id,
      // Plan 282 TASK-9: the decision as a first-class field → wire
      // `decision_id`. The SDK fills `segment_handles` from the output it
      // indexed for `payloadId`; the controller holds no segment state of its
      // own.
      decisionId: decisionId ?? undefined,
      metadata: decisionId ? { ...metadata, decision_id: decisionId } : metadata,
    });


  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

// ── Entitlement gate controller ─────────────────────────────────────────────

/**
 * Options for creating an {@link EntitlementGate}.
 */
export interface EntitlementGateOptions {
  /** The entitlement handle to check (e.g. `'brand_kit'`, `'mp4_download'`). */
  handle: string;
  /** Optional context (usage, required tier, etc.). */
  context?: RevTurbineEntitlementContext;
  /**
   * When true, automatically resolve a gated placement for denied entitlements.
   * Default `false`.
   */
  autoGate?: boolean;
  /**
   * Optional placement request fields used when auto-gating needs to fetch
   * a placement and one is not attached to the entitlement response.
   */
  gatePlacementRequest?: Omit<RevTurbinePlacementRequestConfig, 'entitlementHandle'>;
  /** @internal Identity of the declarative Gate that owns this check. */
  gateSlot?: Pick<RevTurbineSurfaceSlotConfig, 'id' | 'name'>;
}

/**
 * Read-only snapshot of an {@link EntitlementGate}'s state.
 */
export interface EntitlementGateState {
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly result: EntitlementResult | null;
  readonly allowed: boolean;
  readonly limited: boolean;
  readonly denied: boolean;
  readonly gatedPlacement: PlacementOutput | null;
}

/**
 * Framework-agnostic entitlement check + auto-gate controller.
 *
 * Encapsulates the same check → gate-resolve flow that the React
 * `useEntitlement()` hook provides.
 *
 * @example
 * ```ts
 * const gate = new EntitlementGate(sdk, { handle: 'brand_kit', autoGate: true });
 * gate.onChange(() => updateUI(gate.state));
 * await gate.check();
 * if (gate.denied && gate.gatedPlacement) { showUpgradeModal(gate.gatedPlacement); }
 * ```
 */
/**
 * Whether an entitlement result denies access.
 *
 * A result denies when its `status` is `'denied'` OR the evaluator's `allowed`
 * verdict is explicitly `false`. The second clause matters for at-cap limit
 * rules: blocking enforcement — including the unset-enforcement default —
 * resolves `{ status: 'limited', allowed: false }`, and gating on status alone
 * silently granted access at the cap (plan 179 TASK-10; the cold-funnel
 * "cap never blocks" trap). Degrade mode (`limited` + `allowed: true`) stays
 * granted.
 */
export function entitlementResultDenies(result: EntitlementResult | null): boolean {
  return result !== null && (result.status === 'denied' || result.allowed === false);
}

export class EntitlementGate {
  private readonly sdk: RevTurbineCustomerSdk;
  private readonly options: EntitlementGateOptions;
  private readonly listeners = new Set<ChangeListener>();

  private _isLoading = false;
  private _error: string | null = null;
  private _result: EntitlementResult | null = null;
  private _gatedPlacement: PlacementOutput | null = null;
  // Dedup key for the passive gate_evaluated signal (plan 144 TASK-10). Re-emits
  // only when the evaluated outcome actually changes, not on every recheck.
  private _lastEvaluatedKey: string | null = null;
  // BL-0179 — a `config_unavailable` deny taken while the Playbook is still in
  // flight is not a verdict, it is a race the gate lost. It is PARKED here
  // rather than published: `_result` stays null, so `denied` stays false and no
  // `gate_evaluated` is emitted, until the load settles and the gate re-checks.
  private _awaitedResult: EntitlementResult | null = null;
  private _configRetries = 0;
  private _playbookUnsubscribe: (() => void) | null = null;
  // BL-0004 — held separately from the Playbook subscription for the same reason
  // `PlacementController` does: the Playbook one is torn down inside a check
  // cycle, the user-context one lives as long as the gate is mounted.
  private _userContextUnsubscribe: (() => void) | null = null;

  constructor(sdk: RevTurbineCustomerSdk, options: EntitlementGateOptions) {
    this.sdk = sdk;
    this.options = options;
  }

  /**
   * Stop listening for Playbook loads and user-context changes. Idempotent; call
   * it when the owning component unmounts (`useEntitlement` does).
   */
  dispose(): void {
    this.unsubscribePlaybook();
    this._userContextUnsubscribe?.();
    this._userContextUnsubscribe = null;
  }

  /**
   * Drop only the Playbook-load subscription — the within-check-cycle teardown
   * (BL-0179). A mounted gate keeps watching the user context (BL-0004).
   */
  private unsubscribePlaybook(): void {
    this._playbookUnsubscribe?.();
    this._playbookUnsubscribe = null;
  }

  /** Current state snapshot. */
  get state(): EntitlementGateState {
    return {
      isLoading: this._isLoading,
      error: this._error,
      result: this._result,
      allowed: this._result?.status === 'allowed',
      limited: this._result?.status === 'limited',
      denied: entitlementResultDenies(this._result),
      gatedPlacement: this._gatedPlacement,
    };
  }

  /** Convenience: `true` when the entitlement is allowed. */
  get allowed(): boolean { return this._result?.status === 'allowed'; }
  /** Convenience: `true` when usage is limited (partially exhausted). */
  get limited(): boolean { return this._result?.status === 'limited'; }
  /**
   * Convenience: `true` when the entitlement denies — `status: 'denied'`, or
   * the evaluator's `allowed` verdict is explicitly `false` (an at-cap limit
   * with blocking enforcement resolves `limited` + `allowed: false`; see
   * {@link entitlementResultDenies}).
   */
  get denied(): boolean { return entitlementResultDenies(this._result); }
  /** The raw entitlement result, or `null` before first check. */
  get result(): EntitlementResult | null { return this._result; }
  /** Resolved gated placement when `denied` and `autoGate` are active. */
  get gatedPlacement(): PlacementOutput | null { return this._gatedPlacement; }

  /**
   * Run the entitlement check. If denied and `autoGate` is true,
   * also resolves a gated placement.
   */
  async check(): Promise<EntitlementResult | null> {
    const { handle, context } = this.options;
    this._isLoading = true;
    this._error = null;
    this.notify();

    try {
      const res = await this.sdk.checkEntitlement(handle, context);

      // BL-0179 — the Playbook outran `checkEntitlement`'s own bounded wait and
      // is still loading, so this deny only says "not yet". Park it, stay in
      // `isLoading`, withhold `gate_evaluated` (a lost race is not an
      // evaluation and must not land in the gate funnel as a denial), and
      // re-check when the load settles.
      if (this.isTransientConfigMiss(res)) {
        const unsubscribe = this._playbookUnsubscribe ?? this.subscribeToPlaybookSettled();
        if (unsubscribe) {
          this._playbookUnsubscribe = unsubscribe;
          this._awaitedResult = res;
          return res;
        }
        // Cannot subscribe (a test double without `onPlaybookSettled`): nothing
        // would ever wake this gate, so publish the deny rather than park it.
      }

      this._awaitedResult = null;
      this.unsubscribePlaybook();
      // A real verdict ends the cycle, so the next race starts with a full
      // budget (a context change re-checks through this path).
      if (!CONFIG_MISS_REASONS.has(res.reason ?? '')) this._configRetries = 0;
      await this.publishResult(res);
      return res;
    } catch (err) {
      this._error = err instanceof Error ? err.message : String(err);
      this._gatedPlacement = null;
      this._awaitedResult = null;
      this.unsubscribePlaybook();
      return null;
    } finally {
      // Still `isLoading` while a config-race re-check is pending (BL-0179):
      // publishing a transient `config_unavailable` as a settled deny is what
      // made gates paint a permanent paywall.
      this._isLoading = this._awaitedResult !== null;
      this.notify();
    }
  }

  /**
   * Re-run the entitlement check (alias of {@link check}).
   *
   * An explicit recheck is a fresh cycle, so the config-race budget resets with
   * it (BL-0179) — the caller asking again is not the SDK retrying itself.
   */
  async recheck(): Promise<EntitlementResult | null> {
    this._configRetries = 0;
    return this.check();
  }

  /**
   * Publish a settled entitlement result: the state, the passive telemetry, and
   * the auto-gated placement.
   *
   * Extracted so the first-pass check and the post-config-wait finalize
   * (BL-0179) cannot drift apart — a second copy is how a re-check ends up
   * skipping the `gate_evaluated` emit or the `autoGate` resolution.
   */
  private async publishResult(res: EntitlementResult): Promise<void> {
    const { handle, autoGate, gatePlacementRequest } = this.options;
    this._result = res;

    // Passive evaluation → `gate_evaluated` (plan 144 TASK-10 / REQ-20, AC-11).
    // NEVER `gate_attempted` — that names an active, user-invoked gate run
    // (useGatedAction, TASK-14). `gate_limited` / `gate_denied` are not
    // separate emissions: the outcome field carries the status, which the
    // existing `limited` state and `onDenied` callback already surface.
    // Deduped so a recheck with an unchanged outcome stays quiet; best-effort
    // so a telemetry hiccup never breaks the gate.
    this.emitGateEvaluated(handle, res);

    if (!autoGate || !entitlementResultDenies(res)) {
      this._gatedPlacement = null;
    } else if (res.placement) {
      this._gatedPlacement = res.placement;
    } else {
      // Let a declarative Gate arbitrate the modal lane while its denied placement is resolving.
      if (this.options.gateSlot) this.notify();
      this._gatedPlacement = await this.resolveGatedPlacement(handle, res, gatePlacementRequest);
    }
  }

  /**
   * Resolve the Access Gate placement for a denied check (BL-0426 (4)).
   *
   * `getPlacement` is asked first, exactly as before — an authored slot named
   * by `gatePlacementRequest`, or a custom `localRuntime.resolvers.getPlacement`,
   * still answers. When it finds nothing, the gate decides through the same
   * gated surface slot `<Gate>` uses: the gated template ids plus the handle
   * and this check's status, through the pure local decision path (D-39).
   * `getPlacement({ entitlementHandle })` alone names no slot, so in local mode
   * it never found the gate. The fallback is best-effort: it never turns a
   * settled deny into an error.
   */
  private async resolveGatedPlacement(
    handle: string,
    res: EntitlementResult,
    request: EntitlementGateOptions['gatePlacementRequest'],
  ): Promise<PlacementOutput | null> {
    const requested = await this.sdk.getPlacement({ ...request, entitlementHandle: handle });
    if (requested) return requested;
    try {
      return await this.decideGatedSlot(handle, res, request);
    } catch {
      return null;
    }
  }

  /** The `<Gate>`-equivalent gated-slot decision for {@link resolveGatedPlacement}. */
  private async decideGatedSlot(
    handle: string,
    res: EntitlementResult,
    request: EntitlementGateOptions['gatePlacementRequest'],
  ): Promise<PlacementOutput | null> {
    const controller = new PlacementController(this.sdk, {
      surfaceSlot: {
        id: request?.slotId ?? `entitlement_gate:${handle}`,
        name: request?.slotId ?? `entitlement_gate:${handle}`,
        surfaceTemplateIds: [...GATED_SURFACE_TEMPLATE_IDS],
        metadata: {
          surface_slot_category: 'gated',
          entitlement_handle: handle,
          entitlement_status: res.status === 'limited' ? 'limited' : 'denied',
        },
      },
      autoTrackImpression: false,
    });
    try {
      const decision = await controller.load();
      return decision?.visible ? decision.output ?? null : null;
    } finally {
      controller.dispose();
    }
  }

  /**
   * Is this deny a race against a Playbook load rather than a verdict?
   *
   * Two conditions, both required. The reason must name a config miss —
   * `config_unavailable` in Server mode, `entitlement_not_in_playbook` in
   * local mode, which is the same fact under a mode-specific name — AND the
   * load state must still be `loading`. Once a Playbook is loaded the state is
   * `ready` and `entitlement_not_in_playbook` is the honest terminal verdict it
   * has always been; this never reinterprets it.
   *
   * Bounded by {@link MAX_CONFIG_RETRIES}: a provider that never yields a
   * config must settle into the fail-closed deny instead of re-checking
   * forever.
   */
  private isTransientConfigMiss(res: EntitlementResult): boolean {
    if (!CONFIG_MISS_REASONS.has(res.reason ?? '')) return false;
    if (!entitlementResultDenies(res)) return false;
    if (this._configRetries >= MAX_CONFIG_RETRIES) return false;
    return this.playbookLoadState() === 'loading';
  }

  /**
   * Re-check once a Playbook load attempt settles, if the deny we parked was
   * only a config race and a config is now available (BL-0179).
   *
   * Bounded three ways, mirroring `PlacementController`: only while a parked
   * deny exists, only when the settled state is `ready`, and never more than
   * {@link MAX_CONFIG_RETRIES} times.
   */
  private handlePlaybookSettled(): void {
    if (!this._awaitedResult) {
      this.unsubscribePlaybook();
      return;
    }
    const state = this.playbookLoadState();
    if (this._configRetries >= MAX_CONFIG_RETRIES || state !== 'ready') {
      // Nothing more is coming — publish the deny we are holding so the gate
      // stops reporting `isLoading` and reports it honestly.
      if (state !== 'loading') void this.finalizeAwaitedConfig();
      return;
    }
    this._configRetries += 1;
    this.unsubscribePlaybook();
    void this.check();
  }

  /**
   * Give up waiting: publish the parked `config_unavailable` deny as the
   * answer, with the `gate_evaluated` emit that was withheld while a re-check
   * was still expected.
   */
  private async finalizeAwaitedConfig(): Promise<void> {
    const parked = this._awaitedResult;
    if (!parked) return;
    this._awaitedResult = null;
    this.unsubscribePlaybook();
    try {
      await this.publishResult(parked);
    } catch (err) {
      this._error = err instanceof Error ? err.message : String(err);
      this._gatedPlacement = null;
    } finally {
      this._isLoading = false;
      this.notify();
    }
  }

  /**
   * Read the SDK's Playbook load state, degrading to `null` on a hand-rolled
   * test double that predates it — same contract as {@link watchUserContext}:
   * an SDK that can break the host app's render has failed at its one hard
   * guarantee. A `null` state is never transient, so such a double keeps
   * today's fail-closed behaviour exactly.
   */
  private playbookLoadState(): RevTurbinePlaybookLoadState | null {
    const read = (this.sdk as Partial<RevTurbineCustomerSdk>).getPlaybookLoadState;
    return typeof read === 'function' ? read.call(this.sdk) : null;
  }

  /** Subscribe to Playbook load settles, degrading on an older test double. */
  private subscribeToPlaybookSettled(): (() => void) | null {
    const subscribe = (this.sdk as Partial<RevTurbineCustomerSdk>).onPlaybookSettled;
    if (typeof subscribe !== 'function') return null;
    return subscribe.call(this.sdk, () => { this.handlePlaybookSettled(); });
  }

  /**
   * Emit the passive `gate_evaluated` signal for a resolved entitlement result
   * (plan 144 TASK-10). Deduped on handle+outcome for the gate's lifetime, and
   * best-effort — telemetry must never break a gate check.
   */
  private emitGateEvaluated(handle: string, res: EntitlementResult): void {
    const key = `${handle}|${res.status}`;
    if (this._lastEvaluatedKey === key) return;
    this._lastEvaluatedKey = key;
    const gateSlot = this.options.gateSlot;
    try {
      void this.sdk.emitPlatformEvent('gate_evaluated', {
        entitlement_handle: handle,
        outcome: res.status, // 'allowed' | 'limited' | 'denied'
        ...(gateSlot?.id ? { gate_id: gateSlot.id, slot_name: gateSlot.name } : {}),
        gated: entitlementResultDenies(res),
        reason: res.reason ?? null,
        limit: res.limit ?? null,
        used: res.used ?? null,
        remaining: res.remaining ?? null,
        // BL-0062 (gap G3): the rule whose limit/enablement produced `outcome`.
        // This is not local plumbing — until scaffold v0.1.337 the winner was
        // discarded inside `deriveLocalEntitlementFromConfiguredRules`, five
        // frames below this emit, so there was nothing here to read. The result
        // now carries it and the event names it.
        rule_handle: res.rule_handle ?? null,
      }, { immediate: false });
    } catch {
      // Best-effort telemetry — never surface a gate error from this.
    }
  }

  /** Subscribe to state changes. Returns an unsubscribe function. */
  onChange(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /**
   * Re-evaluate whenever the user context changes (plan 194 REQ-3).
   *
   * `notify()` fires only from inside `check()` — it announces this gate's own
   * re-check and never knew a context change had happened. So after
   * `update({ usage: … })` the SDK returned `denied` while a mounted gate kept
   * rendering granted children, and only a remount or a manual `recheck()`
   * fixed it.
   *
   * Only re-checks a gate that has already produced a result: before the first
   * `check()` there is nothing on screen to be stale, and firing then would
   * turn every `identify()` at startup into a redundant evaluation.
   *
   * `sdk.convert()` reloads the UserContext (BL-0004), so this is also what
   * flips a mounted `useCan` gate to allowed after a conversion.
   *
   * Returns an unsubscribe function. Call it when the gate is discarded —
   * without that, a gate outlives its consumer and keeps re-checking.
   * Idempotent: a second call returns the first subscription rather than
   * orphaning it, and {@link dispose} drops it too.
   */
  watchUserContext(): () => void {
    const existing = this._userContextUnsubscribe;
    if (existing) return existing;
    // `onUserContextChange` is new in this release, and `RevTurbineCustomerSdk`
    // is a class consumers hand-roll test doubles for. A double built against
    // the previous surface would otherwise throw from inside a React effect —
    // and an SDK that can break the host app's render has failed at its one
    // hard guarantee. Degrade to the pre-subscription behaviour instead.
    const subscribe = (this.sdk as Partial<RevTurbineCustomerSdk>).onUserContextChange;
    if (typeof subscribe !== 'function') return () => {};

    const inner = subscribe.call(this.sdk, () => {
      if (this._result === null && !this._isLoading) return;
      void this.check();
    });
    const unsubscribe = () => {
      inner();
      this._userContextUnsubscribe = null;
    };
    this._userContextUnsubscribe = unsubscribe;
    return unsubscribe;
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

// ── SDK session ─────────────────────────────────────────────────────────────

/**
 * Options for {@link initRevTurbine}, extending the standard init options
 * with optional bootstrap placements.
 */
export type SdkSessionOptions = RevTurbineInitInputOptions & {
  /** Placements to bootstrap (preload decisions) on creation. */
  bootstrapPlacements?: Array<{
    placement: RevTurbinePlacementConfig;
    userId?: string;
    contextMode?: RevTurbineContextMode;
    overrides?: RevTurbinePlacementDecisionOverrides;
    traits?: Record<string, string | number | boolean>;
    ttlMs?: number;
  }>;
};

/**
 * A fully-initialized SDK session with convenience methods for creating
 * placement and entitlement controllers, updating user context,
 * and accessing the underlying SDK instance.
 *
 * This is the recommended entry point for headless (non-React) consumers.
 *
 * @example
 * ```ts
 * const session = await initRevTurbine({
 *   tenantId: 'tenant_abc',
 *   publicKey: 'rtk_…',
 *   endpoint: 'https://edge.example.com',
 *   mode: 'snippet',
 *   user: { id: 'user_123', plan_handle: 'pro' },
 * });
 *
 * // Get a placement by slot ID
 * const banner = session.placement({ surfaceSlot: { id: 'upsell_banner' } });
 * const decision = await banner.load();
 *
 * // Check an entitlement with auto-gate
 * const gate = session.entitlement({ handle: 'brand_kit', autoGate: true });
 * await gate.check();
 *
 * // Update user context (works in any runtime mode)
 * session.identify('user_456', { plan_handle: 'enterprise' });
 * session.setUserContext({ personalization: { company: 'Acme' } });
 * ```
 */
export class SdkSession {
  /** The underlying SDK instance. Use for advanced/direct operations. */
  readonly sdk: RevTurbineCustomerSdk;
  /** Resolved theme. */
  readonly theme: RevTurbineTheme;

  constructor(sdk: RevTurbineCustomerSdk, theme: RevTurbineTheme) {
    this.sdk = sdk;
    this.theme = theme;
  }

  // ── User context ────────────────────────────────────────────────────────

  /**
   * Identify a user and optionally set traits/context.
   * Triggers segment re-evaluation and clears decision cache.
   */
  identify(userId: string, contextOrTraits?: Parameters<RevTurbineCustomerSdk['identify']>[1]): void {
    this.sdk.identify(userId, contextOrTraits);
  }

  /** Sign the user out; the SDK is disabled until the next `identify()`. */
  resetIdentity(): void {
    this.sdk.resetIdentity();
  }

  /**
   * Hard-reset the user context to a blank slate (no trait inference) —
   * removes every user-context value plus usage balances and clears the
   * decision cache, interaction state, and impression history. Mostly for
   * demo / fixture flows. See {@link RevTurbineCustomerSdk.resetUserContext}.
   */
  resetUserContext(): void {
    this.sdk.resetUserContext();
  }

  /**
   * Merge fields into the current user context.
   * Triggers segment re-evaluation.
   */
  setUserContext(context: RevTurbineUserContext): void {
    this.sdk.setUserContext(context);
  }

  /** Get the current resolved user context (includes `tenant_id`, `user_id`). */
  getUserContext(): ReturnType<RevTurbineCustomerSdk['getUserContext']> {
    return this.sdk.getUserContext();
  }

  /** Update usage balances (e.g. after a meter event). */
  updateUsage(balances: UsageBalances): void {
    this.sdk.updateUsage(balances);
  }

  /**
   * Patch the session-scoped user context — the whole-context-minus-`id`
   * upsert (`update({ plan: {...} })`, `update({ usage: {...} })`, …).
   * Alias of the SDK's `update()`, promoted onto the session facade so the
   * documented `session.update()` verb is real (plan 179 Q-1/Q-3 ruling).
   * Unrecognized keys warn (prod-visible, once per session) and drop, exactly
   * as on the SDK — plan 191 Q-5 made the warning prod-visible rather than
   * dev-only, so this comment was stale in the direction that matters.
   */
  update(patch: RevTurbineUpdateInput, options?: { moment?: boolean }): void {
    this.sdk.update(patch, options);
  }

  /** Fetch full user context from the server (server runtime mode). */
  async fetchUserContext(userId: string): Promise<UserTargetingContext> {
    return this.sdk.fetchUserContext(userId);
  }

  /** Get the current trial status. */
  async getTrialStatus(): Promise<RevTurbineTrialContext> {
    return this.sdk.getTrialStatus();
  }

  /** Get a snapshot of current usage balances. */
  getUsage(): RevTurbineUsageSnapshot {
    return this.sdk.getUsage();
  }

  // ── Placement controllers ──────────────────────────────────────────────

  /**
   * Create a {@link PlacementController} bound to this session's SDK.
   *
   * @example
   * ```ts
   * const banner = session.placement({ surfaceSlot: { id: 'upsell_banner' } });
   * await banner.load();
   * if (banner.visible) { renderBanner(banner.content); }
   * ```
   */
  placement(options: PlacementControllerOptions): PlacementController {
    const controller = new PlacementController(this.sdk, options);
    // BL-0004 — a session-created controller is the headless equivalent of a
    // mounted slot, so it watches the user context from the start: `sdk.convert()`
    // reloads the context and this is what re-decides against it. `dispose()`
    // drops the subscription, exactly as the React binding's unmount does.
    controller.watchUserContext();
    return controller;
  }

  /**
   * One-shot: register a surface slot, fetch a decision, and return it.
   *
   * For repeated use or interaction tracking, prefer {@link placement} which
   * returns a full controller.
   *
   * `surfaceTemplateIds` limits the slot to those templates. Omitted, the
   * slot accepts the templates the Playbook declares for `slotId`.
   */
  async getPlacementBySlotId(
    slotId: string,
    options?: Omit<PlacementControllerOptions, 'surfaceSlot' | 'placement'> & {
      /** Surface template ids this slot accepts; defaults to the Playbook's declaration for the slot. */
      surfaceTemplateIds?: string[];
    },
  ): Promise<RevTurbinePlacementDecision | null> {
    const { surfaceTemplateIds, ...controllerOptions } = options ?? {};
    const ctrl = this.placement({
      ...controllerOptions,
      surfaceSlot: {
        id: slotId,
        name: slotId,
        ...(surfaceTemplateIds && surfaceTemplateIds.length > 0 ? { surfaceTemplateIds } : {}),
      },
    });
    try {
      return await ctrl.load();
    } finally {
      // One-shot: nothing holds this controller afterwards, so its subscriptions
      // must not outlive the call (BL-0004).
      ctrl.dispose();
    }
  }

  /**
   * Get a raw placement output by request config (slot, entitlement, plan, or chained).
   * Returns the full {@link PlacementOutput} or `null`.
   */
  async getPlacement(config: RevTurbinePlacementRequestConfig): Promise<PlacementOutput | null> {
    return this.sdk.getPlacement(config);
  }

  // ── Entitlement controllers ────────────────────────────────────────────

  /**
   * Create an {@link EntitlementGate} bound to this session's SDK.
   *
   * @example
   * ```ts
   * const gate = session.entitlement({ handle: 'brand_kit', autoGate: true });
   * await gate.check();
   * if (gate.denied) { showGate(gate.gatedPlacement); }
   * ```
   */
  entitlement(options: EntitlementGateOptions): EntitlementGate {
    const gate = new EntitlementGate(this.sdk, options);
    // BL-0004 — symmetric with `placement()`: a session-created gate is the
    // headless equivalent of a mounted gate, so a `convert()` that reloads the
    // UserContext re-checks it without the host wiring the subscription itself.
    // `dispose()` drops it. (React's `useEntitlement` calls `watchUserContext()`
    // for the same reason; it is idempotent.)
    gate.watchUserContext();
    return gate;
  }

  /**
   * One-shot entitlement check. For auto-gating or reactive updates,
   * prefer {@link entitlement} which returns a full controller.
   */
  async checkEntitlement(
    handle: string,
    context?: RevTurbineEntitlementContext,
  ): Promise<EntitlementResult> {
    return this.sdk.checkEntitlement(handle, context);
  }

  /**
   * The entitlement check as a `can` question — alias of
   * {@link checkEntitlement}, promoted onto the session facade so
   * `session.can('batch_export')` works without the `session.sdk` escape
   * hatch (plan 179 Q-1/Q-3 ruling). Read `.allowed` for the verdict; an
   * at-cap blocked limit resolves `limited` + `allowed: false`.
   */
  async can(
    handle: string,
    context?: RevTurbineEntitlementContext,
  ): Promise<EntitlementResult> {
    return this.sdk.checkEntitlement(handle, context);
  }

  // ── Events ─────────────────────────────────────────────────────────────

  /** Track a custom event. */
  async trackEvent(name: string, data?: Record<string, JsonObject[string]>): Promise<void> {
    return this.sdk.trackEvent(name, data);
  }

  /**
   * Track an event — the advertised alias of {@link trackEvent}, first-class
   * on the session facade so headless code carries the full telemetry surface
   * (plan 179 ruling, Kent 2026-08-13). Powers analytics, frequency caps,
   * attribution, and experiments.
   */
  track(name: string, data?: Record<string, JsonObject[string]>): Promise<void> {
    return this.sdk.track(name, data);
  }

  /** Notify mounted slots of a safe moment and send its marked analytics event. */
  moment(name?: string, data?: Record<string, JsonObject[string]>): void {
    this.sdk.moment(name, data);
  }

  /**
   * Flush buffered events immediately. Headless processes are often
   * short-lived (scripts, jobs, edge handlers) — call this before exit so
   * buffered `track()` events aren't lost with the process.
   */
  async flushEvents(): Promise<void> {
    return this.sdk.flushEvents();
  }
}

// ── Factory ─────────────────────────────────────────────────────────────────

/**
 * Create a fully-initialized SDK session.
 *
 * This is the recommended entry point for headless (non-React) consumers.
 * It handles:
 * 1. SDK initialization via `initRevTurbine()`
 * 2. User identification (`options.user.id` is required — without it the
 *    session is disabled and reports one `user_id_required` diagnostic;
 *    `options.user` may also be a `Promise` of the user, applied as an
 *    `identify()` when it resolves)
 * 3. Theme resolution (from RevTurbineConfig or API)
 * 4. Placement bootstrapping (preloading decisions)
 *
 * The returned {@link SdkSession} exposes the full imperative API:
 * user context management, placement controllers, entitlement gates,
 * and event tracking.
 * Connected initialization waits for a supplied user promise and the first
 * eligible environment admission. Resolve identity independently of awaiting
 * this function; code that needs the returned session to resolve its user
 * would otherwise wait indefinitely. Local-only initialization retains its
 * immediate disabled session while identity is pending.
 *
 * @example
 * ```ts
 * const session = await initRevTurbine({
 *   tenantId: 'tenant_abc',
 *   publicKey: 'rtk_…',
 *   endpoint: 'https://edge.example.com',
 *   mode: 'snippet',
 *   user: { id: 'user_123', plan_handle: 'pro' },
 *   bootstrapPlacements: [
 *     { placement: { name: 'pricing_banner' } },
 *   ],
 * });
 * ```
 *
 * @public
 */
export async function initRevTurbine<TUser extends RevTurbineInitUser = RevTurbineInitUser>(
  options: SdkSessionOptions & { user: Exact<RevTurbineInitUser, TUser> | RevTurbineInitUserPromise },
): Promise<SdkSession> {
  const { bootstrapPlacements, ...rest } = options;
  const initOptions = rest as RevTurbineInitInputOptions;
  const sdk = initRevTurbineCore(initOptions);

  // Identify the user. `user` with a non-empty `id` is required (ST-1416);
  // a plain-JS caller who omits it gets a disabled SDK and one typed
  // diagnostic from the constructor, never a throw — so there is nothing to
  // identify here.
  const user = initOptions.user;
  // A promised user is applied by the SDK itself when it resolves.
  if (user && typeof user === 'object' && !('then' in user) && user.id) {
    const { id, ...context } = user;
    sdk.identify(id, context as IdentifyContextInput);
  }

  try {
    await sdk.whenEnvironmentAdmitted();
  } catch (error) {
    sdk.dispose();
    throw error;
  }

  // Resolve theme — BL-0477: the same branding ladder and the same opt-in as
  // `<RevTurbineProvider>`. It used to read only the Playbook's `theme` (so the
  // explicit `branding` option was ignored) and otherwise fetch
  // `/api/sdk/theme` unconditionally, with a placeholder host and bearer in
  // local mode. Now: explicit `branding` → branding API → legacy Playbook
  // `theme` → the embedded default, and the theme API only with
  // `fetchThemeOverride` and a public key.
  const resolvedBranding = sdk.getBranding();
  const brandingTheme = resolvedBranding.branding.theme;
  // `BrandingConfig.theme` is a deliberate passthrough record; `RevTurbineTheme`
  // is the authoritative token shape (the same boundary as the React provider).
  const baseTheme = resolvedBranding.source !== 'default' && brandingTheme && Object.keys(brandingTheme).length > 0
    ? (brandingTheme as RevTurbineThemeInput)
    : undefined;
  let theme: RevTurbineTheme = mergeTheme(baseTheme, baseThemeForScheme(initOptions.colorScheme ?? 'light'));
  const themePublicKey = resolveBrowserPublicKey(initOptions);
  if (initOptions.fetchThemeOverride && themePublicKey) {
    theme = await loadTheme({
      colorScheme: initOptions.colorScheme,
      publicKey: themePublicKey,
      endpoint: initOptions.endpoint ?? DEFAULT_HOSTED_ENDPOINT,
      base: baseTheme,
      onOverride: (override) => {
        sdk.setApiBranding(override && Object.keys(override).length > 0 ? { theme: override } : undefined);
      },
    });
  }

  // Bootstrap placements
  if (bootstrapPlacements && bootstrapPlacements.length > 0) {
    const sdkUserId = sdk.getUserContext().user_id;
    const preloads = [];

    for (const item of bootstrapPlacements) {
      const placementId = await sdk.registerPlacement(item.placement);
      const userId = item.userId || sdkUserId;
      if (!userId) continue;
      preloads.push({
        placementId,
        userId,
        contextMode: item.contextMode,
        overrides: item.overrides,
        traits: item.traits,
        ttlMs: item.ttlMs,
      });
    }

    if (preloads.length > 0) {
      await sdk.bootstrapPlacementDecisions(preloads);
    }
  }

  return new SdkSession(sdk, theme);
}
