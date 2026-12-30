// @vitest-environment jsdom
/**
 * ST-557 / DEC-11935: surfaces the SDK draws count toward frequency limits
 * when they render. These are the React-drawn cases; the app-drawn cases are
 * in `../presentation-counting-app-drawn.test.ts`.
 *
 * An overlay preempted by a Gate modal in the same commit is covered by
 * `MountedSlots.test.tsx` ("keeps the allowance when %s %s in the same
 * commit", BUG-12023).
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { mountedSlotPlaybook } from '../harness/fixtures/mounted-slot-playbook';
import { RevTurbineCustomerSdk } from '../customer-side';
import { RevTurbineContext } from '../react/useRevTurbine';
import { INIT_STATUS_OK } from '../react/init-status';
import { Protected } from '../index';
import { InMemoryStorage } from '../storage';
import { InlineSlot, OverlaySlot } from './MountedSlots';

const USER = 'render-counting-user';
const SLOT = 'counting-banner';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** A limited banner ranked first in the slot, with an unlimited backup behind it. */
function bannerPlaybook(tenantId: string, count = 1) {
  const base = mountedSlotPlaybook();
  const placement = base.placements[0];
  const trigger = { type: 'surface_render' as const, slot_id: SLOT };
  return { ...base, tenant_id: tenantId, placements: [
    {
      ...placement, id: 'limited', category: 'other_conversion' as const, trigger,
      payloads: [{ ...placement.payloads[0], id: 'limited-banner',
        surfaces: [{ template_id: 'banner', fields: { header: 'Limited offer' } }],
        caps: { max_per_period: { count, period: 'lifetime' as const } } }],
    },
    {
      ...placement, id: 'backup', order: 1, category: 'other_conversion' as const, trigger,
      payloads: [{ ...placement.payloads[0], id: 'backup-banner',
        surfaces: [{ template_id: 'banner', fields: { header: 'Backup offer' } }] }],
    },
  ] };
}

