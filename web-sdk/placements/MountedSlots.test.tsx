// @vitest-environment jsdom
import React, { act } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { mountedSlotPlaybook } from '../harness/fixtures/mounted-slot-playbook';
import { RevTurbineCustomerSdk, type RevTurbineLocalRuntimeOptions, type RevTurbinePlacementDecision } from '../customer-side';
import { RevTurbineContext } from '../react/useRevTurbine';
import { INIT_STATUS_OK } from '../react/init-status';
import { Gate, MessageSurfaceSlot, PlacementDecisionInspector, Protected, Slot, type MessageSurfaceSlotRef } from '../index';
import { InlineSlot, OverlaySlot } from './MountedSlots';
import { CtaResolverRegistry, registerCtaResolver, unregisterCtaResolver } from './cta-resolvers';
import { ActionGateHost } from './ActionGateHost';
import * as gateModalPresence from './gate-modal-presence';
import { PlacementTypeRegistry } from './registry';
import { useSurfaceSlot } from './useSurfaceSlot';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each([
  ['modal', 'modal_overlay', { header: 'Usage warning' }, false],
  ['modal', 'modal_overlay', { header: 'Usage warning' }, true],
  ['toast', 'toast', { message: 'Usage warning', duration: '0' }, false],
  ['toast', 'toast', { message: 'Usage warning', duration: '0' }, true],
] as const)('legacy %s waits for its safe trigger (template %s, %j, on_event=%s)', async (component, template, fields, onEvent) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const base = mountedSlotPlaybook();
  const placement = base.placements[0];
  const tenantId = `legacy_${component}_${onEvent ? 'event' : 'moment'}`;
  const playbook = {
    ...base,
    tenant_id: tenantId,
    placements: [{
      ...placement,
      category: 'usage_credit_seat' as const,
      qualifier: 'usage_threshold' as const,
      trigger: { type: 'usage_threshold', entitlement_handle: 'credits', threshold_percent: 80 },
      payloads: [{
        ...placement.payloads[0],
        surfaces: [{ template_id: template, fields }],
        caps: { max_per_period: { count: 1, period: 'episode' as const } },
      }],
    }],
  };
  const sdk = new RevTurbineCustomerSdk({
    runtimeMode: 'local_only', tenantId, publicKey: 'local_fixture',
    user: { id: 'local-user' }, localRuntime: { playbook }, anonymousTelemetry: false,
    placementBehavior: { enableClientCapsEnforcement: true },
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
  });
  sdk.identify('local-user', { usage: { credits: { entitlement_handle: 'credits', amount: 10, limit: 100, unit: 'credits' } } });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const message = React.createRef<MessageSurfaceSlotRef>();
  const overlay = () => document.querySelector(`[data-rt-placement="${component}"]`);
  try {
    await act(async () => root.render(
      <RevTurbineContext.Provider value={{ sdk, isReady: true, initStatus: INIT_STATUS_OK, error: '', colorScheme: 'light', setContext() {} }}>
        {onEvent
          ? <MessageSurfaceSlot id="legacy-placement" surfaceTemplateIds={[template]} trigger="on_event" ref={message} />
          : <Slot id="legacy-placement" surfaceTemplateIds={[template]} fallback={<span>Empty slot</span>} />}
      </RevTurbineContext.Provider>,
    ));
    if (onEvent) {
      await act(async () => { message.current?.triggerEvent(); });
    } else {
      await vi.waitFor(() => expect(container.textContent).toBe('Empty slot'));
    }
    await act(async () => { sdk.updateUsage({ credits: 90 }); });
    expect(overlay()).toBeNull();
    await act(async () => { sdk.moment(); });
    if (onEvent) {
      expect(overlay()).toBeNull();
      await act(async () => { message.current?.triggerEvent(); });
    }
    await vi.waitFor(() => expect(overlay()?.textContent).toContain('Usage warning'));
    await act(async () => { sdk.updateUsage({ credits: 5 }); });
    await vi.waitFor(() => expect(overlay()).toBeNull());
  } finally {
    await act(async () => root.unmount());
    container.remove();
    sdk.dispose();
  }
});

