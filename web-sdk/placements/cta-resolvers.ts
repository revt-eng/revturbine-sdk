import type { JsonObject, UserContextInput } from '../customer-side';
import type { CtaResolver, CtaResolverContext, PlacementUiPath, CtaFallback, CtaCheckoutGuard } from './types';

/** Context supplied to an app-owned server mutation handler. */
export interface ServerActionContext {
  /** The placement whose CTA initiated the action. */
  placement: CtaResolverContext['placement'];
  /** The authored CTA action type (v1 documents `extend_trial`). */
  actionType: string;
  /** Resolved CTA identity and mounted interaction recorder, when available. */
  cta?: CtaResolverContext;
  /** Tenant-authored custom CTA parameters, when present. */
  params: Record<string, unknown>; // sdk-ok: type-definition
}

/** Result returned after the app's backend accepts or refuses the mutation. */
export interface ServerActionResult {
  success: boolean;
  /** Fresh server-authoritative context to merge after a successful mutation. */
  userContext?: UserContextInput;
}

/** App handler that calls its own backend for a server-owned mutation. */
export type ServerActionHandler = (context: ServerActionContext) => Promise<ServerActionResult>;

/** Map of authored CTA action type to app-owned server mutation handler. */
export type ServerActionMap = Record<string, ServerActionHandler>;

export interface ServerActionResolverCallbacks {
  applyUserContext: (context: UserContextInput) => void;
  trackResult: (context: ServerActionContext, success: boolean, error?: Error) => void | Promise<void>;
}

/**
 * Legacy CTA action names and the authored names that replace them (BUG-1192).
 *
 * A placement CTA is delivered with the type exactly as authored in the
 * Playbook (`open_checkout`, `view_plans`). Before that, the engine renamed
 * them to the content-path names `open_checkout_modal` and `navigate_to_plans`,
 * so the legacy names are still accepted as registrations. They are deprecated:
 * registering one warns once per process and files the resolver under the
 * authored name, so both spellings address one entry.
 */
const LEGACY_CTA_ACTION_ALIASES: Readonly<Record<string, string>> = {
  open_checkout_modal: 'open_checkout',
  navigate_to_plans: 'view_plans',
};

/** The one vocabulary a CTA action type resolves to: a legacy alias maps to its authored name. */
export function canonicalCtaActionType(type: string): string {
  return Object.prototype.hasOwnProperty.call(LEGACY_CTA_ACTION_ALIASES, type)
    ? LEGACY_CTA_ACTION_ALIASES[type]
    : type;
}

const warnedLegacyCtaActionTypes = new Set<string>();

function warnLegacyCtaActionType(type: string): void {
  if (canonicalCtaActionType(type) === type || warnedLegacyCtaActionTypes.has(type)) return;
  warnedLegacyCtaActionTypes.add(type);
  console.warn(
    `[RevTurbine] CTA action type "${type}" is deprecated; register "${canonicalCtaActionType(type)}" instead. ` +
      'The legacy name still works and addresses the same resolver.',
  );
}

/** Forget which deprecation warnings were already shown (test helper). */
export function resetLegacyCtaActionWarnings(): void {
  warnedLegacyCtaActionTypes.clear();
}

/**
 * Registry mapping CTA action types to resolver functions.
 *
 * For a Studio custom path, register `custom:<handle>`. A plain `custom`
 * resolver handles any unregistered custom path. A custom handle never
 * invokes a built-in resolver such as checkout.
 *
 * Customers register a {@link CtaResolver} against an action type — typically a
 * tenant-defined custom action name surfaced through `parseUiPath` — so the
 * {@link PlacementRenderer} can dispatch a CTA click to dedicated logic instead
 * of the generic `onCtaClick` callback. Built-in action types may also be
 * overridden by registering a resolver for them.
 *
 * The deprecated names `open_checkout_modal` and `navigate_to_plans` address
 * the same entries as `open_checkout` and `view_plans` (see
 * {@link canonicalCtaActionType}).
 */
export class CtaResolverRegistry {
  private readonly resolvers = new Map<string, CtaResolver>();

  /**
   * Register a resolver for an action type. Re-registering the same type
   * replaces the previous resolver (and warns), matching the slot-type
   * registry's override semantics. A deprecated alias (`open_checkout_modal`,
   * `navigate_to_plans`) warns once and registers under the authored name.
   */
  register(type: string, resolver: CtaResolver): void {
    warnLegacyCtaActionType(type);
    const key = canonicalCtaActionType(type);
    if (this.resolvers.has(key)) {
      console.warn(`[RevTurbine] Replacing existing CTA resolver for action type "${key}".`);
    }
    this.resolvers.set(key, resolver);
  }

