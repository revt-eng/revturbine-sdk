/**
 * A non-sensitive, normalized error bucket for a failed action (plan 144
 * TASK-14). Deliberately coarse — it never carries the raw error message, which
 * could contain user input or PII.
 */
export type ActionErrorCategory =
  | 'aborted'
  | 'timeout'
  | 'network'
  | 'validation'
  | 'permission'
  | 'unknown';

/**
 * Bucket an unknown thrown value into a {@link ActionErrorCategory} without
 * surfacing its message (plan 144 TASK-14 — non-sensitive categories only).
 */
export function categorizeActionError(err: unknown): ActionErrorCategory { // sdk-ok: boundary-parse
  if (err instanceof Error) {
    const name = err.name.toLowerCase();
    const msg = err.message.toLowerCase();
    if (name === 'aborterror' || msg.includes('abort')) return 'aborted';
    if (name === 'timeouterror' || msg.includes('timeout') || msg.includes('timed out')) return 'timeout';
    if (msg.includes('network') || msg.includes('failed to fetch') || msg.includes('fetch')) return 'network';
    if (name === 'validationerror' || msg.includes('invalid') || msg.includes('validation')) return 'validation';
    if (msg.includes('permission') || msg.includes('forbidden') || msg.includes('unauthorized')) return 'permission';
  }
  return 'unknown';
}
