// Step 9 — same-origin check for mutating /api/v1/** requests (NFR-S5).
// Contract ('@/server/http/origin'): `export function assertSameOrigin(req: Request): void`
// Passes when the request's Origin header equals the origin of NEXT_PUBLIC_SITE_URL (scheme + host + port);
// otherwise throws AppError('FORBIDDEN_ORIGIN', 403, …). Missing/'null' Origin or an unset site URL → throws
// (fails closed). The env var may be read at import time or call time (the test re-imports per value).
import { afterEach, describe, expect, it, vi } from 'vitest';

async function load(siteUrl: string | undefined) {
  vi.resetModules();
  if (siteUrl === undefined) vi.stubEnv('NEXT_PUBLIC_SITE_URL', undefined as unknown as string);
  else vi.stubEnv('NEXT_PUBLIC_SITE_URL', siteUrl);
  const { assertSameOrigin } = await import('@/server/http/origin');
  const { AppError } = await import('@/server/http/errors');
  return { assertSameOrigin, AppError };
}

const post = (origin: string | null) =>
  new Request('https://dev.sannidhi.test/api/v1/admin/staff-roles', {
    method: 'POST',
    headers: origin === null ? {} : { origin },
  });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('assertSameOrigin (NFR-S5)', () => {
  it('NFR-S5 accepts the site origin', async () => {
    const { assertSameOrigin } = await load('https://dev.sannidhi.test');
    expect(() => assertSameOrigin(post('https://dev.sannidhi.test'))).not.toThrow();
  });

  it('NFR-S5 compares origins, so a trailing slash or path on the site URL is fine', async () => {
    const { assertSameOrigin } = await load('https://dev.sannidhi.test/');
    expect(() => assertSameOrigin(post('https://dev.sannidhi.test'))).not.toThrow();
  });

  it('NFR-S5 local dev origin with a port', async () => {
    const { assertSameOrigin } = await load('http://127.0.0.1:3000');
    expect(() => assertSameOrigin(post('http://127.0.0.1:3000'))).not.toThrow();
    expect(() => assertSameOrigin(post('http://127.0.0.1:3001'))).toThrow();
    expect(() => assertSameOrigin(post('http://localhost:3000'))).toThrow();
  });

  it.each([
    ['another site', 'https://evil.example'],
    ['a look-alike suffix', 'https://dev.sannidhi.test.evil.example'],
    ['a different scheme', 'http://dev.sannidhi.test'],
    ['a different port', 'https://dev.sannidhi.test:8443'],
    ['a subdomain', 'https://x.dev.sannidhi.test'],
    ['the opaque null origin', 'null'],
  ])('NFR-S5 rejects %s with 403 FORBIDDEN_ORIGIN', async (_label, origin) => {
    const { assertSameOrigin, AppError } = await load('https://dev.sannidhi.test');
    let caught: unknown;
    try {
      assertSameOrigin(post(origin));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(AppError);
    expect(caught).toMatchObject({ code: 'FORBIDDEN_ORIGIN', status: 403 });
  });

  it('NFR-S5 rejects a request with no Origin header', async () => {
    const { assertSameOrigin } = await load('https://dev.sannidhi.test');
    expect(() => assertSameOrigin(post(null))).toThrow(expect.objectContaining({ code: 'FORBIDDEN_ORIGIN', status: 403 }));
  });

  it('NFR-S5 fails closed when NEXT_PUBLIC_SITE_URL is not set', async () => {
    let caught: unknown;
    try {
      const { assertSameOrigin } = await load(undefined);
      assertSameOrigin(post('https://dev.sannidhi.test'));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeDefined();
  });
});
