/**
 * @vitest-environment jsdom
 *
 * D-59 (Kent, 2026-10-06) / BL-0536 — a gate slot whose entitlement has no
 * Access Gate placement shows a default access-denied placeholder. It never
 * borrows another entitlement's gate, and an app-supplied `deniedFallback`
 * still wins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AccessGateSurfaceSlot } from './AccessGateSurfaceSlot';
import { Gate } from '../index';
import { useEntitlement } from '../react/useEntitlement';
import { useRevTurbine } from '../react/useRevTurbine';
import { RevTurbineProvider } from '../react/RevTurbineProvider';
import { RevTurbineCustomerSdk, type RevTurbineInitInputOptions } from '../customer-side';

let container: HTMLDivElement | null = null;
let root: Root | null = null;

const gateFor = (entitlement: string, header: string) => ({
  id: `pl_gate_${entitlement}`,
  name: `gate ${entitlement}`,
  category: 'gated',
  order: 0,
  trigger: { type: 'entitlement_gate', entitlement_handle: entitlement },
  payloads: [{
    id: `pay_gate_${entitlement}`,
    target: { plan_ids: [], segment_chips: [] },
    surfaces: [{ template_id: 'inline_gate_message', fields: { header, body: 'Unlock it' }, ctas: [] }],
  }],
});

const options = (placements: unknown[]) => ({
  user: { id: 'u_test' },
  tenantId: 't_1',
  runtimeMode: 'local_only',
  anonymousTelemetry: false,
  localRuntime: {
    playbook: {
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
      placements,
    },
    resolvers: { checkEntitlement: async () => ({ allowed: false, status: 'denied', reason: 'test_denied' }) },
  },
}) as unknown as RevTurbineInitInputOptions;

async function mount(node: React.ReactNode): Promise<void> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(node);
  });
}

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

describe('D-59 — gate slot with no gate for its entitlement', () => {
  it('reports an always-allowed declarative Gate and keeps a bare entitlement check out of discovery', async () => {
    const emit = vi.spyOn(RevTurbineCustomerSdk.prototype, 'emitPlatformEvent').mockResolvedValue(undefined);
    const config = options([]);
    const allowed: RevTurbineInitInputOptions = {
      ...config,
      localRuntime: {
        ...config.localRuntime,
        resolvers: { checkEntitlement: async () => ({ allowed: true, status: 'allowed', reason: 'granted' }) },
      },
    };
    function BareEntitlementCheck() {
      const { result } = useEntitlement({ handle: 'exports_pro' });
      return <span>{result?.status === 'allowed' ? 'Entitlement allowed' : 'Checking entitlement'}</span>;
    }

    await mount(
      <RevTurbineProvider options={allowed}>
        <Gate id="reporting_panel" name="Reporting panel" can="reporting_pro"><span>Reporting feature</span></Gate>
        <BareEntitlementCheck />
      </RevTurbineProvider>,
    );
    await waitForDom(() => {
      expect(container?.textContent).toContain('Reporting feature');
      expect(container?.textContent).toContain('Entitlement allowed');
    });

    const evaluated = emit.mock.calls.filter(([event]) => event === 'gate_evaluated').map(([, payload]) => payload);
    expect(evaluated).toHaveLength(2);
    expect(evaluated).toContainEqual(expect.objectContaining({
      entitlement_handle: 'reporting_pro', outcome: 'allowed', gate_id: 'reporting_panel', slot_name: 'Reporting panel',
    }));
    expect(evaluated).toContainEqual(expect.objectContaining({ entitlement_handle: 'exports_pro', outcome: 'allowed' }));
    expect(evaluated.find(payload => payload.entitlement_handle === 'exports_pro')).not.toHaveProperty('gate_id');
    expect(emit.mock.calls.map(([event]) => event)).not.toContain('gate_attempted');
    expect(emit.mock.calls.map(([event]) => event)).not.toContain('slot_evaluated');
    expect(emit.mock.calls.map(([event]) => event)).not.toContain('placement_rendered');
  });

  it('shows the access-denied placeholder, not another entitlement\'s gate', async () => {
    await mount(
      <RevTurbineProvider options={options([gateFor('seats_pro', 'Add more seats')])}>
        <AccessGateSurfaceSlot id="exports_gate" can="exports_pro">
          <span>PAID FEATURE</span>
        </AccessGateSurfaceSlot>
      </RevTurbineProvider>,
    );
    await waitForDom(() => expect(container?.querySelector('[data-rt-access-denied]')).not.toBeNull());
    expect(container?.querySelector('[data-rt-entitlement="exports_pro"]')).not.toBeNull();
    expect(container?.textContent).not.toContain('Add more seats');
    expect(container?.textContent).not.toContain('PAID FEATURE');
  });

  it('still renders the gate authored for the slot\'s own entitlement', async () => {
    await mount(
      <RevTurbineProvider options={options([gateFor('seats_pro', 'Add more seats'), gateFor('exports_pro', 'Unlock exports')])}>
        <AccessGateSurfaceSlot id="exports_gate" can="exports_pro">
          <span>PAID FEATURE</span>
        </AccessGateSurfaceSlot>
      </RevTurbineProvider>,
    );
    await waitForDom(() => expect(container?.textContent).toContain('Unlock exports'));
    expect(container?.querySelector('[data-rt-access-denied]')).toBeNull();
  });

  it('keeps a dismissed Gate closed through passive updates and reopens on a new access attempt', async () => {
    const placement = gateFor('exports_pro', 'Unlock exports');
    placement.payloads[0].surfaces[0].template_id = 'modal_overlay';
    const config = options([placement]);
    function Shell() {
      const { sdk } = useRevTurbine();
      const [attempt, setAttempt] = React.useState(1);
      return <>
        <button onClick={() => sdk?.update({ custom: { refreshed: true } })}>Refresh context</button>
        <button onClick={() => setAttempt(value => value + 1)}>Try again</button>
        <AccessGateSurfaceSlot key={attempt} id="exports_gate" can="exports_pro" deniedFallback={<span>CUSTOM DENIED</span>}>
          <span>PAID FEATURE</span>
        </AccessGateSurfaceSlot>
      </>;
    }
    await mount(<RevTurbineProvider options={config}><Shell /></RevTurbineProvider>);
    await waitForDom(() => expect(container?.querySelector('button[aria-label="Close"]')).not.toBeNull());
    await act(async () => container!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click());
    expect(container?.textContent).not.toMatch(/CUSTOM DENIED|Unlock exports|PAID FEATURE/);
    await act(async () => container!.querySelectorAll('button')[0].click());
    expect(container?.textContent).not.toMatch(/CUSTOM DENIED|Unlock exports|PAID FEATURE/);
    await act(async () => container!.querySelectorAll('button')[1].click());
    await waitForDom(() => expect(container?.textContent).toContain('Unlock exports'));
    expect(container?.textContent).not.toContain('PAID FEATURE');
  });

  it('an app-supplied deniedFallback replaces the placeholder', async () => {
    await mount(
      <RevTurbineProvider options={options([])}>
        <AccessGateSurfaceSlot id="exports_gate" can="exports_pro" deniedFallback={<span>CUSTOM DENIED</span>}>
          <span>PAID FEATURE</span>
        </AccessGateSurfaceSlot>
      </RevTurbineProvider>,
    );
    await waitForDom(() => expect(container?.textContent).toContain('CUSTOM DENIED'));
    expect(container?.querySelector('[data-rt-access-denied]')).toBeNull();
  });
});
