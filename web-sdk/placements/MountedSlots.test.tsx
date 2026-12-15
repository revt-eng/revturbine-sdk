// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { mountedSlotPlaybook } from '../harness/fixtures/mounted-slot-playbook';
import { RevTurbineCustomerSdk } from '../customer-side';
import { RevTurbineContext } from '../react/useRevTurbine';
import { INIT_STATUS_OK } from '../react/init-status';
import { OverlaySlot } from './MountedSlots';
import { ActionGateHost } from './ActionGateHost';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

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
