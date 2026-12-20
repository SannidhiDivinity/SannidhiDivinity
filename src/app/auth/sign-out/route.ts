// POST /auth/sign-out — the AccountMenu's "Sign out" form (FR-3, AC-6, Part B §5).
// A plain form post (document navigation): the response clears the auth cookies and the browser loads a
// fresh page, so no signed-in data stays in the client router cache. Cross-origin (or Origin-less) posts are
// refused with 403 FORBIDDEN_ORIGIN before anything changes (NFR-S5, same contract as /api/v1/**).
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { safeNext } from '@/lib/auth/safe-next';
import { flashCookie } from '@/lib/flash';
import { endSession } from '@/server/auth/sign-out';
import { assertSameOrigin } from '@/server/http/origin';
import { errorResponse, toAppError } from '@/server/http/respond';

function seeOther(path: string): NextResponse {
  // Relative Location: stays on the host the browser used (see /auth/confirm).
  return new NextResponse(null, { status: 303, headers: { Location: path } });
}

/** Same-site page the form was posted from, for the failure case (menu stays reachable there). */
function backTo(request: NextRequest): string {
  const referer = request.headers.get('referer');
  if (!referer) return '/';
  try {
    // Only the path is kept (safeNext): the redirect never leaves this site.
    const url = new URL(referer);
    return safeNext(url.pathname + url.search);
  } catch {
    return '/';
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  try {
    assertSameOrigin(request);
  } catch (e) {
    return errorResponse(toAppError(e)); // no endSession, no flash cookie
  }
  if (await endSession()) return seeOther('/');
  (await cookies()).set(flashCookie('signOutFailed'));
  return seeOther(backTo(request).replace(/[^\x21-\x7e]/g, (c) => encodeURIComponent(c)));
}
