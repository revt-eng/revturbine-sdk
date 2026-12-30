/**
 * ST-557 / DEC-11935: how frequency limits count a decision the app draws
 * itself (`getPlacementDecision()` and the headless `PlacementController`).
 *
 * Default: the decision counts when it is decided, once for each new winner
 * in a slot. A winner the slot keeps is never counted again and never held
 * back by its own record, however often the app asks.
 *
 * With `placementBehavior.enableRenderReporting`: the decision counts only
 * when the app reports the render.
 *
 * The React-drawn cases are in
 * `placements/MountedSlots.presentation-counting.test.tsx`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlacementController } from './controllers';
import { RevTurbineCustomerSdk } from './customer-side';
import { InMemoryStorage } from './storage';

const TENANT = 'tenant_counting';
const USER = 'u_counting';
const TEMPLATE = 'banner_placement';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () =>
    ({ ok: true, status: 202, json: async () => ({}), text: async () => '' } as unknown as Response),
  ));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const offer = (id: string, order: number, caps: Record<string, unknown> = {}) => ({
  id,
  name: id,
  category: 'other_conversion',
  order,
  trigger: {},
  payloads: [{
    id: `${id}_p0`,
    target: { plan_ids: [], segment_chips: [] },
    surfaces: [{ template_id: TEMPLATE, fields: { header: id, body: '' }, ctas: [] }],
    caps,
  }],
});

function playbook(placements: unknown[], capRules: unknown[] = [], sessionCooldownMinutes = 0) {
  return {
    artifact_type: 'playbook',
    format_version: '1.0.0',
    playbook_handle: 'default',
    playbook_version_id: null,
    tenant_id: TENANT,
    environment_id: 'production',
    plans: [],
    entitlements: [],
    entitlement_rules: [],
    segments: [],
    content_ui_paths: [],
    placements,
    placement_settings: [{
      handle: 'default',
      global_frequency_cap: { capRules, sessionCooldownMinutes, testMode: 'off' },
    }],
  };
}

const ONCE = { max_per_period: { count: 1, period: 'lifetime' } };
/** A limited offer ranked first, with an unlimited backup behind it. */
const limitedThenBackup = (caps: Record<string, unknown> = ONCE) => playbook([offer('limited', 0, caps), offer('backup', 1)]);

/** One browser tab: its own SDK instance over the storage it shares with the other tabs. */
async function openTab(
  config: ReturnType<typeof playbook>,
  storage: InMemoryStorage,
  renderReporting = false,
) {
  const sdk = new RevTurbineCustomerSdk({
    persistentStorage: storage,
    user: { id: USER },
    tenantId: TENANT,
    apiKey: 'sk_test',
    publicKey: 'pub_test',
    environmentId: 'production',
    endpoint: 'https://edge.example.com',
    mode: 'snippet',
    runtimeMode: 'local_only',
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
    localRuntime: { playbook: config as never },
    ...(renderReporting ? { placementBehavior: { enableRenderReporting: true } } : {}),
  });
  const slot = (id: string) => sdk.registerSurfaceSlot({ id, name: id, surfaceTemplateIds: [TEMPLATE] });
  const placementId = await slot('slot_home');
  const decide = (id = placementId) => sdk.getPlacementDecision({ placementId: id, userId: USER });
  return { sdk, placementId, slot, decide };
}

/** How many presentations of a payload the shared storage holds for the user. */
function counted(storage: InMemoryStorage, outputId: string): number {
  const raw = storage.getItem(`revturbine:presentation-caps:${TENANT}:${USER}`);
  const stored: Record<string, { seenAt?: number[] }> = raw ? JSON.parse(raw) : {};
  return Object.entries(stored)
    .filter(([key]) => key.endsWith(`:${outputId}`))
    .reduce((sum, [, state]) => sum + (state.seenAt?.length ?? 0), 0);
}

/** How many presentations the overall cap rule holds for the user. */
function countedByRule(storage: InMemoryStorage, ruleId: string): number {
  const raw = storage.getItem(`revturbine:presentation-cap-rules:${TENANT}:${USER}`);
  const stored: { presentations?: Record<string, number[]> } = raw ? JSON.parse(raw) : {};
  return stored.presentations?.[ruleId]?.length ?? 0;
}