  /**
   * Remove the resolver for an action type.
   * Returns true if a resolver was registered and removed.
   */
  unregister(type: string): boolean {
    return this.resolvers.delete(canonicalCtaActionType(type));
  }

  /** Look up the resolver registered for an action type, if any. */
  get(type: string): CtaResolver | undefined {
    return this.resolvers.get(canonicalCtaActionType(type));
  }

  /** Whether a resolver is registered for an action type. */
  has(type: string): boolean {
    return this.resolvers.has(canonicalCtaActionType(type));
  }

  /** Remove every registered resolver. */
  clear(): void {
    this.resolvers.clear();
  }
}

/** Singleton default CTA resolver registry. */
let defaultCtaResolverRegistry: CtaResolverRegistry | null = null;

/**
 * Get or create the default global CTA resolver registry. The
 * {@link PlacementRenderer} uses this when no `ctaResolvers` prop is supplied.
 */
export function getDefaultCtaResolverRegistry(): CtaResolverRegistry {
  if (!defaultCtaResolverRegistry) {
    defaultCtaResolverRegistry = new CtaResolverRegistry();
  }
  return defaultCtaResolverRegistry;
}

/**
 * Reset the default CTA resolver registry (useful for testing and for tearing
 * down tenant-specific resolvers).
 */
export function resetDefaultCtaResolverRegistry(): void {
  defaultCtaResolverRegistry = null;
}

/**
 * Register a {@link CtaResolver} on the default global registry.
 *
 * This is the ergonomic entry point for customers:
 *
 * ```ts
 * registerCtaResolver('connect_crm', (uiPath) => {
 *   openCrmModal(uiPath.url, uiPath.params);
 * });
 * ```
 */
export function registerCtaResolver(type: string, resolver: CtaResolver): void {
  getDefaultCtaResolverRegistry().register(type, resolver);
}

/**
 * Remove a resolver from the default global registry.
 * Returns true if a resolver was registered and removed.
 */
export function unregisterCtaResolver(type: string): boolean {
  return getDefaultCtaResolverRegistry().unregister(type);
}

/**
 * Bridge an SDK-init `uiPathResolvers` map into a {@link CtaResolverRegistry}
 * so resolvers supplied at init actually dispatch on CTA clicks (plan 174
 * TASK-1 / F-70). Called by the SDK constructor after the init-time coverage
 * check runs.
 *
 * Explicit registrations take precedence: an action type already present in
 * the registry (via {@link registerCtaResolver} or a direct `register`) is
 * left untouched, and a later explicit registration replaces the bridged
 * entry through the registry's normal override semantics. Each bridged
 * resolver receives the clicked CTA's raw path record and optional context.
 * Legacy output uses `cta_path` as before; init-time coverage checks stay the same. A rejected async resolver is logged,
 * never thrown into the click handler.
 *
 * Returns a cleanup function that unregisters exactly the entries this call
 * bridged, skipping any the customer has since replaced.
 */
export function bridgeUiPathResolversIntoRegistry(
  resolvers: Record<string, (uiPath: JsonObject, context?: CtaResolverContext) => void | Promise<void>>,
  registry: CtaResolverRegistry = getDefaultCtaResolverRegistry(),
): () => void {
  const bridged = new Map<string, CtaResolver>();
  for (const [type, resolver] of Object.entries(resolvers)) {
    if (registry.has(type)) continue;
    const wrapped: CtaResolver = (_uiPath, context) => {
      const raw = context.path ?? context.placement.cta_path ?? context.placement.ui_path ?? {};
      void Promise.resolve()
        .then(() => resolver(raw as JsonObject, context)) // sdk-ok: boundary-parse — authored cta_path record
        .catch((error) => {
          console.error(`[RevTurbine] uiPathResolvers.${type} failed:`, error);
        });
    };
    registry.register(type, wrapped);
    bridged.set(type, wrapped);
  }
  return () => {
    for (const [type, wrapped] of bridged) {
      if (registry.get(type) === wrapped) {
        registry.unregister(type);
      }
    }
  };
}

const builtinSnoozeResolvers = new WeakSet<CtaResolver>();

/** Whether this is the SDK's reminder resolver, which records its own interaction. @internal */
export function isBuiltinSnoozeResolver(resolver: CtaResolver | undefined): boolean {
  return resolver !== undefined && builtinSnoozeResolvers.has(resolver);
}

/**
 * Register the built-in `snooze` CTA resolver (plan 174 TASK-6 companion /
 * Q-5): an authored `snooze` ui-path dispatches to the SDK's remind-later
 * verb, honoring a payload-authored `remind_later_minutes` window when the
 * placement output carries one (plan 167; the verb's default matches the
 * 60-minute tenant default). Called by the SDK constructor AFTER the init
 * `uiPathResolvers` bridge, and skips registration when a `snooze` resolver
 * already exists — so a customer's resolver (init map or explicit
 * registration, before or after init) always wins. Returns a cleanup that
 * unregisters only this entry.
 */
