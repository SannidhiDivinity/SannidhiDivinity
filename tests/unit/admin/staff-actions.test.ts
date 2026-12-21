// Step 14 — Staff & roles server actions (spec §5.3, Part B §7, AC-15–AC-21, C3, C4). The Supabase client is
// mocked so the REAL requireRole('staff') runs; the service is mocked (its behaviour has its own tests).
// Contract ('@/app/admin/staff/actions', 'use server'):
//   grantStaffRoleAction(prev, formData{ email, role }) / revokeStaffRoleAction(prev, formData{ id, reason })
//   → StaffActionResult = { ok: true; created?: boolean; message: string }
//                       | { error: { code: string; message: string; fieldErrors?: { email?, role?, reason? } } }
//   - requireRole('staff') runs first: anon → redirect to sign-in, no store_admin → forbidden(); service untouched.
//   - grant: invalid email → fieldErrors.email has messages.staff.errors.invalidEmail; no/unknown role →
//     fieldErrors.role has messages.staff.errors.chooseRole; USER_NOT_FOUND → fieldErrors.email has
//     messages.staff.errors.userNotFound (AC-17 text, inline under the email field).
//     created → { ok, created: true, message: messages.staff.granted(<role label>, <email>) } + revalidatePath('/admin/staff');
//     already held (C4) → { ok, created: false, message: messages.staff.alreadyHolds(<email>, <role label>) } — an
//     info note, not an error.
//   - revoke: reason < 5 chars after trim → fieldErrors.reason has messages.staff.errors.reasonTooShort, no service call;
//     ok → { ok: true, message } + revalidatePath('/admin/staff'); LAST_STORE_ADMIN → error with
//     messages.staff.errors.lastAdmin; NOT_FOUND → error code NOT_FOUND.
//   - any other failure → error with messages.staff.errors.server ("Nothing was changed"); never raw DB text.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import { staffCopy } from '../../fixtures/staff-copy';

const state = vi.hoisted(() => ({ claims: null as null | { sub: string; email?: string }, roles: [] as string[] }));
const client = vi.hoisted(() => ({
  auth: { getClaims: vi.fn(), getSession: vi.fn(), getUser: vi.fn() },
  from: vi.fn(),
  rpc: vi.fn(),
}));
const service = vi.hoisted(() => ({
  listStaffRoles: vi.fn(),
  listRecentRoleAudit: vi.fn(),
  grantStaffRole: vi.fn(),
  revokeStaffRole: vi.fn(),
}));

function rolesQuery() {
  const result = { data: state.roles.map((role) => ({ role })), error: null };
  const proxy: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'then') return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result).then(res, rej);
        return () => proxy;
      },
    },
  );
  return proxy;
}

vi.mock('server-only', () => ({}));
vi.mock('@/server/supabase/server', () => ({ createClient: vi.fn(async () => client) }));
vi.mock('@/server/services/staff-roles', () => service);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error(`NEXT_REDIRECT:${url}`), { digest: `NEXT_REDIRECT;replace;${url};307;` });
  }),
  forbidden: vi.fn(() => {
    throw Object.assign(new Error('NEXT_FORBIDDEN'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
  }),
  notFound: vi.fn(() => {
    throw Object.assign(new Error('NEXT_NOT_FOUND'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
  }),
}));
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers({ origin: 'http://127.0.0.1:3000', host: '127.0.0.1:3000' })),
}));

const { revalidatePath } = await import('next/cache');
const actions = await import('@/app/admin/staff/actions');
const { AppError } = await import('@/server/http/errors');

const SA = { sub: '10000000-0000-4000-8000-000000000001', email: 'e2e-store-admin@sannidhi.test' };
const TARGET = 'e2e-grant-target-0@sannidhi.test';
const ROLE_ID = '20000000-0000-4000-8000-000000000002';
const DTO = {
  id: ROLE_ID,
  userId: '10000000-0000-4000-8000-000000000003',
  email: TARGET,
  displayName: null,
  role: 'inventory_operator',
  grantedAt: '2026-12-20T00:00:00.000Z',
  grantedByEmail: SA.email,
};

