// Step 11 — sign-in server actions, sign-out action and the signed-in redirect (AC-1, AC-2, AC-4, AC-5,
// AC-6, AC-38; FR-1–FR-3; C5; NFR-S6).
// Contracts:
//   '@/app/(auth)/sign-in/actions' ('use server'):
//     requestOtp(prev, formData{ email, next? }) → { ok: true } | { error: { code, message, fieldErrors? } }
//       - signed-in caller (auth.getClaims() has a user) → redirect('/') and NO signInWithOtp call (AC-38)
//       - malformed email → { error: { code: 'VALIDATION_FAILED', fieldErrors: { email: <invalidEmail> } } }, no auth call
//       - otherwise signInWithOtp({ email: <trimmed, lower-cased>, options: { shouldCreateUser: true, … } })
//       - success → exactly { ok: true } for any email (known or new: no account probing, AC-1)
//       - Supabase 429 → { error: { code: 'RATE_LIMITED', message: messages.signIn.errors.rateLimited } }
//       - other Supabase error → { error: { code: 'INTERNAL', message: messages.signIn.errors.server } }
//       - stores safeNext(next) in cookie `sannidhi_next` (httpOnly, SameSite=Lax, maxAge 600, path '/') (FR-2)
//     verifyOtp(prev, formData{ email, token }) → redirects on success, else { error: { code, message, fieldErrors? } }
//       - token not 6 digits → fieldErrors.token = messages.signIn.errors.codeFormat, no auth call
//       - auth.verifyOtp({ email, token, type: 'email' })
//       - wrong or expired code → messages.signIn.errors.codeInvalid (one message, C5); no redirect
//       - Supabase 429 → RATE_LIMITED
//       - success → reads + clears `sannidhi_next`, redirect(safeNext(value)), sets one-shot `sannidhi_flash`
//   '@/app/(auth)/actions': signOut()
//       - auth.signOut({ scope: 'local' }) — this device only, so e2e sign-out tests never kill the shared
//         fixture sessions; global teardown revokes everything (zero-growth rule 3)
//       - success → sets `sannidhi_flash`, redirect('/'); failure → returns an error carrying
//         messages.toast.signOutFailed and does not redirect (Part B §5)
//   '@/app/(auth)/sign-in/page' default export (server component, props { searchParams: Promise<{ next?, error? }> }):
//       - signed in → redirect('/') (307) before rendering, never calls signInWithOtp (AC-38)
// Cookies go through `cookies()` from next/headers; redirects through `redirect()` from next/navigation (not caught).
import { AuthApiError } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';

type CookieOp = { op: 'set' | 'delete'; name: string; value?: string; options?: Record<string, unknown> };

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string; email?: string },
  jar: new Map<string, string>(),
  ops: [] as { op: 'set' | 'delete'; name: string; value?: string; options?: Record<string, unknown> }[],
}));

