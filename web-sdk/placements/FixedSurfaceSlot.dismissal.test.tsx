/**
 * @vitest-environment jsdom
 *
 * Plan 233 TASK-9 / AC-11 — a dismissal is not a no-match.
 *
 * `FixedSurfaceSlot` rendered `fallback` whenever `!visible`, and dismissing
 * sets `visible: false`. So the instant a user closed the placement, the slot
 * put the fallback content back in the same space — a "ghost" replacing the
 * thing just dismissed. The escalated integration needed three attempts and a
 * MutationObserver to suppress it.
 *
 * Two outcomes share one `visible: false` and want opposite UI:
 *   no match   → show the fallback (the slot is "always present" by design)
 *   dismissed  → show nothing (the user closed it)
 *
 * A second defect found while implementing: `onDismissed` existed on
 * `MessageSurfaceSlot` as a prop but never fired — its handler was built and
 * then discarded with `void handleDismissWrap`. Both slots now route through
 * one wired implementation in `useSurfaceSlot`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useSurfaceSlot } from './useSurfaceSlot';
import { RevTurbineCustomerSdk } from '../customer-side';
import { AccessGateSurfaceSlot } from './AccessGateSurfaceSlot';
import { FixedSurfaceSlot } from './FixedSurfaceSlot';
import { RevTurbineProvider } from '../react/RevTurbineProvider';
import type { RevTurbineInitInputOptions } from '../customer-side';

let container: HTMLDivElement | null = null;
let root: Root | null = null;

const SLOT_ID = 'slot_upgrade';
const PLACEMENT_ID = 'pl_upgrade';

const PLAYBOOK = {
  artifact_type: 'playbook',
  format_version: '1.0.0',
  playbook_handle: 'default',
  playbook_version_id: null,
  tenant_id: 't_1',
  environment_id: 'production',
  plans: [],
  entitlements: [],
  entitlement_rules: [],
  segments: [],
  content_ui_paths: [],
  placements: [
    {
      id: PLACEMENT_ID,
      name: SLOT_ID,
      category: 'upsell',
      payloads: [
        {
          id: 'payload_1',
          target: { plan_ids: [], segment_chips: [] },
          surfaces: [
            {
              template_id: 'banner_placement',
              fields: { header: 'Upgrade', body: 'More features' },
              ctas: [{ label: 'Upgrade', path: 'open_checkout', config: {} }],
            },
          ],
        },
      ],
    },
  ],
};

const OPTIONS = {
  user: { id: 'u_test' },
  tenantId: 't_1',
  runtimeMode: 'local_only',
  localRuntime: { playbook: PLAYBOOK },
  anonymousTelemetry: false,
} as unknown as RevTurbineInitInputOptions;

/** No placements at all — the only way to guarantee a no-match. */
const EMPTY_OPTIONS = {
  user: { id: 'u_test' },
  tenantId: 't_1',
  runtimeMode: 'local_only',
  localRuntime: { playbook: { ...PLAYBOOK, placements: [] } },
} as unknown as RevTurbineInitInputOptions;

async function mount(node: React.ReactNode): Promise<void> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(node);
  });
}

