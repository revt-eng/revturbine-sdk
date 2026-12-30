/**
 * D-59 (Kent, 2026-10-06) / BL-0536 — caps run BEFORE the pick, and the
 * Playbook's overall presentation cap rules + session cooldown are enforced.
 *
 * - A capped winner yields to the next-ranked candidate instead of blanking
 *   the slot, on a fresh resolve and on a decision-cache hit.
 * - A decision the app draws counts once for each new winner in a slot
 *   (DEC-11935), so each limit below is met by the next presentation: the
 *   same offer in a second slot, or after a page load. A repeat call for the
 *   slot that holds the winner returns it again, uncounted.
 * - `placement_settings[].global_frequency_cap.capRules` caps discretionary
 *   placements per template / slot; `sessionCooldownMinutes` spaces any two
 *   discretionary presentations in one session.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RevTurbineCustomerSdk } from './customer-side';
import { InMemoryStorage } from './storage';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () =>
    ({ ok: true, status: 202, json: async () => ({}), text: async () => '' } as unknown as Response),
  ));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const nudge = (id: string, order: number, header: string, caps: Record<string, unknown> = {}) => ({
  id,
  name: id,
  category: 'other_conversion',
  order,
  trigger: {},
  payloads: [{
    id: `${id}_p0`,
    target: { plan_ids: [], segment_chips: [] },
    surfaces: [{ template_id: 'banner_placement', fields: { header, body: '' }, ctas: [] }],
    caps,
  }],
});

function playbook(placements: unknown[], capRules: unknown[] = [], sessionCooldownMinutes = 0) {
  return {
    artifact_type: 'playbook',
    format_version: '1.0.0',
    playbook_handle: 'default',
    playbook_version_id: null,
    tenant_id: 'tenant_caps',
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

async function sdkWithSlot(
  config: ReturnType<typeof playbook>,
  persistentStorage = new InMemoryStorage(),
  surfaceTemplateId = 'banner_placement',
) {
  const sdk = new RevTurbineCustomerSdk({
    persistentStorage,
    user: { id: 'u_test' },
    tenantId: 'tenant_caps',
    apiKey: 'sk_test',
    publicKey: 'pub_test',
    environmentId: 'production',
    endpoint: 'https://edge.example.com',
    mode: 'snippet',
    runtimeMode: 'local_only',
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
    localRuntime: { playbook: config as never },
  });
  const placementId = await sdk.registerSurfaceSlot({
    id: 'slot_home',
    name: 'slot_home',
    surfaceTemplateIds: [surfaceTemplateId],
  });
  return { sdk, placementId };
}

/** A second place the same offers can appear: asking there is a new presentation. */
const secondSlot = (sdk: RevTurbineCustomerSdk) => sdk.registerSurfaceSlot({
  id: 'slot_second',
  name: 'slot_second',
  surfaceTemplateIds: ['banner_placement'],
});

describe('D-59 — caps before the pick', () => {
  it('a per-payload-capped winner yields to the next candidate on the next presentation', async () => {
    const { sdk, placementId } = await sdkWithSlot(playbook([
      nudge('pl_a', 0, 'A', { max_per_period: { count: 1, period: 'day' } }),
      nudge('pl_b', 1, 'B'),
    ]));
    const first = await sdk.getPlacementDecision({ placementId, userId: 'u1' });
    expect(first.visible).toBe(true);
    expect(first.content.header).toBe('A');
    const second = await sdk.getPlacementDecision({ placementId: await secondSlot(sdk), userId: 'u1' });
    expect(second.visible).toBe(true);
    expect(second.content.header).toBe('B');
  });
});