type Result = { ok?: true; created?: boolean; message?: string; error?: { code: string; message: string; fieldErrors?: Record<string, unknown> } };

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}
const grant = (f: Record<string, string>) => actions.grantStaffRoleAction(undefined as never, form(f)) as Promise<Result>;
const revoke = (f: Record<string, string>) => actions.revokeStaffRoleAction(undefined as never, form(f)) as Promise<Result>;

async function outcome(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return 'returned';
  } catch (e) {
    const msg = (e as Error).message;
    if (msg.startsWith('NEXT_REDIRECT:')) return 'redirect';
    if (msg === 'NEXT_FORBIDDEN') return 'forbidden';
    throw e;
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_SITE_URL = 'http://127.0.0.1:3000';
  state.claims = SA;
  state.roles = ['store_admin'];
  client.auth.getClaims.mockImplementation(async () =>
    state.claims ? { data: { claims: state.claims, header: {}, signature: new Uint8Array() }, error: null } : { data: null, error: null },
  );
  client.auth.getSession.mockRejectedValue(new Error('getSession must not be used (NFR-P2)'));
  client.from.mockImplementation(() => rolesQuery());
  service.grantStaffRole.mockResolvedValue({ row: DTO, created: true });
  service.revokeStaffRole.mockResolvedValue(undefined);
});

describe('access (AC-14: actions check the role themselves)', () => {
  it('AC-10 anon → redirected to sign-in; nothing granted or revoked', async () => {
    state.claims = null;
    state.roles = [];
    expect(await outcome(() => grant({ email: TARGET, role: 'inventory_operator' }))).toBe('redirect');
    expect(await outcome(() => revoke({ id: ROLE_ID, reason: 'Left the store team' }))).toBe('redirect');
    expect(service.grantStaffRole).not.toHaveBeenCalled();
    expect(service.revokeStaffRole).not.toHaveBeenCalled();
  });

  for (const role of ['inventory_operator', 'fulfilment_operator', 'priest_coordinator', 'prohithar']) {
    it(`AC-22 ${role} → forbidden; nothing granted or revoked`, async () => {
      state.roles = [role];
      expect(await outcome(() => grant({ email: TARGET, role: 'store_admin' }))).toBe('forbidden');
      expect(await outcome(() => revoke({ id: ROLE_ID, reason: 'Left the store team' }))).toBe('forbidden');
      expect(service.grantStaffRole).not.toHaveBeenCalled();
      expect(service.revokeStaffRole).not.toHaveBeenCalled();
    });
  }

  it('AC-11 customer (no role) → forbidden', async () => {
    state.roles = [];
    expect(await outcome(() => grant({ email: TARGET, role: 'store_admin' }))).toBe('forbidden');
  });
});

