import { afterEach, describe, expect, it, vi } from 'vitest';
import { RevTurbineConfigSchema } from '@revt-eng/schema';
import { evaluateSegmentEligibility } from '@revt-eng/core';
import slotListFallback from '../tests/parity/slot-list-reasons/direct-fallback.json';
import { RevTurbineCustomerSdk, RuntimeMode } from './customer-side';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const segmentCases = [
  { name: 'no chips', chips: [], region: 'eu', matches: true },
  { name: 'one match', chips: ['europe'], region: 'eu', matches: true },
  { name: 'no match', chips: ['america'], region: 'eu', matches: false },
  { name: 'OR within chips', chips: ['america', 'europe'], region: 'eu', matches: true },
  { name: 'missing context', chips: ['europe'], region: undefined, matches: false },
  { name: 'unknown segment', chips: ['unknown'], region: 'eu', matches: false },
  { name: 'exact handle matching', chips: ['Europe'], region: 'eu', matches: false },
];
const planCases = [
  { name: 'no filter', targets: [], plan: 'free', matches: true },
  { name: 'matching plan', targets: ['free'], plan: 'free', matches: true },
  { name: 'different plan', targets: ['pro'], plan: 'free', matches: false },
  // Scaffold 0.1.558 (ST-1696 C1): a plan-targeted payload fails closed for a
  // user with no plan, in both paths.
  { name: 'missing plan context', targets: ['pro'], plan: undefined, matches: false },
  // Exact handle compare in the inspector AND the resolver (the test also
  // asserts the decision output follows `eligible`): a case-different handle
  // matches in neither.
  { name: 'case-different plan handle', targets: ['free'], plan: 'Free', matches: false },
];

describe.each([RuntimeMode.LocalOnly, RuntimeMode.Server])('placement explanation segments (%s)', (runtimeMode) => {
  for (const segment of segmentCases) {
    for (const plan of planCases) {
      it(`${segment.name}; ${plan.name}`, async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
        const config = RevTurbineConfigSchema.parse({
          version: '1.0.0', exported_at: '2026-09-17T00:00:00Z',
          plans: ['free', 'pro'].map((handle) => ({ id: handle, unique_handle: handle, name: handle })),
          entitlements: [], entitlement_rules: [], content_ui_paths: [], surface_templates: [],
          segments: [
            { handle: 'europe', name: 'Europe', predicates: [{ field: 'region', operator: 'eq', value: 'eu' }] },
            { handle: 'america', name: 'America', predicates: [{ field: 'region', operator: 'eq', value: 'us' }] },
          ],
          placements: [{
            id: 'offer', name: 'offer', category: 'fixed', order: 0,
            trigger: { type: 'surface_render', slot_id: 'offer_slot' },
            payloads: [{
              id: 'offer_payload', target: { plan_ids: plan.targets, segment_chips: segment.chips },
              surfaces: [{ template_id: 'banner_placement', fields: {}, ctas: [] }],
            }],
          }],
        });
        const sdk = new RevTurbineCustomerSdk({
          tenantId: 'explanation_segments', apiKey: 'local-only', user: { id: 'user_1' },
          endpoint: 'https://sdk.example.test', mode: 'snippet', runtimeMode,
          previewMode: true, anonymousTelemetry: false, analytics: false,
          contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
          ...(runtimeMode === RuntimeMode.LocalOnly
            ? { localRuntime: { playbook: config } }
            : { configProvider: { getPlaybook: () => config } }),
        });
        try {
          await sdk.identify('user_1', {
            ...(plan.plan ? { plan_handle: plan.plan } : {}),
            ...(segment.region ? { custom: { region: segment.region } } : {}),
          });
          const placementId = await sdk.registerSurfaceSlot({
            id: 'offer_slot', name: 'offer', surfaceTemplateIds: ['banner_placement'],
          });
          const explanation = await sdk.explainPlacementDecision({ placementId, userId: 'user_1' });
          expect(explanation.eligiblePayloads).toHaveLength(1);
          const [payload] = explanation.eligiblePayloads;
          expect(payload.matchesSegment).toBe(segment.matches);
          expect(payload.matchesSegment).toBe(evaluateSegmentEligibility(
            { target_segment_chips: segment.chips },
            { segmentIds: explanation.targeting.segmentIds },
          ).eligible);
          expect(payload.matchesPlan).toBe(plan.matches);
          expect(payload.eligible).toBe(segment.matches && plan.matches);
          expect(Boolean(explanation.decision.output)).toBe(payload.eligible);
          expect(payload.selected).toBe(payload.eligible);
        } finally {
          sdk.dispose();
        }
      });
    }
  }
});