describe('D-59 — overall presentation cap rules', () => {
  it('a template rule caps every discretionary candidate it covers', async () => {
    const { sdk, placementId } = await sdkWithSlot(playbook(
      [nudge('pl_a', 0, 'A'), nudge('pl_b', 1, 'B')],
      [{ id: 'cap_banner', group: [{ kind: 'template', id: 'banner-placement' }], cap: { count: 1, period: 'day' } }],
    ));
    expect((await sdk.getPlacementDecision({ placementId, userId: 'u1' })).visible).toBe(true);
    const second = await sdk.getPlacementDecision({ placementId: await secondSlot(sdk), userId: 'u1' });
    expect(second.visible).toBe(false);
    expect(second.reasonCodes).toContain('suppressed_by_presentation_cap');
  });

  it('a slot rule caps only that slot', async () => {
    const { sdk, placementId } = await sdkWithSlot(playbook(
      [nudge('pl_a', 0, 'A')],
      [{ id: 'cap_other_slot', group: [{ kind: 'slot', id: 'slot_elsewhere' }], cap: { count: 1, period: 'session' } }],
    ));
    expect((await sdk.getPlacementDecision({ placementId, userId: 'u1' })).visible).toBe(true);
    expect((await sdk.getPlacementDecision({ placementId, userId: 'u1' })).visible).toBe(true);
  });

  it('honors the same slot cap on a legacy named registration', async () => {
    const name = 'named_nudge';
    const config = playbook(
      [nudge(name, 0, 'Named offer')],
      [{ id: 'cap_named', group: [{ kind: 'slot', id: name }], cap: { count: 1, period: 'day' } }],
    );
    const storage = new InMemoryStorage();
    const { sdk } = await sdkWithSlot(config, storage);
    const { sdk: reloaded } = await sdkWithSlot(config, storage);
    try {
      const placementId = await sdk.registerPlacement({ name });
      const input = { placementId, userId: 'u_test' };
      expect((await sdk.getPlacementDecision(input)).visible).toBe(true);
      // The same named registration after a page load is the next presentation.
      const second = await reloaded.getPlacementDecision({ placementId: await reloaded.registerPlacement({ name }), userId: 'u_test' });
      expect(second.visible).toBe(false);
      expect(second.reasonCodes).toContain('suppressed_by_presentation_cap');
    } finally {
      sdk.dispose();
      reloaded.dispose();
    }
  });

  it('the session cooldown spaces discretionary presentations', async () => {
    const { sdk, placementId } = await sdkWithSlot(playbook([nudge('pl_a', 0, 'A'), nudge('pl_b', 1, 'B')], [], 30));
    expect((await sdk.getPlacementDecision({ placementId, userId: 'u1' })).visible).toBe(true);
    const second = await sdk.getPlacementDecision({ placementId: await secondSlot(sdk), userId: 'u1' });
    expect(second.visible).toBe(false);
    expect(second.reasonCodes).toContain('suppressed_by_system_cooldown');
  });

  it('usage alerts are exempt from the overall rules', async () => {
    const alert = {
      ...nudge('pl_alert', 0, 'Alert'),
      category: 'usage_credit_seat',
    };
    const { sdk, placementId } = await sdkWithSlot(playbook(
      [alert],
      [{ id: 'cap_banner', group: [{ kind: 'template', id: 'banner_placement' }], cap: { count: 1, period: 'day' } }],
      30,
    ));
    expect((await sdk.getPlacementDecision({ placementId, userId: 'u1' })).visible).toBe(true);
    expect((await sdk.getPlacementDecision({ placementId, userId: 'u1' })).visible).toBe(true);
  });
});


