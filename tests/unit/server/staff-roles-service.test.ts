// Step 13 — staff-roles domain service (spec §5.4, FR-6, AC-15–AC-18, AC-20, AC-21, C3, C4).
// Contract ('@/server/services/staff-roles'; may `import 'server-only'`). Every function takes the caller's
// USER-SCOPED client (`Db`), so RLS stays the final check; the service never creates its own client.
//   listStaffRoles(db, filter?: { role?: StaffRole }): Promise<StaffRoleDto[]>
//     one DTO per staff_roles row: { id, userId, email, displayName, role, grantedAt (= created_at),
//     grantedByEmail (email of granted_by's profile, null when granted_by is null) } — camelCase only.
//   listRecentRoleAudit(db, limit = 20): Promise<AuditEntryDto[]>
//     role-change entries only (audit_log.entity_type = 'staff_roles'), newest first, at most `limit`.
//     AuditEntryDto = { id, action: 'staff_role.granted' | 'staff_role.revoked', role, source, reason,
//       actorEmail, subjectEmail, createdAt }; emails come from profiles (audit_log has no FK to profiles,
//       so embedding fails: look them up by id); a missing profile or null actor → null email.
//   grantStaffRole(db, actorId, input: GrantStaffRoleInput): Promise<{ row: StaffRoleDto; created: boolean }>
//     1. profile by exact lower-cased, trimmed email (NOT ilike: `_`/`%` are wildcards) → none: AppError
//        USER_NOT_FOUND 404 with messages.staff.errors.userNotFound (AC-17), nothing written;
//     2. insert { user_id, role, granted_by: actorId } with ON CONFLICT DO NOTHING (upsert ignoreDuplicates,
//        or a plain insert whose 23505 is treated as "already held"); never ON CONFLICT DO UPDATE;
//     3. already held → the existing row, created: false (AC-18 / C4).
//   revokeStaffRole(db, id, reason): Promise<void>
//     rpc('revoke_staff_role', { p_id: id, p_reason: reason }) only (C3: the reason and the delete share one
//     call; a direct delete on staff_roles would be refused by the trigger). null → AppError NOT_FOUND 404
//     (messages.api.errors.notFound); P0001 LAST_STORE_ADMIN → 409; P0001 REASON_REQUIRED → 400
//     VALIDATION_FAILED with details.fieldErrors.reason (errors.ts fromPostgrest).
// Database errors surface as AppError (via fromPostgrest), never as raw Postgres text.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import { createFakeDb, pgError, profile, staffRole, nextTimestamp, type FakeDb, type Row } from '../../fixtures/fake-db';

vi.mock('server-only', () => ({}));

const svc = await import('@/server/services/staff-roles');
const { AppError } = await import('@/server/http/errors');

const ADMIN = '10000000-0000-4000-8000-000000000001';
const INV = '10000000-0000-4000-8000-000000000002';
const TARGET = '10000000-0000-4000-8000-000000000003';
const LOOKALIKE = '10000000-0000-4000-8000-000000000004';
const ADMIN_ROW = '20000000-0000-4000-8000-000000000001';
const INV_ROW = '20000000-0000-4000-8000-000000000002';

let db: FakeDb;

function seed() {
  db = createFakeDb({
    profiles: [
      profile(ADMIN, 'e2e-store-admin@sannidhi.test', 'E2E Store Admin'),
      profile(INV, 'e2e-inventory@sannidhi.test', 'E2E Inventory'),
      profile(TARGET, 'e2e-grant-target-0@sannidhi.test', null),
      profile(LOOKALIKE, 'firstxadmin@sannidhi.test', null),
    ],
    staff_roles: [staffRole(ADMIN_ROW, ADMIN, 'store_admin', null), staffRole(INV_ROW, INV, 'inventory_operator', ADMIN)],
  });
}

const asDb = () => db.client as never;

async function caught(p: Promise<unknown>): Promise<InstanceType<typeof AppError>> {
  try {
    await p;
  } catch (e) {
    return e as InstanceType<typeof AppError>;
  }
  throw new Error('expected the call to throw');
}

