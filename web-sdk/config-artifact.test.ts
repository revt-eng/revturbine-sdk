import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  configArtifactForRuntime,
  configTargetDefaultsWithTenant,
  normalizeConfigArtifactOrThrow,
} from './config-artifact';
import portable from '../tests/parity/portable-file/price-links.json';
import { classifyEnvironmentId } from './environment';

const BODY = {
  plans: [],
  entitlements: [],
  entitlement_rules: [],
  segments: [],
  content_ui_paths: [],
};

describe('caller environment intent at the artifact boundary', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  for (const shape of ['canonical', 'legacy']) {
    it(`${shape} preserves artifact precedence across explicit, implicit, matching and unstamped inputs`, () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      for (const raw of [undefined, '', ' \t ', 'production', 'staging', ' staging ']) {
        for (const stamped of [undefined, 'production', 'staging', 'qa']) {
          warn.mockClear();
          const artifact = {
            ...BODY, tenant_id: 't_1', ...(stamped ? { environment_id: stamped } : {}),
            ...(shape === 'canonical' ? { artifact_type: 'playbook', format_version: '1.0.0', playbook_handle: 'default', playbook_version_id: null } : { version: '1.0.0' }),
          };
          const before = JSON.stringify(artifact);
          const defaults = { tenantId: 't_1', ...classifyEnvironmentId(raw) };
          const result = normalizeConfigArtifactOrThrow(artifact, `${shape} fixture`, defaults);
          expect(result?.environment_id).toBe(stamped ?? defaults.environmentId);
          expect(JSON.stringify(artifact)).toBe(before);
          const messages = warn.mock.calls.map(([message]) => String(message)).filter((message) => message.includes('declares environment_id'));
          const mismatched = Boolean(raw?.trim() && stamped && raw.trim() !== stamped);
          expect(messages).toHaveLength(mismatched ? 1 : 0);
          if (mismatched) {
            expect(messages[0]).toContain(`${shape} fixture`);
            expect(messages[0]).toContain(`"${stamped}"`);
            expect(messages[0]).toContain(`"${raw?.trim()}"`);
            expect(messages[0]).toContain(`Keeping artifact environment "${stamped}"`);
            expect(messages[0]).toContain('Re-export the Playbook');
            expect(messages[0]).toContain('correct environmentId at init');
          }
        }
      }
    });
  }

  it('treats absent/false metadata as explicit and true metadata as defaulted', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const environmentIdDefaulted of [undefined, false, true]) {
      warn.mockClear();
      normalizeConfigArtifactOrThrow({ ...BODY, version: '1.0.0', tenant_id: 't_1', environment_id: 'staging' }, 'fixture', {
        tenantId: 't_1', environmentId: 'production', environmentIdDefaulted,
      });
      expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(environmentIdDefaulted ? 0 : 1);
    }
  });

  it('scopes suppression to each normalization context and preserves it through delivery copies', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const defaults = { tenantId: 't_1', ...classifyEnvironmentId('production') };
    const artifact = { ...BODY, version: '1.0.0', tenant_id: 't_1', environment_id: 'staging' };
    normalizeConfigArtifactOrThrow(artifact, 'get', defaults);
    normalizeConfigArtifactOrThrow(artifact, 'refresh', defaults);
    normalizeConfigArtifactOrThrow(artifact, 'delivered refresh', configTargetDefaultsWithTenant(defaults, 't_1'));
    normalizeConfigArtifactOrThrow(artifact, 'separate instance', { ...defaults });
    normalizeConfigArtifactOrThrow({ ...artifact, environment_id: 'qa' }, 'new pair', defaults);
    normalizeConfigArtifactOrThrow(artifact, 'original pair again', defaults);
    expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(3);
  });

  it('keeps the explicit mismatch diagnostic visible in production builds', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = normalizeConfigArtifactOrThrow({ ...BODY, version: '1.0.0', tenant_id: 't_1', environment_id: 'staging' }, 'production fixture', {
      tenantId: 't_1', ...classifyEnvironmentId('production'),
    });
    expect(result?.environment_id).toBe('staging');
    expect(warn.mock.calls.filter(([message]) => String(message).includes('declares environment_id'))).toHaveLength(1);
  });
});

