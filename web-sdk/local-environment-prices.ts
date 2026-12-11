import { checkEnvironmentPriceLinks, EnvironmentPriceLinksSchema, ProductKeyEnvironmentIdSchema, type PlaybookEnvironmentConfig, type RevTurbineConfig } from '@revt-eng/schema';
import { z } from 'zod';
import type { PlacementUiPath } from './placements/types';

const settingsSchema = z.record(z.string(), EnvironmentPriceLinksSchema.partial());
const variations = ['plan_variations', 'addon_variations'] as const;
const providerField = /(?:stripe|provider).*price.*(?:id|ids)|^price_?ids?$/i;
const providerId = /\bprice_[A-Za-z0-9_]+\b/g;

function record(value: unknown): value is Record<string, unknown> { // sdk-ok: boundary-parse
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function inventory(value: unknown, ids: Set<string>, opaque = false): void { // sdk-ok: boundary-parse
  if (Array.isArray(value)) {
    for (const child of value) inventory(child, ids, opaque);
  } else if (record(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (opaque) for (const match of key.matchAll(providerId)) ids.add(match[0]);
      const field = providerField.test(key);
      if (field && typeof child === 'string') ids.add(child);
      inventory(child, ids, opaque || field || key === 'extension_rules');
    }
  } else if (opaque && typeof value === 'string') {
    for (const match of value.matchAll(providerId)) ids.add(match[0]);
  }
}

function stripPrices(object: unknown): void { // sdk-ok: boundary-parse
  if (Array.isArray(object)) {
    for (const child of object) stripPrices(child);
    return;
  }
  if (!record(object)) return;
  for (const [key, value] of Object.entries(object)) {
    if (providerField.test(key)) object[key] = null;
    else if (key === 'extension_rules' && Array.isArray(value)) {
      object[key] = value.filter(rule => {
        const ids = new Set<string>();
        inventory(rule, ids, true);
        return ids.size === 0;
      });
    } else stripPrices(value);
  }
}

function collectHostedPriceIds(value: unknown, ids: Set<string>, priceField = false): void { // sdk-ok: boundary-parse
  if (typeof value === 'string' && priceField && value) ids.add(value);
  else if (Array.isArray(value)) {
    for (const child of value) collectHostedPriceIds(child, ids, priceField);
  } else if (record(value)) {
    for (const [key, child] of Object.entries(value)) {
      collectHostedPriceIds(child, ids, priceField || providerField.test(key));
    }
  }
}

function containsHostedPrice(value: unknown, ids: Set<string>): boolean { // sdk-ok: boundary-parse
  if (typeof value === 'string') {
    return /price_[A-Za-z0-9_]+/.test(value) || [...ids].some(id => value.includes(id));
  }
  if (Array.isArray(value)) return value.some(child => containsHostedPrice(child, ids));
  return record(value) && Object.entries(value).some(([key, child]) =>
    containsHostedPrice(key, ids) || containsHostedPrice(child, ids));
}

function stripHostedPrices(value: unknown, ids: Set<string>, opaque = false): void { // sdk-ok: boundary-parse
  if (Array.isArray(value)) {
    for (let index = value.length - 1; index >= 0; index--) {
      const child: unknown = value[index]; // sdk-ok: boundary-parse — a nested value in opaque CTA config
      if (opaque && typeof child === 'string' && containsHostedPrice(child, ids)) value.splice(index, 1);
      else stripHostedPrices(child, ids, opaque);
    }
  } else if (record(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (opaque && containsHostedPrice(key, ids)) delete value[key];
      else if (providerField.test(key)) {
        if (opaque) delete value[key];
        else value[key] = null;
      }
      // An opaque rule cannot be safely rewritten without understanding its semantics.
      else if (key === 'extension_rules' && Array.isArray(child)) {
        value[key] = child.filter(rule => !containsHostedPrice(rule, ids));
      } else if (opaque && typeof child === 'string' && containsHostedPrice(child, ids)) delete value[key];
      else stripHostedPrices(child, ids, opaque || key === 'config' || key === 'params' || key === 'fields');
    }
  }
}

/**
 * Copy a startup Playbook or checkout path without hosted provider price bindings.
 * Portable environment links must already have been projected by the caller.
 * Catalog amounts and nonprice policy remain available while hosted delivery is pending.
 */
export function withoutHostedPriceBindings<T extends RevTurbineConfig | PlacementUiPath>(input: T): T {
  const view = structuredClone(input);
  const ids = new Set<string>();
  collectHostedPriceIds(view, ids);
  stripHostedPrices(view, ids);
  return view;
}

/** Prepare a caller-owned portable file. Its links are never provider attestations. */
export function projectLocalEnvironment(raw: Record<string, unknown>, environment: string): Record<string, unknown> { // sdk-ok: boundary-parse
  ProductKeyEnvironmentIdSchema.parse(environment);
  const { environments, ...source } = raw;
  const settings = settingsSchema.parse(environments);
  const view = structuredClone(source);
  const rows = (field: typeof variations[number]) => {
    const value = view[field] ?? [];
    if (!Array.isArray(value) || !value.every(record)) throw new Error('Invalid variation rows in portable Playbook.');
    return value;
  };
  const graph = { plan_variations: rows('plan_variations'), addon_variations: rows('addon_variations') };
  const errors = checkEnvironmentPriceLinks(graph, [], settings);
  if (errors.length) throw new Error(errors[0].message);
  const live = new Set<string>();
  inventory(view, live);
  for (const config of Object.values(settings)) {
    for (const kind of variations) {
      if (config.price_links?.[kind]?.some(link => live.has(link.stripe_price_id))) {
        throw new Error('An environment price link reuses a production price in this Playbook.');
      }
    }
  }
  view.environment_id = environment;
  if (environment === 'production') return view;
  stripPrices(view);
  const selection: PlaybookEnvironmentConfig | undefined = Object.prototype.hasOwnProperty.call(settings, environment) ? settings[environment] : undefined;
  for (const kind of variations) {
    const links = new Map(selection?.price_links?.[kind]?.map(link => [link.handle, link.stripe_price_id]));
    for (const row of rows(kind)) row.stripe_price_id = typeof row.handle === 'string' ? links.get(row.handle) ?? null : null;
  }
  return view;
}
