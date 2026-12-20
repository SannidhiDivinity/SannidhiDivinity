'use server';
// Email OTP sign-in actions (spec §5.3; FR-1, FR-2; AC-1, AC-2, AC-4, AC-5, AC-38; C5; NFR-S6).
// Logs never contain the email address or the code.
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { safeNext } from '@/lib/auth/safe-next';
import { flashCookie, NEXT_COOKIE, nextCookie } from '@/lib/flash';
import { messages } from '@/lib/i18n/messages/en';
import { RequestOtpInput, VerifyOtpInput } from '@/lib/validation/auth';
import { createClient, type Db } from '@/server/supabase/server';
import type { AuthActionError, AuthActionResult } from './types';

const MAX_NEXT_LENGTH = 512;
const t = messages.signIn.errors;

type AuthErrorLike = { status?: number; code?: string; name?: string };

function field(name: string, data: FormData): string {
  const v = data.get(name);
  return typeof v === 'string' ? v : '';
}

function fail(error: AuthActionError): AuthActionResult {
  return { error };
}

function isRateLimited(err: AuthErrorLike): boolean {
  return err.status === 429 || (typeof err.code === 'string' && err.code.startsWith('over_') && err.code.endsWith('_rate_limit'));
}

/** Logs only the error's status and code: Supabase messages can echo the email. */
function logAuthError(action: string, err: AuthErrorLike): void {
  const code = typeof err.code === 'string' && /^[a-z_]{1,64}$/.test(err.code) ? err.code : 'unknown';
  console.error(`[auth] ${action} failed status=${err.status ?? 'none'} code=${code}`);
}

async function isSignedIn(supabase: Db): Promise<boolean> {
  try {
    const { data, error } = await supabase.auth.getClaims();
    return !error && typeof data?.claims?.sub === 'string' && data.claims.sub.length > 0;
  } catch {
    return false;
  }
}

export async function requestOtp(_prev: AuthActionResult | undefined, formData: FormData): Promise<AuthActionResult> {
  const supabase = await createClient();
  // AC-38: a signed-in user never gets a code.
  if (await isSignedIn(supabase)) redirect('/');

  const rawNext = field('next', formData);
  const parsed = RequestOtpInput.safeParse({
    email: field('email', formData),
    next: rawNext && rawNext.length <= MAX_NEXT_LENGTH ? rawNext : undefined,
  });
  if (!parsed.success) {
    return fail({ code: 'VALIDATION_FAILED', message: t.invalidEmail, fieldErrors: { email: [t.invalidEmail] } });
  }

  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { shouldCreateUser: true },
  });
  if (error) {
    logAuthError('signInWithOtp', error);
    if (isRateLimited(error)) return fail({ code: 'RATE_LIMITED', message: t.rateLimited });
    return fail({ code: 'INTERNAL', message: t.server });
  }

  // FR-2: remember where to go after the code or the link is used (same browser only).
  (await cookies()).set(nextCookie(safeNext(parsed.data.next)));
  // AC-1: identical response for known and new emails.
  return { ok: true };
}

export async function verifyOtp(_prev: AuthActionResult | undefined, formData: FormData): Promise<AuthActionResult> {
  const parsed = VerifyOtpInput.safeParse({ email: field('email', formData), token: field('token', formData) });
  if (!parsed.success) {
    const issues = parsed.error.issues;
    if (issues.some((i) => i.path[0] === 'token')) {
      return fail({ code: 'VALIDATION_FAILED', message: t.codeFormat, fieldErrors: { token: [t.codeFormat] } });
    }
    return fail({ code: 'VALIDATION_FAILED', message: t.invalidEmail, fieldErrors: { email: [t.invalidEmail] } });
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email: parsed.data.email, token: parsed.data.token, type: 'email' });
  if (error) {
    logAuthError('verifyOtp', error);
    if (isRateLimited(error)) return fail({ code: 'RATE_LIMITED', message: t.rateLimited });
    const status = (error as AuthErrorLike).status ?? 0;
    if (status >= 400 && status < 500) {
      // C5: wrong and expired codes get one message.
      return fail({ code: 'VALIDATION_FAILED', message: t.codeInvalid, fieldErrors: { token: [t.codeInvalid] } });
    }
    return fail({ code: 'INTERNAL', message: t.server });
  }

  const store = await cookies();
  const next = safeNext(store.get(NEXT_COOKIE)?.value);
  store.delete(NEXT_COOKIE);
  store.set(flashCookie('signedIn'));
  redirect(next);
}
