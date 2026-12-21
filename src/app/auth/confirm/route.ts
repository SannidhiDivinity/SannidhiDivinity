// Magic-link landing (C1: /auth/confirm; AC-3, AC-5; FR-1, FR-2).
// The email template links here with token_hash + type. Success → 303 to the `next` stored in this
// browser when the code was requested (never a query parameter); anything else → the sign-in page
// with the expired-link alert.
import type { EmailOtpType } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { safeNext } from '@/lib/auth/safe-next';
import { flashCookie, NEXT_COOKIE } from '@/lib/flash';
import { createClient } from '@/server/supabase/server';

const ALLOWED_TYPES: readonly EmailOtpType[] = ['email', 'magiclink', 'signup'];

/**
 * 303 to a same-site path (`path` is a safeNext() result or a constant, so it starts with one '/').
 * The Location stays relative: NextResponse.redirect() would need an absolute URL, and NextURL turns
 * 127.0.0.1 into localhost, which moves the browser to another host and loses the cookies just set.
 */
function redirectTo(path: string): NextResponse {
  // Percent-encode anything outside printable ASCII so the header is valid; the path is not re-parsed.
  const location = path.replace(/[^\x21-\x7e]/g, (c) => encodeURIComponent(c));
  return new NextResponse(null, { status: 303, headers: { Location: location } });
}

export async function GET(request: NextRequest): Promise<Response> {
  const tokenHash = request.nextUrl.searchParams.get('token_hash');
  const type = request.nextUrl.searchParams.get('type') as EmailOtpType | null;
  const invalid = () => redirectTo('/sign-in?error=link_invalid');

  if (!tokenHash || !type || !ALLOWED_TYPES.includes(type)) return invalid();

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) {
    console.error(`[auth] confirm link failed status=${(error as { status?: number }).status ?? 'none'}`);
    return invalid();
  }

  const store = await cookies();
  const next = safeNext(store.get(NEXT_COOKIE)?.value);
  store.delete(NEXT_COOKIE);
  store.set(flashCookie('signedIn'));
  return redirectTo(next);
}
