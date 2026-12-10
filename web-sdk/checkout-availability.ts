import { devWarn } from './build-mode';
import type { RevTurbineConfig, RevTurbineConfigPlanVariationsItem, RevTurbineConfigAddonVariationsItem } from './generated';

/** An actual application selection, never inferred from a plan or array order. @public */
export type RevTurbineCheckoutSelection =
  | { kind: 'plan'; planHandle: string; variationHandle: string }
  | { kind: 'addon'; addonHandle: string; variationHandle: string };

/** A selected non-production purchase cannot dispatch checkout. @public */
export class RevTurbineCheckoutUnavailableError extends Error {
  readonly code = 'price_not_bound_in_environment' as const;
  readonly environmentId: string;
  readonly selection: RevTurbineCheckoutSelection;

  constructor(environmentId: string, selection: RevTurbineCheckoutSelection) {
    super(`Selected ${selection.kind} variation '${selection.variationHandle}' has no Stripe price bound in environment '${environmentId}'.`);
    this.name = 'RevTurbineCheckoutUnavailableError';
    this.environmentId = environmentId;
    this.selection = { ...selection };
  }
}

/** The warning and checkout dispatch use the same canonical price classification. */
export function isUnboundPaidStripeVariation(variation: RevTurbineConfigPlanVariationsItem | RevTurbineConfigAddonVariationsItem): boolean {
  return (variation.price_source === 'stripe' || variation.price_source === 'static')
    && typeof variation.price_amount === 'number' && Number.isFinite(variation.price_amount)
    && variation.price_amount > 0 && !variation.stripe_price_id;
}

/**
 * Check an exact selection against the SDK's admitted/local canonical artifact.
 * Missing/ambiguous selection allows the existing chooser to continue. This
 * does not select a variation, resolve a price or dispatch any checkout work.
 */
export function selectedCheckoutUnavailable(
  playbook: RevTurbineConfig | undefined,
  selection: RevTurbineCheckoutSelection | undefined,
): RevTurbineCheckoutUnavailableError | undefined {
  const environment = playbook?.environment_id;
  if (!playbook || !selection || !environment || environment === 'production') return undefined;
  // A JavaScript callback can return a malformed identity. That cannot prove
  // a selected price, and must never be labelled an unbound purchase.
  if (selection.kind !== 'plan' && selection.kind !== 'addon') return undefined;
  const variations = selection.kind === 'plan'
    ? (playbook.plan_variations ?? []).filter((row) => row.plan_handle === selection.planHandle
      && row.handle === selection.variationHandle)
    : (playbook.addon_variations ?? []).filter((row) => row.addon_handle === selection.addonHandle
      && row.handle === selection.variationHandle);
  if (variations.length !== 1) return undefined;
  const variation = variations[0]!;
  if (!isUnboundPaidStripeVariation(variation)) return undefined;
  return new RevTurbineCheckoutUnavailableError(environment, selection);
}

/** Report each unbound variation once in an admitted or prepared environment. */
export function warnUnboundPrices(playbook: RevTurbineConfig, environment: string, seen: Set<string>): void {
  const kinds = [
    { kind: 'plan', rows: playbook.plan_variations ?? [] },
    { kind: 'add-on', rows: playbook.addon_variations ?? [] },
  ];
  for (const { kind, rows } of kinds) {
    for (const row of rows) {
      if (!isUnboundPaidStripeVariation(row)) continue;
      const parentHandle = 'plan_handle' in row ? row.plan_handle : row.addon_handle;
      const key = JSON.stringify([environment, kind, parentHandle, row.handle]);
      if (seen.has(key)) continue;
      seen.add(key);
      devWarn(`[RevTurbine] ${kind} variation '${row.handle}' has no Stripe price bound in environment '${environment}' (owner '${parentHandle}').`);
    }
  }
}
