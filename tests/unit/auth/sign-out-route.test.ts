// Review fix — POST /auth/sign-out checks Origin (NFR-S5, same contract as /api/v1/** via assertSameOrigin).
// Contract ('@/app/auth/sign-out/route'): export async function POST(request: NextRequest): Promise<Response>
//   - Origin ≠ origin of NEXT_PUBLIC_SITE_URL (or missing) → 403 { error: { code: 'FORBIDDEN_ORIGIN', message } },
//     the session is not ended and no flash cookie is set
//   - same-origin POST → unchanged: endSession() ok → 303 to '/'
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SITE = 'http://localhost:3000';

const state = vi.hoisted(() => ({
  ops: [] as { op: 'set' | 'delete'; name: string; value?: string }[],
  endSession: vi.fn(async () => true),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/server/auth/sign-out', () => ({ endSession: state.endSession }));
vi.mock('next/headers', () => {
  const store = {
    get: () => undefined,
    getAll: () => [],
    has: () => false,
    set: (...args: unknown[]) => {
      const [a, b] = args;
      const o = (typeof a === 'object' && a ? a : { name: a, value: b }) as { name: string; value?: unknown };
      state.ops.push({ op: 'set', name: o.name, value: String(o.value ?? '') });
      return store;
    },
    delete: (a: unknown) => {
      state.ops.push({ op: 'delete', name: typeof a === 'string' ? a : (a as { name: string }).name });
      return store;
    },
  };
  return { cookies: vi.fn(async () => store), headers: vi.fn(async () => new Headers()) };
});

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', SITE);
  state.ops.length = 0;
  state.endSession.mockReset();
  state.endSession.mockResolvedValue(true);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const { POST } = await import('@/app/auth/sign-out/route');

function post(origin: string | null): NextRequest {
  const headers = new Headers({ referer: `${SITE}/account` });
  if (origin !== null) headers.set('origin', origin);
  return new NextRequest(`${SITE}/auth/sign-out`, { method: 'POST', headers });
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

describe('POST /auth/sign-out origin check (NFR-S5)', () => {
  it('NFR-S5 a cross-origin POST gets 403 FORBIDDEN_ORIGIN, keeps the session and sets no flash cookie', async () => {
    const res = await POST(post('https://evil.example'));
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('FORBIDDEN_ORIGIN');
    expect(body.error.message.trim().length).toBeGreaterThan(0);
    expect(state.endSession).not.toHaveBeenCalled();
    expect(flashSet(res)).toBe(false);
  });

  it('NFR-S5 a POST with no Origin header is refused the same way (fails closed)', async () => {
    const res = await POST(post(null));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('FORBIDDEN_ORIGIN');
    expect(state.endSession).not.toHaveBeenCalled();
    expect(flashSet(res)).toBe(false);
  });

  it('AC-6 a same-origin POST still signs out and redirects 303 to /', async () => {
    const res = await POST(post(SITE));
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get('location')!, SITE).pathname).toBe('/');
    expect(state.endSession).toHaveBeenCalledTimes(1);
  });
});