/** Native WebCrypto registration can finish after React's initial act turn. */
async function waitForDom(assertion: () => void): Promise<void> {
  await vi.waitFor(async () => {
    await act(async () => {});
    assertion();
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  if (root) {
    await act(async () => root!.unmount());
    root = null;
  }
  container?.remove();
  container = null;
  vi.restoreAllMocks();
});

it.each([undefined, 0])('restores a Fixed Not now dismissal after reload (cooldown=%s)', async cooldown => {
  const options: RevTurbineInitInputOptions = {
    ...OPTIONS,
    localRuntime: { playbook: { ...PLAYBOOK, placements: PLAYBOOK.placements.map(placement => ({
      ...placement, category: 'fixed', payloads: placement.payloads.map(payload => ({
        ...payload, ...(cooldown === undefined ? {} : { caps: { cooldown_days: cooldown } }),
        surfaces: payload.surfaces.map(surface => ({
          ...surface, ctas: [{ label: 'Not now', path: 'dismiss', config: {} }],
        })),
      })),
    })) } },
  };
  const clock = vi.spyOn(Date, 'now');
  const reload = async (key: number) => act(async () => root!.render(
    <RevTurbineProvider key={key} options={options}><RefreshableSlot /></RevTurbineProvider>,
  ));
  await mount(<RevTurbineProvider key={1} options={options}><RefreshableSlot /></RevTurbineProvider>);
  await waitForDom(() => expect(container?.textContent).toContain('More features'));
  const notNow = Array.from(container?.querySelectorAll('button') ?? []).find(button => button.textContent === 'Not now');
  expect(notNow).toBeInstanceOf(HTMLElement);
  await act(async () => notNow!.click());
  await reload(2);
  await waitForDom(() => expect(container?.querySelector('output')?.textContent).toBe(cooldown === 0 ? 'visible' : 'dismissed'));

  clock.mockReturnValue(Date.now() + 7 * 86_400_000 + 1);
  await reload(3);
  await waitForDom(() => expect(container?.textContent).toContain('More features'));
});

it('scopes a persisted Fixed dismissal to the user and resolved placement across slots', async () => {
  const secondSlot = { ...refreshSlot, id: 'slot_upgrade_other_page', name: 'Upgrade on another page' };
  const slotIds = [SLOT_ID, secondSlot.id];
  const placement = PLAYBOOK.placements[0];
  const payload = placement.payloads[0];
  const playbook = {
    ...PLAYBOOK,
    placement_slots: slotIds.map(id => ({ id, label: id, surface_type: 'banner', template: 'banner_placement' })),
    placements: [{
      ...placement, category: 'fixed', trigger: { type: 'surface_render', slot_id: SLOT_ID },
      payloads: [{
        ...payload, surface_slot_ids: slotIds,
        surfaces: [{ ...payload.surfaces[0], ctas: [{ label: 'Not now', path: 'dismiss', config: {} }] }],
      }],
    }],
  };
  const render = (key: number, userId: string, surfaceSlot: typeof refreshSlot) => (
    <RevTurbineProvider key={key} options={{ ...OPTIONS, user: { id: userId }, localRuntime: { playbook } }}>
      <RefreshableSlot surfaceSlot={surfaceSlot} />
    </RevTurbineProvider>
  );

  await mount(render(1, 'u_test', refreshSlot));
  await waitForDom(() => expect(container?.querySelector('output')?.textContent).toBe('visible'));
  const notNow = Array.from(container?.querySelectorAll('button') ?? []).find(button => button.textContent === 'Not now');
  expect(notNow).toBeInstanceOf(HTMLElement);
  await act(async () => notNow!.click());

  await act(async () => root!.render(render(2, 'u_second', secondSlot)));
  await waitForDom(() => expect(container?.querySelector('output')?.textContent).toBe('visible'));
  await act(async () => root!.render(render(3, 'u_test', secondSlot)));
  await waitForDom(() => expect(container?.querySelector('output')?.textContent).toBe('dismissed'));
});

describe('AC-11 — dismissal renders neither the placement nor the fallback', () => {
  it('renders the fallback when no placement matches', async () => {
    // The behaviour that must be preserved: a fixed slot is "always present",
    // so nothing-matched still fills the space.
    await mount(
      <RevTurbineProvider options={EMPTY_OPTIONS}>
        <FixedSurfaceSlot id="slot_nothing_matches" fallback={<span>FALLBACK</span>} />
      </RevTurbineProvider>,
    );

    expect(container?.textContent).toContain('FALLBACK');
  });

  it('renders neither the placement nor the fallback after a dismissal', async () => {
    const seen: Array<'dismissed'> = [];

    await mount(
      <RevTurbineProvider options={OPTIONS}>
        <FixedSurfaceSlot
          id={SLOT_ID}
          fallback={<span>FALLBACK</span>}
          onDismissed={() => seen.push('dismissed')}
        />
      </RevTurbineProvider>,
    );

    // Assert the control EXISTS before clicking it. A `if (button) { … }` here
    // would pass vacuously the day the affordance moves, which is the failure
    // shape this whole plan is about.
    await waitForDom(() => expect(container?.textContent).toContain('More features'));
    const dismissButton = container?.querySelector('[aria-label="Dismiss"]');
    expect(dismissButton).not.toBeNull();
    expect(container?.textContent).toContain('Upgrade');

    await act(async () => {
      (dismissButton as HTMLElement).click();
    });

    // The whole point: the space stays EMPTY. Before plan 233 this rendered
    // 'FALLBACK', because `!visible` and "no match" were the same branch.
    expect(container?.textContent).not.toContain('FALLBACK');
    expect(container?.textContent).not.toContain('Upgrade');
    expect(seen).toEqual(['dismissed']);
  });
});

// NOTE: there is deliberately no runtime test asserting that `onDismissed`
// EXISTS as a prop. JSX props are a plain object, so `element.props.onDismissed`
// is truthy whether or not the component declares it — such a test passes
// identically on the broken code and proves nothing. The prop's existence is
// enforced by the typecheck of this file; its BEHAVIOUR is covered above, by
// clicking a real dismiss control and observing the callback fire.

const refreshSlot = { id: SLOT_ID, name: SLOT_ID, surfaceTemplateIds: ['banner_placement'], metadata: { surface_slot_category: 'fixed' } };
function RefreshableSlot({ surfaceSlot = refreshSlot }: { surfaceSlot?: typeof refreshSlot }) {
  const result = useSurfaceSlot({ surfaceSlot, autoLoad: true });
  return <>{result.element}<output>{result.isLoading || !result.decision ? 'loading' : result.hiddenReason ?? 'visible'}</output><button onClick={() => void result.refresh()}>Refresh</button></>;
}

// D-60: an Access Gate placement never renders in a Fixed slot, so 'gated' is
// covered by the AccessGateSurfaceSlot case below, not here.
describe.each(['fixed', 'upsell'])('TASK-3 actual %s placement category', (category) => {
  const options: RevTurbineInitInputOptions = {
    ...OPTIONS,
    localRuntime: { playbook: { ...PLAYBOOK, placements: PLAYBOOK.placements.map(placement => ({
      ...placement, category, payloads: placement.payloads.map(payload => ({ ...payload,
        surfaces: payload.surfaces.map(surface => ({ ...surface, ctas: [{ label: 'Remind me later', path: 'snooze', config: {} }] })),
      })),
    })) } },
  };

  it.each(['dismiss', 'snooze'])('%s closes this display and applies the category on remount', async (action) => {
    const track = vi.spyOn(RevTurbineCustomerSdk.prototype, 'trackTreatmentInteraction');
    const render = (key: number) => <RevTurbineProvider options={options}><FixedSurfaceSlot key={key} id={SLOT_ID} fallback={<span>FALLBACK</span>} /></RevTurbineProvider>;
    await mount(render(1));
    await waitForDom(() => expect(container?.textContent).toContain('More features'));
    const button = action === 'dismiss'
      ? container?.querySelector('[aria-label="Dismiss"]')
      : Array.from(container?.querySelectorAll('button') ?? []).find(el => el.textContent === 'Remind me later');
    expect(button).toBeInstanceOf(HTMLElement);
    await act(async () => { if (button instanceof HTMLElement) button.click(); });
    expect(container?.textContent).not.toContain('More features');
    expect(container?.textContent).not.toContain('FALLBACK');
    const interaction = action === 'dismiss' ? 'dismiss' : 'remind_me_later';
    expect(track.mock.calls.filter(([input]) => input.interactionType === interaction)).toHaveLength(1);
    expect(track.mock.calls.filter(([input]) => input.interactionType === 'cta_completed')).toHaveLength(0);
    await act(async () => root!.render(render(2)));
    await waitForDom(() => {
      expect(container?.textContent).not.toContain('More features');
      expect(container?.textContent).not.toContain('FALLBACK');
      expect(container?.querySelector('output')?.textContent).not.toBe('loading');
    });
  });

  it('snooze can be followed by an explicit refresh without remount', async () => {
    await mount(<RevTurbineProvider options={options}><RefreshableSlot /></RevTurbineProvider>);
    await waitForDom(() => expect(container?.textContent).toContain('More features'));
    const snooze = Array.from(container?.querySelectorAll('button') ?? []).find(el => el.textContent === 'Remind me later');
    expect(snooze).toBeInstanceOf(HTMLElement);
    await act(async () => snooze!.click());
    expect(container?.querySelector('output')?.textContent).toBe('dismissed');
    const refresh = Array.from(container?.querySelectorAll('button') ?? []).find(el => el.textContent === 'Refresh');
    await act(async () => refresh!.click());
    await waitForDom(() => {
      expect(container?.textContent).not.toContain('More features');
      expect(container?.textContent).not.toContain('FALLBACK');
      expect(container?.querySelector('output')?.textContent).not.toBe('loading');
    });
    expect(container?.querySelector('output')?.textContent).toBe('dismissed');
  });
});


it.each(['dismiss', 'snooze'])('Access Gate %s closes the offer, preserves denial, and allows the next mount', async (action) => {
  const options: RevTurbineInitInputOptions = { ...OPTIONS, localRuntime: {
    playbook: { ...PLAYBOOK, placements: PLAYBOOK.placements.map(placement => ({
      // D-59: a gate slot is answered only by a gate for its own entitlement.
      ...placement, category: 'gated', trigger: { ...(placement.trigger ?? {}), entitlement_handle: 'premium' },
      payloads: placement.payloads.map(payload => ({ ...payload,
        surfaces: payload.surfaces.map(surface => ({ ...surface, ctas: [{ label: 'Remind me later', path: 'snooze', config: {} }] })),
      })),
    })) },
    resolvers: { checkEntitlement: async () => ({ allowed: false, status: 'denied', reason: 'test_denied' }) },
  } };
  const render = (key: number) => <RevTurbineProvider options={options}>
    <AccessGateSurfaceSlot key={key} id={SLOT_ID} can="premium" surfaceTemplateIds={['banner_placement']} deniedFallback={<span>DENIED</span>}>
      <span>PAID FEATURE</span>
    </AccessGateSurfaceSlot>
  </RevTurbineProvider>;
  await mount(render(1));
  await waitForDom(() => expect(container?.textContent).toContain('More features'));
  const button = action === 'dismiss' ? container?.querySelector('[aria-label="Dismiss"]')
    : Array.from(container?.querySelectorAll('button') ?? []).find(el => el.textContent === 'Remind me later');
  expect(button).toBeInstanceOf(HTMLElement);
  await act(async () => { if (button instanceof HTMLElement) button.click(); });
  expect(container?.textContent).not.toContain('More features');
  expect(container?.textContent).not.toContain('PAID FEATURE');
  expect(container?.textContent).toContain('DENIED');
  await act(async () => root!.render(render(2)));
  await waitForDom(() => expect(container?.textContent).toContain('More features'));
  expect(container?.textContent).not.toContain('PAID FEATURE');
});
