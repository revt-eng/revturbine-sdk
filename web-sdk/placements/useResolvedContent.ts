'use client';

import { useMemo } from 'react';
import { useRevTurbine } from '../react/useRevTurbine';
import { readStaleTokens } from './provider-access';
import { resolveContentOrWithhold, type ContentResolution } from './registry';
import type { PersonalizationContext } from './types';

/**
 * Resolve a message's content against the variables the Playbook declares
 * (ST-11960): a declared variable with no usable value takes its authored
 * fallback or withholds the message, and an undeclared one stays as written.
 * A value older than its variable's `max_age_seconds` is not usable. Without
 * an SDK instance nothing is declared, so nothing is withheld.
 */
export function useResolvedContent(
  content: Record<string, unknown>, // sdk-ok: boundary-parse
  personalization: PersonalizationContext,
): ContentResolution {
  const { sdk } = useRevTurbine();
  // A partial SDK (a host's own stand-in) declares nothing, like no SDK at all.
  const declared = sdk && typeof sdk.getPlaybook === 'function' ? sdk.getPlaybook()?.personalization_tokens : undefined;

  return useMemo(
    () => resolveContentOrWithhold(content, {
      context: personalization,
      tokens: declared ?? [],
      stale: sdk ? readStaleTokens(sdk) : [],
    }),
    [content, personalization, declared, sdk],
  );
}