export function registerBuiltinSnoozeResolver(
  snooze: (outputId: string, seconds?: number) => void,
  registry: CtaResolverRegistry = getDefaultCtaResolverRegistry(),
): () => void {
  if (registry.has('snooze')) return () => {};
  const resolver: CtaResolver = (_uiPath, context) => {
    const raw = context.placement as Record<string, unknown>; // sdk-ok: boundary-parse — decision output extra field
    const minutes = typeof raw.remind_later_minutes === 'number' ? raw.remind_later_minutes : undefined;
    const seconds = minutes !== undefined ? minutes * 60 : undefined;
    if (context.remindLater) context.remindLater(seconds);
    else snooze(context.placement.output_id, seconds);
  };
  builtinSnoozeResolvers.add(resolver);
  registry.register('snooze', resolver);
  return () => {
    if (registry.get('snooze') === resolver) {
      registry.unregister('snooze');
    }
  };
}

const serverActionResolvers = new WeakSet<CtaResolver>();

/** Whether a resolver owns the asynchronous interaction result. @internal */
export function isServerActionResolver(resolver: CtaResolver | undefined): boolean {
  return resolver !== undefined && serverActionResolvers.has(resolver);
}

/**
 * Register app-owned server actions behind the existing CTA registry.
 *
 * Called after the init `uiPathResolvers` bridge and built-ins, so any resolver
 * the customer registered through those surfaces wins. A later explicit
 * `registerCtaResolver()` still replaces this entry normally. Handler failures
 * are contained, reported, and tracked without applying context.
 */
export function registerServerActionResolvers(
  actions: ServerActionMap,
  callbacks: ServerActionResolverCallbacks,
  registry: CtaResolverRegistry = getDefaultCtaResolverRegistry(),
): () => void {
  const registered = new Map<string, CtaResolver>();
  for (const [actionType, handler] of Object.entries(actions)) {
    if (registry.has(actionType)) continue;
    const resolver: CtaResolver = (uiPath, resolverContext) => {
      const context: ServerActionContext = {
        placement: resolverContext.placement,
        cta: resolverContext,
        actionType,
        params: uiPath.params ?? {},
      };
      const trackSafely = async (success: boolean, error?: Error) => {
        try {
          await callbacks.trackResult(context, success, error);
        } catch (trackingError) {
          console.error(`[RevTurbine] serverActions.${actionType} telemetry failed:`, trackingError);
        }
      };
      void (async () => {
        let result: ServerActionResult;
        try {
          result = await handler(context);
        } catch (error) {
          const failure = error instanceof Error ? error : new Error(String(error));
          console.error(`[RevTurbine] serverActions.${actionType} failed:`, failure);
          await trackSafely(false, failure);
          return;
        }
        if (!result || result.success !== true) {
          console.error(`[RevTurbine] serverActions.${actionType} reported failure.`);
          await trackSafely(false);
          return;
        }
        if (result.userContext) callbacks.applyUserContext(result.userContext);
        await trackSafely(true);
      })();
    };
    serverActionResolvers.add(resolver);
    registry.register(actionType, resolver);
    registered.set(actionType, resolver);
  }
  return () => {
    for (const [actionType, resolver] of registered) {
      if (registry.get(actionType) === resolver) registry.unregister(actionType);
    }
  };
}

/**
 * Dispatch a CTA activation: invoke the registered resolver for the action
 * type if one exists, otherwise fall back to the supplied callback.
 *
 * Returns `true` when a registered resolver handled the click, `false` when it
 * fell through to `fallback`. A registered resolver fully handles the action —
 * the fallback is not also called.
 */
export function dispatchCtaClick(
  uiPath: PlacementUiPath,
  context: CtaResolverContext,
  resolvers: CtaResolverRegistry,
  fallback?: CtaFallback,
  checkoutGuard?: CtaCheckoutGuard,
): boolean {
  if (canonicalCtaActionType(uiPath.type) === 'open_checkout') {
    const unavailable = checkoutGuard?.(uiPath, context);
    if (unavailable) {
      fallback?.(uiPath, unavailable);
      return false;
    }
  }
  const handle = uiPath.type === 'custom' ? (uiPath.params?.handle ?? uiPath.params?.cta_path_handle) : undefined;
  const custom = typeof handle === 'string' && handle ? resolvers.get(`custom:${handle}`) : undefined;
  const resolver = custom ?? resolvers.get(uiPath.type);
  if (resolver) {
    resolver(uiPath, context);
    return true;
  }
  fallback?.(uiPath);
  return false;
}
