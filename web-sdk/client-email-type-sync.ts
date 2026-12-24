import {
  CLIENT_EMAIL_TYPE_CONTEXT_MEDIA_TYPE,
  ClientEmailTypeHintReceiptSchema,
  ClientEmailTypeHintStateSchema,
  ClientEmailTypeHintWriteSchema,
} from '@revt-eng/schema';
import type { EmailType } from '@revt-eng/core/user';

export const CLIENT_EMAIL_TYPE_CONTEXT_ACCEPT = `${CLIENT_EMAIL_TYPE_CONTEXT_MEDIA_TYPE}, application/json`;

export type EmailTypeHintState = ReturnType<typeof ClientEmailTypeHintStateSchema.parse>;

export function isEmailTypeContextResponse(response: Response): boolean {
  const mediaType = response.headers?.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  return mediaType === CLIENT_EMAIL_TYPE_CONTEXT_MEDIA_TYPE;
}

export function readEmailTypeHintState(data: object): EmailTypeHintState | undefined {
  if (!('email_type_hint_state' in data)) return undefined;
  return ClientEmailTypeHintStateSchema.safeParse(data.email_type_hint_state).data;
}

export async function writeEmailTypeHint(destination: string, token: string, state: EmailTypeHintState, value: EmailType) {
  const response = await fetch(destination, {
    method: 'PUT',
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'if-match': `"${state.hint_revision}"` },
    body: JSON.stringify(ClientEmailTypeHintWriteSchema.parse({ email_type: value })),
  });
  if (response.ok && ClientEmailTypeHintReceiptSchema.safeParse(await response.json()).success) {
    return { kind: 'acknowledged' } as const;
  }
  if (response.status === 401) return { kind: 'expired' } as const;
  if (response.status === 403 || response.status === 404) return { kind: 'disabled' } as const;
  if (response.status === 412) return { kind: 'conflict' } as const;
  if (response.status === 429) {
    const header = response.headers.get('retry-after');
    const seconds = header && /^\d+$/.test(header) ? Number(header) : null;
    const delay = seconds === null ? Date.parse(header ?? '') - Date.now() : seconds * 1000;
    return { kind: 'limited', retryAt: Date.now() + Math.min(60_000, Math.max(1000, Number.isNaN(delay) ? 30_000 : delay)) } as const;
  }
  return { kind: 'unavailable' } as const;
}
