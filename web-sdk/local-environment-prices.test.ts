import { describe, expect, it } from 'vitest';
import { RevTurbineConfigSchema, type RevTurbineConfig } from '@revt-eng/schema';
import { withoutHostedPriceBindings } from './local-environment-prices';

function playbook(): RevTurbineConfig {
  return {
    ...RevTurbineConfigSchema.parse({
      version: '1.0.0', tenant_id: 'tenant_test', environment_id: 'production',
      plans: [{ id: 'pro', unique_handle: 'pro', name: 'Pro' }],
      entitlements: [], entitlement_rules: [], segments: [], content_ui_paths: [],
      plan_variations: [{ handle: 'monthly', plan_handle: 'pro', billing_period: 'monthly',
        price_amount: 20, currency: 'usd', pricing_model: 'flat', price_source: 'stripe',
        stripe_price_id: 'price_live_monthly' }],
      addon_variations: [{ handle: 'storage_monthly', addon_handle: 'storage', billing_period: 'monthly',
        price_amount: 5, currency: 'usd', pricing_model: 'flat', price_source: 'stripe',
        stripe_price_id: 'price_live_storage' }],
    }),
    placement_payloads: [{
      payload_id: 'upsell', placement_id: 'plans', source_mode: 'inline', created_at: '2026-12-01T00:00:00Z',
      target: { plan_ids: ['pro'], segment_chips: ['paid'] },
      surfaces: [{ template_id: 'custom', fields: { title: 'Upgrade' }, ctas: [{
        label: 'Upgrade', path: 'custom', config: {
          safe: 'keep me', url: '/checkout?price=price_live_monthly',
          'price_live_storage': 'lookup', embedded: 'prefixprice_hiddenSuffix',
          provider_price_ids: 'pri_provider_123', providerUrl: '/buy?item=pri_provider_123',
        },
      }] }],
    }],
    extension_rules: [
      { kind: 'safe', schema_version: 1, config: { limit: 10, policy: ['retain', true] } },
      { kind: 'stripe', schema_version: 1, config: { nested: [{ url: '/checkout?price=price_hidden' }] } },
      { kind: 'key', schema_version: 1, config: { 'prefixprice_hidden': 'lookup' } },
      { kind: 'provider', schema_version: 1, config: { url: '/checkout?price=pri_provider_123' } },
      { kind: 'provider-array', schema_version: 1, config: { provider_price_ids: ['pri_array_456'] } },
      { kind: 'provider-reference', schema_version: 1, config: { url: '/buy?item=pri_array_456' } },
    ],
  };
}

describe('withoutHostedPriceBindings', () => {
  it('copies caller data and retains catalog amounts, policy and artifact scope', () => {
    const input = playbook();
    const before = structuredClone(input);
    const result = withoutHostedPriceBindings(input);
    expect(input).toEqual(before);
    expect(result).not.toBe(input);
    expect(result.plans).toEqual(input.plans);
    expect(result.plans).not.toBe(input.plans);
    expect(result.environment_id).toBe('production');
    expect(result.tenant_id).toBe(input.tenant_id);
    expect(result.plan_variations?.[0]).toEqual({ ...input.plan_variations?.[0], stripe_price_id: null });
    expect(result.addon_variations?.[0]).toEqual({ ...input.addon_variations?.[0], stripe_price_id: null });
    expect(result.placement_payloads?.[0].target).toEqual(input.placement_payloads?.[0].target);
    expect(result.entitlement_rules).toEqual(input.entitlement_rules);
  });

  it('removes opaque CTA config bindings and embedded IDs while preserving safe strings', () => {
    const result = withoutHostedPriceBindings(playbook());
    expect(result.placement_payloads?.[0].surfaces?.[0].ctas[0]).toEqual({
      label: 'Upgrade', path: 'custom', config: { safe: 'keep me' },
    });
  });

  it('drops whole price-bearing opaque rules, including nested values and object keys', () => {
    const input = playbook();
    const result = withoutHostedPriceBindings(input);
    expect(result.extension_rules).toEqual([input.extension_rules?.[0]]);
    const serialized = JSON.stringify(result);
    for (const id of ['price_live_monthly', 'price_live_storage', 'price_hidden', 'pri_provider_123', 'pri_array_456']) {
      expect(serialized).not.toContain(id);
    }
  });

  it('does not depend on an environment name and is idempotent', () => {
    for (const environment of ['production', 'sandbox', 'qa']) {
      const input = { ...playbook(), environment_id: environment };
      const result = withoutHostedPriceBindings(input);
      expect(result.plan_variations?.[0].stripe_price_id).toBeNull();
      expect(result.environment_id).toBe(environment);
      expect(withoutHostedPriceBindings(result)).toEqual(result);
    }
  });
});