describe('app-drawn decisions count at decision time, once per new winner (DEC-11935 default)', () => {
  it('app-drawn: a caller that asks for a decision on every render counts once per new winner', async () => {
    const storage = new InMemoryStorage();
    const config = playbook([offer('limited', 0, ONCE), offer('backup', 1, { max_per_period: { count: 5, period: 'lifetime' } })]);
    const { sdk, decide } = await openTab(config, storage);
    try {
      for (let render = 0; render < 5; render++) {
        expect((await decide()).output?.output_id, `render ${render}`).toBe('limited_p0');
      }
      expect(counted(storage, 'limited_p0')).toBe(1);

      // The user closes it, and the next evaluation ranks the backup: the
      // slot's new winner counts once too.
      await sdk.dismiss('limited_p0');
      expect((await decide()).visible).toBe(false);
      sdk.update({ custom: { seats: 3 } });
      for (let render = 0; render < 5; render++) {
        expect((await decide()).output?.output_id, `render ${render} after dismissal`).toBe('backup_p0');
      }
      expect(counted(storage, 'limited_p0')).toBe(1);
      expect(counted(storage, 'backup_p0')).toBe(1);
    } finally {
      sdk.dispose();
    }
  });

  it('app-drawn: a decision shown twice (re-render) counts once and is not blocked by its own record', async () => {
    const storage = new InMemoryStorage();
    const config = playbook(
      [offer('limited', 0, ONCE), offer('backup', 1)],
      [{ id: 'cap_banner', group: [{ kind: 'template', id: 'banner-placement' }], cap: { count: 1, period: 'day' } }],
      30,
    );
    const { sdk, decide } = await openTab(config, storage);
    try {
      expect((await decide()).output?.output_id).toBe('limited_p0');
      // A decision-cache hit.
      const cached = await decide();
      expect(cached).toMatchObject({ visible: true, decisionSource: 'cache', output: { output_id: 'limited_p0' } });
      // A passive update re-runs the resolver: the payload cap, the overall
      // rule and the session cooldown are all at their limit because of this
      // very offer, and none of them may take it off the screen.
      sdk.update({ custom: { seats: 3 } });
      const reevaluated = await decide();
      expect(reevaluated.visible, reevaluated.reasonCodes.join(',')).toBe(true);
      expect(reevaluated.decisionSource).not.toBe('cache');
      expect(reevaluated.output?.output_id).toBe('limited_p0');
      expect(counted(storage, 'limited_p0')).toBe(1);
      expect(countedByRule(storage, 'cap_banner')).toBe(1);
    } finally {
      sdk.dispose();
    }
  });

  it('app-drawn: the same offer in a second slot is a new presentation and meets the limit', async () => {
    const storage = new InMemoryStorage();
    const { sdk, decide, slot } = await openTab(limitedThenBackup(), storage);
    try {
      expect((await decide()).output?.output_id).toBe('limited_p0');
      expect((await decide(await slot('slot_other'))).output?.output_id).toBe('backup_p0');
      expect(counted(storage, 'limited_p0')).toBe(1);
    } finally {
      sdk.dispose();
    }
  });

  it('app-drawn: two tabs on shared storage count once per presentation', async () => {
    const storage = new InMemoryStorage();
    const config = limitedThenBackup({ max_per_period: { count: 2, period: 'lifetime' } });
    // Both tabs are open before either shows anything.
    const first = await openTab(config, storage);
    const second = await openTab(config, storage);
    try {
      expect((await first.decide()).output?.output_id).toBe('limited_p0');
      expect(counted(storage, 'limited_p0')).toBe(1);
      // The second tab adds its presentation to the first tab's, not over it.
      expect((await second.decide()).output?.output_id).toBe('limited_p0');
      expect(counted(storage, 'limited_p0')).toBe(2);
      // Repeat calls in either tab keep their winner and count nothing.
      expect((await first.decide()).output?.output_id).toBe('limited_p0');
      expect((await second.decide()).output?.output_id).toBe('limited_p0');
      expect(counted(storage, 'limited_p0')).toBe(2);
      // A third tab is over the limit of two.
      const third = await openTab(config, storage);
      try {
        expect((await third.decide()).output?.output_id).toBe('backup_p0');
        expect(counted(storage, 'limited_p0')).toBe(2);
      } finally {
        third.sdk.dispose();
      }
    } finally {
      first.sdk.dispose();
      second.sdk.dispose();
    }
  });

  it('app-drawn: two tabs on shared storage cannot both spend the last allowance', async () => {
    const storage = new InMemoryStorage();
    const first = await openTab(limitedThenBackup(), storage);
    const second = await openTab(limitedThenBackup(), storage);
    try {
      expect((await first.decide()).output?.output_id).toBe('limited_p0');
      expect((await second.decide()).output?.output_id).toBe('backup_p0');
      expect(counted(storage, 'limited_p0')).toBe(1);
    } finally {
      first.sdk.dispose();
      second.sdk.dispose();
    }
  });

  it('app-drawn: an offer dismissed at once still counts as shown', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-29T12:00:00Z'));
    const storage = new InMemoryStorage();
    const config = playbook([offer('limited', 0, ONCE)]);
    const { sdk, decide } = await openTab(config, storage);
    try {
      expect((await decide()).output?.output_id).toBe('limited_p0');
      await sdk.dismiss('limited_p0');
      expect((await decide()).visible).toBe(false);
      expect(counted(storage, 'limited_p0')).toBe(1);
    } finally {
      sdk.dispose();
    }
    // Long after the dismissal cooldown, the one allowance is still spent.
    vi.setSystemTime(new Date('2027-03-29T12:00:00Z'));
    const later = await openTab(config, storage);
    try {
      const decision = await later.decide();
      expect(decision.visible).toBe(false);
      expect(decision.reasonCodes.join(',')).toContain('cap');
      expect(counted(storage, 'limited_p0')).toBe(1);
    } finally {
      later.sdk.dispose();
    }
  });

  it('app-drawn: a prefetched decision never shown counts nothing', async () => {
    const storage = new InMemoryStorage();
    const { sdk, placementId } = await openTab(limitedThenBackup(), storage);
    try {
      await sdk.preloadPlacementDecisions([{ placementId, userId: USER }]);
      await sdk.bootstrapPlacementDecisions([{ placementId, userId: USER }]);
      expect(counted(storage, 'limited_p0')).toBe(0);
    } finally {
      sdk.dispose();
    }
    // The allowance is intact on the next page, where the app does ask for it.
    const next = await openTab(limitedThenBackup(), storage);
    try {
      await next.sdk.preloadPlacementDecisions([{ placementId: next.placementId, userId: USER }]);
      expect((await next.decide()).output?.output_id).toBe('limited_p0');
      expect(counted(storage, 'limited_p0')).toBe(1);
    } finally {
      next.sdk.dispose();
    }
  });

  it('app-drawn: a report of the render counts nothing more when render reporting is off', async () => {
    const storage = new InMemoryStorage();
    const { sdk, placementId, decide } = await openTab(limitedThenBackup({ max_per_period: { count: 3, period: 'lifetime' } }), storage);
    try {
      expect((await decide()).output?.output_id).toBe('limited_p0');
      await sdk.recordImpression('limited', 'limited_p0', TEMPLATE);
      await sdk.trackTreatmentInteraction({ userId: USER, placementId, interactionType: 'impression', payloadId: 'limited_p0' });
      expect(counted(storage, 'limited_p0')).toBe(1);
    } finally {
      sdk.dispose();
    }
  });
});

