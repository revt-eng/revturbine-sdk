import type { RevTurbineCustomerSdk } from '../customer-side';

const counts = new WeakMap<RevTurbineCustomerSdk, number>();
const listeners = new WeakMap<RevTurbineCustomerSdk, Set<() => void>>();

export function isOverlayProtected(sdk: RevTurbineCustomerSdk): boolean {
  return (counts.get(sdk) ?? 0) > 0;
}

function changeCount(sdk: RevTurbineCustomerSdk, delta: number) {
  const previous = counts.get(sdk) ?? 0;
  const next = previous + delta;
  if (next) counts.set(sdk, next);
  else counts.delete(sdk);
  if ((previous > 0) !== (next > 0)) {
    listeners.get(sdk)?.forEach(listener => listener());
  }
}

export function registerOverlayProtection(sdk: RevTurbineCustomerSdk): () => void {
  changeCount(sdk, 1);
  return () => changeCount(sdk, -1);
}

export function subscribeToOverlayProtection(sdk: RevTurbineCustomerSdk, listener: () => void): () => void {
  const subscribers = listeners.get(sdk) ?? new Set<() => void>();
  listeners.set(sdk, subscribers);
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}