const client = vi.hoisted(() => ({
  auth: {
    getClaims: vi.fn(),
    getSession: vi.fn(),
    getUser: vi.fn(),
    signInWithOtp: vi.fn(),
    verifyOtp: vi.fn(),
    signOut: vi.fn(),
  },
  from: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/server/supabase/server', () => ({ createClient: vi.fn(async () => client) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/navigation', () => {
  // Shaped like Next's own errors so isRedirectError()/unstable_rethrow() treat them as control flow.
  const redirect = vi.fn((url: string) => {
    throw Object.assign(new Error(`NEXT_REDIRECT:${url}`), { digest: `NEXT_REDIRECT;replace;${url};307;` });
  });
  const forbidden = vi.fn(() => {
    throw Object.assign(new Error('NEXT_FORBIDDEN'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
  });
  const notFound = vi.fn(() => {
    throw Object.assign(new Error('NEXT_NOT_FOUND'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
  });
  const unstable_rethrow = (e: unknown) => {
    const d = (e as { digest?: unknown } | null)?.digest;
    if (typeof d === 'string' && d.startsWith('NEXT_')) throw e;
  };
  return { redirect, permanentRedirect: redirect, forbidden, notFound, unstable_rethrow, RedirectType: { push: 'push', replace: 'replace' } };
});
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
  return {
    cookies: vi.fn(async () => store),
    headers: vi.fn(async () => new Headers({ origin: 'http://127.0.0.1:3000', host: '127.0.0.1:3000' })),
  };
});

const { redirect } = await import('next/navigation');
const actions = await import('@/app/(auth)/sign-in/actions');
const { signOut } = await import('@/app/(auth)/actions');

const USER = { sub: '11111111-1111-4111-8111-111111111111', email: 'e2e-customer@sannidhi.test' };

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

function lastSet(name: string): CookieOp | undefined {
  return [...state.ops].reverse().find((o) => o.op === 'set' && o.name === name);
}

/** Cleared = deleted, or overwritten empty / already expired. */
function cleared(name: string): boolean {
  const last = [...state.ops].reverse().find((o) => o.name === name);
  if (!last) return false;
  if (last.op === 'delete') return true;
  const maxAge = last.options?.maxAge;
  const expires = last.options?.expires;
  return last.value === '' || maxAge === 0 || (expires instanceof Date && expires.getTime() <= Date.now());
}

function fieldMessages(res: unknown, field: string): string[] {
  const fe = (res as { error?: { fieldErrors?: Record<string, unknown> } })?.error?.fieldErrors?.[field];
  if (fe == null) return [];
  return (Array.isArray(fe) ? fe : [fe]).map(String);
}

async function redirectTarget(p: Promise<unknown>): Promise<string> {
  const err = await p.then(
    () => {
      throw new Error('expected a redirect');
    },
    (e: unknown) => e,
  );
  const m = /^NEXT_REDIRECT:(.*)$/.exec((err as Error).message);
  if (!m) throw err;
  return m[1];
}

const logSpies: ReturnType<typeof vi.spyOn>[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  state.claims = null;
  state.jar = new Map();
  state.ops = [];
  client.auth.getClaims.mockImplementation(async () =>
    state.claims ? { data: { claims: state.claims, header: {}, signature: new Uint8Array() }, error: null } : { data: null, error: null },
  );
  client.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  client.auth.signInWithOtp.mockResolvedValue({ data: { user: null, session: null }, error: null });
  client.auth.verifyOtp.mockResolvedValue({ data: { user: { id: USER.sub }, session: { access_token: 'x' } }, error: null });
  client.auth.signOut.mockResolvedValue({ error: null });
  client.from.mockImplementation(() => {
    throw new Error('sign-in actions must not query tables');
  });
  for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) logSpies.push(vi.spyOn(console, m).mockImplementation(() => {}));
});

afterEach(() => {
  logSpies.splice(0).forEach((s) => s.mockRestore());
});

function loggedText(): string {
  return logSpies.flatMap((s) => s.mock.calls.flat()).map((a) => (typeof a === 'string' ? a : JSON.stringify(a) ?? String(a))).join('\n');
}

describe('requestOtp (AC-1, AC-4, FR-1, FR-2)', () => {
  it('AC-1 sends the code with shouldCreateUser: true for a trimmed, lower-cased email', async () => {
    const res = await actions.requestOtp(undefined as never, form({ email: '  E2E-Customer@Sannidhi.TEST ' }));
    expect(res).toEqual({ ok: true });
    expect(client.auth.signInWithOtp).toHaveBeenCalledTimes(1);
    expect(client.auth.signInWithOtp).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'e2e-customer@sannidhi.test', options: expect.objectContaining({ shouldCreateUser: true }) }),
    );
  });

  it('AC-1 known and unknown emails get the identical response (no account probing)', async () => {
    const known = await actions.requestOtp(undefined as never, form({ email: 'e2e-customer@sannidhi.test' }));
    const unknown = await actions.requestOtp(undefined as never, form({ email: 'nobody-yet@sannidhi.test' }));
    expect(known).toEqual(unknown);
    expect(known).toEqual({ ok: true });
  });

  it.each(['', 'not-an-email', 'name@', '@sannidhi.test', `${'a'.repeat(250)}@sannidhi.test`])(
    'AC-4 malformed email %j → field error and no auth request',
    async (email) => {
      const res = await actions.requestOtp(undefined as never, form({ email }));
      expect(res).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
      expect(fieldMessages(res, 'email')).toContain(messages.signIn.errors.invalidEmail);
      expect(client.auth.signInWithOtp).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['over_email_send_rate_limit', 429],
    ['over_request_rate_limit', 429],
  ])('AC-4 Supabase rate limit (%s) → RATE_LIMITED with the wait message', async (code, status) => {
    client.auth.signInWithOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: new AuthApiError('For security purposes, you can only request this after 60 seconds.', status, code),
    });
    const res = await actions.requestOtp(undefined as never, form({ email: 'e2e-customer@sannidhi.test' }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'RATE_LIMITED', message: messages.signIn.errors.rateLimited }) });
  });

  it('AC-4 any other Supabase failure → generic server message, no internal detail', async () => {
    client.auth.signInWithOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: new AuthApiError('Error sending magic link email: smtp 550 relay denied', 500, 'unexpected_failure'),
    });
    const res = await actions.requestOtp(undefined as never, form({ email: 'e2e-customer@sannidhi.test' }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'INTERNAL', message: messages.signIn.errors.server }) });
    expect(JSON.stringify(res)).not.toMatch(/smtp|relay/);
  });

  it('FR-2 stores a safe `next` in an httpOnly, SameSite=Lax, 10-minute cookie sannidhi_next', async () => {
    await actions.requestOtp(undefined as never, form({ email: 'e2e-store-admin@sannidhi.test', next: '/admin/staff' }));
    const c = lastSet('sannidhi_next');
    expect(c?.value).toBe('/admin/staff');
    expect(c?.options).toMatchObject({ httpOnly: true, maxAge: 600 });
    expect(String(c?.options?.sameSite).toLowerCase()).toBe('lax');
    expect(c?.options?.path ?? '/').toBe('/');
  });

  it.each(['https://evil.example', '//evil.example', '/\\evil.example', 'evil.example', 'javascript:alert(1)'])(
    'AC-5 hostile next %j is never stored',
    async (next) => {
      await actions.requestOtp(undefined as never, form({ email: 'e2e-customer@sannidhi.test', next }));
      const c = lastSet('sannidhi_next');
      if (c) expect(c.value).toBe('/');
    },
  );

  it('NFR-S6 logs never contain the email address', async () => {
    client.auth.signInWithOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: new AuthApiError('boom', 500, 'unexpected_failure'),
    });
    await actions.requestOtp(undefined as never, form({ email: 'e2e-customer@sannidhi.test' }));
    expect(loggedText()).not.toContain('e2e-customer@sannidhi.test');
  });

  it('AC-38 a signed-in caller is sent to / and no code is sent', async () => {
    state.claims = USER;
    expect(await redirectTarget(actions.requestOtp(undefined as never, form({ email: USER.email, next: '/admin' })))).toBe('/');
    expect(client.auth.signInWithOtp).not.toHaveBeenCalled();
  });
});

