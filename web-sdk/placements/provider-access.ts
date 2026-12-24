import type { ResolvedProviderContext } from '../providers/types';

const readers = new WeakMap<object, () => Promise<ResolvedProviderContext>>();

export function registerPlacementProviderReader(sdk: object, read: () => Promise<ResolvedProviderContext>): void {
  readers.set(sdk, read);
}

export function readPlacementProviders(sdk: object): Promise<ResolvedProviderContext> | undefined {
  return readers.get(sdk)?.();
}