it.each([false, true])('mounts one overlay, honors named moment=%s and dispatches its custom handle', async (named) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const playbook = mountedSlotPlaybook(named);
  const sdk = new RevTurbineCustomerSdk({
    runtimeMode: 'local_only', tenantId: 'sdk_fixture', publicKey: 'local_fixture',
    localRuntime: { playbook }, anonymousTelemetry: false,
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
  });
  sdk.identify('local-user');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const dispatch = vi.spyOn(sdk, 'dispatchCtaClick');
  const admissions = vi.spyOn(sdk, 'admitSlotPresentation');
  try {
    await act(async () => root.render(
      <RevTurbineContext.Provider value={{ sdk, isReady: true, initStatus: INIT_STATUS_OK, error: '', colorScheme: 'light', setContext() {} }}>
        <OverlaySlot /><OverlaySlot />
      </RevTurbineContext.Provider>,
    ));
    if (named) {
      await act(async () => { sdk.moment('unrelated'); });
      expect(container.querySelector('[data-rt-placement="toast"]')).toBeNull();
      await act(async () => { sdk.moment('saved'); });
    }
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(container.querySelectorAll('[data-rt-placement="toast"]')).toHaveLength(1);
    });
    const cta = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Send feedback');
    expect(cta).toBeDefined();
    await act(async () => cta?.click());
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'custom', params: { handle: 'send_feedback' } }),
      expect.anything(), expect.anything(), expect.anything());
    await act(async () => { sdk.moment('different'); });
    expect(admissions).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    sdk.dispose();
  }
});

it('keeps overlapping protected flows quiet until the next moment and still renders a Gate', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const playbook = mountedSlotPlaybook();
  const sdk = new RevTurbineCustomerSdk({
    runtimeMode: 'local_only', tenantId: 'protected_fixture', publicKey: 'local_fixture',
    localRuntime: { playbook: { ...playbook, tenant_id: 'protected_fixture' } }, anonymousTelemetry: false,
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
  });
  sdk.identify('local-user');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const admissions = vi.spyOn(sdk, 'admitSlotPresentation');
  const toast = () => container.querySelector('[data-rt-placement="toast"]');
  const render = async (checkout: boolean, payment: boolean) => act(async () => root.render(
    <RevTurbineContext.Provider value={{ sdk, isReady: true, initStatus: INIT_STATUS_OK, error: '', colorScheme: 'light', setContext() {} }}>
      <OverlaySlot />
      {checkout && <Protected><Gate id="export_gate" can="export" deniedFallback={<span>Access required</span>}>Export</Gate></Protected>}
      {payment && <Protected><span>Payment</span></Protected>}
    </RevTurbineContext.Provider>,
  ));
  try {
    await render(true, true);
    await vi.waitFor(() => expect(container.textContent).toContain('Access required'));
    await act(async () => { sdk.moment(); });
    expect(toast()).toBeNull();
    expect(admissions).not.toHaveBeenCalled();

    await render(false, true);
    await act(async () => { sdk.moment(); });
    expect(toast()).toBeNull();
    expect(admissions).not.toHaveBeenCalled();

    await render(false, false);
    expect(toast()).toBeNull();
    expect(admissions).not.toHaveBeenCalled();
    await act(async () => { sdk.moment(); });
    await vi.waitFor(() => expect(toast()).not.toBeNull());
    expect(admissions).toHaveBeenCalledTimes(1);

    await render(true, false);
    expect(toast()).toBeNull();
    await act(async () => { sdk.moment(); });
    expect(admissions).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    sdk.dispose();
  }
});

it('charges a qualifying episode only on display, restores it per user and preserves explicit suppression', async () => {
  const base = mountedSlotPlaybook();
  const placement = base.placements[0];
  const playbook = {
    ...base,
    placements: [{ ...placement, category: 'usage_credit_seat' as const, qualifier: 'usage_threshold' as const,
      trigger: { type: 'usage_threshold', entitlement_handle: 'credits', threshold_percent: 80 },
      payloads: placement.payloads.map(payload => ({ ...payload, caps: { max_per_period: { count: 1, period: 'episode' as const } } })),
    }],
  };
  const open = async (id: string) => {
    const sdk = new RevTurbineCustomerSdk({
      runtimeMode: 'local_only', tenantId: 'episode_fixture', publicKey: 'local_fixture',
      user: { id }, localRuntime: { playbook }, anonymousTelemetry: false,
      placementBehavior: { enableClientCapsEnforcement: true },
      contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
    });
    sdk.identify(id, { usage: { credits: { entitlement_handle: 'credits', amount: 86, limit: 100, unit: 'credits' } } });
    const placementId = await sdk.registerSurfaceSlot({ id: 'overlay', name: 'overlay-toast', surfaceTemplateIds: ['toast'],
      metadata: { surface_slot_category: 'overlay' } });
    return { sdk, read: () => sdk.getPlacementDecision({ placementId, userId: id }, {}) };
  };
  const first = await open('first');
  try {
    expect((await first.read()).visible).toBe(true);
    expect(first.sdk.admitSlotPresentation(await first.read(), 'overlay')).toBe(true);
    expect((await first.read()).visible).toBe(false);
  } finally { first.sdk.dispose(); }
  const resumed = await open('first');
  try {
    expect((await resumed.read()).visible).toBe(false);
    resumed.sdk.updateUsage({ credits: 15 });
    expect((await resumed.read()).visible).toBe(false);
    resumed.sdk.updateUsage({ credits: 85 });
    expect((await resumed.read()).visible).toBe(true);
    await resumed.sdk.impressionHistory.recordSuppression(placement.id, undefined, undefined, undefined, 86_400_000);
    resumed.sdk.updateUsage({ credits: 15 });
    await resumed.read();
    resumed.sdk.updateUsage({ credits: 85 });
    expect((await resumed.read()).visible).toBe(false);
  } finally { resumed.sdk.dispose(); }
  const other = await open('second');
  try { expect((await other.read()).visible).toBe(true); }
  finally { other.sdk.dispose(); }
});

