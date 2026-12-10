// BUG-711 consumer fixture — the React root entry. Shared types must be
// importable here too, and React-only props must type-check.
import type { PublicModelCompatibility } from './public-models.js';
export type PublicModels = PublicModelCompatibility;
import { RevTurbineProvider, Gate, Slot, useCan, RevTurbineServer } from '@revturbine/sdk';
import type {
  CreateClientSessionInput,
  ClientSessionResult,
  EntitlementResult,
  GateProps,
  RevTurbineCustomerSdk,
  RevTurbineUserContext,
  UserContextInput,
  RevTurbineProviderProps,
} from '@revturbine/sdk';

type IsAny<T> = 0 extends 1 & T ? true : false;
export const notAny: [IsAny<GateProps>, IsAny<RevTurbineProviderProps>, IsAny<CreateClientSessionInput>, IsAny<EntitlementResult>] = [
  false,
  false,
  false,
  false,
];

export type SessionTypes = [CreateClientSessionInput, ClientSessionResult, typeof RevTurbineServer];

export const appSuppliedPlan: RevTurbineUserContext = {
  id: 'user_1',
  plan_handle: 'starter',
  custom: { credits: 17 },
};
export type StorageScopeAbsent = 'environment_id' extends keyof UserContextInput ? false : true;
export const storageScopeAbsent: StorageScopeAbsent = true;

export function readAppUser(sdk: RevTurbineCustomerSdk) {
  const user = sdk.getUserContext();
  // @ts-expect-error The server's storage partition is outside the app-visible snapshot.
  user.environment_id;
  return user.user_id;
}

function ExportButton() {
  const { can, isLoading } = useCan('export');
  return <button disabled={isLoading || !can}>Export</button>;
}

export function App() {
  return (
    <RevTurbineProvider options={{ publicKey: 'rtk_public_key', tenantId: 'tenant_1', user: { id: 'user_1' } }}>
      <Gate id="sso_gate" can="sso">
        <span>SSO settings</span>
      </Gate>
      <Slot id="home_banner" />
      <ExportButton />
    </RevTurbineProvider>
  );
}

export function Negative() {
  return (
    <>
      {/* @ts-expect-error Gate's `can` is an entitlement handle string */}
      <Gate id="bad_gate" can={123}>
        <span />
      </Gate>
      {/* @ts-expect-error the provider requires options */}
      <RevTurbineProvider>
        <span />
      </RevTurbineProvider>
      {/* @ts-expect-error the options require a user (0.13.0): no anonymous mode */}
      <RevTurbineProvider options={{ publicKey: 'rtk_public_key', tenantId: 'tenant_1' }}>
        <span />
      </RevTurbineProvider>
      {/* @ts-expect-error the user requires an id */}
      <RevTurbineProvider options={{ publicKey: 'rtk_public_key', tenantId: 'tenant_1', user: { plan_handle: 'pro' } }}>
        <span />
      </RevTurbineProvider>
    </>
  );
}