describe('render reporting on: an app-drawn decision counts only when the app reports the render (DEC-11935)', () => {
  it('render reporting on: nothing counts until the app reports the render', async () => {
    const storage = new InMemoryStorage();
    const { sdk, decide } = await openTab(limitedThenBackup(), storage, true);
    try {
      for (let call = 0; call < 3; call++) {
        expect((await decide()).output?.output_id).toBe('limited_p0');
      }
      expect(counted(storage, 'limited_p0')).toBe(0);

      await sdk.recordImpression('limited', 'limited_p0', TEMPLATE);
      expect(counted(storage, 'limited_p0')).toBe(1);

      // The slot keeps the reported winner: later calls and later reports count nothing.
      expect((await decide()).output?.output_id).toBe('limited_p0');
      await sdk.recordImpression('limited', 'limited_p0', TEMPLATE);
      sdk.update({ custom: { seats: 3 } });
      expect((await decide()).output?.output_id).toBe('limited_p0');
      await sdk.recordImpression('limited', 'limited_p0', TEMPLATE);
      expect(counted(storage, 'limited_p0')).toBe(1);
    } finally {
      sdk.dispose();
    }
  });

  it('render reporting on: a prefetched or held-back decision that is never reported counts nothing', async () => {
    const storage = new InMemoryStorage();
    const config = playbook(
      [offer('limited', 0, ONCE)],
      [{ id: 'cap_banner', group: [{ kind: 'template', id: 'banner-placement' }], cap: { count: 1, period: 'day' } }],
      30,
    );
    // Decided, and never drawn: prefetched, or held back by the app behind
    // its own gate or checkout flow.
    const { sdk, placementId, decide } = await openTab(config, storage, true);
    try {
      await sdk.preloadPlacementDecisions([{ placementId, userId: USER }]);
      expect((await decide()).visible).toBe(true);
      expect(counted(storage, 'limited_p0')).toBe(0);
      expect(countedByRule(storage, 'cap_banner')).toBe(0);
    } finally {
      sdk.dispose();
    }
    const next = await openTab(config, storage, true);
    try {
      expect((await next.decide()).output?.output_id).toBe('limited_p0');
      await next.sdk.recordImpression('limited', 'limited_p0', TEMPLATE);
      expect(counted(storage, 'limited_p0')).toBe(1);
      expect(countedByRule(storage, 'cap_banner')).toBe(1);
    } finally {
      next.sdk.dispose();
    }
  });

  it('render reporting on: an impression interaction is a render report', async () => {
    const storage = new InMemoryStorage();
    const { sdk, placementId, decide } = await openTab(limitedThenBackup(), storage, true);
    try {
      expect((await decide()).output?.output_id).toBe('limited_p0');
      expect(counted(storage, 'limited_p0')).toBe(0);
      const impression = { userId: USER, placementId, interactionType: 'impression' as const, payloadId: 'limited_p0' };
      await sdk.trackTreatmentInteraction(impression);
      await sdk.trackTreatmentInteraction(impression);
      expect(counted(storage, 'limited_p0')).toBe(1);
    } finally {
      sdk.dispose();
    }
  });

  it('render reporting on: a headless controller counts at markRendered(), not at load()', async () => {
    const storage = new InMemoryStorage();
    const { sdk } = await openTab(limitedThenBackup(), storage, true);
    const controller = new PlacementController(sdk, {
      surfaceSlot: { id: 'slot_headless', name: 'slot_headless', surfaceTemplateIds: [TEMPLATE] },
    });
    try {
      // The controller's own resolution-time impression is not a render.
      expect((await controller.load())?.output?.output_id).toBe('limited_p0');
      await controller.refresh();
      expect(counted(storage, 'limited_p0')).toBe(0);
      controller.markRendered();
      controller.markRendered();
      expect(counted(storage, 'limited_p0')).toBe(1);
      await controller.refresh();
      controller.markRendered();
      expect(counted(storage, 'limited_p0')).toBe(1);
    } finally {
      sdk.dispose();
    }
  });

  it('render reporting on: two tabs on shared storage count once per reported render', async () => {
    const storage = new InMemoryStorage();
    const config = limitedThenBackup({ max_per_period: { count: 2, period: 'lifetime' } });
    const first = await openTab(config, storage, true);
    const second = await openTab(config, storage, true);
    try {
      expect((await first.decide()).output?.output_id).toBe('limited_p0');
      expect((await second.decide()).output?.output_id).toBe('limited_p0');
      expect(counted(storage, 'limited_p0')).toBe(0);
      await first.sdk.recordImpression('limited', 'limited_p0', TEMPLATE);
      await second.sdk.recordImpression('limited', 'limited_p0', TEMPLATE);
      await first.sdk.recordImpression('limited', 'limited_p0', TEMPLATE);
      expect(counted(storage, 'limited_p0')).toBe(2);
    } finally {
      first.sdk.dispose();
      second.sdk.dispose();
    }
  });

  it('render reporting on: an offer dismissed at once still counts as shown', async () => {
    const storage = new InMemoryStorage();
    const { sdk, decide } = await openTab(limitedThenBackup(), storage, true);
    try {
      expect((await decide()).output?.output_id).toBe('limited_p0');
      await sdk.recordImpression('limited', 'limited_p0', TEMPLATE);
      await sdk.dismiss('limited_p0');
      expect((await decide()).visible).toBe(false);
      sdk.update({ custom: { seats: 3 } });
      expect((await decide()).output?.output_id).toBe('backup_p0');
      expect(counted(storage, 'limited_p0')).toBe(1);
    } finally {
      sdk.dispose();
    }
  });
});

describe('the default is unchanged by the option (DEC-11935)', () => {
  it('render reporting is off unless the init option turns it on', async () => {
    const storage = new InMemoryStorage();
    const off = await openTab(limitedThenBackup(), storage);
    const on = await openTab(limitedThenBackup(), new InMemoryStorage(), true);
    try {
      expect(off.sdk.getPolicy().placementBehavior.enableRenderReporting).toBe(false);
      expect(on.sdk.getPolicy().placementBehavior.enableRenderReporting).toBe(true);
    } finally {
      off.sdk.dispose();
      on.sdk.dispose();
    }
  });
});
