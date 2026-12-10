import { describe, expect, it } from 'vitest';
import {
  normalizeEnvironmentId,
  classifyEnvironmentId,
  PRODUCTION_ENVIRONMENT_ID,
} from './environment';

describe('normalizeEnvironmentId', () => {
  it.each([undefined, '', '  \t  '])('retains implicit provenance for %j', (environmentId) => {
    expect(classifyEnvironmentId(environmentId)).toEqual({ environmentId: 'production', environmentIdDefaulted: true });
  });

  it.each(['production', 'staging', 'simulation'])('retains explicit provenance for %s, including padding', (environmentId) => {
    expect(classifyEnvironmentId(`  ${environmentId}  `)).toEqual({ environmentId, environmentIdDefaulted: false });
  });
  it.each([
    ['omitted', undefined],
    ['empty', ''],
    ['whitespace-only', '  \t  '],
  ])('resolves %s input to production', (_label, environmentId) => {
    expect(normalizeEnvironmentId(environmentId)).toBe(PRODUCTION_ENVIRONMENT_ID);
  });

  it.each(['production', 'staging', 'simulation'])(
    'preserves the explicit %s environment',
    (environmentId) => {
      expect(normalizeEnvironmentId(environmentId)).toBe(environmentId);
    },
  );
});
