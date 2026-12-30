---
title: Configuration Reference
description: Complete InitOptions specification — all configurable parameters with defaults and mode-specific requirements.
---

Complete reference for `RevTurbineInitOptions` and related configuration types.

## RevTurbineInitOptions

### Required Fields

In `revturbine_server` and `custom_endpoints` modes the browser needs `publicKey`; `tenantId` is optional because the key names its tenant. In `local_only` mode neither is needed — `initRevTurbine({ runtimeMode: 'local_only', localRuntime: { playbook } })` is a complete configuration. For copy-paste examples per runtime, see [Initialize the SDK](/getting-started/initialization/).

| Field | Type | Description |
|---|---|---|
| `tenantId` | `string` | Your RevTurbine tenant identifier. Optional whenever `publicKey` is supplied: the key is bound to one tenant and the SDK reads the tenant back from the Playbook it fetches. A `tenantId` that disagrees with the key's tenant is ignored with a one-time warning; the key wins. Required by `RevTurbineServer`, where it must be the server key's own tenant. |
| `publicKey` | `string` | In the browser: your public key (`rtk_…`, type `public`, minted under **Settings → API Token Management → Ingest Keys**). Safe to ship in a bundle. Add your app's origins to the key's allowed origins, or Playbook delivery is refused with `403 origin_not_allowed`. See [Production Readiness → Keys](/operate/production-readiness/#keys). |
| `apiKey` | `string` | Your server key (`rtk_…`, type `server`), minted under **Settings → API Token Management → Server Token**. Trusted backend `initRevTurbine` in `RuntimeMode.Server` uses it for Playbook delivery and event ingest; `RevTurbineServer` uses it for client sessions and server-only writes. Evaluation remains local. Never ship it to a browser. As of `0.11.0` it is not accepted as a browser credential — pass `publicKey` there; `ingestPublicKey` was removed (BL-0113). |

### Runtime Configuration

| Field | Type | Default | Description |
|---|---|---|---|
| `runtimeMode` | `'revturbine_server' \| 'custom_endpoints' \| 'local_only'` | `'revturbine_server'` | How the SDK loads its Playbook; evaluation remains local |
| `endpoint` | `string` | `'https://revturbine.com/app'` | RevTurbine control-plane URL; omit it for the hosted service |
| `mode` | `'react' \| 'snippet' \| 'iframe'` | `'snippet'` (`'react'` when `<RevTurbineProvider>` initializes the SDK) | Integration label carried in telemetry; no decision depends on it |
| `endpointOverrides` | `Partial<RevTurbineEndpointOverrides>` | — | Route the SDK's non-decision calls through your own endpoints (`custom_endpoints` mode) |
| `configProvider` | `RevTurbineConfigProvider` | — | Custom provider for the Playbook; implement `getPlaybook()` |
| `localRuntime` | `RevTurbineLocalRuntimeOptions` | — | Local mode configuration |
| `environmentId` | `string` | From the key or local Playbook | Selects the environment for connected delivery. A local Playbook retains its declared environment. See [Environment selection](#environment-selection). |
| `playbook` | `'draft' \| 'launched'` | `'launched'` | Selects the source for connected Playbook delivery. |

### Environment selection

With a RevTurbine public or server key valid for production, omit `environmentId` to use production. To use a sandbox named `staging` in the same tenant, set `environmentId: 'staging'` with that same key. The key keeps its existing permissions. A client session created for staging stays in staging.

With a key restricted to a named sandbox, omit the selector to use that sandbox. Selecting a different environment returns `environment_key_mismatch`. Playbook reads, optional context enrichment and events use the verified environment.

Connected asynchronous initialization waits for authenticated Playbook delivery. A delayed `user` promise must resolve independently of awaiting initialization. Delivery refusal rejects initialization with `RevTurbineEnvironmentError`; inspect its `code` for the reason. In React, use `onError` or `initStatus.cause` to show your application's fallback. Optional context enrichment can fail without invalidating an already admitted Playbook.

An explicit local Playbook retains precedence over connected delivery. In `local_only` mode, omitting `environmentId` uses the artifact's environment; an explicit mismatch produces a warning and the artifact's declared environment wins. Local artifacts and hydrated data cannot establish a connected key's authority. Connected initialization verifies delivery again rather than trusting a persisted decision from an earlier session.

### Testing a draft

Where draft delivery is enabled, pass `playbook: 'draft'`, a named non-production `environmentId`, and a key restricted to that environment. For a browser or React app, use a public key configured for the app's origin. Keep a private server key on your backend. Omitting `playbook` selects launched content.

After `const session = await initRevTurbine(options)`, call `session.sdk.getPlaybookDeliveryInfo()` to read the selected source, version and SHA-256. If no draft is open, the source is `{ kind: 'released', reason: 'no_active_draft' }`. Call `await session.sdk.refreshPlaybook()` to load current content after changing the draft. If the current draft is invalid, the refresh rejects with `draft_invalid` and its validation findings. The SDK withdraws the previous content until a valid refresh succeeds. A bundled local Playbook uses the existing `localRuntime.playbook` option.

### Provider Configuration

| Field | Type | Default | Description |
|---|---|---|---|
| `provider` | `RevTurbineSdkProvider \| RevTurbineProviderFactory` | — | Primary provider override |
| `providerFallbacks` | `Array<...>` | — | Fallback provider chain |
| `domainProviders` | `AnyDomainProvider[]` | — | Domain-specific providers |
| `providerFailureSlotBehavior` | `'placeholder' \| 'invisible'` | `'invisible'` | Slot behavior after provider failure |

### UI Path Handling

| Field | Type | Default | Description |
|---|---|---|---|
| `uiPathResolvers` | `RevTurbineUiPathResolverMap` | — | Map of CTA action types to resolver functions |
| `checkoutSelection` | `RevTurbineCheckoutSelectionResolver` | — | Returns the actual selected plan or add-on variation for a checkout CTA, or `undefined` while the shopper is choosing. |

Before invoking a checkout resolver, the SDK checks the exact selection returned by `checkoutSelection`. A selected paid Stripe variation with no price binding in a non-production Playbook calls your `onCtaClick(path, reason)` fallback with `reason.code === 'price_not_bound_in_environment'`. The resolver is not invoked. Bound prices, free purchases and other payment providers keep their existing behavior. An absent or ambiguous selection continues to your chooser; the SDK never picks the first variation or infers one from a plan handle.

```ts
import type { RevTurbineCheckoutSelectionResolver } from '@revturbine/sdk';

// Update this when the shopper actually chooses a catalog variation.
let selected: { planHandle: string; variationHandle: string } | undefined;
const checkoutSelection: RevTurbineCheckoutSelectionResolver = () => selected
  ? { kind: 'plan', ...selected }
  : undefined;
```

Pass `checkoutSelection` to initialization. React placement components forward the typed refusal as the optional second argument of `onCtaClick`. For a custom headless UI, call `session.sdk.dispatchCtaClick(path, context, registry, fallback)` so the same check runs before the registered resolver. If your chooser selects a variation after the CTA click, check `session.sdk.getCheckoutUnavailableReason(selection)` immediately before starting checkout and handle a returned reason in your application.

### Branding

| Field | Type | Default | Description |
|---|---|---|---|
| `branding` | `BrandingConfig` | Built-in defaults | Optional workspace name, logo and partial theme. An explicit value takes priority over API branding and legacy config themes. |

See [Theming](/guides/theming/) for an example. Set `colorScheme: 'light'` or `'dark'` in initialization, use the React provider's `colorScheme` prop, or call `session.sdk.setColorScheme(scheme)` in a headless integration.

### User & Page Context

| Field | Type | Default | Description |
|---|---|---|---|
| `user` | `RevTurbineInitUser \| RevTurbineInitUserPromise` | **required** | The user the SDK evaluates for; `user.id` must be a non-empty string, in every runtime mode. A `Promise` of the user is accepted (0.16.0): the SDK is disabled and silent while it is pending, then behaves as `identify()` with the result. A missing user (omitted, `null`, blank id, or a promise that resolves without an id or rejects) is an error: the SDK is disabled (no requests, no evaluation, fallbacks only) and logs one `user_id_required` error. Keep a promise stable (memoise it). `plan_handle` is the plan's `unique_handle` — the value plan-scoped rules match on |
| `analytics` | `boolean` | `true` | RevTurbine reporting of clickstream and placement-interaction events is **on by default** (functional: attribution, and planned caps and cooldowns). `false` turns it off; it never changes Playbook delivery or decisions. `telemetry.consent` (`granted` by default, `denied` / `pending` to stop) and `setTelemetryConsent()` do the same, per visitor and at runtime |
| `anonymousTelemetry` | `boolean` | `true` | Send the anonymous `sdk_init`, `sdk_error` and `resolution_failure` events to RevTurbine, regardless of `analytics` and `telemetry.consent`. With a public key they carry it as a bearer for tenant attribution only. `false` stops RevTurbine's copy. See [SDK init and error events](/guides/events/#sdk-init-and-error-events) |
| `sdkTelemetryProviders` | `SdkTelemetryProvider[]` | — | Your own sinks for the same events, as well as or (with `anonymousTelemetry: false`) instead of RevTurbine. `createHttpSdkTelemetryProvider({ url, headers? })` builds one |
| `clientSession` | `() => string \| Promise<string>` | — | Mints a client-session token so the SDK keeps server-derived context fresh on its own. See [Server-derived context](#server-derived-context-clientsession) |
| `page` | `RevTurbinePageContext` | — | Page context (URL, title, referrer, tags) |
| `contextPolicy` | `RevTurbineContextPolicy` | `{ inferUser: true, inferPage: true, routerAutoTrack: true }` | Auto-inference behavior. `inferUser` infers traits for the identified user; it never creates an identity |

### Server-derived context (`clientSession`)

Your app tells RevTurbine who the user is. Some of that state, though, is only
knowable on your server — the plan a Stripe webhook just changed, trial status,
a payment that failed. `clientSession` is how the SDK gets it without you
wiring a refresh loop.

Supply a function that returns a client-session token minted by your backend
(`POST /api/sdk/client-sessions`, with the server key; `RevTurbineServer` does
it for you). The SDK calls it when it first needs a
token, again after `identify()`, and again if the control plane reports one
expired — then fetches `GET /api/sdk/client-context` and folds the result into
its decisions. **A purchase updates what the user can do with no further app
code.**

```ts
import { initRevTurbine } from '@revturbine/sdk';

export async function startRevTurbine() {
  return initRevTurbine({
    publicKey: process.env.NEXT_PUBLIC_REVTURBINE_PUBLIC_KEY!, // public key — safe in the browser
    user: { id: 'user_123', plan_handle: 'free' },
    clientSession: async () => {
      const response = await fetch('/api/revturbine-session', { method: 'POST' });
      if (!response.ok) throw new Error(`RevTurbine client session failed (${response.status})`);
      const body: { client_token: string } = await response.json();
      return body.client_token;
    },
  });
}
```

The route behind `/api/revturbine-session` is yours: it authenticates your user,
mints with the server key and returns only `client_token`. The complete route
(Next.js and Express), the failure behavior and the refresh rules are on
[Client sessions](/guides/client-sessions/).

It is a **function, not a token**, because these tokens are short-lived (~10
minutes) — a value captured at init would go stale mid-session, and refreshing
it would become your problem.

The token is a transport credential, never user context: held in memory only,
never persisted, never logged, never placed in a URL. If your minter throws or
the fetch fails, the SDK keeps using the context your app supplied — enrichment
is best-effort and never breaks your app.

Omit `clientSession` and none of this happens: no token is requested and no
client-context call is made. Server-derived context is opt-in.

### Behavioral Flags

| Field | Type | Default | Description |
|---|---|---|---|
| `placementBehavior` | `Partial<RevTurbinePlacementBehaviorFlags>` | derived from the Playbook | Overrides for flags the SDK derives from what the Playbook authors (see below) |

### Storage

| Field | Type | Default | Description |
|---|---|---|---|
| `persistentStorage` | `RevTurbineStorage` | `localStorage` | Persistent storage override |
| `sessionStorage` | `RevTurbineStorage` | `sessionStorage` | Session storage override |

---

## RevTurbineContextPolicy

| Field | Type | Default | Description |
|---|---|---|---|
| `inferUser` | `boolean` | `true` | Auto-detect user info from browser APIs |
| `inferPage` | `boolean` | `true` | Auto-capture URL, title, referrer |
| `routerAutoTrack` | `boolean` | `true` | Track SPA route changes |

---

## RevTurbineLocalRuntimeOptions

| Field | Type | Description |
|---|---|---|
| `playbook` | `Playbook` | Full Playbook snapshot for local execution |
| `placements` | `LocalPlacementDataset` | Optional static placements dataset |
| `initialData` | `object` | Static data for local decisions (see below) |
| `resolvers` | `object` | Optional resolver callbacks (see below) |
| `storageKey` | `string` | Optional localStorage key override |
| `getContext` | `() => Promise<JsonObject>` | Reactive context callback |

### initialData

| Field | Type |
|---|---|
| `placementDecisionsByPlacementId` | `Record<string, RevTurbinePlacementDecision>` |
| `userContextByUserId` | `Record<string, UserTargetingContext>` |
| `trialStatus` | `RevTurbineTrialContext` |

Entitlement grants are evaluated from `localRuntime.playbook`. For a custom
source, implement the documented `checkEntitlement` resolver; do not seed
grants through `initialData`.

Placements work the same way: `getPlacement` is a pure function of the user
context and `localRuntime.playbook`, evaluated through the same decision path
as `getPlacementDecision` and the server SDKs. There is no seeded-output lane:
`initialData.placementsByLookupKey` was removed in 0.12.0 (ignored since
0.11.21). Author the placement in the Playbook instead, or implement the
`getPlacement` resolver for a custom source.

### resolvers

| Field | Signature |
|---|---|
| `getPlacementDecision` | `(input, placement?, context?) => Promise<RevTurbinePlacementDecision>` |
| `getPlacement` | `(config) => Promise<PlacementOutput \| null>` |
| `checkEntitlement` | `(handle, context?) => Promise<EntitlementResult>` |
| `fetchUserContext` | `(userId) => Promise<UserTargetingContext>` |
| `getTrialStatus` | `() => Promise<RevTurbineTrialContext>` |
| `resolvePlaybook` | `() => Promise<Playbook>` |

---

## RevTurbinePlacementBehaviorFlags

Each flag is derived from the loaded Playbook; an explicit value in `placementBehavior` overrides the derivation. You rarely need to set them.

| Flag | Type | Derived default | Description |
|---|---|---|---|
| `enableClientCapsEnforcement` | `boolean` | `true` when any placement payload authors a cap, cooldown, or remind-later | Client-side cap enforcement |
| `enableAutoGatedPlacement` | `boolean` | `true` when the Playbook has a `gated` placement | Auto-render gated placements |
| `enableTrialAutoTriggers` | `boolean` | `true` when the Playbook has a `trials` placement | Auto-derive trial lifecycle triggers |
| `enableRenderReporting` | `boolean` | `false`, never derived | Count a decision your app draws itself only when the app reports the render (`recordImpression()`, an `impression` interaction or `PlacementController.markRendered()`). Off, such a decision counts when it is decided, once for each new winner in a slot. SDK-drawn slots always count when they render. See [When a presentation counts](/guides/placements/#when-a-presentation-counts) |

---

## RevTurbineEndpointOverrides

The calls the SDK makes over the network, and the key that reroutes each one in `custom_endpoints` mode. None of them is a decision — entitlements and placements are evaluated inside your app in every mode. A relative value is appended to `endpoint`; an absolute URL replaces it.

| Key | What it carries | Default path |
|---|---|---|
| `clientContext` | Server-derived user context, read with an `rt_client_` session token | `/api/sdk/client-context` |
| `userContext` | User context read | `/api/sdk/user-context` |
| `trialStatus` | Trial status read | `/api/sdk/trial-status` |
| `ingestEvents` | Clickstream events (`track` / `capture`), including every `placement_interaction` (impression, dismiss, CTA) | `/api/track` |
| `ingestSdkMeta` | The anonymous SDK init and error events (`sdk_init`, `sdk_error`, `resolution_failure`) | `/api/sdk/meta` |
| `surfaceSlots` | Surface-slot inventory registration | `/api/placements` |
| `placementTypes` | Custom placement-type persistence — meaningful only when overridden | `/api/sdk/placement-types` |

Placement interactions have no endpoint of their own: since `0.15.0` they travel only as `placement_interaction` events on `ingestEvents`, so `telemetry.consent` and `analytics: false` cover them (neither affects Playbook delivery, decisions, cooldowns or caps). The `touchpointTransition` key and its `/api/events/interactions` route were removed in `0.15.0`.

Not overridable: **Playbook delivery**. The SDK fetches the launched Playbook from `endpoint` directly (`/api/sdk/bootstrap`, then the signed manifest and bundle), so `custom_endpoints` routes context and telemetry through your proxy but not the Playbook itself.

Keep `endpoint` pointing at RevTurbine and use absolute override URLs for a proxy on another origin. In local mode, import the Playbook checked into your app. In either mode, preserve the validated artifact: do not insert an app endpoint that reshapes or strips Playbook fields before the SDK reads them. See [Runtime Modes](/guides/runtime-modes/#keep-the-playbook-intact).

The type also declares `decide`, `decideContext`, `bootstrapContext`, `getPlacement` and `checkEntitlement`. They are retired: the SDK never reads them, because there is no decision endpoint. They remain on the type so existing configurations still compile.

---

## RevTurbineStorage

Interface for custom storage providers:

```ts
interface RevTurbineStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
```

---

## Mode-Specific Required Fields

### `revturbine_server` (default)

```ts docs-check=false reason="required-field shape sketch, not a value"
{
  tenantId?: string;  // optional: the key names its tenant
  publicKey: string;  // ✅ Required (public key, browser). `apiKey` is not read here: a server uses a Playbook snapshot instead
  endpoint?: string;  // defaults to 'https://revturbine.com/app'
  mode?: string;      // defaults to 'snippet' ('react' via the provider)
}
```

### `local_only`

```ts docs-check=false reason="required-field shape sketch, not a value"
{
  runtimeMode: 'local_only';         // ✅ Required
  localRuntime: {
    playbook: Playbook;   // ✅ Required
  };
  // tenantId, publicKey, endpoint, mode — optional; no account or key is needed
}
```

### `custom_endpoints`

```ts docs-check=false reason="required-field shape sketch, not a value"
{
  tenantId?: string;                  // optional: the key names its tenant
  publicKey: string;                  // ✅ Required (public key, browser)
  endpoint?: string;                  // defaults to 'https://revturbine.com/app'
  mode?: string;                      // defaults to 'snippet' ('react' via the provider)
  runtimeMode: 'custom_endpoints';   // ✅ Required
  endpointOverrides: {               // ✅ At least one override required
    clientContext?: string;
    ingestEvents?: string;
  };
}
```

## Related

- [Runtime Modes](/guides/runtime-modes/) — mode comparison and migration
- [Error Codes Reference](/reference/errors/) — error handling options

For environment-scoped delivery, sandbox price links and staging setup, see [Test a Playbook in a named environment](../../guides/environments/).