it.each(['denied', 'limited'] as const)('presents an action %s in its own lane and keeps can() passive', async status => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const base = mountedSlotPlaybook();
  const source = base.placements[0];
  const playbook = {
    ...base, tenant_id: 'action-fixture', placements: [{ ...source, category: 'gated', qualifier: undefined,
      trigger: { type: 'entitlement_gate', entitlement_handle: 'export' },
      payloads: [
        { ...source.payloads[0], id: 'blocked', surfaces: [{ template_id: 'modal_overlay', fields: { header: 'Export requires an upgrade' } }] },
        { ...source.payloads[0], id: 'low', surfaces: [{ template_id: 'toast', fields: { message: 'Exports are running low', duration: '0' } }] },
      ],
    }],
  };
  const sdk = new RevTurbineCustomerSdk({
    user: { id: 'action-user' }, tenantId: 'action-fixture', publicKey: 'local_fixture',
    runtimeMode: 'local_only', localRuntime: { playbook }, anonymousTelemetry: false,
  });
  vi.spyOn(sdk, 'checkEntitlement').mockResolvedValue({ status, allowed: status === 'limited', reason: 'fixture' });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<RevTurbineContext.Provider value={{ sdk, isReady: true, initStatus: INIT_STATUS_OK,
      error: '', colorScheme: 'light', setContext() {} }}><ActionGateHost sdk={sdk} /></RevTurbineContext.Provider>));
    await act(async () => { await sdk.can('export'); });
    expect(container.textContent).toBe('');
    const action = vi.fn();
    await act(async () => { await sdk.gate('export', action); });
    expect(action).toHaveBeenCalledTimes(status === 'limited' ? 1 : 0);
    await vi.waitFor(() => expect(container.textContent).toContain(status === 'limited' ? 'Exports are running low' : 'Export requires an upgrade'));
  } finally { await act(async () => root.unmount()); sdk.dispose(); container.remove(); }
});

