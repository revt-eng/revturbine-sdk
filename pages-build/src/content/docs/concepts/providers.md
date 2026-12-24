---
title: Provider Architecture
description: How the SDK's provider pattern lets you supply custom placement, entitlement, and identity logic.
---

By default the SDK evaluates placements and entitlements inside your app, from the Playbook — no provider is involved, and most apps never configure one. A **provider** is an escape hatch for teams that already have a placement or entitlement source of their own and want the SDK's rendering, tracking, caps, and cooldowns on top of it. A provider is a plain object that implements one or more domain methods — placement resolution, entitlement checks, placement type persistence, and user identification.

## The Provider Interface

```ts
interface RevTurbineSdkProvider {
  getPlacement?: (config: RevTurbinePlacementRequestConfig) => Promise<PlacementOutput | null>;
  checkEntitlement?: (handle: string, context?: RevTurbineEntitlementContext) => Promise<EntitlementResult>;
  persistPlacementTypes?: (types: RevTurbinePlacementTypeEntity[]) => Promise<void>;
  identify?: (userId: string, contextOrTraits?: UserContextInput | SdkTraits) => void;
}
```

Every method is optional. Implement only the domains you need to customize — the SDK falls back to its built-in local runtime for anything you don't provide.

## Domain Methods

### `getPlacement`

Resolves a placement for a given slot and surface type. Called by `<InlineSlot>`, `<OverlaySlot />`, `<Gate>`, and the headless API.

```ts
const analyticsProvider: RevTurbineSdkProvider = {
  async getPlacement(config) {
    // config.slotId — the slot requesting a placement
    // config.componentType — the component type (button, modal, banner, etc.)
    // config.entitlementHandle — for access gate slots

    // Example: a placement source you already run (escape hatch — the
    // default path evaluates the Playbook locally and needs no provider)
    const res = await fetch(`/api/placements/${config.slotId}`);
    if (!res.ok) return null;
    return res.json();
  },
};
```

**Input — `RevTurbinePlacementRequestConfig`:**

| Field | Type | Description |
|---|---|---|
| `slotId` | `string?` | Slot identifier |
| `componentType` | `RevTurbineComponentType?` | Component type (`button`, `modal`, `banner`, etc.) |
| `entitlementHandle` | `string?` | Entitlement to check (access gates) |
| `planHandle` | `string?` | Plan-specific placements |
| `placementHandle` | `string?` | Chaining from a prior CTA path |

**Return:** `PlacementOutput | null` — the resolved placement, or `null` if no placement matches.

### `checkEntitlement`

Checks whether the current user has access to a feature. Called by `<Gate>` and `sdk.checkEntitlement()`.

```ts
const entitlementProvider: RevTurbineSdkProvider = {
  async checkEntitlement(handle, context) {
    // handle — e.g. "data_export", "brand_kit"
    // context — optional entitlement context

    const res = await fetch(`/api/entitlements/${handle}`);
    const data = await res.json();
    return {
      status: data.allowed ? 'allowed' : 'denied',
      allowed: data.allowed,
    };
  },
};
```

**Return — `EntitlementResult`:**

| Field | Type | Description |
|---|---|---|
| `status` | `string` | `'allowed'`, `'limited'`, or `'denied'` |
| `allowed` | `boolean` | Whether access is granted |

### `persistPlacementTypes`

Stores placement type metadata. Called during SDK initialization to register built-in and custom slot types.

```ts
const storageProvider: RevTurbineSdkProvider = {
  async persistPlacementTypes(types) {
    // types — array of { id, label, description, componentType, priority }
    await fetch('/api/placement-types', {
      method: 'POST',
      body: JSON.stringify(types),
    });
  },
};
```

### `identify`

Called when a user is identified or their context changes. Use this for analytics, session tracking, or syncing identity to your backend.

```ts
const identityProvider: RevTurbineSdkProvider = {
  identify(userId, contextOrTraits) {
    analytics.identify(userId, contextOrTraits);
  },
};
```

## Using a Provider

Pass your provider via the `provider` option:

```tsx
import { RevTurbineProvider, RuntimeMode } from '@revturbine/sdk';
import type { RevTurbineSdkProvider } from '@revturbine/sdk';
import playbook from './revturbine.playbook.json';
import { useMemo } from 'react';

// Typing the object as RevTurbineSdkProvider keeps `status` on the SDK's
// literal union — without it TypeScript widens it to `string` and the
// provider no longer satisfies the interface.
const myProvider: RevTurbineSdkProvider = {
  async getPlacement(config) {
    const res = await fetch(`/api/placements/${config.slotId}`);
    if (!res.ok) return null;
    return res.json();
  },
  async checkEntitlement(handle) {
    const res = await fetch(`/api/entitlements/${handle}`);
    const data = await res.json();
    return { status: data.allowed ? 'allowed' : 'denied', allowed: data.allowed };
  },
};

function App() {
  const options = useMemo(() => ({
    runtimeMode: RuntimeMode.LocalOnly,
    localRuntime: { playbook },
    user: { id: 'user_123' }, // required: the signed-in user's id
    provider: myProvider,
  }), []);

  return (
    <RevTurbineProvider options={options}>
      {/* slots will call myProvider.getPlacement() */}
      <YourApp />
    </RevTurbineProvider>
  );
}
```

