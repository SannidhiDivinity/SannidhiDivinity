// Step 11 — magic-link landing route (C1: /auth/confirm; AC-3, AC-5; FR-1, FR-2; spec §5.2).
// Contract ('@/app/auth/confirm/route'): export async function GET(request: NextRequest): Promise<Response>
//   - query token_hash + type ∈ {'email','magiclink','signup'} → supabase.auth.verifyOtp({ token_hash, type })
//     using the cookie-bound server client (createClient from '@/server/supabase/server')
//   - success → 303 to safeNext(<sannidhi_next cookie>) (default '/'), same origin as the request;
//     clears sannidhi_next; sets the one-shot sannidhi_flash cookie (toast "You're signed in.")
//   - missing token_hash, any other type, or a verifyOtp error → 303 to /sign-in?error=link_invalid, no session
//   - a `next` query parameter is never trusted (only the cookie set when the code was requested)
// Cookies may be read/written through next/headers `cookies()` or the request/response cookie APIs: both are checked.
import { AuthApiError } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// NextURL normalises 127.0.0.1 to localhost, so the test origin is localhost.
const ORIGIN = 'http://localhost:3000';

const state = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  ops: [] as { op: 'set' | 'delete'; name: string; value?: string; options?: Record<string, unknown> }[],
}));

const client = vi.hoisted(() => ({
  auth: { getClaims: vi.fn(), getSession: vi.fn(), getUser: vi.fn(), verifyOtp: vi.fn(), exchangeCodeForSession: vi.fn() },
  from: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/server/supabase/server', () => ({ createClient: vi.fn(async () => client) }));
vi.mock('next/headers', () => {
  const store = {
    get: (name: string) => (state.jar.has(name) ? { name, value: state.jar.get(name)! } : undefined),
    getAll: () => [...state.jar].map(([name, value]) => ({ name, value })),
    has: (name: string) => state.jar.has(name),
    set: (...args: unknown[]) => {
      const [a, b, c] = args;
      const o = (typeof a === 'object' && a ? a : { name: a, value: b, ...(c as object) }) as Record<string, unknown>;
      const { name, value, ...options } = o as { name: string; value: string };
      state.ops.push({ op: 'set', name, value: String(value ?? ''), options });
      state.jar.set(name, String(value ?? ''));
      return store;
    },
    delete: (a: unknown) => {
      const name = typeof a === 'string' ? a : (a as { name: string }).name;
      state.ops.push({ op: 'delete', name });
      state.jar.delete(name);
      return store;
    },
  };
  return { cookies: vi.fn(async () => store), headers: vi.fn(async () => new Headers()) };
});

const { GET } = await import('@/app/auth/confirm/route');

function request(query: string): NextRequest {
  const headers = new Headers();
  if (state.jar.size > 0) {
    headers.set('cookie', [...state.jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; '));
  }
  return new NextRequest(`${ORIGIN}/auth/confirm${query}`, { headers });
}

function location(res: Response): URL {
  const loc = res.headers.get('location');
  expect(loc, 'redirect has a Location').toBeTruthy();
  return new URL(loc!, ORIGIN);
}

function setCookieHeaders(res: Response): string[] {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  return h.getSetCookie ? h.getSetCookie() : (res.headers.get('set-cookie') ?? '').split(/,(?=\s*\w+=)/);
}

function flashSet(res: Response): boolean {
  const viaStore = state.ops.some((o) => o.op === 'set' && o.name === 'sannidhi_flash' && !!o.value);
  const viaHeader = setCookieHeaders(res).some((c) => /^\s*sannidhi_flash=[^;]+/.test(c));
  return viaStore || viaHeader;
}

function nextCleared(res: Response): boolean {
  const last = [...state.ops].reverse().find((o) => o.name === 'sannidhi_next');
  const viaStore = !!last && (last.op === 'delete' || last.value === '' || last.options?.maxAge === 0);
  const viaHeader = setCookieHeaders(res).some(
    (c) => /^\s*sannidhi_next=/.test(c) && (/max-age=0/i.test(c) || /expires=thu, 01 jan 1970/i.test(c) || /^\s*sannidhi_next=;/.test(c)),
  );
  return viaStore || viaHeader;
}

beforeEach(() => {
  vi.clearAllMocks();
  state.jar = new Map();
  state.ops = [];
  client.auth.verifyOtp.mockResolvedValue({ data: { user: { id: 'u1' }, session: { access_token: 'x' } }, error: null });
  client.auth.getClaims.mockResolvedValue({ data: null, error: null });
  client.from.mockImplementation(() => {
    throw new Error('confirm route must not query tables');
  });
});

describe('GET /auth/confirm (AC-3, C1)', () => {
  it.each(['email', 'magiclink', 'signup'])('AC-3 type=%s verifies the token hash and 303s to /', async (type) => {
    const res = await GET(request(`?token_hash=abc123&type=${type}`));
    expect(client.auth.verifyOtp).toHaveBeenCalledWith({ token_hash: 'abc123', type });
    expect(res.status).toBe(303);
    const to = location(res);
    expect(to.origin).toBe(ORIGIN);
    expect(to.pathname + to.search).toBe('/');
  });

  it('AC-3 same browser: redirects to the stored next and clears it', async () => {
    state.jar.set('sannidhi_next', '/admin/staff');
    const res = await GET(request('?token_hash=abc123&type=email'));
    expect(res.status).toBe(303);
    expect(location(res).pathname).toBe('/admin/staff');
    expect(nextCleared(res)).toBe(true);
  });

  it('AC-3 / A11Y-11 success sets the one-shot sign-in flash', async () => {
    const res = await GET(request('?token_hash=abc123&type=email'));
    expect(flashSet(res)).toBe(true);
  });

  it.each(['https://evil.example', '//evil.example', '/\\evil.example', 'evil.example'])(
    'AC-5 hostile stored next %j → /',
    async (next) => {
      state.jar.set('sannidhi_next', next);
      const to = location(await GET(request('?token_hash=abc123&type=email')));
      expect(to.origin).toBe(ORIGIN);
      expect(to.pathname + to.search).toBe('/');
    },
  );

  it('AC-5 a next query parameter is ignored', async () => {
    const to = location(await GET(request('?token_hash=abc123&type=email&next=https%3A%2F%2Fevil.example')));
    expect(to.origin).toBe(ORIGIN);
    expect(to.pathname + to.search).toBe('/');
  });

  it.each([
    ['', 'no parameters'],
    ['?type=email', 'no token_hash'],
    ['?token_hash=abc123', 'no type'],
    ['?token_hash=abc123&type=recovery', 'type recovery'],
    ['?token_hash=abc123&type=invite', 'type invite'],
    ['?token_hash=abc123&type=email_change', 'type email_change'],
  ])('AC-3 %s (%s) → /sign-in?error=link_invalid without verifying', async (query) => {
    const res = await GET(request(query));
    expect(res.status).toBe(303);
    const to = location(res);
    expect(to.pathname).toBe('/sign-in');
    expect(to.searchParams.get('error')).toBe('link_invalid');
    expect(client.auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('AC-3 an expired or used link → /sign-in?error=link_invalid, no flash', async () => {
    client.auth.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: new AuthApiError('Email link is invalid or has expired', 403, 'otp_expired'),
    });
    const res = await GET(request('?token_hash=used&type=email'));
    expect(res.status).toBe(303);
    const to = location(res);
    expect(to.pathname).toBe('/sign-in');
    expect(to.searchParams.get('error')).toBe('link_invalid');
    expect(flashSet(res)).toBe(false);
  });
});
