# Placement Cookbook

Mount an `<InlineSlot id="dashboard_summary" />` where the page has room for an inline placement. Mount one `<OverlaySlot />` under the SDK provider for app-wide invitations. A page entry is a safe opportunity. After an action completes, call `sdk.moment("setup_completed")` to let the SDK choose eligible placements and send the analytics event. Use `sdk.track()` for events that should leave the overlay alone.

A React provider also presents action gates. When `sdk.gate("export", fn)` denies access, it opens the authored modal or shows the default access message. Limited access runs the action and presents its authored warning toast. Use `sdk.can("export")` for a passive check.

For a custom Studio CTA with handle `send_feedback`, register `custom:send_feedback` with the CTA resolver registry. A generic `custom` resolver handles any other custom handle. The toast's close control records a dismissal. Automatic expiry removes the toast without starting a dismissal cooldown.


This guide provides copy-paste patterns for each core surface type and lifecycle callbacks.

## Shared Lifecycle Callback Pattern

```tsx
import type { PlacementUiPath } from '@revt-eng/sdk';

type PlacementCallbacks = {
  onImpression: (outputId: string) => void;
  onDismiss: (outputId: string) => void;
  onCtaClick: (path: PlacementUiPath) => void;
  onSecondaryCtaClick?: (path: PlacementUiPath) => void;
};

export const createPlacementCallbacks = (
  sdk: import('@revt-eng/sdk').RevTurbineCustomerSdk,
  placementId: string,
): PlacementCallbacks => ({
  onImpression: () => {
    void sdk.trackTreatmentInteraction({
      userId: 'user_123',
      placementId,
      interactionType: 'impression',
    });
  },
  onDismiss: () => {
    void sdk.trackTreatmentInteraction({
      userId: 'user_123',
      placementId,
      interactionType: 'dismiss',
    });
  },
  onCtaClick: () => {
    void sdk.trackTreatmentInteraction({
      userId: 'user_123',
      placementId,
      interactionType: 'cta_clicked',
    });
  },
  onSecondaryCtaClick: () => {
    void sdk.trackTreatmentInteraction({
      userId: 'user_123',
      placementId,
      interactionType: 'cta_clicked',
      metadata: { secondary: true },
    });
  },
});
```

## Custom CTA Actions & Resolvers

Built-in CTA actions (`open_checkout`, `view_plans`, …) are handled by your
`onCtaClick` switch. For a **tenant-defined** action, author it with the `custom`
path and put whatever your handler needs in `config` — the keys are free-form and
pass through to the decision verbatim:

```jsonc
// in the placement payload's surface (playbook.json)
"ctas": [{
  "label": "Connect CRM",
  "path": "custom",
  "config": { "url": "/integrations/crm", "org": "acme", "flow": "oauth" }
}]
```

The engine emits `cta_path: { type: "custom", url: "/integrations/crm", org: "acme", flow: "oauth" }`.
The SDK parses that into a `PlacementUiPath`, lifting known keys (`url`, …) onto
typed fields and collecting the rest into `params`:

```ts docs-check=false reason="shape sketch of a received value, not a statement"
// what your resolver receives
{ type: "custom", url: "/integrations/crm", params: { org: "acme", flow: "oauth" } }
```

Register a resolver **once at app init**, keyed on the action name. It targets the
default global registry, so `<PlacementRenderer>` (and the surface slots) dispatch
to it automatically:

```ts
import { registerCtaResolver } from '@revt-eng/sdk';

registerCtaResolver('custom', (uiPath, ctx) => {
  openCrmConnectModal({
    returnUrl:   uiPath.url,                  // '/integrations/crm'
    org:         String(uiPath.params?.org),  // 'acme'
    flow:        String(uiPath.params?.flow), // 'oauth'
    placementId: ctx.placement.output_id,
    ctaIndex:    ctx.index,
    ctaRole:     ctx.role,
    emphasis:    ctx.kind,                   // legacy 'primary' | 'secondary' remains
  });
});
```