beforeEach(() => {
  seed();
});

describe('listStaffRoles (AC-15)', () => {
  it('AC-15 one DTO per role row with holder email/display name, granted-at and granted-by email', async () => {
    const list = await svc.listStaffRoles(asDb());
    expect(list).toHaveLength(2);
    const inv = list.find((r) => r.id === INV_ROW);
    expect(inv).toEqual({
      id: INV_ROW,
      userId: INV,
      email: 'e2e-inventory@sannidhi.test',
      displayName: 'E2E Inventory',
      role: 'inventory_operator',
      grantedAt: db.tables.staff_roles.find((r) => r.id === INV_ROW)!.created_at,
      grantedByEmail: 'e2e-store-admin@sannidhi.test',
    });
    const admin = list.find((r) => r.id === ADMIN_ROW);
    expect(admin?.grantedByEmail).toBeNull(); // granted by the seed script (service_role)
    expect(admin?.displayName).toBe('E2E Store Admin');
  });

  it('§5.1 DTOs are camelCase only (no snake_case keys leak from the database)', async () => {
    for (const dto of await svc.listStaffRoles(asDb())) {
      expect(Object.keys(dto).sort()).toEqual(['displayName', 'email', 'grantedAt', 'grantedByEmail', 'id', 'role', 'userId']);
    }
  });

  it('§5.2 filter by role returns only that role', async () => {
    const list = await svc.listStaffRoles(asDb(), { role: 'inventory_operator' });
    expect(list.map((r) => r.id)).toEqual([INV_ROW]);
  });

  it('FR-6 reads through the given (user-scoped) client', async () => {
    await svc.listStaffRoles(asDb());
    expect(db.calls.some((c) => c.table === 'staff_roles' && c.op === 'select')).toBe(true);
  });

  it('§5.1 a database error becomes an AppError (no raw Postgres text)', async () => {
    db.failNext('staff_roles', pgError('XX000', 'secret internal detail e2e-store-admin@sannidhi.test'), 'select');
    const err = await caught(svc.listStaffRoles(asDb()));
    expect(err).toBeInstanceOf(AppError);
    expect(err.message).not.toContain('secret internal detail');
  });
});

