/** @vitest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BannerSlotProps } from '../placements/slots/BannerSlot';
import type { PlacementOutput } from '../customer-side';
import { BannerSurface } from './SurfaceTypes';

type ProviderValues = Awaited<ReturnType<
  import('../customer-side').RevTurbineCustomerSdk['providerRegistry']['resolveAll']
>>;

type Subject = Pick<ReturnType<import('../customer-side').RevTurbineCustomerSdk['getUserContext']>,
  'tenant_id' | 'user_id' | 'account_id'>;

const fixture = vi.hoisted(() => {
  const identity: Subject = { tenant_id: 'fixture-tenant', user_id: 'fixture-a', account_id: 'fixture-account-a' };
  return {
    identity,
    listeners: new Set<() => void>(),
    resolveAll: vi.fn<() => Promise<ProviderValues>>(),
    getTargeting: vi.fn(),
    commits: [] as string[],
  };
});

vi.mock('./useRevTurbine', async () => {
  const { registerPlacementProviderReader } = await import('../placements/provider-access');
  const sdk = {
    getUserContext: () => fixture.identity,
    getTargeting: fixture.getTargeting,
    onUserContextChange: (listener: () => void) => {
      fixture.listeners.add(listener);
      return () => fixture.listeners.delete(listener);
    },
    providerRegistry: { resolveAll: fixture.resolveAll },
  };
  registerPlacementProviderReader(sdk, fixture.resolveAll);
  return { useRevTurbine: () => ({ sdk, isReady: true }) };
});

vi.mock('../placements', async () => {
  const { BannerSlot } = await import('../placements/slots/BannerSlot');
  const { useLayoutEffect, useRef } = await import('react');
  return {
    BannerSlot: function ObservedBannerSlot(props: BannerSlotProps) {
      const wrapper = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        fixture.commits.push(wrapper.current?.textContent ?? '');
      });
      return <div ref={wrapper}><BannerSlot {...props} /></div>;
    },
  };
});

const authored = { dismissible: false, body: 'Plan {{plan_name}} · Calls {{calls_usage_current}} · {{constructor}}' };
const placement: PlacementOutput = {
  output_id: 'banner-output',
  category: 'retention',
  surface: { type: 'banner', template: 'banner' },
  content: authored,
  cta_path: { type: 'dismiss' },
  ui_path: { type: 'dismiss' },
  rule_id: 'banner-rule',
  decision_id: 'banner-decision',
  config_version: 'v1',
  present_upsell: false,
};
const noAction = () => {};
const notResolved = authored.body;
const firstPlan = 'Plan Fixture A · Calls {{calls_usage_current}} · {{constructor}}';
const freshPlan = 'Plan Fixture B · Calls 0 · {{constructor}}';
let root: Root;
let container: HTMLDivElement;
const fetchSpy = vi.fn(() => { throw new Error('Unexpected fetch in local BannerSurface test'); });

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchSpy);
  fetchSpy.mockClear();
  fixture.resolveAll.mockReset();
  fixture.getTargeting.mockReset();
  fixture.identity = { tenant_id: 'fixture-tenant', user_id: 'fixture-a', account_id: 'fixture-account-a' };
  fixture.listeners.clear();
  fixture.commits.length = 0;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  expect(fetchSpy).not.toHaveBeenCalled();
});

function updateIdentity(identity: typeof fixture.identity) {
  fixture.identity = identity;
  for (const listener of fixture.listeners) listener();
}

function surface(userId?: string, refreshKey?: string) {
  return <BannerSurface
    userId={userId}
    personalizationRefreshKey={refreshKey}
    placement={placement}
    content={authored}
    uiPath={{ type: 'dismiss' }}
    onCtaClick={noAction}
    onDismiss={noAction}
    visible
  />;
}

function installDeferredReads() {
  const initial = Promise.withResolvers<ProviderValues>();
  const replacement = Promise.withResolvers<ProviderValues>();
  fixture.resolveAll.mockReturnValueOnce(initial.promise).mockReturnValue(replacement.promise);
  return { initial, replacement };
}

it('hides the previous subject’s tokens from the first committed render while its replacement is pending', async () => {
  const { initial, replacement } = installDeferredReads();
  await act(async () => root.render(surface('fixture-a')));
  await act(async () => initial.resolve({ plan: { currentPlanHandle: 'fixture-a', currentPlanName: 'Fixture A' } }));
  expect(container.textContent).toBe(firstPlan);
  fixture.commits.length = 0;

  await act(async () => {
    updateIdentity({ ...fixture.identity, user_id: 'fixture-b' });
    root.render(surface('fixture-b'));
  });
  expect(fixture.commits.at(0)).toBe(notResolved);
  expect(container.textContent).toBe(notResolved);

  await act(async () => replacement.resolve({
    plan: { currentPlanHandle: 'fixture-b', currentPlanName: 'Fixture B' },
    entitlements: { entries: {}, usage: { calls: { used: 0, limit: 100, remaining: 100 } } },
  }));
  expect(container.textContent).toBe(freshPlan);
});

it.each([
  { field: 'user_id', next: 'fixture-b' },
  { field: 'account_id', next: 'fixture-account-b' },
] as const)('observes an ambient $field change without a parent render', async ({ field, next }) => {
  const { initial, replacement } = installDeferredReads();
  await act(async () => root.render(surface()));
  await act(async () => initial.resolve({ plan: { currentPlanHandle: 'fixture-a', currentPlanName: 'Fixture A' } }));
  expect(container.textContent).toBe(firstPlan);
  fixture.commits.length = 0;

  await act(async () => updateIdentity({ ...fixture.identity, [field]: next }));
  expect(fixture.commits.at(0)).toBe(notResolved);
  expect(container.textContent).toBe(notResolved);
  expect(fixture.resolveAll).toHaveBeenCalledTimes(2);
  await act(async () => replacement.resolve({}));
  expect(container.textContent).toBe(notResolved);
});

it('keeps settled tokens during a refresh of the same subject', async () => {
  const { initial, replacement } = installDeferredReads();
  await act(async () => root.render(surface('fixture-a')));
  await act(async () => initial.resolve({ plan: { currentPlanHandle: 'fixture-a', currentPlanName: 'Fixture A' } }));
  await act(async () => root.render(surface('fixture-a', 'refresh')));
  expect(container.textContent).toBe(firstPlan);
  expect(fixture.resolveAll).toHaveBeenCalledTimes(2);

  await act(async () => replacement.resolve({}));
  expect(container.textContent).toBe(notResolved);
});

it('does not read ambient providers or targeting for a different explicit subject', async () => {
  fixture.resolveAll.mockResolvedValue({ plan: { currentPlanHandle: 'fixture-a', currentPlanName: 'Fixture A' } });
  fixture.getTargeting.mockReturnValue({ traits: { calls_usage_current: 9 } });
  await act(async () => root.render(surface('fixture-b')));
  expect(container.textContent).toBe(notResolved);
  expect(fixture.resolveAll).not.toHaveBeenCalled();
  expect(fixture.getTargeting).not.toHaveBeenCalled();
});

it('keeps provider and targeting values unavailable after the SDK clears its identified user', async () => {
  fixture.resolveAll.mockResolvedValue({
    plan: { currentPlanHandle: 'fixture-a', currentPlanName: 'Fixture A' },
  });
  await act(async () => root.render(surface()));
  expect(container.textContent).toBe(firstPlan);

  fixture.commits.length = 0;
  fixture.resolveAll.mockClear();
  fixture.getTargeting.mockClear().mockReturnValue({ traits: { calls_usage_current: 9 } });
  await act(async () => updateIdentity({ ...fixture.identity, user_id: '', account_id: undefined }));

  expect(fixture.commits.at(0)).toBe(notResolved);
  expect(container.textContent).toBe(notResolved);
  expect(fixture.resolveAll).not.toHaveBeenCalled();
  expect(fixture.getTargeting).not.toHaveBeenCalled();
});