## Provider Factory

If your provider needs access to the SDK's init options, use a factory function:

```ts
const myProviderFactory = (options) => ({
  async getPlacement(config) {
    // options.localRuntime, options.user, etc. are available here
    return null;
  },
});

const options = {
  runtimeMode: RuntimeMode.LocalOnly,
  localRuntime: { playbook },
  provider: myProviderFactory,
};
```

## Fallback Chain

The SDK supports a chain of providers. If the primary provider returns `null` or throws, the next one is tried:

```tsx
const options = useMemo(() => ({
  runtimeMode: RuntimeMode.LocalOnly,
  localRuntime: { playbook },
  provider: apiProvider,
  providerFallbacks: [cachedProvider, staticFallback],
}), []);
```

If all providers fail:

| Behavior | Result |
|---|---|
| `'invisible'` (default) | Slots render nothing |
| `'placeholder'` | Slots show fallback content |

An entitlement check that can't justify a grant denies — here with `{ allowed: false, reason: 'sdk_disabled_provider_failure' }`. Slot rendering on provider failure is governed separately, by the table above.

## Analytics Provider

The SDK can forward all impressions, interactions, and lifecycle events to your analytics platform (Segment, Heap, Amplitude, PostHog, Mixpanel, or any custom sink). Use `createAnalyticsProvider()` to create a domain provider that receives every SDK event.

### Basic Setup

```tsx
import { RevTurbineProvider, createAnalyticsProvider, RuntimeMode } from '@revturbine/sdk';
import playbook from './revturbine.playbook.json';
import { useMemo } from 'react';

function App() {
  const options = useMemo(() => {
    const analytics = createAnalyticsProvider({
      handler: (eventName, properties) => {
        // Push to your analytics platform
        // `segment` here is your own analytics SDK (Segment, Amplitude, …).
        segment.track(eventName, properties);
      },
    });

    return {
      runtimeMode: RuntimeMode.LocalOnly,
      localRuntime: { playbook },
      user: { id: 'user_123' }, // required: the signed-in user's id
      domainProviders: [analytics],
    };
  }, []);

  return (
    <RevTurbineProvider options={options}>
      {/* All impressions and interactions now flow to Segment */}
      <YourApp />
    </RevTurbineProvider>
  );
}
```

### Events Captured

The analytics provider receives every SDK event, including:

| Event | When |
|---|---|
| `placement_interaction` | A placement is presented or a user interacts with it. Read `interaction_type` to distinguish `impression`, `dismiss`, `remind_me_later`, `cta_clicked`, `cta_completed`, and `suppress`. |
| `page_view` | Page navigation |
| Trigger events | `trial_expiring`, `usage_limit_reached`, etc. |

The callback receives shared context such as `user_id` (the identified user), `anonymous_id` (a per-SDK-instance correlation id), `session_id`, `url`, and `page_title`. Placement interactions also carry fields such as `placement_id` and `interaction_type`. See [Events & Analytics](/guides/events/#automatic-tracking) for the placement event contract.

### Filtering Events

Forward placement interactions by filtering on their canonical event name. Use `properties.interaction_type` in your handler to select a specific action.

```ts
const analytics = createAnalyticsProvider({
  handler: (eventName, properties) => {
    heap.track(eventName, properties);
  },
  filter: ['placement_interaction'],
});
```

### Transforming Events

Rename events, enrich properties, or drop events with a `transform` function. Return `null` to suppress an event.

```ts
const analytics = createAnalyticsProvider({
  handler: (name, props) => posthog.capture(name, props),
  transform: (name, props) => ({
    eventName: `revturbine.${name}`,
    properties: { ...props, source: 'revturbine-sdk' },
  }),
});
```

### Platform Examples

**Segment:**

```ts
const analytics = createAnalyticsProvider({
  handler: (eventName, properties) => {
    segment.track(eventName, properties);
  },
});
```

**Heap:**

```ts
const analytics = createAnalyticsProvider({
  handler: (eventName, properties) => {
    heap.track(eventName, properties);
  },
  filter: ['placement_interaction'],
});
```

**Amplitude:**

```ts
const analytics = createAnalyticsProvider({
  handler: (eventName, properties) => {
    amplitude.track(eventName, properties);
  },
});
```

**PostHog (with prefix):**

```ts
const analytics = createAnalyticsProvider({
  handler: (name, props) => posthog.capture(name, props),
  transform: (name, props) => ({
    eventName: `revturbine.${name}`,
    properties: props,
  }),
});
```

## Next Steps

- [Runtime Modes](/guides/runtime-modes/) — choosing the right runtime mode
- [Component Gallery](/components/) — interactive demos of every built-in slot
- [API Reference](/api/) — full TypeDoc reference for all exports
