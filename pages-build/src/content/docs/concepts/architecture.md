---
title: Architecture
description: How the SDK evaluates the Playbook and renders placements in your app.
sidebar:
  order: 1
---

## Placement components

Use [`<Gate>`, `<InlineSlot>`, and `<OverlaySlot />`](/guides/placements/) to
integrate placements. A Gate wraps content protected by an entitlement. An
Inline Slot marks a location in the page. An Overlay Slot hosts app-wide
placements from the root of your app.

The TypeScript SDK declares these public components in `web-sdk/index.ts`.
Internally, the placement renderer chooses a template renderer such as a
banner, dialog, or button.

## Where decisions run

In every runtime mode a decision — which plan a user is on, whether they can use a feature, which placement a slot shows — is a pure function of the user context and the Playbook, evaluated inside your app by the SDK. Nothing in your request path calls RevTurbine to decide.

The modes differ only in where the Playbook comes from and where telemetry goes:

1. **`revturbine_server`** (default) — the SDK fetches the launched Playbook from the RevTurbine control plane, keeps it cached, and re-checks for a new release about once a minute. Server-derived context (plan, trial, payment state) arrives through a client session; events go to RevTurbine ingest.

2. **`local_only`** — you bundle the Playbook with your app. No account, and no network on the decision path. Runtime state is persisted in `localStorage`.

3. **`custom_endpoints`** — the same traffic as `revturbine_server`, routed through endpoints you host.

See [Runtime Modes](/guides/runtime-modes/) for setup and cache lifetimes.

## Placement Type Registry

The SDK maps placement decisions to React renderers. It registers built-in
renderers at initialization. `useRegisterPlacementType` registers a custom
renderer. The renderer lookup tries the template, then the surface type, then
the fallback.

## Personalization Tokens

Content fields support `{{token_name}}` syntax. The SDK resolves tokens against a `PersonalizationContext` before rendering:

```ts
const personalization = {
  user_name: 'Jane',
  plan_name: 'Pro',
  usage_current: 8500,
  usage_limit: 10000,
};
```

## Decision Lifecycle

1. Mount the appropriate slot. Use `rt.moment()` when your app reaches a
   presentation opportunity, such as completing onboarding.
2. The SDK evaluates the Playbook, the slot, and the current user context.
3. The winning payload renders. The SDK records the impression and subsequent
   interactions and applies the configured dismissal rules.

## Provider Pattern

The SDK supports an optional provider strategy for `getPlacement`, `checkEntitlement`, and `identify`:

- **`provider`**: primary provider object or factory.
- **`providerFallbacks`**: ordered list of fallback providers.
- **`providerFailureSlotBehavior`**: slot behavior after provider-chain failure — `'invisible'` (default) or `'placeholder'`.

Providers are an escape hatch for teams that supply their own facts (entitlement grants, user context) from more than one source; the default path needs none. When the primary provider fails, the SDK logs a warning and tries each configured fallback in order. If every configured provider for that method fails, slots render according to `providerFailureSlotBehavior` rather than guessing.

See [Runtime Modes → Provider Fallback Strategy](/guides/runtime-modes/#provider-fallback-strategy) for configuration details.

## Self-Documenting Exports

All public SDK exports use **TSDoc** comments that are:

1. Shown inline in VS Code / IDE intellisense
2. Extracted by **TypeDoc** into the [API Reference](/api/)
3. Picked up by **Storybook** for component documentation pages

When adding or modifying SDK exports, include TSDoc with a summary sentence, `@example` code blocks, and `@param` / `@returns` for non-obvious function signatures.