it.each([false, true])('routes an authored follow-on to the modal lane with app override=%s', async (override) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const base = mountedSlotPlaybook();
  const original = base.placements[0];
  const playbook = {
    ...base,
    placements: [
      {
        ...original,
        id: 'offer',
        trigger: { type: 'surface_render', slot_id: 'offer' },
        payloads: [{
          ...original.payloads[0], id: 'offer-banner',
          surfaces: [{ template_id: 'banner', fields: { header: 'Save on Pro', body: 'Open the offer to see the details.' }, ctas: [
            { label: 'See details', path: 'open_rt_placement', config: { placement_handle: 'details' } },
          ] }],
        }],
      },
      {
        ...original,
        id: 'details',
        moment: { type: 'named' as const, names: ['offer_cta_clicked'] },
        payloads: [{
          ...original.payloads[0], id: 'offer-details',
          caps: { max_per_period: { count: 2, period: 'lifetime' as const } },
          surfaces: [{ template_id: 'modal_overlay', fields: { header: 'Pro discount details', body: 'The introductory rate applies to the first month.' }, ctas: [
            { label: 'Compare plans', path: 'view_plans' },
          ] }],
        }],
      },
    ],
  };
  const sdk = new RevTurbineCustomerSdk({
    runtimeMode: 'local_only', tenantId: base.tenant_id, publicKey: 'local_fixture',
    localRuntime: { playbook }, anonymousTelemetry: false,
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
  });
  sdk.identify('chain-user');
  const track = vi.spyOn(sdk, 'trackTreatmentInteraction');
  const emitted = vi.spyOn(sdk, 'emitPlatformEvent').mockResolvedValue(undefined);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const appResolver = vi.fn();
  const viewPlans = vi.fn();
  registerCtaResolver('view_plans', viewPlans);
  if (override) registerCtaResolver('open_rt_placement', appResolver);

  try {
    await act(async () => root.render(
      <RevTurbineContext.Provider value={{ sdk, isReady: true, initStatus: INIT_STATUS_OK, error: '', colorScheme: 'light', setContext() {} }}>
        <InlineSlot id="offer" /><OverlaySlot />
      </RevTurbineContext.Provider>,
    ));
    const button = () => Array.from(container.querySelectorAll('button')).find(b => b.textContent === 'See details');
    await vi.waitFor(() => expect(button()).toBeDefined());
    expect(container.textContent).toContain('Open the offer to see the details.');
    expect(document.querySelector('[data-rt-placement="modal"]')).toBeNull();
    const originalCheckout = sdk.checkoutMetadata('offer-banner')?.metadata;
    expect(originalCheckout?.revturbine_decision_id).toBeTruthy();
    await act(async () => button()?.click());

    if (override) {
      expect(appResolver).toHaveBeenCalledTimes(1);
      expect(document.querySelector('[data-rt-placement="modal"]')).toBeNull();
    } else {
      const modal = () => document.querySelector('[data-rt-placement="modal"]');
      await vi.waitFor(() => expect(modal()?.textContent).toContain('Pro discount details'));
      expect(modal()?.textContent).toContain('The introductory rate applies to the first month.');
      await vi.waitFor(() => expect(sdk.checkoutMetadata('offer-details')?.metadata).toMatchObject({
        revturbine_output_id: 'offer-details',
        revturbine_origin_output_id: 'offer-banner',
        revturbine_origin_placement_id: originalCheckout?.revturbine_placement_id,
        revturbine_origin_decision_id: originalCheckout?.revturbine_decision_id,
      }));
      const closing = track.mock.calls.find(([entry]) => entry.interactionType === 'impression' && entry.payloadId === 'offer-details')?.[0];
      expect(closing).toBeDefined();
      expect(sdk.checkoutMetadata('offer-details')?.metadata.revturbine_placement_id).toBe(closing?.placementId);
      const compareButton = Array.from(modal()?.querySelectorAll('button') ?? []).find(b => b.textContent === 'Compare plans');
      expect(compareButton).toBeDefined();
      await act(async () => compareButton?.click());
      expect(viewPlans).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(emitted).toHaveBeenCalledWith('placement_interaction', expect.objectContaining({
        interaction_type: 'cta_clicked',
        placement_id: closing?.placementId,
        payload_id: 'offer-details',
        metadata: expect.objectContaining({
          origin_output_id: 'offer-banner',
          origin_placement_id: originalCheckout?.revturbine_placement_id,
          origin_decision_id: originalCheckout?.revturbine_decision_id,
        }),
      }), { immediate: false }));
      const placementId = await sdk.registerSurfaceSlot({
        id: 'offer', surfaceTemplateIds: ['banner'],
      });
      const origin = await sdk.getPlacementDecision({ placementId, userId: 'chain-user' });
      expect(origin.output).toBeDefined();
      if (!origin.output) throw new Error('missing origin decision');
      const path = { type: 'open_rt_placement', placement_handle: 'details' };
      const context = { placement: origin.output, kind: 'primary' as const };
      expect(await sdk.dispatchChainedPlacement(path, context, new CtaResolverRegistry())).toMatchObject({
        placementId: 'details',
        origin_output_id: 'offer-banner',
        origin_placement_id: origin.placementId,
        origin_decision_id: origin.output.decision_id,
        output: { surface: { type: 'modal' } },
      });
      expect(await sdk.dispatchChainedPlacement({ ...path, placement_handle: 'missing' }, context)).toBeUndefined();
      await sdk.recordImpression('details', 'offer-details');
      expect(await sdk.dispatchChainedPlacement(path, context, new CtaResolverRegistry())).toBeUndefined();
    }
  } finally {
    unregisterCtaResolver('view_plans');
    if (override) unregisterCtaResolver('open_rt_placement');
    await act(async () => root.unmount());
    container.remove();
    sdk.dispose();
  }
});

it('admits the public surface hook decision only when the SDK element is mounted', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const playbook = mountedSlotPlaybook();
  const sdk = new RevTurbineCustomerSdk({
    runtimeMode: 'local_only', tenantId: playbook.tenant_id, publicKey: 'local_fixture',
    localRuntime: { playbook }, anonymousTelemetry: false,
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
  });
  sdk.identify('hook-render-user');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const admissions = vi.spyOn(sdk, 'admitSlotPresentation');
  const slot = { id: 'overlay', surfaceTemplateIds: ['toast'] };

  function HookSlot({ mount }: { mount: boolean }) {
    const result = useSurfaceSlot({ surfaceSlot: slot });
    return <>{result.visible ? <span>Decision ready</span> : null}{mount ? result.element : null}</>;
  }
  async function render(mount: boolean) {
    await act(async () => root.render(
      <RevTurbineContext.Provider value={{ sdk, isReady: true, initStatus: INIT_STATUS_OK, error: '', colorScheme: 'light', setContext() {} }}>
        <HookSlot mount={mount} />
      </RevTurbineContext.Provider>,
    ));
  }

  try {
    await render(false);
    await vi.waitFor(() => expect(container.textContent).toContain('Decision ready'));
    expect(admissions).not.toHaveBeenCalled();
    await render(true);
    expect(container.querySelector('[data-rt-placement="toast"]')).not.toBeNull();
    expect(admissions).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    sdk.dispose();
  }
});

