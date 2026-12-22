// 02-catalogue-inventory review fix 2 — a CDN-cacheable public GET never carries Set-Cookie (spec Part A §5.1, AC-14,
// NFR-S3/S4; architecture "Public catalogue GETs CDN-cacheable 60 s").
// Why: /api/v1/catalogue/* answers `Cache-Control: public, s-maxage=60, …` (src/server/http/public-get.ts). The Next
// proxy (src/proxy.ts → updateSession in src/server/supabase/proxy.ts) refreshes the Supabase session on every
// matched request and copies refreshed auth cookies onto the response. A signed-in caller with an expired access
// token would get a public, shared-cacheable response carrying their Set-Cookie — a CDN could store it and hand
// one user's session cookie to everyone.
// Contract (either structure passes; tested through the exported `proxy` and `config` of '@/proxy'):
//   For GET /api/v1/catalogue/categories, /api/v1/catalogue/products(?…) and /api/v1/catalogue/products/<slug>:
//   EITHER config.matcher does not match the path (the proxy never runs),
//   OR proxy(request) returns a response with no Set-Cookie header and no response cookies, even when the
//   session refresh would rotate the auth cookies (ideally the session client is not created at all).
//   Other paths keep the session refresh (control below), so the fix must be scoped to the public catalogue API.
import { NextRequest } from 'next/server';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ssr = vi.hoisted(() => ({ created: 0 }));

// A session whose access token has expired: getClaims() refreshes it and rotates the auth cookies via setAll().
vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(
    (_url: string, _key: string, opts: { cookies: { setAll(c: { name: string; value: string; options: object }[]): void } }) => {
      ssr.created += 1;
      return {
        auth: {
          getClaims: vi.fn(async () => {
            opts.cookies.setAll([
              { name: 'sb-127-auth-token', value: 'base64-refreshed-session', options: { path: '/', httpOnly: true, sameSite: 'lax' } },
            ]);
            return { data: { claims: { sub: '11111111-1111-4111-8111-111111111111' } }, error: null };
          }),
        },
      };
    },
  ),
}));

const { proxy, config } = await import('@/proxy');

const ORIGIN = 'http://localhost:3000';
const CATALOGUE_PATHS = [
  '/api/v1/catalogue/categories',
  '/api/v1/catalogue/products',
  '/api/v1/catalogue/products?category=lamps-diyas&page=2',
  '/api/v1/catalogue/products/brass-kuthu-vilakku',
];
const EXPIRED_COOKIE = 'sb-127-auth-token=base64-expired-session';

function request(path: string): NextRequest {
  return new NextRequest(new URL(path, ORIGIN), { method: 'GET', headers: { cookie: EXPIRED_COOKIE } });
}

function setCookies(res: Response): string[] {
  return res.headers.getSetCookie();
}

beforeEach(() => {
  ssr.created = 0;
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', ['anon', 'key', 'for', 'tests'].join('-'));
});

describe('session-refresh proxy never puts Set-Cookie on public catalogue GETs (§5.1, AC-14)', () => {
  it('control: on a normal page the refresh rotates cookies (the fake refresh works)', async () => {
    expect(unstable_doesMiddlewareMatch({ config, url: `${ORIGIN}/account` })).toBe(true);
    const res = await proxy(request('/account'));
    expect(setCookies(res).join('\n')).toContain('sb-127-auth-token=base64-refreshed-session');
  });

  for (const path of CATALOGUE_PATHS) {
    it(`§5.1 GET ${path}: not matched by the proxy, or no Set-Cookie on its response`, async () => {
      const matched = unstable_doesMiddlewareMatch({ config, url: `${ORIGIN}${path}`, cookies: { 'sb-127-auth-token': 'base64-expired-session' } });
      if (!matched) return; // the proxy never runs for this path: nothing can add Set-Cookie
      const res = await proxy(request(path));
      expect(setCookies(res), 'Set-Cookie on a CDN-cacheable response').toEqual([]);
      expect(res.headers.get('set-cookie')).toBeNull();
      expect('cookies' in res ? (res as unknown as { cookies: { getAll(): unknown[] } }).cookies.getAll() : []).toEqual([]);
    });
  }
});