describe('ST-11501 excluded candidates consume no presentation state', () => {
  it('keeps the cancel-save offer out of Generate after the credits offer reaches its daily cap', async () => {
    const template = 'modal_overlay';
    const credits = nudge('credits', 0, 'Out of credits', { max_per_period: { count: 1, period: 'day' } });
    const cancel = nudge('cancel_save', 1, 'Stay on your plan');
    const config = playbook([
      {
        ...credits,
        payloads: credits.payloads.map(payload => ({
          ...payload,
          surface_slot_ids: ['slot_home', 'generate'],
          surfaces: [{ template_id: template, fields: { header: 'Out of credits' }, ctas: [] }],
        })),
      },
      {
        ...cancel,
        category: 'fixed',
        trigger: { type: 'surface_render', slot_id: 'generate' },
        payloads: cancel.payloads.map(payload => ({
          ...payload,
          surface_slot_ids: ['cancel'],
          surfaces: [{ template_id: template, fields: { header: 'Stay on your plan' }, ctas: [] }],
        })),
      },
    ]);
    const storage = new InMemoryStorage();
    const writes = vi.spyOn(storage, 'setItem');
    const userId = 'u_test';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T12:00:00Z'));
    const first = await sdkWithSlot(config, storage, template);
    try {
      const initial = await first.sdk.getPlacementDecision({ placementId: first.placementId, userId });
      expect(initial).toMatchObject({ visible: true, output: { rule_id: credits.id, output_id: 'credits_p0' } });
      await first.sdk.recordImpression(credits.id, 'credits_p0', template);
      const history = await first.sdk.impressionHistory.queryHistory();
      expect(history).toHaveLength(1);

      const generate = await first.sdk.registerSurfaceSlot({ id: 'generate', surfaceTemplateIds: [template] });
      writes.mockClear();
      const excluded = await first.sdk.getPlacementDecision({ placementId: generate, userId });
      expect(excluded.visible, excluded.output?.rule_id).toBe(false);
      expect(excluded.reasonCodes).toContain('suppressed_by_payload_cap_day');
      expect(writes.mock.calls.filter(([key]) => /presentation-cap|impression/.test(key))).toEqual([]);
      expect(await first.sdk.impressionHistory.queryHistory()).toEqual(history);

      const reloaded = await sdkWithSlot(config, storage, template);
      try {
        const afterReload = await reloaded.sdk.registerSurfaceSlot({ id: 'generate', surfaceTemplateIds: [template] });
        const stillExcluded = await reloaded.sdk.getPlacementDecision({ placementId: afterReload, userId });
        expect(stillExcluded.visible).toBe(false);
        expect(stillExcluded.reasonCodes).toEqual(excluded.reasonCodes);
        expect(await reloaded.sdk.impressionHistory.queryHistory()).toEqual(history);

        const cancelSlot = await reloaded.sdk.registerSurfaceSlot({ id: 'cancel', surfaceTemplateIds: [template] });
        const shown = await reloaded.sdk.getPlacementDecision({ placementId: cancelSlot, userId });
        expect(shown).toMatchObject({ visible: true, output: { rule_id: cancel.id, output_id: 'cancel_save_p0' } });
      } finally {
        reloaded.sdk.dispose();
      }
    } finally {
      first.sdk.dispose();
      vi.useRealTimers();
    }
  });

  it('preserves persisted caps and history before a once-a-day offer reaches its listed slot', async () => {
    const offer = nudge('pl_listed', 0, 'Listed', { max_per_period: { count: 1, period: 'day' } });
    const config = playbook([{ ...offer, payloads: offer.payloads.map(payload => ({ ...payload, surface_slot_ids: ['slot_listed'] })) }],
      [{ id: 'once', group: [{ kind: 'template', id: 'banner-placement' }], cap: { count: 1, period: 'day' } }]);
    const storage = new InMemoryStorage();
    const writes = vi.spyOn(storage, 'setItem');
    const { sdk, placementId } = await sdkWithSlot(config, storage);
    const impression = vi.spyOn(sdk.impressionHistory, 'recordImpression');
    const history = await sdk.impressionHistory.queryHistory();
    writes.mockClear();
    const excluded = await sdk.getPlacementDecision({ placementId, userId: 'u_test' });
    expect(excluded.visible).toBe(false);
    expect(excluded.reasonCodes).toContain('slot_not_listed');
    expect(writes.mock.calls.filter(([key]) => /presentation-cap|impression/.test(key))).toEqual([]);
    expect(impression).not.toHaveBeenCalled();
    expect(await sdk.impressionHistory.queryHistory()).toEqual(history);
    const explanation = await sdk.explainPlacementDecision({ placementId, userId: 'u_test' });
    expect(explanation.decision.reasonCodes).toContain('slot_not_listed');
    // Rehydrate from the same persisted state before requesting the listed slot.
    const reloaded = await sdkWithSlot(config, storage);
    const listed = await reloaded.sdk.registerSurfaceSlot({ id: 'slot_listed', name: 'slot_listed', surfaceTemplateIds: ['banner_placement'] });
    const shown = await reloaded.sdk.getPlacementDecision({ placementId: listed, userId: 'u_test' });
    expect(shown.visible).toBe(true);
    expect(shown.content.header).toBe('Listed');
    // The slot keeps the offer it counted; the next page load meets the daily cap.
    expect((await reloaded.sdk.getPlacementDecision({ placementId: listed, userId: 'u_test' })).visible).toBe(true);
    const next = await sdkWithSlot(config, storage);
    const again = await next.sdk.registerSurfaceSlot({ id: 'slot_listed', name: 'slot_listed', surfaceTemplateIds: ['banner_placement'] });
    expect((await next.sdk.getPlacementDecision({ placementId: again, userId: 'u_test' })).visible).toBe(false);
  });
});
