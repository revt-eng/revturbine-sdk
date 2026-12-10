/** @vitest-environment jsdom */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { RevTurbineProvider } from './RevTurbineProvider';
import { useRevTurbine } from './useRevTurbine';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each([undefined, 'production'])('keeps local React initialization healthy for environment %j', async (environmentId) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  let observed: ReturnType<typeof useRevTurbine> | undefined;
  function Probe() {
    observed = useRevTurbine();
    return <div>local child</div>;
  }
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<RevTurbineProvider options={{
        user: { id: 'local_user' }, tenantId: 'local_tenant', environmentId,
        runtimeMode: 'local_only', analytics: false, anonymousTelemetry: false,
        contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
        localRuntime: { playbook: {
          artifact_type: 'playbook', format_version: '1.0.0', playbook_handle: 'default', playbook_version_id: null,
          tenant_id: 'local_tenant', environment_id: 'staging',
          plans: [], entitlements: [], entitlement_rules: [], segments: [], content_ui_paths: [],
        } },
      }}><Probe /></RevTurbineProvider>);
    });
    expect(observed?.initStatus.ok).toBe(true);
    expect(observed?.sdk?.getPlaybook()?.environment_id).toBe('staging');
    expect(container.textContent).toContain('local child');
    expect(error).not.toHaveBeenCalled();
    expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(environmentId === 'production' ? 1 : 0);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
