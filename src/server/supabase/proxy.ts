// Session refresh, coarse anon redirect away from /admin/** and security headers for src/proxy.ts
// (spec §5.5, FR-5, NFR-S4). This is never the access control: admin layouts, pages and route
// handlers check roles on the server.
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { supabasePublicKey, supabaseUrl } from '@/lib/supabase/env';
import { buildCsp, STATIC_SECURITY_HEADERS } from '@/server/security/headers';
import type { Database } from '@/types/database';

const ADMIN_PATH = /^\/admin(\/|$)/;
const PUBLIC_CATALOGUE_API = /^\/api\/v1\/(catalogue|kits|poojas)(\/|$)/;

function newNonce(): string {
  return btoa(crypto.randomUUID());
}

function applySecurityHeaders(res: NextResponse, csp: string): NextResponse {
  for (const [name, value] of Object.entries(STATIC_SECURITY_HEADERS)) res.headers.set(name, value);
  res.headers.set('Content-Security-Policy', csp);
  return res;
}

export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const url = supabaseUrl();
  const key = supabasePublicKey();
  const nonce = newNonce();
  const csp = buildCsp(nonce, url ?? '', process.env.NODE_ENV === 'development');

  // Next reads the nonce from the request's CSP header and stamps it on its own scripts.
  const forward = () => {
    const headers = new Headers(request.headers);
    headers.set('x-nonce', nonce);
    headers.set('Content-Security-Policy', csp);
    return NextResponse.next({ request: { headers } });
  };

  let response = forward();
  let signedIn = false;

  // §5.1/AC-14 (02), AC-25 (04a): public catalogue, kit and pooja GETs are CDN-cacheable, so no session refresh (and never Set-Cookie) there.
  const publicCacheable = PUBLIC_CATALOGUE_API.test(request.nextUrl.pathname);

  if (url && key && !publicCacheable) {
    const supabase = createServerClient<Database>(url, key, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = forward();
          for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        },
      },
    });
    try {
      // Verifies the JWT (local check against JWKS); refreshes the cookies when the token has expired.
      const { data, error } = await supabase.auth.getClaims();
      signedIn = !error && Boolean(data?.claims?.sub);
    } catch {
      signedIn = false;
    }
  }

  if (!signedIn && ADMIN_PATH.test(request.nextUrl.pathname)) {
    const target = request.nextUrl.clone();
    target.pathname = '/sign-in';
    target.search = '';
    target.searchParams.set('next', `${request.nextUrl.pathname}${request.nextUrl.search}`);
    const redirect = NextResponse.redirect(target, 307);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return applySecurityHeaders(redirect, csp);
  }

  return applySecurityHeaders(response, csp);
}
