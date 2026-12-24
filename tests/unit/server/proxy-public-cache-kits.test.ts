// 04a step 22 — a CDN-cacheable kit or pooja API GET never carries Set-Cookie (spec Part A §6 `proxy.ts` row, AC-25,
// NFR-S5; Part C gap G1; plan step 22: "the proxy change lands in this step, never after the routes").
// Why: /api/v1/kits/** and /api/v1/poojas/** answer `Cache-Control: public, s-maxage=60, …` (same publicGet as 02).
// The Next proxy (src/proxy.ts → updateSession in src/server/supabase/proxy.ts) refreshes the Supabase session on
// every matched request and copies rotated auth cookies onto the response, so a signed-in caller with an expired
// token would get a shared-cacheable response carrying their Set-Cookie. 02's fix skips only /api/v1/catalogue.
// Contract (tested through the exported `proxy` and `config` of '@/proxy', like proxy-public-cache.test.ts, which
// stays unchanged):
//   For GET /api/v1/kits, /api/v1/kits/<slug>(?tier=…), /api/v1/poojas(?type=…), /api/v1/poojas/<slug>:
//   EITHER config.matcher does not match the path, OR proxy(request) returns a response with no Set-Cookie header
//   and no response cookies even when the refresh would rotate the auth cookies (the builder extends the
//   PUBLIC_CATALOGUE_API pattern in src/server/supabase/proxy.ts to `^/api/v1/(catalogue|kits|poojas)(/|$)`).
//   Controls: the storefront PAGES /kits, /kits/<slug>, /poojas and /poojas/<slug> keep the session refresh (they render
//   per request with the signed-in header, NFR-S5), and so does an /api/v1 path that only starts with the same letters.
//   The security headers (CSP) still apply on the kit API paths.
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
const KIT_API_PATHS = [
  '/api/v1/kits',
  '/api/v1/kits?page=2&pageSize=12',
  '/api/v1/kits/ganapathy-homam-kit',
  '/api/v1/kits/ganapathy-homam-kit?tier=complete',
  '/api/v1/poojas',
  '/api/v1/poojas?type=homam',
  '/api/v1/poojas/ganapathy-homam',
];
const REFRESHED_PATHS = ['/kits', '/kits/ganapathy-homam-kit?tier=basic', '/poojas', '/poojas?type=homam', '/poojas/ganapathy-homam', '/api/v1/kitsx'];
const EXPIRED_COOKIE = 'sb-127-auth-token=base64-expired-session';

function request(path: string): NextRequest {
  return new NextRequest(new URL(path, ORIGIN), { method: 'GET', headers: { cookie: EXPIRED_COOKIE } });
}

const setCookies = (res: Response): string[] => res.headers.getSetCookie();
const responseCookies = (res: Response): unknown[] =>
  'cookies' in res ? (res as unknown as { cookies: { getAll(): unknown[] } }).cookies.getAll() : [];

beforeEach(() => {
  ssr.created = 0;
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', ['anon', 'key', 'for', 'tests'].join('-'));
});

describe('AC-25 / G1 the session-refresh proxy never puts Set-Cookie on kit or pooja API GETs', () => {
  for (const path of KIT_API_PATHS) {
    it(`AC-25 GET ${path}: not matched by the proxy, or no Set-Cookie on its response`, async () => {
      const matched = unstable_doesMiddlewareMatch({ config, url: `${ORIGIN}${path}`, cookies: { 'sb-127-auth-token': 'base64-expired-session' } });
      if (!matched) return; // the proxy never runs for this path: nothing can add Set-Cookie
      const res = await proxy(request(path));
      expect(setCookies(res), 'Set-Cookie on a CDN-cacheable response').toEqual([]);
      expect(res.headers.get('set-cookie')).toBeNull();
      expect(responseCookies(res)).toEqual([]);
    });
  }

  it('NFR-S4 a kit API response that passes through the proxy still carries the security headers', async () => {
    const path = '/api/v1/kits/ganapathy-homam-kit';
    if (!unstable_doesMiddlewareMatch({ config, url: `${ORIGIN}${path}` })) return;
    const res = await proxy(request(path));
    expect(res.headers.get('content-security-policy') ?? '').not.toBe('');
  });
});

describe('controls: the skip is scoped to the kit and pooja API (pages keep the session refresh)', () => {
  for (const path of REFRESHED_PATHS) {
    it(`NFR-S5 GET ${path} is matched and its refresh still rotates the cookies`, async () => {
      expect(unstable_doesMiddlewareMatch({ config, url: `${ORIGIN}${path}` })).toBe(true);
      const res = await proxy(request(path));
      expect(setCookies(res).join('\n')).toContain('sb-127-auth-token=base64-refreshed-session');
    });
  }
});
