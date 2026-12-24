/**
 * @module @revturbine/sdk
 *
 * The RevTurbine customer-facing SDK — React integration.
 *
 * Re-exports everything from the headless (pure TypeScript) package plus
 * React-specific components, hooks, and context providers.
 *
 * ## Quick Start
 *
 * ```ts
 * import { initRevTurbine } from '@revturbine/sdk';
 *
 * const session = await initRevTurbine({
 *   tenantId: 'tenant_abc',
 *   publicKey: 'rtk_…',
 *   endpoint: 'https://edge.example.com',
 *   mode: 'react',
 *   user: { id: 'user_123', plan_handle: 'pro' },
 * });
 *
 * const branding = session.sdk.getBranding();
 * ```
 *
 * ## React Integration
 *
 * Wrap your app in `<RevTurbineProvider>`. Use `<InlineSlot id="…" />`
 * for a placement in the page, mount `<OverlaySlot />` once at the app root,
 * and use `<Gate can="…">` to guard content with an entitlement. Call
 * `rt.moment()` when the app reaches a safe point to show an overlay.
 *
 * ## Headless (pure TypeScript)
 *
 * For non-React usage, import from `@revturbine/sdk/headless`:
 * ```ts
 * import { initRevTurbine } from '@revturbine/sdk/headless';
 * ```
 *
 * ## Modules
 *
 * - **Core SDK** — `RevTurbineCustomerSdk`, `initRevTurbine`
 * - **React** — `RevTurbineProvider`, `usePlacement`, `Placement`
 * - **Placements** — Registry, slot types, built-in components, surface-slot rendering
 * - **Schema types** — Canonical types from @revt-eng/schema (re-exported)
 */

// ── Headless core (pure TypeScript — no React) ──────────────────────────────
export * from './headless';

// Seed the default placement registry with the built-in React slot components.
// Lives outside the headless graph so `@revturbine/sdk/headless` never imports
// React (plan 179 TASK-2).
import './placements/install-builtins';

// ── React integration layer ─────────────────────────────────────────────────
export * from './react';

// ── React placement components, hooks, and slot rendering ───────────────────
export * from './placements';

// ── React theme context ─────────────────────────────────────────────────────
export * from './theme';

// Resolve ambiguity: the React Placement component and the generated Placement
// schema type both export the name 'Placement'. The component takes precedence
// for SDK consumers. Import the schema type from '@revt-eng/schema' directly.
export { Placement } from './react/Placement';

// Resolve ambiguity: surface-slot constants are exported from both headless
// (placements/surface-slot-constants) and placements barrel. Prefer the
// headless export so both entry points share the same source.
export {
  FIXED_SURFACE_TEMPLATE_IDS,
  GATED_SURFACE_TEMPLATE_IDS,
  MESSAGE_SURFACE_TEMPLATE_IDS,
} from './placements/surface-slot-constants';

/**
 * Legacy `<Slot id="…" />` integration using `SurfaceSlotComponent`.
 * Use `InlineSlot` for a placement in the page and `OverlaySlot` for
 * app-wide overlays in new integrations.
 */
export { SurfaceSlotComponent as Slot } from './placements/SurfaceSlotComponent';
export type { SurfaceSlotComponentProps as SlotProps } from './placements/SurfaceSlotComponent';

/**
 * `<Gate can="…">` guards its children with an entitlement and renders the
 * configured placement on denial.
 */
export { AccessGateSurfaceSlot as Gate } from './placements/AccessGateSurfaceSlot';
export type { AccessGateSurfaceSlotProps as GateProps } from './placements/AccessGateSurfaceSlot';

// Deprecated prior name (plan 84): `<RTSlot>` predates the plan-105 `<Slot>`
// rename. Kept as a back-compat alias of `SurfaceSlotComponent`; prefer `Slot`.
/** @deprecated Use {@link Slot} instead — `RTSlot` is the pre-plan-105 name. */
export { SurfaceSlotComponent as RTSlot } from './placements/SurfaceSlotComponent';
export type { SurfaceSlotComponentProps as RTSlotProps } from './placements/SurfaceSlotComponent';

// `Playbook` is the canonical name for the configuration the SDK evaluates.
// `RevTurbineConfig` is re-exported below
// as an EXPLICIT alias of `Playbook` — it must not ride the
// `export type *` schema re-export alone: names that only pass through the star
// vanish for public-package consumers, where `@revt-eng/schema` is unresolvable
// (it is neither a dependency of `@revturbine/sdk` nor bundled into its types).
// The schema declares `RevTurbineConfigSchema` as a true alias of
// `PlaybookSchema`, so this type alias is exact.
/**
 * The portable RevTurbine monetization config the SDK evaluates against —
 * plans, entitlements, entitlement rules, segments, content UI paths, surface
 * templates, and placements. `Playbook` is the canonical name for this config
 * artifact (typically distributed as `playbook.json`); `RevTurbineConfig`
 * remains exported as a legacy type alias — prefer `Playbook`.
 */
export type { Playbook } from './headless';
/**
 * Legacy alias of {@link Playbook} — the original name for the same config
 * artifact. Prefer `Playbook` in new code.
 */
export type { Playbook as RevTurbineConfig } from './headless';
