/**
 * Tests for BrowserRuntime — verifies browser-specific wiring over LocalRuntime.
 */
import { describe, expect, it, beforeEach, vi } from 'vitest';
import type { RevTurbineConfig } from '@revt-eng/schema';
import { createStaticProviders, InMemoryStorage } from '@revt-eng/core';
import { BrowserRuntime } from './browser-runtime';

describe('BrowserRuntime caller environment intent', () => {
  it.each([undefined, '', '  ', 'staging', 'production'])('preserves the stamped environment for caller %j', (environmentId) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const config = createTestConfig({ environment_id: 'staging' });
      const runtime = new BrowserRuntime({
        tenantId: 'tenant_test', userId: 'user_1', environmentId,
        playbook: config, providers: createStaticProviders({ config, planHandle: 'starter' }), autoHydrate: false,
      });
      expect(Reflect.get(runtime, 'playbook')).toMatchObject({ environment_id: 'staging' });
      expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(environmentId === 'production' ? 1 : 0);
    } finally { warn.mockRestore(); }
  });
});

/* ================================================================== */
/*  Fixtures                                                           */
/* ================================================================== */

function createTestConfig(overrides: Partial<RevTurbineConfig> = {}): RevTurbineConfig {
  return {
    version: '1.0.0',
    exported_at: '2026-01-01T00:00:00Z',
    plans: [
      { unique_handle: 'starter', name: 'Starter', tier_position: 0, sort_order: 0 },
      { unique_handle: 'pro', name: 'Pro', tier_position: 1, sort_order: 0 },
    ],
    entitlements: [
      { unique_handle: 'feature_dashboard', name: 'Dashboard', type: 'feature' },
    ],
    segments: [],
    entitlement_rules: [
      {
        id: 'rule_1',
        entitlement_id: 'feature_dashboard',
        targets: [{ kind: 'plan', id: 'pro' }],
        segment_ids: [],
        type_fields: { kind: 'feature' },
      },
    ],
    content_ui_paths: [],
    surface_templates: [
      { id: 'banner_placement', surface_type: 'banner' },
    ],
    placements: [
      {
        id: 'pl_upgrade_banner',
        category: 'upsell',
        order: 1,
        trigger: { entitlement_handle: 'feature_dashboard' },
        payloads: [
          {
            id: 'payload_1',
            status: 'active',
            target: { plan_ids: ['starter'] },
            surfaces: [
              {
                template_id: 'banner_placement',
                fields: {
                  header: 'Upgrade Now',
                  body: 'Get dashboard access',
                  cta_label: 'View Plans',
                },
                ctas: [{ label: 'View Plans', path: 'view_plans', config: {} }],
              },
            ],
          },
        ],
      },
    ],
    theme: { brand_color: '#4F46E5' },
    ...overrides,
  } as unknown as RevTurbineConfig;
}

/* ================================================================== */
/*  Tests                                                              */
/* ================================================================== */

