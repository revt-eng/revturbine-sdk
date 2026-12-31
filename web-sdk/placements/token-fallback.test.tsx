/** @vitest-environment jsdom */
/**
 * ST-11960 TASK-2: in-app copy uses the variable's authored fallback and its
 * `max_age_seconds`, through Scaffold's `resolveTokensOrWithhold`.
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveTokensOrWithhold } from '@revt-eng/core';
import { RevTurbineCustomerSdk } from '../customer-side';
import type { PlacementOutput } from '../customer-side';
import { INIT_STATUS_OK } from '../react/init-status';
import { ButtonSurface } from '../react/SurfaceTypes';
import { RevTurbineContext } from '../react/useRevTurbine';
import { PlacementRenderer } from './PlacementRenderer';
import { readStaleTokens } from './provider-access';
import { resolveContent, resolveContentOrWithhold, resolveTokens } from './registry';

const declared = [
  { token: 'conversations_usage_current', fallback: 'your' },
  { token: 'sales_helped' },
  { token: 'usage_current', fallback: 'some' },
];

describe('the in-app renderer is Scaffold\'s (ST-11960)', () => {
  it('writes the same text as resolveTokensOrWithhold when every value is present', () => {
    const template = 'You used {{ conversations_usage_current }} of {{conversations_usage_limit}}, {{plan_name}} at {{plan_price}}, {{trial_days_remaining}} days left';
    const context = {
      conversations_usage_current: 85, conversations_usage_limit: 100,
      plan_name: 'Pro', plan_price: '$20', trial_days_remaining: '3',
    };
    const scaffold = resolveTokensOrWithhold(template, { context, tokens: declared });
    expect(scaffold).toEqual({
      status: 'resolved', text: 'You used 85 of 100, Pro at $20, 3 days left', fallbacks: [],
    });
    expect(resolveTokens(template, context)).toBe('You used 85 of 100, Pro at $20, 3 days left');
    expect(resolveContentOrWithhold({ body: template }, { context, tokens: declared }))
      .toEqual({ status: 'resolved', content: { body: 'You used 85 of 100, Pro at $20, 3 days left' }, fallbacks: [] });
  });

  it('keeps the existing usage aliases, the derived remaining amount and the duration field', () => {
    expect(resolveTokens('{{current_usage}}/{{current_limit}}, {{remaining_usage}} left', { usage_current: 7, usage_limit: 10 }))
      .toBe('7/10, 3 left');
    expect(resolveTokens('{{seats_usage_remaining}} seats left', { seats_usage_current: '4', seats_usage_limit: '10' }))
      .toBe('6 seats left');
    expect(resolveContent({ header: 'Hi {{user_name}}', duration: '{{seconds}}', open: true }, { user_name: 'Ada', seconds: 5 }))
      .toEqual({ header: 'Hi Ada', duration: 5, open: true });
  });

  it('leaves a variable with no value as written when nothing is declared, and never reads the prototype', () => {
    expect(resolveTokens('{{sales_helped}} {{constructor}} {{toString}}', {})).toBe('{{sales_helped}} {{constructor}} {{toString}}');
    expect(resolveContent({ body: 'Hello {{nobody}}' }, { nobody: undefined })).toEqual({ body: 'Hello {{nobody}}' });
  });
});

describe('a declared variable with no usable value (ST-11960)', () => {
  it('takes its authored fallback when the value is missing', () => {
    expect(resolveContentOrWithhold(
      { header: 'You used {{conversations_usage_current}} conversations', body: '{{usage_current}} used' },
      { context: {}, tokens: declared },
    )).toEqual({
      status: 'resolved',
      content: { header: 'You used your conversations', body: 'some used' },
      fallbacks: ['conversations_usage_current', 'usage_current'],
    });
  });

  it('takes its fallback when the value is stale, even though a value is held', () => {
    expect(resolveContentOrWithhold(
      { body: 'You used {{conversations_usage_current}} conversations' },
      { context: { conversations_usage_current: 85 }, tokens: declared, stale: ['conversations_usage_current'] },
    )).toEqual({
      status: 'resolved', content: { body: 'You used your conversations' }, fallbacks: ['conversations_usage_current'],
    });
  });

  it('withholds the whole message when there is no fallback, and says which variable and why', () => {
    expect(resolveContentOrWithhold(
      { header: 'Fine', body: 'We helped with {{sales_helped}} sales', footer: '{{sales_helped}}' },
      { context: {}, tokens: declared },
    )).toEqual({ status: 'withheld', unavailable: [{ token: 'sales_helped', reason: 'missing' }] });
    expect(resolveContentOrWithhold(
      { body: 'We helped with {{sales_helped}} sales' },
      { context: { sales_helped: 12 }, tokens: declared, stale: ['sales_helped'] },
    )).toEqual({ status: 'withheld', unavailable: [{ token: 'sales_helped', reason: 'stale' }] });
  });

  it('leaves an undeclared variable as written and does not withhold for it', () => {
    expect(resolveContentOrWithhold(
      { body: '{{over_limit_charge}} for {{sales_helped}} sales' },
      { context: { sales_helped: 12 }, tokens: declared },
    )).toEqual({ status: 'resolved', content: { body: '{{over_limit_charge}} for 12 sales' }, fallbacks: [] });
  });
});

function playbook(tokens: Array<Record<string, unknown>>) {
  return {
    artifact_type: 'playbook' as const, format_version: '1.0.0', playbook_handle: 'default',
    playbook_version_id: null, tenant_id: 'tenant_tokens', environment_id: 'production',
    plans: [], entitlements: [], entitlement_rules: [], segments: [], content_ui_paths: [], placements: [],
    personalization_tokens: tokens.map((token) => ({ label: 'Value', category: 'usage' as const, ...token })),
  };
}
function sdkWith(tokens: Array<Record<string, unknown>>, user: Record<string, unknown> = {}) {
  return new RevTurbineCustomerSdk({
    tenantId: 'tenant_tokens', user: { id: 'u_tokens', ...user }, runtimeMode: 'local_only',
    analytics: false, anonymousTelemetry: false,
    contextPolicy: { inferUser: false, inferPage: false, routerAutoTrack: false },
    // The fixture is checked by the SDK at init; the cast-free shape above is a Playbook.
    localRuntime: { playbook: playbook(tokens) },
  });
}
const output = (content: Record<string, unknown>): PlacementOutput => ({
  output_id: 'token-output', category: 'usage', surface: { type: 'in_page', template: 'in_page_card' },
  content, cta_path: { type: 'dismiss' }, ui_path: { type: 'dismiss' },
  rule_id: 'usage-warning', decision_id: 'token-decision', config_version: 'v1', present_upsell: false,
});

describe('a mounted message (ST-11960)', () => {
  let root: Root | undefined;
  let container: HTMLDivElement;
  let sdk: RevTurbineCustomerSdk | undefined;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    localStorage.clear();
  });
  afterEach(async () => {
    await act(async () => root?.unmount());
    container.remove();
    sdk?.dispose();
    sdk = undefined;
    vi.useRealTimers();
  });
  async function mount(node: React.ReactNode) {
    root = createRoot(container);
    await act(async () => root?.render(
      <RevTurbineContext.Provider value={{ sdk: sdk ?? null, isReady: true, error: '',
        initStatus: INIT_STATUS_OK, colorScheme: 'light', setContext: () => {} }}>{node}</RevTurbineContext.Provider>,
    ));
  }

  it('shows the fallback for a declared variable the app has not supplied', async () => {
    sdk = sdkWith([{ token: 'sales_helped', fallback: 'many' }]);
    const onImpression = vi.fn();
    await mount(<PlacementRenderer placement={output({ header: 'We helped with {{sales_helped}} sales' })} onImpression={onImpression} />);
    expect(container.textContent).toContain('We helped with many sales');
    expect(onImpression).toHaveBeenCalledOnce();
  });

  it('shows the same numbers the app supplied, and escapes markup in them', async () => {
    sdk = sdkWith([{ token: 'sales_helped', fallback: 'many' }]);
    await mount(<PlacementRenderer placement={output({ header: '{{sales_helped}} sales, {{note}}' })}
      personalization={{ sales_helped: 12, note: '<img src=x onerror=alert(1)>' }} />);
    expect(container.textContent).toContain('12 sales, <img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull();
  });

  it('renders nothing and counts no impression when a declared variable has no value and no fallback', async () => {
    sdk = sdkWith([{ token: 'sales_helped' }]);
    const onImpression = vi.fn();
    await mount(<PlacementRenderer placement={output({ header: 'We helped with {{sales_helped}} sales' })}
      onImpression={onImpression} fallback={<span>nothing to say</span>} />);
    expect(container.textContent).toBe('nothing to say');
    expect(onImpression).not.toHaveBeenCalled();
  });

  it('leaves an undeclared variable as written', async () => {
    sdk = sdkWith([{ token: 'sales_helped' }]);
    await mount(<PlacementRenderer placement={output({ header: 'Charge: {{over_limit_charge}}' })} />);
    expect(container.textContent).toContain('Charge: {{over_limit_charge}}');
  });

  it('withholds a surface component the same way', async () => {
    sdk = sdkWith([{ token: 'sales_helped' }, { token: 'plan_label', fallback: 'your plan' }]);
    await mount(<ButtonSurface content={{ cta_label: 'Upgrade {{plan_label}}' }} uiPath={{ type: 'dismiss' }} visible />);
    expect(container.textContent).toContain('Upgrade your plan');
    await act(async () => root?.unmount());
    await mount(<ButtonSurface content={{ cta_label: '{{sales_helped}} sales' }} uiPath={{ type: 'dismiss' }} visible />);
    expect(container.textContent).toBe('');
  });
});

describe('max_age_seconds in the app (ST-11960)', () => {
  let sdk: RevTurbineCustomerSdk | undefined;
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T00:00:00Z'));
  });
  afterEach(() => {
    sdk?.dispose();
    sdk = undefined;
    vi.useRealTimers();
  });

  it('a custom trait is usable until it is older than its variable allows, and again once supplied anew', () => {
    sdk = sdkWith(
      [{ token: 'sales_helped', max_age_seconds: 60 }, { token: 'region_label' }],
      { custom: { sales_helped: 12, region_label: 'EU' } },
    );
    expect(readStaleTokens(sdk)).toEqual([]);
    vi.advanceTimersByTime(60_000);
    expect(readStaleTokens(sdk)).toEqual([]);
    vi.advanceTimersByTime(1);
    // region_label declares no max_age_seconds, so it never goes stale.
    expect(readStaleTokens(sdk)).toEqual(['sales_helped']);
    sdk.update({ custom: { sales_helped: 13 } });
    expect(readStaleTokens(sdk)).toEqual([]);
  });

  it('a usage value goes stale by its own entitlement, and the unprefixed form by any of them', () => {
    sdk = sdkWith([
      { token: 'conversations_usage_current', max_age_seconds: 30 },
      { token: 'usage_current', max_age_seconds: 30 },
      { token: 'plan_name', max_age_seconds: 1 },
    ]);
    // Nothing supplied yet: the variables are missing, not stale.
    expect(readStaleTokens(sdk)).toEqual([]);
    sdk.update({ usage: { conversations: 85 } });
    vi.advanceTimersByTime(20_000);
    sdk.update({ usage: { sales: 3 } });
    expect(readStaleTokens(sdk)).toEqual([]);
    vi.advanceTimersByTime(11_000);
    // plan_name is worked out by the SDK, not held from the app: never stale.
    expect(readStaleTokens(sdk)).toEqual(['conversations_usage_current', 'usage_current']);
    sdk.update({ usage: { conversations: 86 } });
    expect(readStaleTokens(sdk)).toEqual([]);
  });

  it('forgets what the previous user supplied', () => {
    sdk = sdkWith([{ token: 'sales_helped', max_age_seconds: 60 }], { custom: { sales_helped: 12 } });
    vi.advanceTimersByTime(61_000);
    expect(readStaleTokens(sdk)).toEqual(['sales_helped']);
    sdk.resetIdentity();
    expect(readStaleTokens(sdk)).toEqual([]);
  });
});
