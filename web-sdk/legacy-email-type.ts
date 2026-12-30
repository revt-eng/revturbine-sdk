/**
 * Email Type is `business` or `personal` (ST-1810; Kent, 2026-12-29: "Unknown
 * shouldn't be allowed, default is business."). Stored rows, older control
 * planes and deployed builds may still hold the retired `unknown`; the SDK
 * reads it as `business` at its boundary and never sends it.
 *
 * These helpers compare through `string`-typed values on purpose, so they
 * compile against a schema whose Email Type still lists `unknown` and against
 * one that no longer does. Internal: not part of the public API.
 */

/** The Email Type vocabulary. */
export type CurrentEmailType = 'business' | 'personal';

/** What an address nobody classified as personal reads as. */
export const DEFAULT_EMAIL_TYPE: CurrentEmailType = 'business';

/** The value the vocabulary carried before ST-1810. Read, never written. */
const LEGACY_EMAIL_TYPE_UNKNOWN: string = 'unknown';

/**
 * Reads one Email Type value: `business` and `personal` pass through, the
 * retired `unknown` reads as `business`, and anything else (absent, `null`
 * or another string) is `undefined`.
 */
export function readEmailType(value: string | null | undefined): CurrentEmailType | undefined {
  if (value === 'business' || value === 'personal') return value;
  return value === LEGACY_EMAIL_TYPE_UNKNOWN ? DEFAULT_EMAIL_TYPE : undefined;
}

/**
 * Decides a user's Email Type: the customer's own value wins when it is one
 * (the retired `unknown` counts as `business`); otherwise the classifier's
 * answer for the address; otherwise `business`. Never `unknown`.
 *
 * `classified` is the result of `classifyEmailType`, passed as a string so a
 * classifier that still answers `unknown` is read the same way.
 */
export function resolveEmailTypeValue(
  override: string | null | undefined,
  classified: string | undefined,
): CurrentEmailType {
  return readEmailType(override) ?? readEmailType(classified) ?? DEFAULT_EMAIL_TYPE;
}

/**
 * Built-in dimensions as received from the control plane, with the retired
 * Email Type `unknown` read as `business`. An absent Email Type stays absent.
 */
export function readBuiltinDimensions<D extends { email_type?: string }>(
  dimensions: D,
): Omit<D, 'email_type'> & { email_type?: CurrentEmailType } {
  const { email_type: received, ...rest } = dimensions;
  const email_type = readEmailType(received);
  return email_type === undefined ? rest : { ...rest, email_type };
}

/**
 * Built-in dimensions about to be sent to the control plane: a retired Email
 * Type `unknown` goes out as `business`. Every other value, `null` (clear the
 * customer's value) included, is sent as given.
 */
export function writeBuiltinDimensions<D extends { email_type?: string | null }>(
  dimensions: D,
): D | (Omit<D, 'email_type'> & { email_type: CurrentEmailType }) {
  const sent: string | null | undefined = dimensions.email_type;
  if (sent !== LEGACY_EMAIL_TYPE_UNKNOWN) return dimensions;
  const { email_type: _retired, ...rest } = dimensions;
  return { ...rest, email_type: DEFAULT_EMAIL_TYPE };
}