function sdkRenderingFixture(tenantId: string, localRuntime: RevTurbineLocalRuntimeOptions) {
  return new RevTurbineCustomerSdk({
    runtimeMode: 'local_only', tenantId, publicKey: 'local_fixture', user: { id: 'render-fixture-user' },
    localRuntime, anonymousTelemetry: false, placementBehavior: { enableClientCapsEnforcement: true },
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
  });
}

function mountRenderFixture(sdk: RevTurbineCustomerSdk) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  return {
    container,
    render: async (children: React.ReactNode) => act(async () => root.render(
      <RevTurbineContext.Provider value={{ sdk, isReady: true, initStatus: INIT_STATUS_OK, error: '', colorScheme: 'light', setContext() {} }}>
        {children}
      </RevTurbineContext.Provider>,
    )),
    close: async () => {
      await act(async () => root.unmount());
      container.remove();
      sdk.dispose();
    },
  };
}

it('keeps the presentation allowance when the React decision inspector previews a placement', async () => {
  const tenantId = 'render-after-inspection';
  const id = 'preview-banner';
  const base = mountedSlotPlaybook();
  const placement = base.placements[0];
  const trigger = { type: 'surface_render' as const, slot_id: id };
  const playbook = { ...base, tenant_id: tenantId, placements: [
    {
      ...placement, id: 'limited', category: 'other_conversion' as const, trigger,
      payloads: [{ ...placement.payloads[0], id: 'limited-banner',
        surfaces: [{ template_id: 'banner', fields: { header: 'Limited offer' } }],
        caps: { max_per_period: { count: 1, period: 'lifetime' as const } } }],
    },
    {
      ...placement, id: 'backup', order: 1, category: 'other_conversion' as const, trigger,
      payloads: [{ ...placement.payloads[0], id: 'backup-banner',
        surfaces: [{ template_id: 'banner', fields: { header: 'Backup offer' } }] }],
    },
  ] };
  const sdk = sdkRenderingFixture(tenantId, { playbook });
  const ui = mountRenderFixture(sdk);
  const admissions = vi.spyOn(sdk, 'admitSlotPresentation');
  const interactions = vi.spyOn(sdk, 'trackTreatmentInteraction');
  const slot = { id, surfaceTemplateIds: ['banner'] };

  try {
    await ui.render(<PlacementDecisionInspector surfaceSlot={slot} autoLoad={false} />);
    const refresh = ui.container.querySelector('button');
    expect(refresh?.textContent).toBe('Refresh');
    for (let preview = 0; preview < 2; preview++) {
      await act(async () => refresh?.click());
      await vi.waitFor(() => {
        expect(refresh?.disabled).toBe(false);
        expect(ui.container.textContent).toContain('selected payload: limited-banner');
        expect(ui.container.textContent).toContain('visible: true');
      });
    }
    expect(ui.container.querySelector('[data-rt-placement="banner"]')).toBeNull();
    expect(admissions).not.toHaveBeenCalled();
    expect(interactions).not.toHaveBeenCalled();

    await ui.render(<InlineSlot id={id} />);
    await vi.waitFor(() => expect(ui.container.textContent).toContain('Limited offer'));
    expect(admissions.mock.results.map(result => result.value)).toEqual([true]);
    await vi.waitFor(() => expect(interactions).toHaveBeenCalledWith(expect.objectContaining({
      interactionType: 'impression', payloadId: 'limited-banner',
    })));

    await ui.render(<InlineSlot key="remount" id={id} />);
    await vi.waitFor(() => expect(ui.container.textContent).toContain('Backup offer'));
    expect(ui.container.textContent).not.toContain('Limited offer');
  } finally {
    await ui.close();
  }
});

