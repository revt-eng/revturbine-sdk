/**
 * ST-1810: Email Type is `business` or `personal`. The retired `unknown` is
 * read as `business` at the SDK boundary and never sent.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EMAIL_TYPE,
  readBuiltinDimensions,
  readEmailType,
  resolveEmailTypeValue,
  writeBuiltinDimensions,
} from './legacy-email-type';

describe('readEmailType', () => {
  it('passes the two values through and reads the retired unknown as business', () => {
    expect(readEmailType('business')).toBe('business');
    expect(readEmailType('personal')).toBe('personal');
    expect(readEmailType('unknown')).toBe('business');
    expect(DEFAULT_EMAIL_TYPE).toBe('business');
  });

  it.each([undefined, null, '', 'Business', 'work', ' business'])('reads %j as no value', (value) => {
    expect(readEmailType(value)).toBeUndefined();
  });
});

describe('resolveEmailTypeValue', () => {
  it.each([
    ['personal', 'business', 'personal'],
    ['business', 'personal', 'business'],
    ['unknown', 'personal', 'business'],
    [undefined, 'personal', 'personal'],
    [undefined, 'business', 'business'],
    [null, 'personal', 'personal'],
    ['work', 'personal', 'personal'],
    [undefined, 'unknown', 'business'],
    [undefined, undefined, 'business'],
    ['work', 'nonsense', 'business'],
  ])('override %j with classifier %j is %s', (override, classified, expected) => {
    expect(resolveEmailTypeValue(override, classified)).toBe(expected);
  });
});

describe('readBuiltinDimensions', () => {
  it('reads a delivered unknown as business and keeps every other dimension', () => {
    const delivered: { email_type?: string; device_type?: string } = { email_type: 'unknown', device_type: 'unknown' };
    expect(readBuiltinDimensions(delivered)).toEqual({ email_type: 'business', device_type: 'unknown' });
  });

  it('keeps an absent email type absent', () => {
    const delivered: { email_type?: string; region?: string } = { region: 'europe' };
    const read = readBuiltinDimensions(delivered);
    expect(read).toEqual({ region: 'europe' });
    expect('email_type' in read).toBe(false);
  });

  it('drops a value outside the vocabulary', () => {
    const delivered: { email_type?: string } = { email_type: 'work' };
    expect(readBuiltinDimensions(delivered)).toEqual({});
  });
});

describe('writeBuiltinDimensions', () => {
  it('sends business in place of the retired unknown', () => {
    const write: { email_type?: string | null; region?: string } = { email_type: 'unknown', region: 'europe' };
    expect(writeBuiltinDimensions(write)).toEqual({ email_type: 'business', region: 'europe' });
  });

  it('sends every other value as given, null included', () => {
    const personal: { email_type?: string | null } = { email_type: 'personal' };
    expect(writeBuiltinDimensions(personal)).toBe(personal);
    const cleared: { email_type?: string | null } = { email_type: null };
    expect(writeBuiltinDimensions(cleared)).toBe(cleared);
    const none: { email_type?: string | null; region?: string } = { region: 'europe' };
    expect(writeBuiltinDimensions(none)).toBe(none);
  });
});
