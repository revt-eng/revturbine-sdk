'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BUILT_IN_TEMPLATE_COMPONENT_TYPES } from '@revt-eng/schema';
import type { RevTurbineCustomerSdk } from '../customer-side';
import { AccessDeniedPlaceholder } from './AccessDeniedPlaceholder';
import { registerGateModal } from './gate-modal-presence';
import { useSurfaceSlot } from './useSurfaceSlot';

type GateAttempt = { handle: string; status: 'limited' | 'denied'; serial: number; userId: string };

function DeniedDialog({ handle, close }: { handle: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal?.(); }, []);
  return <dialog ref={ref} aria-label="Feature unavailable" onClose={close}>
    <AccessDeniedPlaceholder entitlementHandle={handle} />
    <button type="button" onClick={close}>Close</button>
  </dialog>;
}

function ActionGatePresentation({ sdk, attempt, close }: {
  sdk: RevTurbineCustomerSdk; attempt: GateAttempt; close: () => void;
}) {
  const modal = attempt.status === 'denied';
  const surfaceSlot = useMemo(() => {
    const type = modal ? 'modal' : 'toast';
    const authored = sdk.getPlaybook()?.surface_templates ?? [];
    return {
      id: `action-gate-${attempt.handle}`, name: attempt.handle,
      surfaceTemplateIds: [...Object.keys(BUILT_IN_TEMPLATE_COMPONENT_TYPES).filter(id => BUILT_IN_TEMPLATE_COMPONENT_TYPES[id] === type),
        ...authored.filter(template => template.surface_type === type).map(template => template.id)],
      metadata: { surface_slot_category: 'gated', entitlement_handle: attempt.handle, entitlement_status: attempt.status },
    };
  }, [sdk, attempt, modal]);
  const slot = useSurfaceSlot({ surfaceSlot, excludeDismissCtas: true, onDismissed: close });
  useLayoutEffect(() => {
    if (modal) return registerGateModal(sdk);
  }, [sdk, modal]);
  if (slot.element) return slot.element;
  if (modal && !slot.isLoading && slot.decision) return <DeniedDialog handle={attempt.handle} close={close} />;
  return null;
}

/** The provider owns the UI for imperative gate attempts, even without a discretionary overlay. */
export function ActionGateHost({ sdk }: { sdk: RevTurbineCustomerSdk }) {
  const [attempt, setAttempt] = useState<GateAttempt | null>(null);
  const sequence = useRef(0);
  useEffect(() => {
    setAttempt(null);
    const stopGate = sdk.onActionGate?.((handle, status) => {
      setAttempt({ handle, status, serial: ++sequence.current, userId: sdk.getUserContext().user_id });
    });
    const stopIdentity = sdk.onUserContextChange?.(() => {
      setAttempt(previous => previous?.userId === sdk.getUserContext().user_id ? previous : null);
    });
    return () => { stopGate?.(); stopIdentity?.(); };
  }, [sdk]);
  return attempt && <ActionGatePresentation key={attempt.serial} sdk={sdk} attempt={attempt} close={() => setAttempt(null)} />;
}
