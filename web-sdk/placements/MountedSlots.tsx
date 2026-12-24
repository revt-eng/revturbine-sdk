'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { BUILT_IN_TEMPLATE_COMPONENT_TYPES } from '@revt-eng/schema';
import type { RevTurbineComponentType, RevTurbineCustomerSdk } from '../customer-side';
import { devWarn } from '../build-mode';
import { useRevTurbine } from '../react/useRevTurbine';
import { useSurfaceSlot } from './useSurfaceSlot';
import { isOverlayProtected, registerOverlayProtection, subscribeToOverlayProtection } from './overlay-protection';
import { useGateModalPriority } from './gate-modal-presence';

const inlineTypes: readonly RevTurbineComponentType[] = ['inline', 'in_page', 'full_page', 'button', 'banner'];
const overlayLanes = ['modal', 'toast', 'banner'] as const;
const overlayOwners = new WeakSet<RevTurbineCustomerSdk>();

/** Host choices for an inline placement location. @public */
export interface InlineSlotProps {
  /** Stable slot id authored on the Playbook. */
  id: string;
  /** Component types the host can display here. */
  accepts?: readonly RevTurbineComponentType[];
  /** Limit selection to Fixed placements. */
  fixedOnly?: boolean;
  /** Content when no Playbook placement qualifies. */
  fallback?: ReactNode;
  /** Limit pricing content to this plan. */
  planHandle?: string;
}

function useMountedSlot(id: string, name: string, kind: 'inline' | 'overlay', types: readonly RevTurbineComponentType[],
  fixedOnly?: boolean, planHandle?: string, autoLoad = true) {
  const { sdk } = useRevTurbine();
  const templates = sdk?.getPlaybook()?.surface_templates;
  const surfaceSlot = useMemo(() => ({
    id, name,
    surfaceTemplateIds: [
      ...Object.entries(BUILT_IN_TEMPLATE_COMPONENT_TYPES).filter(([, type]) => types.includes(type)).map(([template]) => template),
      ...(templates ?? []).filter(t => t.surface_type && types.some(type => type === t.surface_type)).map(t => t.id),
    ],
    metadata: {
      surface_slot_category: kind,
      ...(kind === 'overlay' && types.includes('modal') ? { accepts_chained_modal: true } : {}),
      ...(fixedOnly ? { fixedOnly: true } : {}),
      ...(planHandle ? { plan_handle: planHandle } : {}),
    },
  }), [id, name, kind, types, templates, fixedOnly, planHandle]);
  return useSurfaceSlot({ surfaceSlot, slotKind: kind, acceptedComponentTypes: types, autoLoad });
}

/** Present the highest-ranked eligible placement at this inline location. @public */
export function InlineSlot({ id, accepts = inlineTypes, fixedOnly, planHandle, fallback = null }: InlineSlotProps) {
  const types = useMemo(() => accepts.filter(type => inlineTypes.includes(type) || type === 'custom'), [accepts]);
  const slot = useMountedSlot(id, id, 'inline', types, fixedOnly, planHandle);
  if (!types.length || slot.hiddenReason === 'dismissed') return null;
  return <>{slot.element ?? fallback}</>;
}

function OverlayLane({ lane, autoLoad }: { lane: typeof overlayLanes[number]; autoLoad: boolean }) {
  const { sdk } = useRevTurbine();
  const gatePriority = useGateModalPriority(lane === 'modal' ? sdk : null);
  const types = useMemo(() => [lane], [lane]);
  const slot = useMountedSlot('overlay', `overlay-${lane}`, 'overlay', types, undefined, undefined, autoLoad);
  if (gatePriority === 'presented' || (gatePriority === 'pending' && !slot.rendered)) return null;
  return <>{slot.element}</>;
}

/** Block app-wide placement overlays while the wrapped React flow is mounted. @public */
export function Protected({ children }: { children: ReactNode }) {
  const { sdk } = useRevTurbine();
  useLayoutEffect(() => {
    if (sdk) return registerOverlayProtection(sdk);
  }, [sdk]);
  return <>{children}</>;
}

/** Mount the app-wide modal, toast and banner lanes once under the SDK provider. @public */
export function OverlaySlot() {
  const { sdk } = useRevTurbine();
  const [owner, setOwner] = useState<RevTurbineCustomerSdk | null>(null);
  const gateModal = useGateModalPriority(sdk) === 'presented';
  const subscribe = useCallback((listener: () => void) =>
    sdk ? subscribeToOverlayProtection(sdk, listener) : () => {}, [sdk]);
  const protectedFlow = useSyncExternalStore(subscribe, () => !!sdk && isOverlayProtected(sdk), () => false);
  const blockedByProtection = React.useRef<RevTurbineCustomerSdk | null>(null);
  useLayoutEffect(() => {
    if (protectedFlow) blockedByProtection.current = sdk;
  }, [protectedFlow, sdk]);
  const blockedOnMount = React.useRef(false);
  useEffect(() => {
    if (gateModal) blockedOnMount.current = true;
  }, [gateModal]);
  useEffect(() => {
    if (!sdk) return;
    if (overlayOwners.has(sdk)) {
      devWarn('Only one OverlaySlot can be mounted for an SDK instance.');
      return;
    }
    overlayOwners.add(sdk);
    setOwner(sdk);
    return () => { overlayOwners.delete(sdk); };
  }, [sdk]);
  if (!sdk || owner !== sdk || protectedFlow) return null;
  return <>{overlayLanes.map(lane => lane === 'modal' && gateModal ? null :
    <OverlayLane key={lane} lane={lane} autoLoad={blockedByProtection.current !== sdk && (lane !== 'modal' || !blockedOnMount.current)} />)}</>;
}
