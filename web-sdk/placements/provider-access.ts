import type { ResolvedProviderContext } from '../providers/types';

const readers = new WeakMap<object, () => Promise<ResolvedProviderContext>>();

export function registerPlacementProviderReader(sdk: object, read: () => Promise<ResolvedProviderContext>): void {
  readers.set(sdk, read);
}

export function readPlacementProviders(sdk: object): Promise<ResolvedProviderContext> | undefined {
  return readers.get(sdk)?.();
}

const staleTokenReaders = new WeakMap<object, () => string[]>();

/**
 * Let an SDK instance tell the render lane which declared variables hold a
 * value older than their `max_age_seconds` (ST-11960). Internal: the value
 * ages are the instance's own record of when the app supplied each value.
 */
export function registerStaleTokenReader(sdk: object, read: () => string[]): void {
  staleTokenReaders.set(sdk, read);
}

/** The declared variables whose value is too old to show right now. */
export function readStaleTokens(sdk: object): string[] {
  return staleTokenReaders.get(sdk)?.() ?? [];
}
