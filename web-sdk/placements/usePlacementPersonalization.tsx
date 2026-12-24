'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useRevTurbine } from '../react/useRevTurbine';
import { readPlacementProviders } from './provider-access';
import { derivePlacementPersonalizationTokens } from './token-derivation';
import type { PersonalizationContext } from './types';

type PlacementSdk = ReturnType<typeof useRevTurbine>['sdk'];

interface ScopedTokens {
  sdk: PlacementSdk;
  sdkSubject: string;
  userId?: string;
  tokens: PersonalizationContext;
}

const EMPTY_TOKENS: PersonalizationContext = {};

function extractTargetingTraitTokens(sdk: PlacementSdk): PersonalizationContext {
  if (!sdk || typeof sdk.getTargeting !== 'function') return {};

  try {
    const targeting = sdk.getTargeting();
    const traits = targeting?.traits;
    if (!traits || typeof traits !== 'object' || Array.isArray(traits)) return {};

    const tokens: PersonalizationContext = {};
    for (const [key, value] of Object.entries(traits)) {
      if (typeof value === 'string' || typeof value === 'number') {
        tokens[key] = value;
      } else if (typeof value === 'boolean') {
        tokens[key] = value ? 'true' : 'false';
      }
    }
    return tokens;
  } catch {
    return {};
  }
}

function areTokenMapsEqual(a: PersonalizationContext, b: PersonalizationContext): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

/**
 * Options for deriving placement personalization tokens from provider state.
 */
export interface UsePlacementPersonalizationOptions {
  /** Optional explicit user ID. Falls back to provider default user ID when omitted. */
  userId?: string;
  /** Optional base personalization values merged before derived provider tokens. */
  personalization?: PersonalizationContext;
  /** Optional dependency trigger for re-resolving provider state. */
  refreshKey?: string | number;
}

/**
 * Derive placement personalization tokens from the SDK's registered providers.
 *
 * Provider state belongs to the current SDK subject. An explicit surface subject
 * can use its own supplied values, but cannot read another subject's SDK state.
 */
export function usePlacementPersonalization({
  userId,
  personalization,
  refreshKey,
}: UsePlacementPersonalizationOptions): PersonalizationContext {
  const { sdk, isReady } = useRevTurbine();
  const subscribe = useCallback(
    (listener: () => void) => sdk?.onUserContextChange?.(listener) ?? (() => {}),
    [sdk],
  );
  const readSdkSubject = useCallback(() => {
    const context = sdk?.getUserContext();
    return JSON.stringify([context?.tenant_id, context?.user_id, context?.account_id]);
  }, [sdk]);
  const sdkSubject = useSyncExternalStore(subscribe, readSdkSubject, readSdkSubject);
  const sdkUserId = sdk?.getUserContext().user_id;
  const resolvedUserId = userId || sdkUserId;
  const canReadSdk = Boolean(sdkUserId) && resolvedUserId === sdkUserId;
  const [derived, setDerived] = useState<ScopedTokens>();

  useEffect(() => {
    let cancelled = false;
    const isCurrent = () => !cancelled && readSdkSubject() === sdkSubject;

    function publish(tokens: PersonalizationContext) {
      if (!isCurrent()) return;
      setDerived((previous) =>
        previous && previous.sdk === sdk && previous.sdkSubject === sdkSubject
          && previous.userId === resolvedUserId && areTokenMapsEqual(previous.tokens, tokens)
          ? previous
          : { sdk, sdkSubject, userId: resolvedUserId, tokens },
      );
    }

    function publishFallback() {
      if (!isCurrent()) return;
      publish({
        ...(canReadSdk ? extractTargetingTraitTokens(sdk) : {}),
        ...(personalization ?? {}),
      });
    }

    async function resolveTokens() {
      if (!sdk || !isReady || !canReadSdk) {
        publishFallback();
        return;
      }

      try {
        const providers = await readPlacementProviders(sdk);
        if (!isCurrent()) return;

        const next = derivePlacementPersonalizationTokens({
          userId: resolvedUserId,
          providers,
          base: personalization,
        });
        publish({ ...extractTargetingTraitTokens(sdk), ...next });
      } catch {
        publishFallback();
      }
    }

    void resolveTokens();

    return () => {
      cancelled = true;
    };
  }, [sdk, isReady, sdkSubject, readSdkSubject, canReadSdk, resolvedUserId, personalization, refreshKey]);

  // Effects can only clear state after the render. Check its scope here so
  // even the first commit for a new subject excludes the old values.
  return derived && derived.sdk === sdk && derived.sdkSubject === sdkSubject && derived.userId === resolvedUserId
    ? derived.tokens
    : EMPTY_TOKENS;
}
