'use client';

import { ActionGateHost } from '../placements/ActionGateHost';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  initRevTurbine,
  resolveBrowserPublicKey,
  DEFAULT_HOSTED_ENDPOINT,
  type RevTurbineCustomerSdk,
  type RevTurbineInitInputOptions,
  type RevTurbinePlacementConfig,
  type RevTurbinePlacementDecisionInput,
  type RevTurbineUserContext,
  type RevTurbineInitUser,
  type RevTurbineInitUserPromise,
  type Exact,
  type ExactInitOptions,
  type IdentifyContextInput,
  type UserContextInput,
} from '../customer-side';
import type { RevTurbineTheme, RevTurbineThemeInput } from '../theme/types';
import {
  DEFAULT_THEME,
  baseThemeForScheme,
  mergeTheme,
  type RevTurbineColorScheme,
} from '../theme/defaults';
import { useResolvedColorScheme } from '../theme/useColorScheme';
import { loadTheme } from '../theme/theme-loader';
import {
  RevTurbineThemeProvider,
  useRevTurbineThemeProviderPresent,
} from '../theme/ThemeContext';
import { installAnnotatedCapture, type AnnotatedCaptureOptions } from '../telemetry';
import { RevTurbineContext } from './useRevTurbine';
import {
  INIT_STATUS_OK,
  initStatusForError,
  type RevTurbineInitPhase,
  type RevTurbineInitStatus,
} from './init-status';
import { InitFailureDiagnostic } from './InitFailureDiagnostic';
import { isProductionBuild } from '../build-mode';

/**
 * The part of `options.user` (minus `id`) the provider forwards to
 * `identify()` on mount (BL-0403).
 *
 * `identify()` is the identity verb and merges a deliberately narrow key set
 * (`account_id`, `email`, `plan`, `plan_handle`, `usage`, `entitlements`,
 * `custom`, `personalization`); any other key it reports as "dropped
 * unrecognized user-context key(s)". The session fields below are legitimate
 * `options.user` input — `update()` accepts every one of them — and the SDK
 * constructor has ALREADY merged them into the held context from
 * `options.user`, so forwarding them only produced a false warning on every
 * mount (and a spurious `sdk_validation_warning` event). They are stripped
 * here; re-applying them through `update()` instead would be a redundant
 * second write, and one that could make a stale init `trial` look newer
 * than an `initialData.trialStatus`.
 *
 * Keys the SDK does not recognise at all, and server-assigned keys, are NOT
 * stripped: identify() still reports those, exactly as a direct call would.
 */
type ProviderIdentifyInput = IdentifyContextInput &
  Partial<
    Pick<
      UserContextInput,
      | 'email_type'
      | 'trial'
      | 'payment_failed'
      | 'payment_at_risk'
      | 'tiers'
      | 'instances'
      | 'experiments'
      | 'derived_config_version'
      | 'context_hash'
      | 'derived_computed_at'
    >
  >;

function identifyContextOf(context: ProviderIdentifyInput): IdentifyContextInput {
  const {
    email_type: _emailType,
    trial: _trial,
    payment_failed: _paymentFailed,
    payment_at_risk: _paymentAtRisk,
    tiers: _tiers,
    instances: _instances,
    experiments: _experiments,
    derived_config_version: _derivedConfigVersion,
    context_hash: _contextHash,
    derived_computed_at: _derivedComputedAt,
    ...identity
  } = context;
  return identity;
}

type BootstrapPlacementInput =Omit<RevTurbinePlacementDecisionInput, 'placementId'> & {
  placement: RevTurbinePlacementConfig;
};

export type RevTurbineProviderProps<
  TUser extends RevTurbineInitUser = RevTurbineInitUser,
  TOptions extends RevTurbineInitInputOptions = RevTurbineInitInputOptions,
