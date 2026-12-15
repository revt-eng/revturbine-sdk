'use client';

import { useCallback, useSyncExternalStore } from 'react';
import type { RevTurbineCustomerSdk } from '../customer-side';

const counts = new WeakMap<RevTurbineCustomerSdk, number>();
const listeners = new WeakMap<RevTurbineCustomerSdk, Set<() => void>>();
function change(sdk: RevTurbineCustomerSdk, delta: number) {
  counts.set(sdk, (counts.get(sdk) ?? 0) + delta);
  listeners.get(sdk)?.forEach(listener => listener());
}

/** Register a displayed Gate modal for the lifetime of its presentation. */
export function registerGateModal(sdk: RevTurbineCustomerSdk) {
  change(sdk, 1);
  return () => change(sdk, -1);
}

/** Observe modal precedence within this SDK instance. */
export function useGateModalVisible(sdk: RevTurbineCustomerSdk | null) {
  const subscribe = useCallback((listener: () => void) => {
    if (!sdk) return () => {};
    const set = listeners.get(sdk) ?? new Set<() => void>();
    listeners.set(sdk, set);
    set.add(listener);
    return () => { set.delete(listener); };
  }, [sdk]);
  return useSyncExternalStore(subscribe, () => !!sdk && (counts.get(sdk) ?? 0) > 0, () => false);
}