describe('verifyOtp (AC-2, AC-4, AC-5, C5)', () => {
  const EMAIL = 'e2e-customer@sannidhi.test';

  it.each(['', '12345', '1234567', '12a456', ' 12 34 '])('AC-4 code %j that is not 6 digits → format error, no auth call', async (token) => {
    const res = await actions.verifyOtp(undefined as never, form({ email: EMAIL, token }));
    expect(fieldMessages(res, 'token')).toContain(messages.signIn.errors.codeFormat);
    expect(client.auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('AC-2 verifies with type "email" and redirects to the stored next', async () => {
    state.jar.set('sannidhi_next', '/admin/staff');
    expect(await redirectTarget(actions.verifyOtp(undefined as never, form({ email: ' E2E-Customer@sannidhi.test', token: '123456' })))).toBe(
      '/admin/staff',
    );
    expect(client.auth.verifyOtp).toHaveBeenCalledWith({ email: EMAIL, token: '123456', type: 'email' });
  });

  it('AC-2 clears sannidhi_next and sets the one-shot sannidhi_flash on success', async () => {
    state.jar.set('sannidhi_next', '/admin');
    await redirectTarget(actions.verifyOtp(undefined as never, form({ email: EMAIL, token: '123456' })));
    expect(cleared('sannidhi_next')).toBe(true);
    expect(lastSet('sannidhi_flash')?.value).toBeTruthy();
  });

  it('AC-2 with no stored next the user lands on /', async () => {
    expect(await redirectTarget(actions.verifyOtp(undefined as never, form({ email: EMAIL, token: '123456' })))).toBe('/');
  });

  it.each(['https://evil.example', '//evil.example', '/\\evil.example', '%2F%2Fevil.example'])(
    'AC-5 a hostile stored next %j becomes /',
    async (next) => {
      state.jar.set('sannidhi_next', next);
      expect(await redirectTarget(actions.verifyOtp(undefined as never, form({ email: EMAIL, token: '123456' })))).toBe('/');
    },
  );

  it.each([
    ['otp_expired', 403, 'Token has expired or is invalid'],
    ['invalid_credentials', 400, 'Invalid login credentials'],
  ])('C5 wrong or expired code (%s) → the one message, no redirect, no flash', async (code, status, msg) => {
    client.auth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: new AuthApiError(msg, status, code) });
    const res = await actions.verifyOtp(undefined as never, form({ email: EMAIL, token: '000000' }));
    expect(JSON.stringify(res)).toContain(messages.signIn.errors.codeInvalid);
    expect(JSON.stringify(res)).not.toContain(msg);
    expect(redirect).not.toHaveBeenCalled();
    expect(lastSet('sannidhi_flash')).toBeUndefined();
  });

  it('AC-4 Supabase rate limit on verify → RATE_LIMITED', async () => {
    client.auth.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: new AuthApiError('Request rate limit reached', 429, 'over_request_rate_limit'),
    });
    const res = await actions.verifyOtp(undefined as never, form({ email: EMAIL, token: '123456' }));
    expect(res).toEqual({ error: expect.objectContaining({ code: 'RATE_LIMITED', message: messages.signIn.errors.rateLimited }) });
  });

  it('NFR-S6 logs never contain the email or the code', async () => {
    client.auth.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: new AuthApiError('boom', 500, 'unexpected_failure'),
    });
    await actions.verifyOtp(undefined as never, form({ email: EMAIL, token: '424242' }));
    const logged = loggedText();
    expect(logged).not.toContain(EMAIL);
    expect(logged).not.toContain('424242');
  });
});

