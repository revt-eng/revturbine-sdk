import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlaybookSchema } from '@revt-eng/schema';
import { initRevTurbine as initRoot } from './index';
import { initRevTurbine as initHeadless } from './headless';
import { initRevTurbine as initCore } from './customer-side';
import { loadExportedConfig } from './harness/scenarios';

function playbook(environment = 'staging') {
  return PlaybookSchema.parse({
    artifact_type: 'playbook', format_version: '1.0.0', playbook_handle: 'default',
    playbook_version_id: null, tenant_id: 'intent_test', environment_id: environment,
    exported_at: '2026-12-03T00:00:00.000Z', schema_version: '0.1.564',
    plans: [], entitlements: [], entitlement_rules: [], segments: [], content_ui_paths: [],
  });
}

const base = {
  tenantId: 'intent_test', user: { id: 'intent_user' },
  analytics: false, anonymousTelemetry: false, previewMode: true,
  contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
};

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('environment intent through public entry points and providers', () => {
  it.each([['root', initRoot], ['headless', initHeadless]])('%s keeps local artifact precedence and only warns for explicit mismatches', async (_name, init) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const environmentId of [undefined, '', ' \t ', 'staging', ' staging ', 'production']) {
      warn.mockClear();
      const session = await init({ ...base, environmentId, runtimeMode: 'local_only', localRuntime: { playbook: playbook() } });
      try {
        expect(session.sdk.getPlaybook()?.environment_id).toBe('staging');
        expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(environmentId === 'production' ? 1 : 0);
      } finally { session.sdk.dispose(); }
    }
  });

  it('retains resolver warning context across refresh, separate instances and changed pairs', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let current = playbook();
    const options = {
      ...base, environmentId: 'production', runtimeMode: 'local_only',
      localRuntime: { playbook: current, resolvers: { resolvePlaybook: () => current } },
    };
    const sdk = initCore({ ...options, runtimeMode: 'local_only' });
    try {
      const provider = Reflect.get(sdk, 'configProvider');
      await provider.refresh();
      await provider.refresh();
      expect(sdk.getPlaybook()?.environment_id).toBe('staging');
      expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(1);
      const separate = initCore({ ...options, runtimeMode: 'local_only' });
      separate.dispose();
      expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(2);
      current = playbook('qa');
      await provider.refresh();
      expect(sdk.getPlaybook()?.environment_id).toBe('qa');
      expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(3);
    } finally { sdk.dispose(); }
  });

  it('retains external provider context through get/refresh without hiding another instance', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let current = playbook();
    const options = { ...base, environmentId: 'production', configProvider: {
      getPlaybook: () => current,
      refresh: async () => current,
    } };
    const sdk = initCore({ ...options, runtimeMode: 'local_only' });
    try {
      sdk.getPlaybook(); sdk.getPlaybook();
      await Reflect.get(sdk, 'configProvider').refresh();
      expect(sdk.getPlaybook()?.environment_id).toBe('staging');
      expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(1);
      current = playbook('qa');
      await Reflect.get(sdk, 'configProvider').refresh();
      expect(sdk.getPlaybook()?.environment_id).toBe('qa');
      expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(2);
      const separate = initCore({ ...options, runtimeMode: 'local_only' });
      separate.getPlaybook(); separate.dispose();
      expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(3);
    } finally { sdk.dispose(); }
  });

  it('treats the harness production fallback as implicit', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => loadExportedConfig(playbook())).not.toThrow();
    expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(0);
  });
});

it.each([['root', initRoot], ['headless', initHeadless]])('%s prepares a portable file for the configured environment', async (_name, init) => {
  const original = { ...playbook('production'), environments: { sandbox: {} } };
  const session = await init({ ...base, environmentId: 'sandbox', runtimeMode: 'local_only', localRuntime: { playbook: original } });
  try {
    expect(session.sdk.getPlaybook()?.environment_id).toBe('sandbox');
    expect(session.sdk.getPlaybook()).not.toHaveProperty('environments');
    expect(original.environment_id).toBe('production');
    expect(original.environments).toEqual({ sandbox: {} });
  } finally { session.sdk.dispose(); }
});
