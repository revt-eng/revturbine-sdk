/**
 * Surface template ID constants.
 *
 * Extracted into a standalone .ts file so the headless (React-free) barrel
 * can import them without pulling in React component modules.
 */

/** Modal and toast surfaces can interrupt a user outside the page layout. @internal */
export function isModalOrToast(type: string | undefined): boolean {
  return type === 'modal' || type === 'toast';
}

/** Default template IDs accepted by `FixedSurfaceSlot`. */
export const FIXED_SURFACE_TEMPLATE_IDS: readonly string[] = [
  'banner_placement',
  'in_page_card',
  'usage_counter',
  'button',
  'plans_page_ctas',
  'plans_page_full',
  'credit_counter',
  'trial_counter',
];

/** Default template IDs accepted by `AccessGateSurfaceSlot`. */
export const GATED_SURFACE_TEMPLATE_IDS: readonly string[] = [
  'modal_overlay',
  'inline_gate_message',
  'tooltip',
  'banner',
  'modal_blocking',
];

/** Default template IDs accepted by `MessageSurfaceSlot`. */
export const MESSAGE_SURFACE_TEMPLATE_IDS: readonly string[] = [
  'toast_message',
  'modal_overlay',
  'banner_placement',
];
