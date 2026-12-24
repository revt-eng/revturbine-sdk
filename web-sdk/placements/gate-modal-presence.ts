'use client';

import { useCallback, useSyncExternalStore } from 'react';
import type { RevTurbineCustomerSdk } from '../customer-side';

const counts = new WeakMap<RevTurbineCustomerSdk, number>();
const listeners = new WeakMap<RevTurbineCustomerSdk, Set<() => void>>();
type ReadGateModalCandidate = () => 'pending' | 'presented' | undefined;
const candidates = new WeakMap<RevTurbineCustomerSdk, Set<ReadGateModalCandidate>>();
export type GateModalRenderer = 'unavailable' | 'tracked' | 'custom';

/** Notify mounted lanes that a Gate's decision or presentation changed. */
export function notifyGateModalPriority(sdk: RevTurbineCustomerSdk) {
  listeners.get(sdk)?.forEach(listener => listener());
}

function change(sdk: RevTurbineCustomerSdk, delta: number) {
  counts.set(sdk, (counts.get(sdk) ?? 0) + delta);
  notifyGateModalPriority(sdk);
}

/** Register a displayed Gate modal for the lifetime of its presentation. */
export function registerGateModal(sdk: RevTurbineCustomerSdk) {
  change(sdk, 1);
  return () => change(sdk, -1);
}

export function isGateModalVisible(sdk: RevTurbineCustomerSdk): boolean {
  return (counts.get(sdk) ?? 0) > 0;
}

/** Track a mounted Gate's decision before React publishes the visible modal. */
export function registerGateModalCandidate(sdk: RevTurbineCustomerSdk, read: ReadGateModalCandidate) {
  const active = candidates.get(sdk) ?? new Set<ReadGateModalCandidate>();
  candidates.set(sdk, active);
  active.add(read);
  notifyGateModalPriority(sdk);
  return () => {
    active.delete(read);
    notifyGateModalPriority(sdk);
  };
}

/** Check whether a Gate has won the modal lane or is still confirming its presentation. */
export function gateModalPriority(sdk: RevTurbineCustomerSdk): 'presented' | 'pending' | undefined {
  if (isGateModalVisible(sdk)) return 'presented';
  let pending = false;
  for (const read of candidates.get(sdk) ?? []) {
    const status = read();
    if (status === 'presented') return status;
    if (status === 'pending') pending = true;
  }
  return pending ? 'pending' : undefined;
}

/** Observe modal precedence within this SDK instance. */
export function useGateModalPriority(sdk: RevTurbineCustomerSdk | null) {
  const subscribe = useCallback((listener: () => void) => {
    if (!sdk) return () => {};
    const set = listeners.get(sdk) ?? new Set<() => void>();
    listeners.set(sdk, set);
    set.add(listener);
    return () => { set.delete(listener); };
  }, [sdk]);
  return useSyncExternalStore(subscribe, () => sdk ? gateModalPriority(sdk) : undefined, () => undefined);
}