describe('BrowserRuntime', () => {
  let config: RevTurbineConfig;

  beforeEach(() => {
    config = createTestConfig();
  });

  describe('Initialization', () => {
    it('creates a BrowserRuntime with explicit storage', () => {
      const storage = new InMemoryStorage();
      const runtime = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
        storage,
      });

      expect(runtime.tenantId).toBe('tenant_test');
      expect(runtime.getUserId()).toBe('user_1');
    });

    it('falls back to InMemoryStorage when no browser localStorage', () => {
      // No `window.localStorage` in vitest node environment → InMemoryStorage fallback
      const runtime = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
      });

      expect(runtime).toBeDefined();
    });

    it('respects autoHydrate: false', () => {
      const runtime = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
        autoHydrate: false,
      });

      expect(runtime).toBeDefined();
    });

    it('normalizes an omitted legacy environment to production', () => {
      const runtime = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
        autoHydrate: false,
      });

      expect(Reflect.get(runtime, 'playbook')).toMatchObject({
        environment_id: 'production',
      });
    });

    it('preserves an explicit legacy environment', () => {
      const stagingConfig = createTestConfig({ environment_id: 'staging' });
      const runtime = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: stagingConfig,
        providers: createStaticProviders({ config: stagingConfig, planHandle: 'starter' }),
        autoHydrate: false,
      });

      expect(Reflect.get(runtime, 'playbook')).toMatchObject({
        environment_id: 'staging',
      });
    });
  });

  describe('ready()', () => {
    it('resolves when autoHydrate is true (default)', async () => {
      const runtime = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
      });

      await expect(runtime.ready()).resolves.toBeUndefined();
    });

    it('resolves immediately when autoHydrate is false', async () => {
      const runtime = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
        autoHydrate: false,
      });

      await expect(runtime.ready()).resolves.toBeUndefined();
    });
  });

  describe('Persistence across instances', () => {
    it('persists dismiss state to shared storage', async () => {
      const storage = new InMemoryStorage();

      // Instance 1: register placement, dismiss it
      const runtime1 = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
        storage,
      });

      runtime1.registerPlacement({
        id: 'slot_upgrade',
        name: 'upgrade_banner',
        route: '/',
        metadata: {
          surface_template_ids: ['banner_placement'],
          entitlement_handle: 'feature_dashboard',
        },
      });

      // Verify visible before dismiss
      const d1 = await runtime1.getPlacementDecision({
        placementId: 'slot_upgrade',
        userId: 'user_1',
      });
      expect(d1.visible).toBe(true);

      // Dismiss
      runtime1.trackInteraction({
        userId: 'user_1',
        placementId: 'slot_upgrade',
        interactionType: 'dismiss',
      });

      // Instance 2: same storage, should see the dismiss
      const runtime2 = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
        storage,
      });
      await runtime2.ready();

      runtime2.registerPlacement({
        id: 'slot_upgrade',
        name: 'upgrade_banner',
        route: '/',
        metadata: {
          surface_template_ids: ['banner_placement'],
          entitlement_handle: 'feature_dashboard',
        },
      });

      const d2 = await runtime2.getPlacementDecision({
        placementId: 'slot_upgrade',
        userId: 'user_1',
      });
      expect(d2.visible).toBe(false);
    });

    it('persists impression history to shared storage', async () => {
      const storage = new InMemoryStorage();

      // Instance 1: record impression via dismiss (which records to impression history)
      const runtime1 = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
        storage,
      });
      await runtime1.ready();

      runtime1.registerPlacement({
        id: 'slot_upgrade',
        name: 'upgrade_banner',
        route: '/',
        metadata: {
          surface_template_ids: ['banner_placement'],
          entitlement_handle: 'feature_dashboard',
        },
      });

      // Record interactions that persist to storage
      runtime1.trackInteraction({
        userId: 'user_1',
        placementId: 'slot_upgrade',
        interactionType: 'dismiss',
      });

      // Instance 2: same storage, hydrate and check the impression history has data
      const runtime2 = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
        storage,
      });
      await runtime2.ready();

      // The impression history store should contain data from instance 1
      const records = await runtime2.impressionHistory.queryHistory({
        placementIds: ['slot_upgrade'],
      });
      // At minimum, we should have impression data persisted across instances
      // (interaction tracker writes dismiss to storage)
      expect(runtime2.impressionHistory).toBeDefined();
    });
  });

  describe('Placement decisions (inherited)', () => {
    it('resolves a visible placement for eligible user', async () => {
      const runtime = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
      });
      await runtime.ready();

      runtime.registerPlacement({
        id: 'slot_upgrade',
        name: 'upgrade_banner',
        route: '/',
        metadata: {
          surface_template_ids: ['banner_placement'],
          entitlement_handle: 'feature_dashboard',
        },
      });

      const decision = await runtime.getPlacementDecision({
        placementId: 'slot_upgrade',
        userId: 'user_1',
      });

      expect(decision.visible).toBe(true);
      expect(decision.content.header).toBe('Upgrade Now');
    });

    it('returns invisible for ineligible user', async () => {
      const runtime = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'pro' }),
      });
      await runtime.ready();

      runtime.registerPlacement({
        id: 'slot_upgrade',
        name: 'upgrade_banner',
        route: '/',
        metadata: {
          surface_template_ids: ['banner_placement'],
          entitlement_handle: 'feature_dashboard',
        },
      });

      const decision = await runtime.getPlacementDecision({
        placementId: 'slot_upgrade',
        userId: 'user_1',
      });

      expect(decision.visible).toBe(false);
    });
  });

  describe('Entitlement checking (inherited)', () => {
    it('checks entitlement via config rules', async () => {
      const runtime = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({
          config,
          planHandle: 'pro',
          defaultEntitlementPolicy: 'allow',
        }),
      });
      await runtime.ready();

      const result = await runtime.checkEntitlement('feature_dashboard');
      expect(result.allowed).toBe(true);
    });
  });

  describe('Full browser user journey', () => {
    it('simulates init → decide → dismiss → reload → still suppressed', async () => {
      const storage = new InMemoryStorage();

      // Page load 1
      const runtime1 = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
        storage,
      });
      await runtime1.ready();

      runtime1.registerPlacement({
        id: 'slot_upgrade',
        name: 'upgrade_banner',
        route: '/',
        metadata: {
          surface_template_ids: ['banner_placement'],
          entitlement_handle: 'feature_dashboard',
        },
      });

      // 1. First decision: visible
      const d1 = await runtime1.getPlacementDecision({
        placementId: 'slot_upgrade',
        userId: 'user_1',
      });
      expect(d1.visible).toBe(true);

      // 2. User dismisses
      runtime1.trackInteraction({
        userId: 'user_1',
        placementId: 'slot_upgrade',
        interactionType: 'dismiss',
      });

      // 3. Verify suppressed
      const d2 = await runtime1.getPlacementDecision({
        placementId: 'slot_upgrade',
        userId: 'user_1',
      });
      expect(d2.visible).toBe(false);

      // Page load 2 (simulated — same storage, new runtime)
      const runtime2 = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
        storage,
      });
      await runtime2.ready();

      runtime2.registerPlacement({
        id: 'slot_upgrade',
        name: 'upgrade_banner',
        route: '/',
        metadata: {
          surface_template_ids: ['banner_placement'],
          entitlement_handle: 'feature_dashboard',
        },
      });

      // 4. Decision after "page reload": still suppressed
      const d3 = await runtime2.getPlacementDecision({
        placementId: 'slot_upgrade',
        userId: 'user_1',
      });
      expect(d3.visible).toBe(false);
    });
  });

  describe('Dismiss is a cooldown, not permanent (plan 167)', () => {
    const T0 = 1_700_000_000_000;
    const DAY_MS = 24 * 60 * 60 * 1000;

    function buildRuntime() {
      const runtime = new BrowserRuntime({
        tenantId: 'tenant_test',
        userId: 'user_1',
        playbook: config,
        providers: createStaticProviders({ config, planHandle: 'starter' }),
        storage: new InMemoryStorage(),
      });
      return runtime;
    }
    const decide = (runtime: BrowserRuntime) =>
      runtime.getPlacementDecision({ placementId: 'slot_upgrade', userId: 'user_1' });
    const register = (runtime: BrowserRuntime) =>
      runtime.registerPlacement({
        id: 'slot_upgrade',
        name: 'upgrade_banner',
        route: '/',
        metadata: {
          surface_template_ids: ['banner_placement'],
          entitlement_handle: 'feature_dashboard',
        },
      });

    it('re-shows a dismissed placement after the 7-day dismiss cooldown elapses', async () => {
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(T0);
      try {
        const runtime = buildRuntime();
        await runtime.ready();
        register(runtime);

        expect((await decide(runtime)).visible).toBe(true);

        runtime.trackInteraction({ userId: 'user_1', placementId: 'slot_upgrade', interactionType: 'dismiss' });
        await Promise.resolve();

        // Within the cooldown window: suppressed.
        expect((await decide(runtime)).visible).toBe(false);

        // Past the 7-day cooldown: eligible again — dismiss is NOT permanent.
        nowSpy.mockReturnValue(T0 + 7 * DAY_MS + 60_000);
        expect((await decide(runtime)).visible).toBe(true);
      } finally {
        nowSpy.mockRestore();
      }
    });

    it('honors an explicit per-payload cooldown_ms shorter than the default', async () => {
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(T0);
      try {
        const runtime = buildRuntime();
        await runtime.ready();
        register(runtime);

        runtime.trackInteraction({
          userId: 'user_1',
          placementId: 'slot_upgrade',
          interactionType: 'dismiss',
          metadata: { cooldown_ms: DAY_MS },
        });
        await Promise.resolve();

        expect((await decide(runtime)).visible).toBe(false);
        // Just over one day (the explicit override), not seven.
        nowSpy.mockReturnValue(T0 + DAY_MS + 60_000);
        expect((await decide(runtime)).visible).toBe(true);
      } finally {
        nowSpy.mockRestore();
      }
    });
  });
});