> = {
  /**
   * SDK initialization options. Accepts optional provider or factory.
   *
   * `options.user` with a non-empty `id` is **required** (ST-1416): the SDK
   * has no anonymous mode, so mount the provider inside your authenticated
   * tree, once the user is known. Omitting `user` or `user.id` is a compile
   * error; a missing user at runtime (`null`, omitted, blank id) leaves the SDK
   * disabled with one loud `user_id_required` diagnostic.
   *
   * `options.user` may instead be a `Promise` of the user (`0.16.0`): while it
   * is pending the SDK is disabled and silent and a `<Gate>` renders nothing;
   * when it resolves the SDK behaves as `identify()` with that user, without a
   * remount. A resolved blank id or a rejection is the same loud error. Keep
   * the promise stable (memoise it, as you do `options`): a new promise
   * identity re-initialises the SDK exactly as a new user object does, and a
   * result that arrives after unmount or re-initialisation is ignored.
   *
   * `options.user` is exact-checked (plan 191 REQ-3): a key the user context
   * does not declare — the `user: { id, context: { plan_handle } }` shape the
   * docs used to teach — fails to compile, including when `options` is built
   * in an un-annotated `useMemo`, which is precisely where TypeScript's own
   * excess-property check stops applying.
   */
  options: TOptions & ExactInitOptions<TOptions> & { user: Exact<RevTurbineInitUser, TUser> | RevTurbineInitUserPromise };
  /** Report an initialization failure once for this provider generation. Children remain mounted. */
  onError?: (error: Error) => void;
  /** Placements to bootstrap (preload decisions) on mount. */
  bootstrapPlacements?: BootstrapPlacementInput[];
  /**
   * Opt into annotated DOM capture (plan 144 TASK-15). When set, one delegated
   * listener per event is installed at the document root; a click on an element
   * with `data-rt-event` emits that event with its allowlisted `data-rt-prop-*`
   * / `data-rt-ref` values — never text, input values, hrefs, or selectors, and
   * never a password / file / hidden / payment control (REQ-14). `true` uses the
   * defaults; pass {@link AnnotatedCaptureOptions} to configure events/caps.
   * Omit to disable. Memoize an object value to avoid re-installing.
   */
  domCapture?: boolean | AnnotatedCaptureOptions;
  /**
   * Light/dark palette for rendered placements (plan 233 TASK-6).
   *
   * Deliberately a provider prop rather than an SDK init option: `options`
   * identity drives re-initialization, so a scheme toggle placed there would
   * rebuild the SDK on every switch. That was the customer workaround this
   * replaces. Defaults to `'system'`, which follows `prefers-color-scheme` and
   * keeps following it.
   *
   * A branding theme still applies on top — the scheme only selects which base
   * palette its tokens merge over.
   */
  colorScheme?: RevTurbineColorScheme;
  /** React children. */
  children: React.ReactNode;
};

/**
 * Stable empty array used as the default for bootstrapPlacements.
 * Avoids creating a new array identity on every render which would
 * retrigger the initialization useEffect in an infinite loop.
 */
const EMPTY_BOOTSTRAP: BootstrapPlacementInput[] = [];

/**
 * Cheap, one-level-deep equality check over an options object's own keys
 * (BL-0375). Used only to decide whether a *dev-mode* warning fires when
 * `options` is recreated with the same content — never to change init
 * behavior. Deliberately shallow rather than a deep/JSON comparison: it must
 * be safe to run on every options change without throwing on functions or
 * circular references a host might pass in an option value.
 */
function isShallowEqualOptions(
  a: RevTurbineInitInputOptions,
  b: RevTurbineInitInputOptions,
): boolean {
  if (a === b) return true;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => Object.is(a[key as keyof RevTurbineInitInputOptions], b[key as keyof RevTurbineInitInputOptions]));
}

/**
 * React context provider for the RevTurbine SDK.
 *
 * Wraps your application to provide SDK access to all child components.
 * Handles initialization, user identification, and optional placement bootstrap.
 *
 * @example
 * ```tsx
 * <RevTurbineProvider
 *   options={{ tenantId: 'abc', publicKey: 'rtk_…', endpoint: '/api', mode: 'react', user: { id: 'user_123' } }}
 * >
 *   <App />
 * </RevTurbineProvider>
 * ```
 *
 * @public
 */
export function RevTurbineProvider<
  TUser extends RevTurbineInitUser = RevTurbineInitUser,
  TOptions extends RevTurbineInitInputOptions = RevTurbineInitInputOptions,
