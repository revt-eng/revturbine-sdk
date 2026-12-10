import type { AnyDomainProvider } from '@revt-eng/core';
import type { RevTurbineConfig } from '@revt-eng/schema';
import { warnUnboundPrices } from './checkout-availability';
import type { ConfigArtifact } from './config-artifact';

/** Additive constructor options for providers derived from a portable file. */
export type PortableProviderOptions<T> = Omit<T, 'providers'> & {
  providers?: never;
  providerFactory: (prepared: RevTurbineConfig) => AnyDomainProvider[];
};

export function localPlaybookProviders(
  input: ConfigArtifact, prepared: RevTurbineConfig,
  options: { providers: AnyDomainProvider[] } | PortableProviderOptions<object>,
): AnyDomainProvider[] {
  if (!('providerFactory' in options)) {
    if (Object.prototype.hasOwnProperty.call(input, 'environments')) {
      throw new Error('For a Playbook with environment settings, supply providerFactory to build providers from the prepared Playbook.');
    }
    return options.providers;
  }
  if (Object.prototype.hasOwnProperty.call(input, 'environments')) {
    freezeView(prepared);
    if (prepared.environment_id && prepared.environment_id !== 'production') warnUnboundPrices(prepared, prepared.environment_id, new Set());
  }
  return options.providerFactory(prepared);
}

function freezeView<T>(value: T): void {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return;
  for (const child of Object.values(value)) freezeView(child);
  Object.freeze(value);
}
