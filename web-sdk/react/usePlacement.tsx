'use client';

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  type RevTurbinePlacementConfig,
  type SdkMetadata,
  type RevTurbineSurfaceSlotConfig,
  type RevTurbinePlacementContent,
  type RevTurbinePlacementDecision,
  type RevTurbinePlacementDecisionOverrides,
  type RevTurbineContextMode,
} from '../customer-side';
import { PlacementController } from '../controllers';
import type { PlacementExposureMode } from '../controllers';
import { exposureManager, type ExposureBasis } from '../telemetry';
import { useRevTurbine } from './useRevTurbine';
import { RevTurbineRouteContext } from './RevTurbineRoute';
import { currentBrowserRoute } from '../slot-route';

/**
 * Options for the {@link usePlacement} hook.
 */
export type UsePlacementOptions = {
  /** Placement configuration (name, scope key, metadata). */
  placement?: RevTurbinePlacementConfig;
  /** Mounted inline or overlay behavior. */
  slotKind?: 'inline' | 'overlay';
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
  /** Automatically load a decision on mount. Default `true`. */
  autoLoad?: boolean;
  /**
   * Whether a visible decision auto-tracks a resolution-time impression. Default
   * `true`. Set `false` to suppress it — e.g. when you attach {@link
   * UsePlacementResult.exposureRef} and want the impression to fire on viewport
   * exposure instead (plan 144 TASK-9 / REQ-15). Read at mount.
   */
  autoTrackImpression?: boolean;
  /**
   * When the presentation-writing `impression` fires (plan 144 TASK-11 / REQ-17).
   * `legacy_resolution` (default) fires at resolution as today; `render` at
   * render; `viewport` on viewport exposure (falling back to resolution when
   * `IntersectionObserver` is unavailable). Only `viewport` moves the dashboard
   * denominator — attach {@link UsePlacementResult.exposureRef} to the visual
   * root to use it. Read at mount.
   */
  placementExposure?: PlacementExposureMode;
};

/**
 * Result returned by the {@link usePlacement} hook.
 */
export type UsePlacementResult = {
  isLoading: boolean;
  error: string;
  placementId: string;
  visible: boolean;
  decision: RevTurbinePlacementDecision | null;
  content: RevTurbinePlacementContent['content'] | null;
  refresh: () => Promise<void>;
  /** Hide the presentation on automatic expiry without recording dismissal. */
  expire: () => void;
  dismiss: (cooldownMs?: number) => Promise<void>;
  /** Snooze this occurrence, optionally attributing it to an authored CTA index. */
  snooze: (seconds?: number, ctaIndex?: number) => Promise<void>;
  remindMeLater: (seconds?: number) => Promise<void>;
  /** Activate an authored CTA index, or record a legacy target-only click. */
  ctaClick: (ctaTarget?: string | number, metadata?: SdkMetadata) => Promise<void>;
  ctaComplete: (ctaTarget?: string) => Promise<void>;
  /**
   * Ref callback to attach to the placement's true visual root (plan 144
   * TASK-9). RevTurbine observes when that element enters the viewport for
   * viewport-qualified exposure; when `IntersectionObserver` is unavailable it
   * falls back to render (`exposure_basis: 'render_fallback'`, AC-10). Attaching
   * it is optional and never adds a wrapper element (REQ-18/REQ-19).
   */
  exposureRef: (element: Element | null) => void;
  /**
   * How the placement's visual root was exposed, or `null` before it enters the
   * viewport (plan 144 TASK-9). `'render_fallback'` when `IntersectionObserver`
   * is unavailable (AC-10). Only meaningful once {@link
   * UsePlacementResult.exposureRef} is attached.
   */
  exposureBasis: ExposureBasis | null;
};

/**
 * React hook for loading a placement decision and managing interactions.
 *
 * Handles registration, decision fetching, impression tracking,
 * and exposes interaction methods (dismiss, remind me later, CTA click/complete).
 *
 * @example
 * ```tsx
 * const { visible, content, ctaClick, dismiss } = usePlacement({
 *   placement: { name: 'pricing_banner' },
 *   userId: 'user_123',
 * });
 *
 * if (!visible) return null;
 * return (
 *   <div>
 *     <h2>{content?.header}</h2>
 *     <button onClick={() => ctaClick()}>{content?.cta_label}</button>
 *   </div>
 * );
 * ```
 */