describe('placement explanation slot lists', () => {
  it.each(slotListFallback.cases)('explains a no-template slot decision for $slot_id', async (scenario) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
    const sdk = new RevTurbineCustomerSdk({
      tenantId: 'explanation_slots', publicKey: 'local_fixture', user: { id: 'user_1' },
      runtimeMode: RuntimeMode.LocalOnly,
      localRuntime: { playbook: RevTurbineConfigSchema.parse(slotListFallback.playbook) },
      anonymousTelemetry: false, analytics: false,
    });
    try {
      const placementId = await sdk.registerSurfaceSlot({ id: scenario.slot_id, name: scenario.placement_id });
      const { decision } = await sdk.explainPlacementDecision({ placementId, userId: 'user_1' });
      expect(decision.visible).toBe(scenario.visible);
      expect(decision.output?.output_id ?? null).toBe(scenario.output_id);
      expect(decision.reasonCodes).toEqual(scenario.reason_codes);
    } finally {
      sdk.dispose();
    }
  });

  it.each([
    { name: 'excludes an unlisted Fixed trigger', id: 'trigger', list: ['listed'], allowed: false },
    { name: 'accepts the listed slot', id: 'listed', list: ['listed'], allowed: true },
    { name: 'allows an empty list', id: 'trigger', list: [], allowed: true },
    { name: 'allows an absent list', id: 'trigger', list: undefined, allowed: true },
    { name: 'ignores a blank slot id', id: '  ', list: ['listed'], allowed: true },
    { name: 'excludes an unlisted concrete slot without templates', id: 'trigger', list: ['listed'], noTemplates: true, allowed: false },
    { name: 'accepts a listed concrete slot without templates', id: 'listed', list: ['listed'], noTemplates: true, allowed: true },
    { name: 'accepts a matching legacy trigger without templates', id: 'trigger', list: [], noTemplates: true, allowed: true },
    { name: 'respects a conflicting legacy trigger without templates', id: 'listed', list: [], noTemplates: true, allowed: false },
  ])('$name', async ({ id, list, noTemplates, allowed }) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
    const playbook = RevTurbineConfigSchema.parse({
      version: '1.0.0', exported_at: '2026-12-12T12:00:00Z',
      plans: [], entitlements: [], entitlement_rules: [], segments: [], content_ui_paths: [],
      placements: [{
        id: 'offer', name: 'offer', category: 'fixed', order: 0,
        trigger: { type: 'surface_render', slot_id: 'trigger' },
        payloads: [{
          id: 'offer_payload',
          target: { plan_ids: [], segment_chips: [] },
          ...(list === undefined ? {} : { surface_slot_ids: list }),
          surfaces: [{ template_id: 'banner_placement', fields: { header: 'Offer' }, ctas: [] }],
        }],
      }],
    });
    const sdk = new RevTurbineCustomerSdk({
      tenantId: 'explanation_slots', publicKey: 'local_fixture', user: { id: 'user_1' },
      runtimeMode: RuntimeMode.LocalOnly, localRuntime: { playbook },
      anonymousTelemetry: false, analytics: false,
    });
    try {
      const placementId = await sdk.registerSurfaceSlot({
        id, name: 'offer', ...(noTemplates ? {} : { surfaceTemplateIds: ['banner_placement'] }),
      });
      const { decision, eligiblePayloads } = await sdk.explainPlacementDecision({ placementId, userId: 'user_1' });
      expect(decision.visible).toBe(allowed);
      expect(decision.reasonCodes.includes('slot_not_listed')).toBe(!allowed && Boolean(list?.length));
      expect(eligiblePayloads).toMatchObject([{
        payloadId: 'offer_payload', matchesPlan: true, matchesSegment: true, eligible: allowed, selected: allowed,
      }]);
    } finally {
      sdk.dispose();
    }
  });
});