describe('grantStaffRoleAction (AC-16–AC-19, C4)', () => {
  it('AC-16 grants with the caller as actor, revalidates /admin/staff and returns the success toast text', async () => {
    const r = await grant({ email: `  ${TARGET.toUpperCase()} `, role: 'inventory_operator' });
    expect(service.grantStaffRole).toHaveBeenCalledTimes(1);
    const [db, actor, input] = service.grantStaffRole.mock.calls[0];
    expect(db).toBe(client);
    expect(actor).toBe(SA.sub);
    expect(input).toEqual({ email: TARGET, role: 'inventory_operator' });
    expect(r).toEqual({ ok: true, created: true, message: staffCopy.granted(messages.staff.roles.inventory_operator, TARGET) });
    expect(revalidatePath).toHaveBeenCalledWith('/admin/staff');
  });

  it('C4 already held → ok with created: false and the info note (not an error)', async () => {
    service.grantStaffRole.mockResolvedValueOnce({ row: DTO, created: false });
    const r = await grant({ email: TARGET, role: 'inventory_operator' });
    expect(r.error).toBeUndefined();
    expect(r).toEqual({ ok: true, created: false, message: staffCopy.alreadyHolds(TARGET, messages.staff.roles.inventory_operator) });
  });

  it('A11Y-10 invalid email → fieldErrors.email with the inline copy; nothing granted', async () => {
    const r = await grant({ email: 'not-an-email', role: 'inventory_operator' });
    expect(r.error?.code).toBe('VALIDATION_FAILED');
    expect(r.error?.fieldErrors?.email).toContain(messages.staff.errors.invalidEmail);
    expect(service.grantStaffRole).not.toHaveBeenCalled();
  });

  it('Part B §7 no role chosen → fieldErrors.role "Choose a role."', async () => {
    const r = await grant({ email: TARGET, role: '' });
    expect(r.error?.fieldErrors?.role).toContain(messages.staff.errors.chooseRole);
    expect(service.grantStaffRole).not.toHaveBeenCalled();
  });

  it('AC-19 a role outside the five → fieldErrors.role', async () => {
    const r = await grant({ email: TARGET, role: 'superuser' });
    expect(r.error?.fieldErrors?.role).toContain(messages.staff.errors.chooseRole);
  });

  it('AC-17 no account → inline error under the email field with the AC text', async () => {
    service.grantStaffRole.mockRejectedValueOnce(new AppError('USER_NOT_FOUND', 404, messages.staff.errors.userNotFound));
    const r = await grant({ email: 'e2e-nobody@sannidhi.test', role: 'prohithar' });
    expect(r.error?.code).toBe('USER_NOT_FOUND');
    expect(r.error?.fieldErrors?.email).toContain(messages.staff.errors.userNotFound);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('Part B §7 an unexpected failure → "Couldn\'t save the change. Nothing was changed. Try again."', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    service.grantStaffRole.mockRejectedValueOnce(new Error('socket hang up'));
    const r = await grant({ email: TARGET, role: 'prohithar' });
    expect(r.error?.message).toBe(messages.staff.errors.server);
    expect(JSON.stringify(r)).not.toContain('socket hang up');
    spy.mockRestore();
  });
});

describe('revokeStaffRoleAction (AC-20, AC-21, C3)', () => {
  it('AC-20 revokes with the trimmed reason, revalidates /admin/staff, returns a message', async () => {
    const r = await revoke({ id: ROLE_ID, reason: '  Left the store team ' });
    expect(service.revokeStaffRole).toHaveBeenCalledWith(client, ROLE_ID, 'Left the store team');
    expect(r.ok).toBe(true);
    expect(typeof r.message).toBe('string');
    expect(revalidatePath).toHaveBeenCalledWith('/admin/staff');
  });

  for (const reason of ['', 'abcd', '      ']) {
    it(`C3 reason ${JSON.stringify(reason)} → fieldErrors.reason "Enter a reason of at least 5 characters."; nothing revoked`, async () => {
      const r = await revoke({ id: ROLE_ID, reason });
      expect(r.error?.fieldErrors?.reason).toContain(messages.staff.errors.reasonTooShort);
      expect(service.revokeStaffRole).not.toHaveBeenCalled();
    });
  }

  it('§5.2 an id that is not a uuid → VALIDATION_FAILED; nothing revoked', async () => {
    const r = await revoke({ id: '42', reason: 'Left the store team' });
    expect(r.error?.code).toBe('VALIDATION_FAILED');
    expect(service.revokeStaffRole).not.toHaveBeenCalled();
  });

  it('AC-21 last store admin → error with "Last store admin — can\'t be revoked"', async () => {
    service.revokeStaffRole.mockRejectedValueOnce(new AppError('LAST_STORE_ADMIN', 409, messages.staff.errors.lastAdmin));
    const r = await revoke({ id: ROLE_ID, reason: 'Stepping down now' });
    expect(r.error?.code).toBe('LAST_STORE_ADMIN');
    expect(r.error?.message).toBe(messages.staff.errors.lastAdmin);
  });

  it('AC-20 already revoked elsewhere → NOT_FOUND', async () => {
    service.revokeStaffRole.mockRejectedValueOnce(new AppError('NOT_FOUND', 404, messages.api.errors.notFound));
    const r = await revoke({ id: ROLE_ID, reason: 'Left the store team' });
    expect(r.error?.code).toBe('NOT_FOUND');
  });

  it('Part B §7 an unexpected failure → the server-error copy, raw text never returned', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    service.revokeStaffRole.mockRejectedValueOnce({ code: 'XX000', message: 'disk full near e2e-inventory@sannidhi.test', details: null, hint: null });
    const r = await revoke({ id: ROLE_ID, reason: 'Left the store team' });
    expect(r.error?.message).toBe(messages.staff.errors.server);
    expect(JSON.stringify(r)).not.toContain('disk full');
    spy.mockRestore();
  });
});