>({
  options,
  onError,
  bootstrapPlacements,
  domCapture,
  colorScheme = 'system',
  children,
}: RevTurbineProviderProps<TUser, TOptions>) {
  const stableBootstrap = bootstrapPlacements ?? EMPTY_BOOTSTRAP;
  const [sdk, setSdk] = useState<RevTurbineCustomerSdk | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState('');
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const [initStatus, setInitStatus] = useState<RevTurbineInitStatus>(INIT_STATUS_OK);
  const [theme, setTheme] = useState<RevTurbineTheme>(DEFAULT_THEME);
  // The branding tokens as resolved at init, kept so a scheme change can
  // re-merge them over the other palette WITHOUT re-running initialization.
  // `null` means "init finished and resolved no branding tokens"; `undefined`
  // means "init has not reported yet". The distinction keeps the scheme effect
  // from painting a default theme over a not-yet-initialized provider.
  const [brandingInput, setBrandingInput] = useState<RevTurbineThemeInput | null | undefined>(undefined);
  const resolvedScheme = useResolvedColorScheme(colorScheme);
  const [contextVersion, setContextVersion] = useState(0);
  const previousOptionsRef = useRef<RevTurbineInitInputOptions | null>(null);
  const previousBootstrapRef = useRef<BootstrapPlacementInput[] | null>(null);
  // An app-mounted RevTurbineThemeProvider above us owns the theme (plan 233
  // TASK-5, Kent ruling Q-2: explicit local intent always beats a resolved
  // default). Read here, at our own level, so it reflects ancestors only.
  const appOwnsTheme = useRevTurbineThemeProviderPresent();
  const warnedThemeOverrideRef = useRef(false);
  // One-time-ever warning (BL-0375) for the specific case that most often
  // indicates an accidental re-init: a *new* options object whose content is
  // identical to the previous one. Separate from the identity-change warning
  // above, which fires on every such render — this one fires once, is louder
  // about the fix (memoize), and is a strict superset condition of it.
  const warnedEquivalentOptionsRef = useRef(false);

  useEffect(() => {
    if (isProductionBuild()) {
      previousOptionsRef.current = options;
      previousBootstrapRef.current = stableBootstrap;
      return;
    }

    if (previousOptionsRef.current && previousOptionsRef.current !== options) {
      console.warn('[RevTurbine] RevTurbineProvider options prop identity changed. Memoize options to avoid unnecessary SDK re-initialization.');

      if (!warnedEquivalentOptionsRef.current && isShallowEqualOptions(previousOptionsRef.current, options)) {
        warnedEquivalentOptionsRef.current = true;
        console.warn(
          '[RevTurbine] RevTurbineProvider `options` was recreated with structurally equivalent content. '
            + 'A new object identity still re-initializes the SDK (disposing the previous instance) even '
            + 'when nothing meaningful changed. Memoize `options` (useMemo/useState, hoisting it out of '
            + 'render, etc.) to avoid repeated bootstraps.',
        );
      }
    }

    if (previousBootstrapRef.current && previousBootstrapRef.current !== stableBootstrap) {
      console.warn('[RevTurbine] RevTurbineProvider bootstrapPlacements identity changed. Memoize bootstrap arrays to avoid repeated preloads.');
    }

    previousOptionsRef.current = options;
    previousBootstrapRef.current = stableBootstrap;
  }, [options, stableBootstrap]);

  // The override is silent otherwise: the app's theme simply wins and the SDK's
  // resolved branding never paints, which looks identical to branding being
  // misconfigured. Say so once, in development.
  useEffect(() => {
    if (!appOwnsTheme || warnedThemeOverrideRef.current || isProductionBuild()) return;
    warnedThemeOverrideRef.current = true;
    console.warn(
      '[RevTurbine] A RevTurbineThemeProvider is mounted above RevTurbineProvider, so it owns the '
        + 'theme, and the SDK-resolved branding (the `branding` option / Branding API / Playbook '
        + '`theme`) is NOT applied to placements. That is the supported way to take over theming — '
        + 'remove the outer provider if you meant the SDK to resolve it.',
    );
  }, [appOwnsTheme]);

  // Re-resolve the rendered theme whenever the branding tokens or the scheme
  // change. This is what makes a scheme toggle a re-render rather than a
  // rebuild: it never touches `options`, so the init effect does not re-run and
  // the SDK instance identity is preserved (plan 233 AC-7).
  useEffect(() => {
    sdk?.setColorScheme(resolvedScheme);
    if (brandingInput === undefined) return;
    setTheme(mergeTheme(brandingInput, baseThemeForScheme(resolvedScheme)));
  }, [brandingInput, resolvedScheme, sdk]);

  // Annotated DOM capture (plan 144 TASK-15). One delegated listener per event
  // at the document root; emits only allowlisted `data-rt-*` values, redacted by
  // `capture`. Off unless `domCapture` is set.
  useEffect(() => {
    if (!sdk || !domCapture || typeof document === 'undefined') return;
    const captureOptions = typeof domCapture === 'object' ? domCapture : {};
    return installAnnotatedCapture(document, (eventName, props) => {
      void sdk.capture(eventName, props).catch(() => {
        // Best-effort — a capture failure must never surface to host UI.
      });
    }, captureOptions);
  }, [sdk, domCapture]);

  useEffect(() => {
    let mounted = true;
    // Hoisted out of `initialize` (BL-0375) so the cleanup below can reach the
    // instance this run created, even though `initialize` is async and may
    // still be in flight — or may have thrown before assigning it — when a
    // later render tears this effect down. Effect cleanups run
    // synchronously, so this cannot race the assignment inside `initialize`.
    let instanceToDispose: ReturnType<typeof initRevTurbine> | undefined;
    let stopObservingDraft: (() => void) | undefined;

    async function initialize() {
      // Declared outside the try so the catch can report through it (plan 182
      // TASK-5). `initRevTurbine` is synchronous and first, so by the time any
      // realistic init failure happens — identify, theme load, placement
      // registration, bootstrap — the instance exists.
      let nextSdk: ReturnType<typeof initRevTurbine> | undefined;
      // Which phase is running, so a failure can say where it happened rather
      // than only what threw (plan 233 TASK-2).
      let phase: RevTurbineInitPhase = 'construct';
      try {
        // Widened deliberately, not cast. Exactness is enforced at the PROP
        // boundary by `ExactInitOptions<TOptions>`; re-entering
        // `initRevTurbine`'s own generic would ask TypeScript to prove a
        // composition of two independent exactness mappings, which it cannot.
        // The assignment still type-checks, so nothing is being suppressed.
        // The provider is the React integration, so it labels telemetry as
        // such unless the app says otherwise. `mode` changes no behavior.
        const initOptions: RevTurbineInitInputOptions = { ...options, mode: options.mode ?? 'react' };
        nextSdk = initRevTurbine(initOptions);
        // Recorded immediately so an unmount/dep-change that fires before
        // `initialize` finishes still disposes this instance (BL-0375) rather
        // than only ever disposing instances that reached `setSdk`.
        instanceToDispose = nextSdk;

        // The SDK constructor already merges options.user into userContext.
        // If options.user has structured fields, call identify() to ensure
        // segment recalculation and cache invalidation happen.
        //
        // `id` is an `options.user` key, NOT an identify-context key: it is
        // the first identify() argument. Passing the whole `user` object
        // through as the context therefore tripped the plan 191 unrecognized-
        // key guardrail on EVERY provider mount — a console warning plus an
        // `sdk_validation_warning` event per session, for correct integration
        // code. Strip it here rather than teaching the guardrail to ignore
        // `id`, which would also hide it from direct identify() callers who
        // really did put the id in the wrong place.
        //
        // BL-0403: the same applies to the session fields identify() does not
        // merge (`trial`, `tiers`, `payment_failed`, …) — see
        // {@link identifyContextOf}. The constructor already merged them.
        phase = 'identify';
        const user = options.user;
        if (user && typeof user === 'object' && (user as { id?: string }).id) {
          const { id, ...context } = user as { id: string } & ProviderIdentifyInput;
          nextSdk.identify(id, identifyContextOf(context));
        }

        phase = 'environment';
        await nextSdk.whenEnvironmentAdmitted();
        if (!mounted) return;

        // Theme — the branding ladder is the BASE, always resolved without a
        // network call.
        //
        // Plan 184: this previously fell back to an unconditional
        // `GET /api/sdk/theme` whenever the Playbook carried no theme — which
        // in Server mode (no `localRuntime`) was ALWAYS, against an endpoint no
        // control plane implemented. Every Server-mode consumer ate a
        // guaranteed 404 on init. The fetch is now opt-in via
        // `fetchThemeOverride`, and when enabled it layers OVER this base
        // rather than replacing it.
        phase = 'theme';
        // Plan 233 TASK-3: resolve through the SDK's branding ladder rather than
        // reading `localRuntime.playbook.theme` directly.
        //
        // The ladder (explicit `branding` → branding API → legacy config `theme`
        // → defaults) already existed and `getBranding()` already used it — but
        // the renderer did not, so the two disagreed. Reading the Playbook here
        // meant rung 1 never reached `useRevTurbineTheme()`: a customer who
        // followed our own `VAL-DEP-01` warning (move `theme` out of the config,
        // pass the SDK `branding` argument) lost all theming and got white
        // modals in a dark app, because in local mode the Playbook's `theme` was
        // the only source the renderer read — and the CLI *strips* that field on
        // ingestion. Following our advice broke the product.
        //
        // `getBranding()` also reads the RESOLVED config rather than the raw
        // option, so a Playbook normalized at init (plan 233 TASK-1) is what
        // gets consulted.
        const resolvedBranding = nextSdk.getBranding();
        const brandingTheme = resolvedBranding.branding.theme;
        // `BrandingConfig.theme` is a deliberate passthrough record — scaffold
        // does not replicate the SDK's ~40 rendering tokens, so `RevTurbineTheme`
        // is the authoritative shape and this is the sanctioned boundary cast.
        // The default rung (BL-0477: the embedded light theme) is not a brand
        // base — the colour-scheme palette below supplies it.
        const baseTheme =
          resolvedBranding.source !== 'default' && brandingTheme && Object.keys(brandingTheme).length > 0
            ? (brandingTheme as RevTurbineThemeInput)
            : undefined;

        // BL-0477: the theme API authenticates with the public key alone; with
        // no public key there is nothing to fetch (never a placeholder bearer
        // or a placeholder host).
        const themePublicKey = resolveBrowserPublicKey(options);
        if (options.fetchThemeOverride && themePublicKey) {
          // Const capture: `nextSdk` is a `let ... | undefined`, and TS cannot
          // prove it is still assigned inside the `onOverride` closure below
          // (TS18048 under the release build's declaration emit).
          const initializedSdk = nextSdk;
          await loadTheme(
            {
              publicKey: themePublicKey,
              endpoint: options.endpoint ?? DEFAULT_HOSTED_ENDPOINT,
              base: baseTheme,
              // Feed the raw override into the SDK's branding-API rung so
              // `getBranding()` and `useRevTurbineTheme()` resolve from the
              // same value — otherwise the two could report different branding
              // for one tenant (plan 184).
              onOverride: (override) => {
                initializedSdk.setApiBranding(
                  override && Object.keys(override).length > 0 ? { theme: override } : undefined,
                );
                if (mounted) {
                  // Keep raw brand tokens separate from the display palette so
                  // both failed fetches and later scheme changes use defaults
                  // for the current scheme. Explicit branding still wins.
                  setBrandingInput(resolvedBranding.source === 'explicit'
                    ? baseTheme ?? null
                    : override ?? baseTheme ?? null);
                }
              },
            },
          );
        } else if (mounted) {
          // Only record the branding tokens here. The scheme effect below owns
          // setTheme, so flipping light/dark re-merges these over the other
          // palette without re-entering initialization (plan 233 AC-7).
          setBrandingInput(baseTheme ?? null);
        }

        phase = 'placements';
        // Bootstrap preloads — derive userId from the SDK's own user context.
        const sdkUserId = nextSdk.getUserContext().user_id;
        const preloads: RevTurbinePlacementDecisionInput[] = [];
        for (const item of stableBootstrap) {
          const placementId = await nextSdk.registerPlacement(item.placement);
          const itemUserId = item.userId || sdkUserId;
          if (!itemUserId) continue;
          preloads.push({
            placementId,
            userId: itemUserId,
            contextMode: item.contextMode,
            overrides: item.overrides,
            traits: item.traits,
            ttlMs: item.ttlMs,
          });
        }

        if (preloads.length > 0) {
          phase = 'bootstrap';
          await nextSdk.bootstrapPlacementDecisions(preloads);
        }

        if (!mounted) return;
        if (options.playbook === 'draft') {
          const initialized = nextSdk;
          let lastError: Error | undefined;
          stopObservingDraft = initialized.onPlaybookSettled(() => {
            if (!mounted) return;
            const error = initialized.getPlaybookAdmissionError();
            if (error === lastError) return;
            lastError = error;
            setInitStatus(error ? initStatusForError('environment', error) : INIT_STATUS_OK);
            setError(error?.message ?? '');
            setIsReady(!error);
            if (error) {
              try { onErrorRef.current?.(error); } catch { /* Keep the provider available for recovery. */ }
            }
          });
        }
        setSdk(nextSdk);
        setInitStatus(INIT_STATUS_OK);
        setIsReady(true);
      } catch (error) {
        nextSdk?.dispose();
        if (!mounted) return;
        try { onErrorRef.current?.(error instanceof Error ? error : new Error(String(error))); } catch { /* Host callbacks cannot break failure cleanup. */ }
        // Plan 174 TASK-4 (F-69b): propagate the cause — the constant string
        // alone hid the real failure from useRevTurbine().error.
        console.error('[RevTurbine] SDK provider initialization failed:', options.playbook === 'draft' && error instanceof Error ? error.message : error);
        const cause = error instanceof Error ? error.message : String(error);
        // Anonymous "the SDK itself failed" beacon (plan 182 TASK-5). Undefined
        // only when the synchronous constructor threw — a malformed-options
        // develop-time error that already fails loudly.
        // The telemetry message is the init PHASE and the error's constructor
        // name only: an exception message can carry customer data (an id in a
        // URL, a trait in a parse error), and this lane must carry none.
        const errorName = error instanceof Error && /^[A-Za-z]{1,40}$/.test(error.name) ? error.name : 'NonError';
        nextSdk?.reportSdkError('provider_init_failed', `provider_init_failed at ${phase}: ${errorName}`);
        // Reachable with no instance — `sdk` is null from here, so every probe
        // the SDK exposes is gone and this is the only thing left to ask
        // (plan 233 TASK-2).
        const status = initStatusForError(phase, error);
        console.error(`[RevTurbine] ${status.remediation}`);
        setInitStatus(status);
        setError(`Failed to initialize RevTurbine SDK provider: ${cause}`);
        setIsReady(false);
      }
    }

    void initialize();

    return () => {
      mounted = false;
      stopObservingDraft?.();
      // BL-0375: this effect's cleanup previously only flipped `mounted`,
      // leaving the SDK instance this run created (its flush interval,
      // page-unload listeners, and any buffered telemetry) running forever
      // once a new `options`/`stableBootstrap` identity replaced it — a
      // rebuild that happens on every render for a host that doesn't memoize
      // `options` (the exact shape web's dogfood provider had until BL-0358).
      // `dispose()` flushes pending telemetry and detaches those listeners
      // before the next run's `initRevTurbine` constructs the replacement.
      // `instanceToDispose` is set synchronously inside `initialize` (there is
      // no `await` before the assignment), so it is populated here even when
      // this cleanup fires while `initialize` is still awaiting later work —
      // covering the case that matters most, an options change that fires
      // before the previous init settled.
      if (instanceToDispose) {
        try {
          instanceToDispose.dispose();
        } catch (disposeError) {
          // Best-effort, matching every other teardown path in this provider —
          // a disposal failure must never surface to host UI.
          console.error('[RevTurbine] Failed to dispose previous SDK instance:', disposeError);
        }
      }
    };
  }, [options, stableBootstrap]);

  const setContext = useCallback((context: RevTurbineUserContext) => {
    if (!sdk) return;
    sdk.setUserContext(context);
    setContextVersion((v) => v + 1);
  }, [sdk]);

  const value = useMemo(() => ({
    sdk,
    isReady,
    error,
    initStatus,
    colorScheme: resolvedScheme,
    setContext,
  // Deps intentionally limited — contextVersion change triggers re-render
  }), [sdk, isReady, error, initStatus, resolvedScheme, setContext, contextVersion]);

  const body = (
    <>
      {children}
      {sdk && <ActionGateHost sdk={sdk} />}
      {!initStatus.ok && !isProductionBuild() ? (
        <InitFailureDiagnostic status={initStatus} />
      ) : null}
    </>
  );

  return (
    <RevTurbineContext.Provider value={value}>
      {appOwnsTheme ? body : (
        <RevTurbineThemeProvider theme={theme}>{body}</RevTurbineThemeProvider>
      )}
    </RevTurbineContext.Provider>
  );
}