describe('config artifact dual-read normalization', () => {
  it('does not warn about a missing bundle_schema_version on an authored Playbook (BUG-1191)', () => {
    // The schema marks bundle_schema_version read-only, so an author cannot set it.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const input = { ...BODY, version: '1.0.0', tenant_id: 't', environment_id: 'e' };
    expect(normalizeConfigArtifactOrThrow(input, 'fixture')).toBeDefined();
    expect(warn.mock.calls.filter(([message]) => String(message).includes('bundle_schema_version'))).toHaveLength(0);
  });
  it('does not warn when the tenant is the SDK-stamped local placeholder (BUG-825)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const input = { ...BODY, version: '1.0.0', tenant_id: 'tenant_real', environment_id: 'e' };
    normalizeConfigArtifactOrThrow(input, 'fixture', {
      tenantId: 'local', tenantIdDefaulted: true, environmentId: 'e',
    });
    expect(warn.mock.calls.filter(([message]) => String(message).includes('tenant_id'))).toHaveLength(0);
  });
  it('a local-only init with a tenant-stamped Playbook logs no tenant or bundle_schema_version warning (AC-5)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { initRevTurbine } = await import('./customer-side');
    const sdk = initRevTurbine({
      user: { id: 'u_1' },
      anonymousTelemetry: false,
      contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
      localRuntime: { playbook: { ...BODY, version: '1.0.0', tenant_id: 'tenant_real', environment_id: 'production' } },
    } as unknown as Parameters<typeof initRevTurbine>[0]);
    sdk.dispose();
    const noisy = warn.mock.calls.filter(([message]) => /tenant_id|bundle_schema_version/.test(String(message)));
    expect(noisy).toEqual([]);
  });
  it('still warns when a host-supplied tenant disagrees with the Playbook', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const input = { ...BODY, version: '1.0.0', tenant_id: 'tenant_real', environment_id: 'e' };
    normalizeConfigArtifactOrThrow(input, 'fixture', { tenantId: 'tenant_other', environmentId: 'e' });
    expect(warn.mock.calls.filter(([message]) => String(message).includes('tenant_id'))).toHaveLength(1);
  });
  it.each([15, 16, 18])('admits historical/current writer %s through the actual normalizer', (version) => {
    expect(normalizeConfigArtifactOrThrow({
      ...BODY, version: '1.0.0', tenant_id: 't', environment_id: 'e', bundle_schema_version: version,
    }, 'fixture')?.bundle_schema_version).toBe(version);
  });

  it.each([10, 999, '18', null])('refuses incompatible or malformed writer %s before projection', (version) => {
    expect(() => normalizeConfigArtifactOrThrow({
      ...BODY, version: '1.0.0', tenant_id: 't', environment_id: 'e', bundle_schema_version: version,
    }, 'fixture')).toThrow();
  });

  it.each([undefined, 18])('refuses mandatory extensions with writer %s', (version) => {
    expect(() => normalizeConfigArtifactOrThrow({
      ...BODY, version: '1.0.0', tenant_id: 't', environment_id: 'e',
      ...(version === undefined ? {} : { bundle_schema_version: version }),
      extension_rules: [{ kind: 'geo.v1', must_understand: true }],
    }, 'fixture')).toThrow('unsupported mandatory extension');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('normalizes the known legacy header without re-emitting legacy keys', () => {
    const normalized = normalizeConfigArtifactOrThrow({
      version: '1.0.0',
      change_set_id: 'pbv_legacy',
      ...BODY,
    }, 'fixture', {
      tenantId: 'tenant_sdk',
      environmentId: 'production',
    });

    expect(normalized).toMatchObject({
      artifact_type: 'playbook',
      format_version: '1.0.0',
      playbook_handle: 'default',
      playbook_version_id: 'pbv_legacy',
      tenant_id: 'tenant_sdk',
      environment_id: 'production',
    });
    expect(normalized && 'version' in normalized).toBe(false);
    expect(normalized && 'change_set_id' in normalized).toBe(false);
  });

  it('preserves a canonical Playbook header', () => {
    const normalized = normalizeConfigArtifactOrThrow({
      artifact_type: 'playbook',
      format_version: '1.0.0',
      playbook_handle: 'growth',
      playbook_version_id: null,
      tenant_id: 'tenant_sdk',
      environment_id: 'production',
      project_id: 'project_sdk',
      experiments: [],
      ...BODY,
    }, 'fixture');

    expect(normalized).toMatchObject({
      artifact_type: 'playbook',
      format_version: '1.0.0',
      playbook_handle: 'growth',
      playbook_version_id: null,
      project_id: 'project_sdk',
      experiments: [],
    });
  });

  it('rejects future canonical versions without legacy fallback', () => {
    expect(() => normalizeConfigArtifactOrThrow({
      artifact_type: 'playbook',
      format_version: '2.0.0',
      version: '1.0.0',
      playbook_handle: 'default',
      playbook_version_id: null,
      tenant_id: 'tenant_sdk',
      environment_id: 'production',
      ...BODY,
    }, 'fixture')).toThrow('Invalid fixture');
  });

  it('returns the canonical Playbook for the runtime evaluator (no legacy header re-emit)', () => {
    // Plan 147 flattened the config schema: the evaluator consumes the canonical
    // Playbook directly, so the former legacy-typed seam (which re-emitted
    // `version` / `change_set_id`) is retired — callers read `format_version` /
    // `playbook_version_id`.
    const runtime = configArtifactForRuntime({
      artifact_type: 'playbook',
      format_version: '1.0.0',
      playbook_handle: 'default',
      playbook_version_id: 'pbv_123',
      tenant_id: 'tenant_sdk',
      environment_id: 'production',
      ...BODY,
    }, 'fixture');

    expect(runtime).toMatchObject({
      format_version: '1.0.0',
      playbook_version_id: 'pbv_123',
    });
    expect(runtime).not.toHaveProperty('version');
    expect(runtime).not.toHaveProperty('change_set_id');
  });

  it('warns in development when legacy projections are normalized', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    normalizeConfigArtifactOrThrow({
      version: '1.0.0',
      slot_configs: [],
      content_overrides: {},
      ...BODY,
    }, 'legacy fixture', {
      tenantId: 'tenant_sdk',
      environmentId: 'production',
    });

    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('slot_configs, content_overrides'));
  });

  it('suppresses legacy projection warnings in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    normalizeConfigArtifactOrThrow({
      version: '1.0.0',
      slot_configs: [],
      ...BODY,
    }, 'legacy fixture', {
      tenantId: 'tenant_sdk',
      environmentId: 'production',
    });

    expect(warn).not.toHaveBeenCalled();
  });
});