it('renders a seeded legacy slot when no Playbook is available', async () => {
  const tenantId = 'legacy-render-seed';
  const id = 'seeded-banner';
  const preregister = sdkRenderingFixture(tenantId, {});
  const placementId = await preregister.registerSurfaceSlot({ id, name: id, surfaceTemplateIds: ['banner'] });
  preregister.dispose();
  const decision: RevTurbinePlacementDecision = {
    placementId, requestId: 'seed-request', visible: true, decisionSource: 'fallback', reasonCodes: [],
    content: { header: 'Seeded', body: '', cta_label: '' },
    output: { output_id: 'seeded', rule_id: 'seeded', category: 'fixed',
      surface: { type: 'banner', template: 'banner', slot_id: id }, content: { header: 'Seeded' },
      decision_id: 'seeded', config_version: '0', present_upsell: true },
  };
  const sdk = sdkRenderingFixture(tenantId, { initialData: { placementDecisionsByPlacementId: { [placementId]: decision } } });
  const ui = mountRenderFixture(sdk);
  const admissions = vi.spyOn(sdk, 'admitSlotPresentation');
  try {
    await ui.render(<Slot id={id} surfaceTemplateIds={['banner']} />);
    await vi.waitFor(() => expect(ui.container.textContent).toContain('Seeded'));
    expect(admissions).toHaveBeenCalledTimes(1);
  } finally {
    await ui.close();
  }
});

it.each(['inline', 'legacy'] as const)('reranks the losing %s slot when another root uses the last presentation', async kind => {
  const tenantId = `render-budget-race-${kind}`;
  const slots = ['race-left', 'race-right'];
  const base = mountedSlotPlaybook();
  const placement = base.placements[0];
  const trigger = { type: 'surface_render' as const, slot_id: slots[0] };
  const playbook = { ...base, tenant_id: tenantId, placements: [
    {
      ...placement, id: 'limited', category: 'other_conversion' as const, trigger,
      payloads: [{ ...placement.payloads[0], id: 'limited-banner', surface_slot_ids: slots,
        surfaces: [{ template_id: 'banner', fields: { header: 'Limited offer' } }],
        caps: { max_per_period: { count: 1, period: 'lifetime' as const } } }],
    },
    {
      ...placement, id: 'backup', order: 1, category: 'other_conversion' as const, trigger,
      payloads: [{ ...placement.payloads[0], id: 'backup-banner', surface_slot_ids: slots,
        surfaces: [{ template_id: 'banner', fields: { header: 'Backup offer' } }] }],
    },
  ] };
  const sdk = sdkRenderingFixture(tenantId, { playbook });
  const ui = mountRenderFixture(sdk);
  const admissions = vi.spyOn(sdk, 'admitSlotPresentation');
  const presented = vi.fn();
  const bothResolved = Promise.withResolvers<void>();
  const firstDecisions: Array<{ placementId: string; outputId?: string }> = [];
  let reads = 0;
  // Both slots must decide before either visual root can consume the cap.
  const holdInitialDecision = async (flight: Promise<RevTurbinePlacementDecision>) => {
    const hold = reads++ < slots.length;
    const decision = await flight;
    if (hold) {
      firstDecisions.push({ placementId: decision.placementId, outputId: decision.output?.output_id });
      if (firstDecisions.length === slots.length) bothResolved.resolve();
      await bothResolved.promise;
    }
    return decision;
  };
  if (kind === 'inline') {
    const decide = sdk.getPlacementDecision.bind(sdk);
    vi.spyOn(sdk, 'getPlacementDecision').mockImplementation((...args) => holdInitialDecision(decide(...args)));
  } else {
    const inspect = sdk.inspectLegacySlot.bind(sdk);
    vi.spyOn(sdk, 'inspectLegacySlot').mockImplementation((...args) => holdInitialDecision(inspect(...args)));
  }
  try {
    await ui.render(<>{slots.map(id => kind === 'inline'
      ? <InlineSlot key={id} id={id} />
      : <MessageSurfaceSlot key={id} id={id} surfaceTemplateIds={['banner']} onPresented={presented} />)}</>);
    await vi.waitFor(() => expect(ui.container.textContent).toContain('Backup offer'));
    expect(ui.container.textContent).toContain('Limited offer');
    expect(new Set(firstDecisions.map(decision => decision.placementId)).size).toBe(slots.length);
    expect(firstDecisions.map(decision => decision.outputId)).toEqual(['limited-banner', 'limited-banner']);
    expect(admissions.mock.results.map(result => result.value)).toEqual([true, false, true]);
    if (kind === 'legacy') expect(presented.mock.calls.map(([output]) => output.output_id))
      .toEqual(['limited-banner', 'backup-banner']);
  } finally {
    bothResolved.resolve();
    await ui.close();
  }
});