Use a distinct action name per logical action (`'connect_crm'`, `'start_tour'`, …)
and register one resolver each — the registry key is the action `type`. A
registered resolver receives that button's own path, even when it is the fifth
button. `ctx.path`, `ctx.label` and `ctx.role_overridden` complete its identity;
`ctx.placement.cta_path` remains the compatibility projection of the primary.
A registered resolver fully handles the click; unregistered types fall back to your
`onCtaClick(uiPath)` prop.

**Scoped (no global mutation)** — build a local registry and pass it in, e.g. for
tests or per-tenant isolation:

```tsx
import { CtaResolverRegistry, PlacementRenderer } from '@revt-eng/sdk';

const ctaResolvers = new CtaResolverRegistry();
ctaResolvers.register('custom', (uiPath) => openCrmConnectModal({ returnUrl: uiPath.url }));

<PlacementRenderer placement={decision} ctaResolvers={ctaResolvers} onCtaClick={fallback} />
```

## Banner Surface

```tsx
<SurfaceSlotComponent
  id="upgrade_banner"
  acceptedComponentTypes={['banner']}
/>
```

## Modal Surface

```tsx
<SurfaceSlotComponent
  id="mp4_download_gate"
  acceptedComponentTypes={['modal']}
/>
```

## In-Page Surface

```tsx
<SurfaceSlotComponent
  id="brand_kit_inline"
  acceptedComponentTypes={['in_page']}
/>
```

## Toast Surface

```tsx
<SurfaceSlotComponent
  id="trial_countdown_toast"
  acceptedComponentTypes={['toast']}
/>
```

## Button Surface

```tsx
<SurfaceSlotComponent
  id="nav_upgrade_button"
  acceptedComponentTypes={['button']}
/>
```

## Full-Page Surface

```tsx
<SurfaceSlotComponent
  id="plans_page_surface"
  acceptedComponentTypes={['full_page']}
/>
```

## CLI Surface

```tsx
<SurfaceSlotComponent
  id="cli_usage_warning"
  acceptedComponentTypes={['cli']}
/>
```

## Quota Meter Surface (In-Page Template)

```tsx
<SurfaceSlotComponent
  id="core_credits_quota_meter"
  acceptedComponentTypes={['in_page']}
/>
```

## Credit Balance Surface (In-Page Template)

```tsx
<SurfaceSlotComponent
  id="credit_balance_panel"
  acceptedComponentTypes={['in_page']}
/>
```

## Object Signature Placement Requests

```ts
import {
  createSlotPlacementRequest,
  createEntitlementPlacementRequest,
  createChainedPlacementRequest,
} from '@revt-eng/sdk';

const slotRequest = createSlotPlacementRequest('dashboard_banner', 'banner');
const entitlementRequest = createEntitlementPlacementRequest('mp4_download', {
  surfaceType: 'modal',
});
const chainedRequest = createChainedPlacementRequest('upgrade_follow_up', {
  slotId: 'settings_footer',
  surfaceType: 'in_page',
});
```

### Five-action surfaces (0.18.0)

`PlacementRenderer` and the built-in modal, banner, toast and inline components
render the ordered decision `ctas`. Primary emphasis displays first, secondary
buttons follow, and link emphasis displays as text actions below. Semantic roles
such as `continue`, `not_now`, `purchase` or an authored custom role describe the
action; its `path.type` still selects the resolver. Gate surfaces hide dismiss-role
CTAs. Blocking modals omit X/backdrop/Escape dismissal but retain continue links.

For a custom renderer, pass the authored zero-based index to `ctaClick(index)`
from `usePlacement()` or `PlacementController`. This records the button identity
and dismisses when its path or role is `dismiss`. The legacy `ctaClick(target)`
call is still supported. Use `dismiss()` for a close X so its event has no CTA
identity. Rendering and ordinary clicks do not start a dismissal cooldown;
an authored zero means no cooldown. When the payload omits a cooldown, its placement defaults to zero days for a named moment and seven days for any safe moment.

Init `uiPathResolvers` keeps its path argument and optionally receives the same
resolver context as a second argument. Explicit `registerCtaResolver` registrations
keep precedence. Server actions keep their existing handler and result contracts;
the single interaction includes both the CTA identity and the action result.

Older decision outputs without `ctas` retain their two compatibility labels.
The four legacy output fields are deprecated for removal in a future major.