export function usePlacement({
  placement,
  surfaceSlot,
  slotKind,
  userId,
  contextMode = 'auto',
  overrides,
  traits,
  ttlMs,
  autoLoad = true,
  autoTrackImpression,
  placementExposure,
}: UsePlacementOptions): UsePlacementResult {
  const { sdk, isReady } = useRevTurbine();
  const [, forceUpdate] = useState(0);
  const controllerRef = useRef<PlacementController | null>(null);
  const exposureCleanupRef = useRef<(() => void) | null>(null);

  // BL-0207 / D-30 — the slot's route is computed HERE, in the React layer:
  // the nearest <RevTurbineRoute> pattern, else the browser pathname. Held in
  // a ref and read by the controller at emission time, so a route change
  // never rebuilds the controller and a slot evaluated after a client-side
  // navigation reports the route it was evaluated on.
  const declaredRoute = useContext(RevTurbineRouteContext);
  const routeRef = useRef<string | null>(declaredRoute);
  routeRef.current = declaredRoute;

  const resolvedUserId = userId || (sdk ? sdk.getUserContext().user_id : '');
  const placementKey = useMemo(
    () => JSON.stringify({ placement: placement ?? null, surfaceSlot: surfaceSlot ?? null }),
    [placement, surfaceSlot],
  );

  // Re-create controller when SDK or placement config changes
  useEffect(() => {
    if (!sdk) {
      controllerRef.current = null;
      return;
    }

    const ctrl = new PlacementController(sdk, {
      slotKind,
      placement: placement ?? undefined,
      surfaceSlot: surfaceSlot ?? undefined,
      userId: resolvedUserId || undefined,
      contextMode,
      overrides,
      traits,
      ttlMs,
      autoTrackImpression,
      placementExposure,
      route: () => routeRef.current ?? currentBrowserRoute(),
    });

    controllerRef.current = ctrl;
    forceUpdate((v) => v + 1);

    const unsub = ctrl.onChange(() => {
      forceUpdate((v) => v + 1);
    });

    // BL-0004 — re-decide when the user context changes. This is what takes a
    // converted placement off screen in place: `sdk.convert()` reloads the
    // UserContext, and a mounted slot that is not watching it keeps rendering a
    // placement the user has just upgraded past.
    const unwatch = ctrl.watchUserContext();
    const stopMoments = slotKind ? sdk.onMoment(name => { void ctrl.load(name); }) : undefined;
    const stopTimer = slotKind ? sdk.onQualifierTick(() => { void ctrl.load(undefined, 'qualifier'); }) : undefined;

    return () => {
      unsub();
      unwatch();
      stopMoments?.();
      stopTimer?.();
      // Drops the controller's Playbook-load subscription too (BL-0177), so an
      // unmounted slot never re-decides.
      ctrl.dispose();
      controllerRef.current = null;
    };
  // Deps intentionally limited — surfaceKey identity triggers refetch -- keyed on serialized placementKey for referential stability
  }, [sdk, placementKey, resolvedUserId, slotKind]);

  // Update controller user/options when they change (without recreating)
  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl || !sdk) return;
    // Options that can change between loads are passed fresh to load()
    // through the controller's options, but PlacementController reads them
    // from the constructor. For simplicity, if key options change we reset.
  }, [resolvedUserId, contextMode, overrides, traits, ttlMs, sdk]);

  // BL-0251 — `sdk` and `placementKey` are dependencies even though the body
  // does not read them: they are what rebuilds the controller above, and the
  // effect below re-loads only when this callback's identity changes. Without
  // them a controller rebuilt because the host published a new SDK instance
  // (or changed the slot config) was never loaded, so the slot stayed parked
  // on its initial empty state for the life of the mount.
  const loadDecision = useCallback(async () => {
    const ctrl = controllerRef.current;
    if (!ctrl || !isReady || !resolvedUserId) return;
    await ctrl.load();
  }, [isReady, resolvedUserId, sdk, placementKey, declaredRoute]);

  useEffect(() => {
    if (!autoLoad) return;
    void loadDecision();
  }, [autoLoad, loadDecision]);

  // Ref callback for the placement's true visual root. Observe when it enters
  // the viewport and hand the exposure basis to the controller (plan 144
  // TASK-9). Stable identity (refs + module singleton), so it never re-attaches.
  const exposureRef = useCallback((element: Element | null) => {
    exposureCleanupRef.current?.();
    exposureCleanupRef.current = null;
    if (!element) return;
    // The root rendered → `placement_rendered` (and, in `render` mode, the
    // impression). Then observe for viewport exposure → `placement_exposed`
    // (and, in `viewport` mode, the impression).
    controllerRef.current?.markRendered();
    exposureCleanupRef.current = exposureManager.observe(element, {}, (basis) => {
      controllerRef.current?.markVisible(basis);
    });
  }, []);

  // Stop observing when the hook unmounts.
  useEffect(() => {
    return () => {
      exposureCleanupRef.current?.();
      exposureCleanupRef.current = null;
    };
  }, []);

  const ctrl = controllerRef.current;
  const state = ctrl?.state;

  return {
    isLoading: state?.isLoading ?? false,
    error: state?.error ?? '',
    placementId: state?.placementId ?? '',
    visible: state?.visible ?? false,
    decision: state?.decision ?? null,
    content: state?.content ?? null,
    refresh: async () => { await ctrl?.refresh(); },
    expire: () => ctrl?.hidePresentation(),
    dismiss: async (cooldownMs?: number) => { await ctrl?.dismiss(cooldownMs); },
    snooze: async (seconds?: number, ctaIndex?: number) => { await ctrl?.snooze(seconds, ctaIndex); },
    remindMeLater: async (seconds?: number) => { await ctrl?.remindMeLater(seconds); },
    ctaClick: async (ctaTarget, metadata) => { await ctrl?.ctaClick(ctaTarget, metadata); },
    ctaComplete: async (ctaTarget) => { await ctrl?.ctaComplete(ctaTarget); },
    exposureRef,
    exposureBasis: state?.exposureBasis ?? null,
  };
}