/** One browser tab: its own SDK instance and React root over the storage it shares with other tabs. */
function openTab(
  tenantId: string,
  storage: InMemoryStorage,
  playbook: ReturnType<typeof bannerPlaybook> | ReturnType<typeof mountedSlotPlaybook>,
  renderReporting = false,
) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const sdk = new RevTurbineCustomerSdk({
    runtimeMode: 'local_only', tenantId, publicKey: 'local_fixture', user: { id: USER },
    localRuntime: { playbook }, anonymousTelemetry: false, persistentStorage: storage,
    placementBehavior: { enableClientCapsEnforcement: true, ...(renderReporting ? { enableRenderReporting: true } : {}) },
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  return {
    sdk,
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

/** How many presentations of a payload the shared storage holds for the user. */
function counted(storage: InMemoryStorage, tenantId: string, outputId: string): number {
  const raw = storage.getItem(`revturbine:presentation-caps:${tenantId}:${USER}`);
  const stored: Record<string, { seenAt?: number[] }> = raw ? JSON.parse(raw) : {};
  return Object.entries(stored)
    .filter(([key]) => key.endsWith(`:${outputId}`))
    .reduce((sum, [, state]) => sum + (state.seenAt?.length ?? 0), 0);
}

it('React-drawn: a prefetched decision never shown counts nothing', async () => {
  const tenantId = 'react-counting-prefetch';
  const storage = new InMemoryStorage();
  const tab = openTab(tenantId, storage, bannerPlaybook(tenantId));
  try {
    const placementId = await tab.sdk.registerSurfaceSlot({ id: SLOT, name: SLOT, surfaceTemplateIds: ['banner'] });
    await tab.sdk.preloadPlacementDecisions([{ placementId, userId: USER }]);
    await tab.sdk.bootstrapPlacementDecisions([{ placementId, userId: USER }]);
    expect(counted(storage, tenantId, 'limited-banner')).toBe(0);

    // The allowance is still there for the slot that does render it.
    await tab.render(<InlineSlot id={SLOT} />);
    await vi.waitFor(() => expect(tab.container.textContent).toContain('Limited offer'));
    expect(counted(storage, tenantId, 'limited-banner')).toBe(1);
  } finally {
    await tab.close();
  }
});

it('React-drawn: a decision shown twice (re-render) counts once', async () => {
  const tenantId = 'react-counting-rerender';
  const storage = new InMemoryStorage();
  const tab = openTab(tenantId, storage, bannerPlaybook(tenantId));
  const admissions = vi.spyOn(tab.sdk, 'admitSlotPresentation');
  try {
    await tab.render(<InlineSlot id={SLOT} />);
    await vi.waitFor(() => expect(tab.container.textContent).toContain('Limited offer'));
    for (let pass = 0; pass < 3; pass++) {
      await tab.render(<InlineSlot id={SLOT} />);
      // A passive update re-decides the slot while the offer is on screen.
      await act(async () => { tab.sdk.update({ custom: { pass } }); });
      await act(async () => { tab.sdk.moment(); });
      expect(tab.container.textContent).toContain('Limited offer');
    }
    expect(tab.container.textContent).not.toContain('Backup offer');
    expect(admissions).toHaveBeenCalledTimes(1);
    expect(counted(storage, tenantId, 'limited-banner')).toBe(1);
  } finally {
    await tab.close();
  }
});

it('React-drawn: two tabs on shared storage count once per presentation', async () => {
  const tenantId = 'react-counting-two-tabs';
  const storage = new InMemoryStorage();
  const playbook = bannerPlaybook(tenantId, 2);
  // Both tabs are open before either shows anything.
  const first = openTab(tenantId, storage, playbook);
  const second = openTab(tenantId, storage, playbook);
  const third = openTab(tenantId, storage, playbook);
  try {
    await first.render(<InlineSlot id={SLOT} />);
    await vi.waitFor(() => expect(first.container.textContent).toContain('Limited offer'));
    expect(counted(storage, tenantId, 'limited-banner')).toBe(1);

    // The second tab adds its presentation to the first tab's, not over it.
    await second.render(<InlineSlot id={SLOT} />);
    await vi.waitFor(() => expect(second.container.textContent).toContain('Limited offer'));
    expect(counted(storage, tenantId, 'limited-banner')).toBe(2);

    // A re-render in the first tab counts nothing.
    await first.render(<InlineSlot id={SLOT} />);
    expect(counted(storage, tenantId, 'limited-banner')).toBe(2);

    // The third tab is over the limit of two, though it opened before either count.
    await third.render(<InlineSlot id={SLOT} />);
    await vi.waitFor(() => expect(third.container.textContent).toContain('Backup offer'));
    expect(third.container.textContent).not.toContain('Limited offer');
    expect(counted(storage, tenantId, 'limited-banner')).toBe(2);
  } finally {
    await first.close();
    await second.close();
    await third.close();
  }
});

it('React-drawn: an overlay blocked by a protected flow counts nothing', async () => {
  const tenantId = 'react-counting-protected';
  const storage = new InMemoryStorage();
  const base = mountedSlotPlaybook();
  const playbook = { ...base, tenant_id: tenantId, placements: [{
    ...base.placements[0], category: 'other_conversion' as const,
    payloads: [{ ...base.placements[0].payloads[0], caps: { max_per_period: { count: 1, period: 'lifetime' as const } } }],
  }] };
  const tab = openTab(tenantId, storage, playbook);
  const toast = () => tab.container.querySelector('[data-rt-placement="toast"]');
  try {
    await tab.render(<><OverlaySlot /><Protected><span>Checkout active</span></Protected></>);
    await act(async () => { tab.sdk.moment(); });
    expect(toast()).toBeNull();
    expect(counted(storage, tenantId, 'feedback-toast')).toBe(0);

    // The flow ends: the next moment shows the overlay, with its one allowance intact.
    await tab.render(<OverlaySlot />);
    await act(async () => { tab.sdk.moment(); });
    await vi.waitFor(() => expect(toast()).not.toBeNull());
    expect(counted(storage, tenantId, 'feedback-toast')).toBe(1);
  } finally {
    await tab.close();
  }
});

it('React-drawn: an offer dismissed at once still counts as shown', async () => {
  const tenantId = 'react-counting-dismissed';
  const storage = new InMemoryStorage();
  const tab = openTab(tenantId, storage, bannerPlaybook(tenantId));
  try {
    await tab.render(<InlineSlot id={SLOT} />);
    await vi.waitFor(() => expect(tab.container.textContent).toContain('Limited offer'));
    await act(async () => { await tab.sdk.dismiss('limited-banner'); });
    expect(counted(storage, tenantId, 'limited-banner')).toBe(1);
  } finally {
    await tab.close();
  }
  // On the next page the one allowance is spent, whatever the dismissal did.
  const next = openTab(tenantId, storage, bannerPlaybook(tenantId));
  try {
    await next.render(<InlineSlot id={SLOT} />);
    await vi.waitFor(() => expect(next.container.textContent).toContain('Backup offer'));
    expect(next.container.textContent).not.toContain('Limited offer');
    expect(counted(storage, tenantId, 'limited-banner')).toBe(1);
  } finally {
    await next.close();
  }
});

it('React-drawn: render reporting on changes nothing, the slot still counts when it renders', async () => {
  const tenantId = 'react-counting-reporting-on';
  const storage = new InMemoryStorage();
  const tab = openTab(tenantId, storage, bannerPlaybook(tenantId), true);
  try {
    const placementId = await tab.sdk.registerSurfaceSlot({ id: SLOT, name: SLOT, surfaceTemplateIds: ['banner'] });
    await tab.sdk.preloadPlacementDecisions([{ placementId, userId: USER }]);
    expect(counted(storage, tenantId, 'limited-banner')).toBe(0);
    await tab.render(<InlineSlot id={SLOT} />);
    await vi.waitFor(() => expect(tab.container.textContent).toContain('Limited offer'));
    expect(counted(storage, tenantId, 'limited-banner')).toBe(1);
    await tab.render(<InlineSlot id={SLOT} />);
    expect(counted(storage, tenantId, 'limited-banner')).toBe(1);
  } finally {
    await tab.close();
  }
});