describe('listRecentRoleAudit (AC-15, C3)', () => {
  function audit(n: number, extra: Partial<Row> = {}): Row {
    return {
      id: `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      actor_id: ADMIN,
      action: 'staff_role.granted',
      entity_type: 'staff_roles',
      entity_id: INV_ROW,
      subject_user_id: INV,
      details: { role: 'inventory_operator', source: 'app' },
      reason: null,
      created_at: nextTimestamp(),
      updated_at: nextTimestamp(),
      ...extra,
    };
  }

  it('AC-15 returns the 20 newest role-change entries, newest first', async () => {
    for (let i = 1; i <= 25; i++) db.tables.audit_log.push(audit(i));
    const list = await svc.listRecentRoleAudit(asDb());
    expect(list).toHaveLength(20);
    const times = list.map((e) => e.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
    expect(list[0].id).toBe(audit(25).id);
  });

  it('AC-15 honours a custom limit', async () => {
    for (let i = 1; i <= 8; i++) db.tables.audit_log.push(audit(i));
    expect(await svc.listRecentRoleAudit(asDb(), 5)).toHaveLength(5);
  });

  it('AC-15 only role changes are listed (other audit entities are ignored)', async () => {
    db.tables.audit_log.push(audit(1));
    db.tables.audit_log.push(audit(2, { action: 'product.updated', entity_type: 'products', details: {} }));
    const list = await svc.listRecentRoleAudit(asDb());
    expect(list.map((e) => e.id)).toEqual([audit(1).id]);
  });

  it('C3 / AC-15 DTO: action, role, source, reason, actor and subject emails, createdAt', async () => {
    const revoked = audit(1, {
      action: 'staff_role.revoked',
      reason: 'Left the store team',
      details: { role: 'inventory_operator', source: 'app' },
    });
    const seeded = audit(2, { actor_id: null, subject_user_id: ADMIN, details: { role: 'store_admin', source: 'service_role' } });
    db.tables.audit_log.push(revoked, seeded);
    const list = await svc.listRecentRoleAudit(asDb());
    expect(list.find((e) => e.id === revoked.id)).toEqual({
      id: revoked.id,
      action: 'staff_role.revoked',
      role: 'inventory_operator',
      source: 'app',
      reason: 'Left the store team',
      actorEmail: 'e2e-store-admin@sannidhi.test',
      subjectEmail: 'e2e-inventory@sannidhi.test',
      createdAt: revoked.created_at,
    });
    const s = list.find((e) => e.id === seeded.id);
    expect(s?.actorEmail).toBeNull();
    expect(s?.source).toBe('service_role');
    expect(s?.reason).toBeNull();
    expect(s?.subjectEmail).toBe('e2e-store-admin@sannidhi.test');
  });

  it('AC-15 a subject whose profile is gone shows a null email (audit rows outlive users)', async () => {
    db.tables.audit_log.push(audit(1, { subject_user_id: '10000000-0000-4000-8000-0000000000ff' }));
    const [e] = await svc.listRecentRoleAudit(asDb());
    expect(e.subjectEmail).toBeNull();
  });
});

describe('grantStaffRole (AC-16, AC-17, AC-18 / C4)', () => {
  it('AC-16 grants by email (case-insensitive, trimmed): row with granted_by = actor, created = true', async () => {
    const res = await svc.grantStaffRole(asDb(), ADMIN, { email: '  E2E-Grant-Target-0@Sannidhi.TEST ', role: 'fulfilment_operator' });
    expect(res.created).toBe(true);
    const rows = db.tables.staff_roles.filter((r) => r.user_id === TARGET);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ user_id: TARGET, role: 'fulfilment_operator', granted_by: ADMIN });
    expect(res.row).toEqual({
      id: rows[0].id,
      userId: TARGET,
      email: 'e2e-grant-target-0@sannidhi.test',
      displayName: null,
      role: 'fulfilment_operator',
      grantedAt: rows[0].created_at,
      grantedByEmail: 'e2e-store-admin@sannidhi.test',
    });
  });

  it('AC-17 unknown email → USER_NOT_FOUND 404 with the AC text; nothing is written', async () => {
    const before = db.tables.staff_roles.length;
    const err = await caught(svc.grantStaffRole(asDb(), ADMIN, { email: 'e2e-nobody@sannidhi.test', role: 'prohithar' }));
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('USER_NOT_FOUND');
    expect(err.status).toBe(404);
    expect(err.message).toBe(messages.staff.errors.userNotFound);
    expect(db.tables.staff_roles).toHaveLength(before);
    expect(db.calls.some((c) => c.table === 'staff_roles' && (c.op === 'insert' || c.op === 'upsert'))).toBe(false);
  });

  it('AC-17 the email match is exact: "_" is not a wildcard (no ilike/like lookup)', async () => {
    // Only "firstxadmin@…" exists; an ilike lookup for "first_admin@…" would grant the role to the wrong person.
    const err = await caught(svc.grantStaffRole(asDb(), ADMIN, { email: 'first_admin@sannidhi.test', role: 'store_admin' }));
    expect(err.code).toBe('USER_NOT_FOUND');
    expect(db.tables.staff_roles.some((r) => r.user_id === LOOKALIKE)).toBe(false);
  });

  it('AC-18 / C4 a role already held → existing row, created = false, no new row', async () => {
    const before = db.tables.staff_roles.length;
    const res = await svc.grantStaffRole(asDb(), ADMIN, { email: 'e2e-inventory@sannidhi.test', role: 'inventory_operator' });
    expect(res.created).toBe(false);
    expect(res.row.id).toBe(INV_ROW);
    expect(res.row.grantedByEmail).toBe('e2e-store-admin@sannidhi.test');
    expect(db.tables.staff_roles).toHaveLength(before);
  });

  it('AC-16 a second, different role for the same person is a new row', async () => {
    const res = await svc.grantStaffRole(asDb(), ADMIN, { email: 'e2e-inventory@sannidhi.test', role: 'prohithar' });
    expect(res.created).toBe(true);
    expect(db.tables.staff_roles.filter((r) => r.user_id === INV).map((r) => r.role).sort()).toEqual(['inventory_operator', 'prohithar']);
  });

  it('AC-22 an RLS refusal (42501) becomes FORBIDDEN 403', async () => {
    db.failNext('staff_roles', pgError('42501', 'new row violates row-level security policy for table "staff_roles"'));
    const err = await caught(svc.grantStaffRole(asDb(), INV, { email: 'e2e-grant-target-0@sannidhi.test', role: 'store_admin' }));
    expect(err).toBeInstanceOf(AppError);
    expect(err.status).toBe(403);
    expect(err.code).toBe('FORBIDDEN');
  });
});

describe('revokeStaffRole (AC-20, AC-21, C3)', () => {
  const REASON = 'Moved to another branch';

  it('C3 revokes through rpc("revoke_staff_role", { p_id, p_reason }) and returns nothing', async () => {
    await expect(svc.revokeStaffRole(asDb(), INV_ROW, REASON)).resolves.toBeUndefined();
    expect(db.rpcCalls).toHaveLength(1);
    expect(db.rpcCalls[0].fn).toBe('revoke_staff_role');
    expect(db.rpcCalls[0].args.p_id).toBe(INV_ROW);
    expect(String(db.rpcCalls[0].args.p_reason).trim()).toBe(REASON);
    expect(db.tables.staff_roles.some((r) => r.id === INV_ROW)).toBe(false);
  });

  it('C3 never deletes staff_roles directly (the trigger would refuse an app delete without a reason)', async () => {
    await svc.revokeStaffRole(asDb(), INV_ROW, REASON);
    expect(db.calls.some((c) => c.table === 'staff_roles' && c.op === 'delete')).toBe(false);
  });

  it('AC-20 an unknown or already-deleted id → NOT_FOUND 404', async () => {
    await svc.revokeStaffRole(asDb(), INV_ROW, REASON);
    const err = await caught(svc.revokeStaffRole(asDb(), INV_ROW, REASON));
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('NOT_FOUND');
    expect(err.status).toBe(404);
    expect(err.message).toBe(messages.api.errors.notFound);
  });

  it('AC-21 revoking the last store_admin → LAST_STORE_ADMIN 409, nothing changes', async () => {
    const err = await caught(svc.revokeStaffRole(asDb(), ADMIN_ROW, REASON));
    expect(err.code).toBe('LAST_STORE_ADMIN');
    expect(err.status).toBe(409);
    expect(db.tables.staff_roles.some((r) => r.id === ADMIN_ROW)).toBe(true);
  });

  it('C3 a reason the database refuses (REASON_REQUIRED) → 400 VALIDATION_FAILED with fieldErrors.reason', async () => {
    const err = await caught(svc.revokeStaffRole(asDb(), INV_ROW, 'abc'));
    expect(err.status).toBe(400);
    expect(err.code).toBe('VALIDATION_FAILED');
    const fe = (err.details as { fieldErrors?: Record<string, unknown> } | undefined)?.fieldErrors;
    expect(JSON.stringify(fe?.reason)).toContain(messages.staff.errors.reasonTooShort);
    expect(db.tables.staff_roles.some((r) => r.id === INV_ROW)).toBe(true);
  });

  it('AC-22 an RPC permission error (42501) → FORBIDDEN 403', async () => {
    db.overrideRpc('revoke_staff_role', () => ({ data: null, error: pgError('42501', 'permission denied'), status: 403 }));
    const err = await caught(svc.revokeStaffRole(asDb(), INV_ROW, REASON));
    expect(err.status).toBe(403);
  });
});
