/** @vitest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { RevTurbineProvider } from './RevTurbineProvider';
import { useRevTurbine } from './useRevTurbine';
import { useCan } from './useCan';
import { RevTurbineEnvironmentError } from '../customer-side';

let root: Root | undefined;
let container: HTMLDivElement | undefined;
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  root = undefined;
  container?.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps children mounted and reports the same typed admission error once in state and callback', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 'environment_key_mismatch' }, { status: 403 })));
  let observed: ReturnType<typeof useRevTurbine> | undefined;
  const onError = vi.fn();
  function Probe() {
    observed = useRevTurbine();
    return <div>connected child</div>;
  }
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<RevTurbineProvider options={{
      user: { id: 'connected_user' }, publicKey: 'pub_test', endpoint: 'https://edge.example.com', environmentId: 'production',
      analytics: false, anonymousTelemetry: false,
      contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
    }} onError={onError}><Probe /></RevTurbineProvider>);
  });
  expect(container.textContent).toContain('connected child');
  expect(observed?.sdk).toBeNull();
  expect(observed?.isReady).toBe(false);
  expect(observed?.initStatus.phase).toBe('environment');
  expect(observed?.initStatus.cause).toBeInstanceOf(RevTurbineEnvironmentError);
  expect(observed?.initStatus.cause).toMatchObject({ code: 'environment_key_mismatch' });
  expect(onError).toHaveBeenCalledExactlyOnceWith(observed?.initStatus.cause);
});

it('cancels pending identity admission when the provider unmounts', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  let resolveUser!: (user: { id: string }) => void;
  const user = new Promise<{ id: string }>((resolve) => { resolveUser = resolve; });
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const onError = vi.fn();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<RevTurbineProvider options={{
      user, publicKey: 'pub_test', endpoint: 'https://edge.example.com',
      analytics: false, anonymousTelemetry: false,
      contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
    }} onError={onError}><div>pending child</div></RevTurbineProvider>);
  });
  expect(container.textContent).toContain('pending child');
  expect(fetcher).not.toHaveBeenCalled();
  await act(async () => root?.unmount());
  root = undefined;
  await act(async () => { resolveUser({ id: 'after_unmount' }); });
  expect(fetcher).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});

it('publishes bundled entitlement evaluation through React after the first hosted attempt returns 503', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  let release!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { release = resolve; });
  vi.stubGlobal('fetch', vi.fn(async () => pending));
  let observed: ReturnType<typeof useRevTurbine> | undefined;
  let entitlement: ReturnType<typeof useCan> | undefined;
  const onError = vi.fn();
  function Probe() {
    observed = useRevTurbine();
    entitlement = useCan('exports');
    return <div>{entitlement.isLoading ? 'loading' : entitlement.can ? 'export ready' : 'export denied'}</div>;
  }
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<RevTurbineProvider options={{
      user: { id: 'connected_user', entitlements: { exports: true } }, publicKey: 'pub_test',
      endpoint: 'https://edge.example.com', runtimeMode: 'revturbine_server',
      analytics: false, anonymousTelemetry: false,
      contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
      localRuntime: { playbook: {
        artifact_type: 'playbook', format_version: '1.0.0', tenant_id: 'bundled_tenant', environment_id: 'production',
        playbook_handle: 'default', playbook_version_id: 'bundled',
        plans: [], entitlements: [{ unique_handle: 'exports', name: 'Exports', type: 'feature' }],
        entitlement_rules: [], segments: [], content_ui_paths: [], placements: [],
      } },
    }} onError={onError}><Probe /></RevTurbineProvider>);
  });
  expect(observed?.isReady).toBe(false);
  expect(observed?.sdk).toBeNull();
  expect(entitlement?.isLoading).toBe(true);
  await act(async () => { release(new Response(null, { status: 503 })); });
  await vi.waitFor(async () => {
    await act(async () => { await Promise.resolve(); });
    expect(observed?.isReady).toBe(true);
    expect(entitlement?.can).toBe(true);
    expect(entitlement?.isLoading).toBe(false);
  });
  expect(entitlement?.result).toMatchObject({ allowed: true, reason: 'entitlement_mirrored' });
  expect(container.textContent).toBe('export ready');
  expect(observed?.sdk?.getPlaybook()?.playbook_version_id).toBe('bundled');
  expect(observed?.sdk?.getPlaybookDeliveryInfo()).toBeUndefined();
  expect(onError).not.toHaveBeenCalled();
});