describe('signOut (AC-6, FR-3)', () => {
  it('AC-6 signs out this session only, sets the flash and redirects to /', async () => {
    state.claims = USER;
    expect(await redirectTarget(signOut())).toBe('/');
    expect(client.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(lastSet('sannidhi_flash')?.value).toBeTruthy();
  });

  it('Part B §5 a failed sign-out returns the "Couldn\'t sign you out" error and stays put', async () => {
    state.claims = USER;
    client.auth.signOut.mockResolvedValue({ error: new AuthApiError('network', 500, 'unexpected_failure') });
    const res = await signOut();
    expect(redirect).not.toHaveBeenCalled();
    expect(JSON.stringify(res)).toContain(messages.toast.signOutFailed);
  });
});

describe('sign-in page (AC-38, C7)', () => {
  it('AC-38 a signed-in visitor is redirected to / (next ignored) before any code is sent', async () => {
    state.claims = USER;
    const { default: SignInPage } = await import('@/app/(auth)/sign-in/page');
    const target = await redirectTarget(
      Promise.resolve().then(() => SignInPage({ searchParams: Promise.resolve({ next: '/admin/staff' }) } as never)),
    );
    expect(target).toBe('/');
    expect(client.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('AC-38 a signed-out visitor gets the form (no redirect)', async () => {
    const { default: SignInPage } = await import('@/app/(auth)/sign-in/page');
    await expect(SignInPage({ searchParams: Promise.resolve({ next: '/admin' }) } as never)).resolves.toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe('resend countdown source (plan step 11)', () => {
  it('AC-4 OTP_RESEND_SECONDS is a server-only setting documented in .env.example (never NEXT_PUBLIC_)', async () => {
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = new URL('../../..', import.meta.url).pathname;
    expect(readFileSync(join(root, '.env.example'), 'utf8')).toMatch(/^#?\s*OTP_RESEND_SECONDS=/m);
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
    const hits = walk(join(root, 'src')).filter((f) => /NEXT_PUBLIC_OTP/.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
    const read = walk(join(root, 'src')).filter((f) => /OTP_RESEND_SECONDS/.test(readFileSync(f, 'utf8')));
    expect(read.length, 'some server module reads OTP_RESEND_SECONDS').toBeGreaterThan(0);
  });
});