it.each([
  ['Protected', 'preempts the modal'],
  ['Gate', 'preempts the modal'],
  ['Gate with pending layout registration', 'preempts the modal'],
  ['Gate with delayed confirmation', 'preempts the modal'],
  ['Gate with refused admission', 'leaves the overlay eligible'],
  ['Gate removed before presentation', 'leaves the overlay eligible'],
  ['Inline Gate', 'leaves the overlay eligible'],
  ['Gate without a renderer', 'leaves the overlay eligible'],
  ['Custom Gate without an exposure ref', 'preempts the modal'],
] as const)('keeps the allowance when %s %s in the same commit', async (preemptor, outcome) => {
  const protectedFlowPreempts = preemptor === 'Protected';
  const gateRefusesAdmission = preemptor === 'Gate with refused admission';
  const gateIsRemoved = preemptor === 'Gate removed before presentation';
  const gateConfirmationDelayed = preemptor === 'Gate with delayed confirmation' || gateRefusesAdmission;
  const inlineGate = preemptor === 'Inline Gate';
  let gateRegistry: PlacementTypeRegistry | undefined;
  if (preemptor === 'Gate without a renderer' || preemptor === 'Custom Gate without an exposure ref') {
    gateRegistry = new PlacementTypeRegistry();
    if (preemptor === 'Custom Gate without an exposure ref') {
      gateRegistry.register({
        id: 'modal',
        label: 'Fixture modal',
        componentType: 'modal',
        component: () => createPortal(<div role="dialog" aria-label="Gate denial">Gate denial</div>, document.body),
      });
    }
  }
  const tenantId = `render-preemption-${preemptor.toLowerCase().replace(/ /g, '-')}`;
  const base = mountedSlotPlaybook(true);
  const placement = base.placements[0];
  const playbook = { ...base, tenant_id: tenantId, placements: [
    {
      ...placement, id: 'named-overlay', category: 'other_conversion' as const,
      payloads: [{ ...placement.payloads[0], id: 'overlay-offer',
        surfaces: [{ template_id: 'modal_overlay', fields: { header: 'Discretionary overlay' } }],
        caps: { max_per_period: { count: 1, period: 'lifetime' as const } } }],
    },
    {
      ...placement, id: 'blocking-gate', category: 'gated' as const, qualifier: undefined, moment: undefined,
      trigger: { type: 'entitlement_gate' as const, entitlement_handle: 'export' },
      payloads: [{ ...placement.payloads[0], id: 'gate-offer',
        surfaces: [{ template_id: inlineGate ? 'inline_gate_message' : 'modal_overlay', fields: { header: 'Gate denial' } }] }],
    },
  ] };
  const sdk = sdkRenderingFixture(tenantId, { playbook });
  const ui = mountRenderFixture(sdk);
  const admit = sdk.admitSlotPresentation.bind(sdk);
  const admissions = vi.spyOn(sdk, 'admitSlotPresentation');
  if (gateRefusesAdmission) {
    admissions.mockImplementation((...args) => args[0].output?.output_id !== 'gate-offer' && admit(...args));
  }
  let completeGateRegistration = () => {};
  if (preemptor === 'Gate with pending layout registration') {
    // Keep the Gate decision real but let the overlay's frame run before the Gate layout publishes it.
    const registerGateModal = gateModalPresence.registerGateModal;
    vi.spyOn(gateModalPresence, 'registerGateModal').mockImplementation(gateSdk => {
      let unregister = () => {};
      completeGateRegistration = () => { unregister = registerGateModal(gateSdk); };
      return () => {
        completeGateRegistration = () => {};
        unregister();
      };
    });
  }
  const denial: Awaited<ReturnType<typeof sdk.checkEntitlement>> = { status: 'denied', allowed: false, reason: 'fixture' };
  const checkEntitlement = vi.spyOn(sdk, 'checkEntitlement').mockResolvedValue(denial);
  const resolve = sdk.getPlacementDecision.bind(sdk);
  let unblock = () => {};
  const barrier = new Promise<void>(resolveBarrier => { unblock = resolveBarrier; });
  let resolveRemovedGate = () => {};
  const removedGate = new Promise<void>(resolveGate => { resolveRemovedGate = resolveGate; });
  const waiting = new Set<string>();
  vi.spyOn(sdk, 'getPlacementDecision').mockImplementation(async (...args) => {
    const decision = await resolve(...args);
    if (decision.visible && decision.output?.surface.type === 'modal') {
      waiting.add(decision.output.output_id);
      await barrier;
      if (gateIsRemoved && decision.output.output_id === 'gate-offer') await removedGate;
    }
    return decision;
  });

  let startProtection = () => {};
  let removeGate = () => {};
  function Host() {
    const [protectedFlow, setProtectedFlow] = React.useState(false);
    const [gateMounted, setGateMounted] = React.useState(!protectedFlowPreempts);
    startProtection = () => setProtectedFlow(true);
    removeGate = () => setGateMounted(false);
    return <><OverlaySlot />
      {gateMounted && <Gate id="export_gate" can="export" registry={gateRegistry}>Export</Gate>}
      {protectedFlow && <Protected><p>Checkout active</p></Protected>}
    </>;
  }

  const afterFrame = () => act(async () => {
    await new Promise<void>(resolveFrame => requestAnimationFrame(() => resolveFrame()));
  });
  const heldConfirmations: Array<() => void> = [];
  const queue = globalThis.queueMicrotask;
  let restoreQueue = () => {};
  let resolveRecheck = () => {};
  try {
    await ui.render(<Host />);
    await act(async () => {
      sdk.moment('saved');
      const expected = protectedFlowPreempts || inlineGate ? ['overlay-offer'] : ['gate-offer', 'overlay-offer'];
      await vi.waitFor(() => expect([...waiting].sort()).toEqual(expected));
    });
    if (gateConfirmationDelayed) {
      const spy = vi.spyOn(globalThis, 'queueMicrotask').mockImplementation(task => {
        if (task.name === 'confirm') heldConfirmations.push(task);
        else queue(task);
      });
      restoreQueue = () => spy.mockRestore();
    }
    await act(async () => {
      unblock();
      if (protectedFlowPreempts) {
        await Promise.resolve();
        await Promise.resolve();
        startProtection();
      }
    });
    if (gateIsRemoved) {
      await afterFrame();
      expect(ui.container.querySelector('[aria-label="Discretionary overlay"]')).toBeNull();
      expect(admissions).not.toHaveBeenCalled();
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        removeGate();
      });
    }
    if (gateConfirmationDelayed) {
      for (let frame = 0; frame < 3; frame++) {
        await afterFrame();
        expect(ui.container.querySelector('[aria-label="Discretionary overlay"]')).toBeNull();
        expect(admissions).not.toHaveBeenCalled();
      }
      expect(heldConfirmations).toHaveLength(1);
      restoreQueue();
      await act(async () => { heldConfirmations[0](); });
    }
    await afterFrame();
    await act(async () => { completeGateRegistration(); });
    if (outcome === 'leaves the overlay eligible') {
      await vi.waitFor(() => {
        expect(ui.container.textContent).toContain('Discretionary overlay');
        // The overlay confirms admission on its own frame after the Gate releases the lane.
        expect(admissions.mock.calls.filter(([decision]) => decision.output?.output_id === 'overlay-offer')).toHaveLength(1);
      });
      if (inlineGate) expect(ui.container.textContent).toContain('Gate denial');
      else expect(ui.container.textContent).not.toContain('Gate denial');
      if (gateRefusesAdmission) {
        expect(admissions.mock.calls.map(([decision]) => decision.output?.output_id)).toContain('gate-offer');
      }
      if (gateIsRemoved) {
        await act(async () => { resolveRemovedGate(); });
        expect(admissions.mock.calls.map(([decision]) => decision.output?.output_id)).not.toContain('gate-offer');
      }
      if (inlineGate) {
        const overlay = ui.container.querySelector('[aria-label="Discretionary overlay"]');
        const focused = document.activeElement;
        expect(overlay?.contains(focused)).toBe(true);
        const recheck = new Promise<typeof denial>(settle => { resolveRecheck = () => settle(denial); });
        checkEntitlement.mockReturnValueOnce(recheck);
        await act(async () => { sdk.updateUsage({ credits: 90 }); });
        expect(gateModalPresence.gateModalPriority(sdk)).toBe('pending');
        expect(ui.container.querySelector('[aria-label="Discretionary overlay"]')).toBe(overlay);
        expect(document.activeElement).toBe(focused);
        await act(async () => { resolveRecheck(); });
        expect(ui.container.querySelector('[aria-label="Discretionary overlay"]')).toBe(overlay);
        expect(document.activeElement).toBe(focused);
        expect(admissions.mock.calls.filter(([decision]) => decision.output?.output_id === 'overlay-offer')).toHaveLength(1);
      }
    } else {
      const shown = preemptor === 'Custom Gate without an exposure ref' ? document.body : ui.container;
      expect(shown.textContent).toContain(protectedFlowPreempts ? 'Checkout active' : 'Gate denial');
      expect(ui.container.textContent).not.toContain('Discretionary overlay');
      expect(admissions.mock.calls.map(([decision]) => decision.output?.output_id)).not.toContain('overlay-offer');
    }
  } finally {
    restoreQueue();
    unblock();
    resolveRemovedGate();
    resolveRecheck();
    await ui.close();
  }
});
