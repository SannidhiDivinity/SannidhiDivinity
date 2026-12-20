// One-shot flash messages and the sign-in `next` cookie (plan step 11, FR-2, A11Y-11).
// The flash cookie holds only a kind + random id (no PII). It is readable by the browser so the
// FlashToast client component can show it once and delete it.
import { messages } from '@/lib/i18n/messages/en';

export const FLASH_COOKIE = 'sannidhi_flash';
export const NEXT_COOKIE = 'sannidhi_next';

export type FlashKind = 'signedIn' | 'signedOut' | 'signOutFailed';

export const FLASH_MESSAGES: Record<FlashKind, { message: string; tone: 'success' | 'error' }> = {
  signedIn: { message: messages.toast.signedIn, tone: 'success' },
  signedOut: { message: messages.toast.signedOut, tone: 'success' },
  signOutFailed: { message: messages.toast.signOutFailed, tone: 'error' },
};

/** Secure cookies only when the site is served over https (local http://127.0.0.1 e2e runs need plain cookies). */
export function secureCookies(): boolean {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? '').startsWith('https://');
}

export function flashCookie(kind: FlashKind) {
  return {
    name: FLASH_COOKIE,
    value: `${kind}.${crypto.randomUUID().slice(0, 8)}`,
    httpOnly: false,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 60,
    secure: secureCookies(),
  };
}

export function nextCookie(value: string) {
  return { name: NEXT_COOKIE, value, httpOnly: true, sameSite: 'lax' as const, path: '/', maxAge: 600, secure: secureCookies() };
}

/** Parses a flash cookie value: `<kind>.<id>`; anything else is ignored. */
export function parseFlash(value: string | null | undefined): { kind: FlashKind; id: string } | null {
  if (!value) return null;
  const [kind, id] = value.split('.');
  if (id && Object.hasOwn(FLASH_MESSAGES, kind)) return { kind: kind as FlashKind, id };
  return null;
}