/**
 * Plan 233 TASK-1 — the init option is the authority; the artifact's target is a guard.
 *
 * Every pre-existing canonical fixture in this file carries `tenant_id`, which is
 * precisely why the escalated defect shipped: the branch that rejects a canonical
 * artifact WITHOUT one was never exercised. These cases cover that shape.
 */
describe('target precedence — init option is the authority (plan 233 REQ-2)', () => {
  const CANONICAL = {
    artifact_type: 'playbook',
    format_version: '1.0.0',
    playbook_handle: 'default',
    playbook_version_id: null,
    ...BODY,
  };

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('AC-1: a canonical Playbook with no tenant_id initializes from the init options', () => {
    // The escalated defect verbatim: the host destructured tenant_id out of the
    // served body and passed it as the tenantId option. Before plan 233 this threw
    // `missing non-empty string "tenant_id"` and the SDK never started.
    const normalized = normalizeConfigArtifactOrThrow(CANONICAL, 'localRuntime.playbook', {
      tenantId: 't_1',
      environmentId: 'production',
    });

    expect(normalized).toMatchObject({ tenant_id: 't_1', environment_id: 'production' });
  });

  it('AC-1: no warning is emitted when only the init option supplies the target', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    normalizeConfigArtifactOrThrow(CANONICAL, 'localRuntime.playbook', {
      tenantId: 't_1',
      environmentId: 'production',
    });

    expect(warn).not.toHaveBeenCalled();
  });

  it('AC-2: a mismatch resolves to the init option and warns, naming both values', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const normalized = normalizeConfigArtifactOrThrow(
      { ...CANONICAL, tenant_id: 't_1', environment_id: 'production' },
      'localRuntime.playbook',
      { tenantId: 't_2', environmentId: 'production' },
    );

    // Init option wins — the Playbook's tenant_id is a guard, not a runtime input.
    expect(normalized?.tenant_id).toBe('t_2');

    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0]?.[0]);
    expect(message).toContain('t_1');
    expect(message).toContain('t_2');
    expect(message).toContain('tenant_id');
  });

  it('AC-2: a mismatch never throws', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(() => normalizeConfigArtifactOrThrow(
      { ...CANONICAL, tenant_id: 't_1', environment_id: 'staging' },
      'localRuntime.playbook',
      { tenantId: 't_2', environmentId: 'production' },
    )).not.toThrow();
  });

  it('does NOT let a defaulted environmentId overwrite a stamped one', () => {
    // Omission is distinct from explicitly requesting production, while both
    // retain artifact-first environment precedence.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const normalized = normalizeConfigArtifactOrThrow(
      { ...CANONICAL, tenant_id: 't_1', environment_id: 'staging' },
      'localRuntime.playbook',
      { tenantId: 't_1', environmentId: 'production', environmentIdDefaulted: true },
    );

    expect(normalized?.environment_id).toBe('staging');
    expect(warn).not.toHaveBeenCalled();
  });

  it('uses the init environmentId only when the artifact stamps none', () => {
    const normalized = normalizeConfigArtifactOrThrow(
      { ...CANONICAL, tenant_id: 't_1' },
      'localRuntime.playbook',
      { tenantId: 't_1', environmentId: 'staging' },
    );

    expect(normalized?.environment_id).toBe('staging');
  });

  it('falls back to the artifact when no init target is supplied', () => {
    const normalized = normalizeConfigArtifactOrThrow(
      { ...CANONICAL, tenant_id: 't_1', environment_id: 'production' },
      'localRuntime.playbook',
    );

    expect(normalized).toMatchObject({ tenant_id: 't_1', environment_id: 'production' });
  });

  it('still throws — naming the fix — when neither source supplies a target', () => {
    expect(() => normalizeConfigArtifactOrThrow(CANONICAL, 'localRuntime.playbook'))
      .toThrow(/missing non-empty string "tenant_id".*tenantId/s);
  });

  it('applies the same precedence to a legacy artifact', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const normalized = normalizeConfigArtifactOrThrow(
      { version: '1.0.0', tenant_id: 't_legacy', environment_id: 'production', ...BODY },
      'fixture',
      { tenantId: 't_init', environmentId: 'production' },
    );

    expect(normalized?.tenant_id).toBe('t_init');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('portable local Playbook price settings', () => {
  const { file } = portable;
  const read = (input: unknown, target?: string) => normalizeConfigArtifactOrThrow(input, 'local file', classifyEnvironmentId(target));

  it.each(portable.expected)('matches the shared local-file contract for $environment', expected => {
    const view = read(file, expected.environment);
    expect(view?.plan_variations?.[0].stripe_price_id).toBe(expected.plan_price);
    expect(view?.addon_variations?.[0].stripe_price_id).toBe(expected.addon_price);
    expect(view?.extension_rules).toHaveLength(expected.extension_count);
  });

  it('applies kind-qualified links without inheriting live fields or mutating the input', () => {
    const before = JSON.stringify(file);
    const result = read(file, 'sandbox');
    expect(result).toMatchObject({ environment_id: 'sandbox', plan_variations: [{ stripe_price_id: null }],
      addon_variations: [{ stripe_price_id: 'price_sandbox_pack' }], extra: { provider_price_ids: null },
      extension_rules: [{ kind: 'other', marker: 'safe-value' }] });
    expect(result).not.toHaveProperty('environments');
    expect(read(file, 'other')).toMatchObject({ addon_variations: [{ stripe_price_id: null }] });
    expect(read(file)).toMatchObject({ addon_variations: [{ stripe_price_id: 'price_live_pack' }] });
    expect(JSON.stringify(file)).toBe(before);
  });

  it('refuses invalid, unknown, duplicate or production-linked entries even outside the selected environment', () => {
    expect(() => read(file, 'simulation')).toThrow();
    expect(() => read({ ...file, extension_rules: [{ kind: 'future', must_understand: true }] }, 'sandbox')).toThrow();
    expect(() => read({ ...file, bundle_schema_version: 9999 }, 'sandbox')).toThrow();
    expect(() => read({ ...file, addon_variations: [{ handle: 'monthly', price_source: 'clerk' }] }, 'sandbox')).toThrow();

    const link = { handle: 'monthly', stripe_price_id: 'price_sandbox' };
    for (const environments of [
      null, { production: {} }, { sandbox: { price_lnks: {} } }, { sandbox: { price_links: { plan_variation: [link] } } },
      { sandbox: { price_links: { plan_variations: [{ ...link, misspelled: true }] } } },
      { sandbox: { price_links: { plan_variations: [{ ...link, handle: 'missing' }] } } },
      { sandbox: { price_links: { plan_variations: [link], addon_variations: [link] } } },
      { sandbox: { price_links: { plan_variations: [{ ...link, stripe_price_id: 'price_live_pack' }] } } },
    ]) expect(() => read({ ...file, environments }, 'other')).toThrow();
  });
});
