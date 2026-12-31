// Published declarations are the baseline; private persisted models must not
// silently change a customer's previously released constructors.
import type * as Current from '@revturbine/sdk/headless';
import type * as Root from '@revturbine/sdk';
import type * as Legacy from '@revturbine/sdk-baseline/headless';
// New storage/custody records do not become public SDK construction contracts.
// @ts-expect-error internal financial calculation authority is not public
import type { MrrSourceCalculationAuthority } from '@revturbine/sdk/headless';
// @ts-expect-error private sandbox custody is not public
import type { StripeSandboxConnection } from '@revturbine/sdk';

// Email Type is `business | personal` from Scaffold 0.1.567 (ST-1810; Kent,
// 2026-12-29: unknown is not allowed, the default is business). 0.19.0 also
// listed the retired `unknown` in the two built-in dimension records. Dropping
// that one value is the only difference from the published UserContext this
// fixture accepts: every other field must still match 0.19.0 exactly.
type RetireUnknown<T> = T extends { value: string }
  ? { [K in keyof T]: K extends 'value' ? Exclude<T[K], 'unknown'> : T[K] } : Exclude<T, 'unknown'>;
type WithTwoValueEmailType<T> = T extends object
  ? { [K in keyof T]: K extends 'email_type' ? RetireUnknown<T[K]> : T[K] } : T;
type TwoValueEmailType<T> = {
  [K in keyof T]: K extends 'builtin_dimensions' | 'customer_builtin_dimensions' ? WithTwoValueEmailType<T[K]> : T[K]
};

