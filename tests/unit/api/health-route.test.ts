// Step 15 — GET /api/v1/health (spec §5.2, FR-9, AC-34, AC-35). Public, read-only, no auth.
// Contract ('@/app/api/v1/health/route' export GET(req?: Request)):
//   db probe = rpc('health') with the anon/publishable key (no service-role key); 'ok' → db 'ok'.
//   200 { status: 'ok', db: 'ok', version } — version = VERCEL_GIT_COMMIT_SHA, or 'local' when unset.
//   Probe error, throw or unexpected value → 503 with db 'down' (status not 'ok'); no error text leaks.
//   Every response: Cache-Control contains no-store; never calls auth.getClaims/getSession (no session needed).
// Every way the route could build a Supabase client is mocked onto one fake, so it may use the cookie
// server client or a plain anon client.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(() => {
    throw new Error('health must use rpc("health"), not table reads');
  }),
  auth: {
    getClaims: vi.fn(async () => ({ data: null, error: null })),
    getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
    getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
  },
}));
const keysSeen = vi.hoisted(() => [] as string[]);

vi.mock('server-only', () => ({}));
vi.mock('@/server/supabase/server', () => ({ createClient: vi.fn(async () => fake) }));
vi.mock('@supabase/supabase-js', async (orig) => ({
  ...(await orig<typeof import('@supabase/supabase-js')>()),
  createClient: vi.fn((_url: string, key: string) => {
    keysSeen.push(key);
    return fake;
  }),
}));
vi.mock('@supabase/ssr', async (orig) => ({
  ...(await orig<typeof import('@supabase/ssr')>()),
  createServerClient: vi.fn((_url: string, key: string) => {
    keysSeen.push(key);
    return fake;
  }),
}));
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

const SERVICE_KEY = ['svc', 'role', 'key', 'for', 'tests'].join('-');
const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: ['anon', 'key', 'for', 'tests'].join('-'),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ['anon', 'key', 'for', 'tests'].join('-'),
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  SUPABASE_SECRET_KEY: SERVICE_KEY,
};
const saved: Record<string, string | undefined> = {};

const { GET } = await import('@/app/api/v1/health/route');
const call = () => (GET as (req?: Request) => Promise<Response>)(new Request('http://127.0.0.1:3000/api/v1/health'));

beforeEach(() => {
  vi.clearAllMocks();
  keysSeen.length = 0;
  for (const [k, v] of Object.entries({ ...ENV, VERCEL_GIT_COMMIT_SHA: undefined })) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fake.rpc.mockResolvedValue({ data: 'ok', error: null });
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('GET /api/v1/health (FR-9)', () => {
  it('AC-34 200 { status: "ok", db: "ok", version } when rpc("health") answers ok', async () => {
    process.env.VERCEL_GIT_COMMIT_SHA = 'abc1234def5678';
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok', db: 'ok', version: 'abc1234def5678' });
    expect(fake.rpc).toHaveBeenCalledWith('health');
  });

  it('FR-9 version is "local" when VERCEL_GIT_COMMIT_SHA is unset', async () => {
    const res = await call();
    expect((await res.json()).version).toBe('local');
  });

  it('FR-9 Cache-Control: no-store (a cached "ok" would hide an outage)', async () => {
    expect((await call()).headers.get('cache-control') ?? '').toMatch(/no-store/);
  });

  it('FR-9 503 with db "down" when the probe returns an error; no database text leaks', async () => {
    fake.rpc.mockResolvedValueOnce({ data: null, error: { code: '08006', message: 'connection to 10.0.0.5 failed', details: null, hint: null } });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await call();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.db).toBe('down');
    expect(body.status).not.toBe('ok');
    expect(typeof body.version).toBe('string');
    expect(JSON.stringify(body)).not.toContain('10.0.0.5');
    expect(res.headers.get('cache-control') ?? '').toMatch(/no-store/);
    spy.mockRestore();
  });

  it('FR-9 503 when the probe throws (network down)', async () => {
    fake.rpc.mockRejectedValueOnce(new Error('fetch failed'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await call();
    expect(res.status).toBe(503);
    expect((await res.json()).db).toBe('down');
    spy.mockRestore();
  });

  it('FR-9 503 when the probe answers something other than "ok"', async () => {
    fake.rpc.mockResolvedValueOnce({ data: null, error: null });
    expect((await call()).status).toBe(503);
  });

  it('NFR-S3 never uses the service-role key; needs no session', async () => {
    await call();
    expect(keysSeen).not.toContain(SERVICE_KEY);
    expect(fake.auth.getSession).not.toHaveBeenCalled();
  });
});