type Models = {
  TrialInstance: [Current.TrialInstance, Legacy.TrialInstance, Root.TrialInstance];
  UserContext: [Current.UserContext, TwoValueEmailType<Legacy.UserContext>, Root.UserContext];
  Customer: [Current.Customer, Legacy.Customer, Root.Customer];
  CustomerAccount: [Current.CustomerAccount, Legacy.CustomerAccount, Root.CustomerAccount];
  WebhookEventLog: [Current.WebhookEventLog, Legacy.WebhookEventLog, Root.WebhookEventLog];
  StripeSubscriptionItem: [Current.StripeSubscriptionItem, Legacy.StripeSubscriptionItem, Root.StripeSubscriptionItem];
  StripeSubscriptionEvidence: [Current.StripeSubscriptionEvidence, Legacy.StripeSubscriptionEvidence, Root.StripeSubscriptionEvidence];
  BillingMirrorOffering: [Current.BillingMirrorOffering, Legacy.BillingMirrorOffering, Root.BillingMirrorOffering];
  BillingMirrorPrice: [Current.BillingMirrorPrice, Legacy.BillingMirrorPrice, Root.BillingMirrorPrice];
  BillingMirrorPriceTerm: [Current.BillingMirrorPriceTerm, Legacy.BillingMirrorPriceTerm, Root.BillingMirrorPriceTerm];
  BillingMirrorPayer: [Current.BillingMirrorPayer, Legacy.BillingMirrorPayer, Root.BillingMirrorPayer];
  BillingMirrorSubscription: [Current.BillingMirrorSubscription, Legacy.BillingMirrorSubscription, Root.BillingMirrorSubscription];
  BillingMirrorSubscriptionItem: [Current.BillingMirrorSubscriptionItem, Legacy.BillingMirrorSubscriptionItem, Root.BillingMirrorSubscriptionItem];
  BillingMirrorInvoice: [Current.BillingMirrorInvoice, Legacy.BillingMirrorInvoice, Root.BillingMirrorInvoice];
  BillingMirrorInvoiceLine: [Current.BillingMirrorInvoiceLine, Legacy.BillingMirrorInvoiceLine, Root.BillingMirrorInvoiceLine];
  BillingMirrorPayment: [Current.BillingMirrorPayment, Legacy.BillingMirrorPayment, Root.BillingMirrorPayment];
  BillingMirrorCheckoutSession: [Current.BillingMirrorCheckoutSession, Legacy.BillingMirrorCheckoutSession, Root.BillingMirrorCheckoutSession];
  BillingObservation: [Current.BillingObservation, Legacy.BillingObservation, Root.BillingObservation];
  WebhookDelivery: [Current.WebhookDelivery, Legacy.WebhookDelivery, Root.WebhookDelivery];
  MrrDailyRow: [Current.MrrDailyRow, Legacy.MrrDailyRow, Root.MrrDailyRow];
  MrrMovementDailyRow: [Current.MrrMovementDailyRow, Legacy.MrrMovementDailyRow, Root.MrrMovementDailyRow];
  MrrAccountFactsRow: [Current.MrrAccountFactsRow, Legacy.MrrAccountFactsRow, Root.MrrAccountFactsRow];
  MrrTenantStateRow: [Current.MrrTenantStateRow, Legacy.MrrTenantStateRow, Root.MrrTenantStateRow];
  MrrPolicySwitchRow: [Current.MrrPolicySwitchRow, Legacy.MrrPolicySwitchRow, Root.MrrPolicySwitchRow];
  AttributionEnvironmentScope: [Current.AttributionEnvironmentScope, Legacy.AttributionEnvironmentScope, Root.AttributionEnvironmentScope];
  AttributionCreditRow: [Current.AttributionCreditRow, Legacy.AttributionCreditRow, Root.AttributionCreditRow];
  AttributionRunRow: [Current.AttributionRunRow, Legacy.AttributionRunRow, Root.AttributionRunRow];
  AttributionTouchRow: [Current.AttributionTouchRow, Legacy.AttributionTouchRow, Root.AttributionTouchRow];
  BillingSourceScope: [Current.BillingSourceScope, Legacy.BillingSourceScope, Root.BillingSourceScope];
  WebhookReplayEnvelope: [Current.WebhookReplayEnvelope, Legacy.WebhookReplayEnvelope, Root.WebhookReplayEnvelope];
  SurfaceSlot: [Current.SurfaceSlot, Legacy.SurfaceSlot, Root.SurfaceSlot];
  TenantConfig: [Current.TenantConfig, Legacy.TenantConfig, Root.TenantConfig];
  EntitlementRule: [Current.EntitlementRule, Legacy.EntitlementRule, Root.EntitlementRule];
  RevTurbineConfigEntitlementRulesItem: [Current.RevTurbineConfigEntitlementRulesItem, Legacy.RevTurbineConfigEntitlementRulesItem, Root.RevTurbineConfigEntitlementRulesItem];
  // Root Placement is the established React component; its data model lives in headless.
  Placement: [Current.Placement, Legacy.Placement, Current.Placement];
  RevTurbineConfigPlacementItem: [Current.RevTurbineConfigPlacementItem, Legacy.RevTurbineConfigPlacementItem, Root.RevTurbineConfigPlacementItem];
  PlaybookPlacementItem: [Current.PlaybookPlacementItem, Legacy.PlaybookPlacementItem, Root.PlaybookPlacementItem];
  ExportedConfigPlacementItem: [Current.ExportedConfigPlacementItem, Legacy.ExportedConfigPlacementItem, Root.ExportedConfigPlacementItem];
  RevTurbineConfigPlacementSlotsItem: [Current.RevTurbineConfigPlacementSlotsItem, Legacy.RevTurbineConfigPlacementSlotsItem, Root.RevTurbineConfigPlacementSlotsItem];
  PlaybookBody: [Current.PlaybookBody, Legacy.PlaybookBody, Root.PlaybookBody];
  Playbook: [Current.Playbook, Legacy.Playbook, Root.Playbook];
  PlaybookObject: [Current.PlaybookObject, Legacy.PlaybookObject, Root.PlaybookObject];
  PlaybookStrict: [Current.PlaybookStrict, Legacy.PlaybookStrict, Root.PlaybookStrict];
  RevTurbineConfig: [Current.RevTurbineConfig, Legacy.RevTurbineConfig, Root.RevTurbineConfig];
  ExportedConfig: [Current.ExportedConfig, Legacy.ExportedConfig, Root.ExportedConfig];
  PlacementDecisionOutput: [Current.PlacementDecisionOutput, Legacy.PlacementDecisionOutput, Root.PlacementDecisionOutput];
};
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends
  (<T>() => T extends B ? 1 : 2) ? true : false;
type RequireEveryModel<T extends Record<keyof Models, true>> = T;
export type PublicModelCompatibility = RequireEveryModel<{
  [K in keyof Models]: Equal<Models[K][0], Models[K][1]> extends true
    ? Equal<Models[K][0], Models[K][2]> : false
}>;
