// Staff-roles API end to end (plan step 13): AC-16, AC-17, AC-18 (C4), AC-19, AC-20 (C3), AC-22 (403 matrix).
// Runs against the real route handlers + local Supabase stack. Every test that grants, revokes or seeds
// is @writes (ephemeral stacks only, zero-growth rule 1) and uses this worker's own grant-target user, so
// parallel workers never share a row. Validation-only POSTs write nothing but are still @writes (rule: any
// literal POST/DELETE on /api/v1/admin/** is @writes); the hosted run probes the API via the role matrix.
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { FIXTURE_USERS, grantTargetEmail, storageStatePath, type SignedInPrincipal } from '../../tests/fixtures/users';
import { stateFor } from '../helpers/auth';
import { apiGrant, apiRevoke, auditRowsFor, contextSignedInAs, idOf, removeRoles, roleRowsOf, seedRole, STAFF_API } from '../helpers/staff';

const WRITES = { tag: '@writes' };
const SA = FIXTURE_USERS.store_admin.email;
const REASON = 'Moved to another branch';

type Body = { data?: Record<string, unknown> | Record<string, unknown>[]; error?: { code?: string; message?: string; details?: { fieldErrors?: Record<string, unknown> } } };

function desktopOnly() {
  test.skip(test.info().project.name !== 'desktop', 'API behaviour is viewport-independent; runs once, on desktop');
}

test.describe('as store_admin', () => {
  test.use({ storageState: storageStatePath('store_admin') });
  test.beforeEach(() => desktopOnly());

  test.describe('writes (grant-target)', () => {
    test.afterEach(async ({}, info) => {
      await removeRoles(grantTargetEmail(info.parallelIndex));
    });

    test('AC-16 POST grants by email (any case, padded): 201, StaffRoleDto, row granted_by = caller, one audit row (source app)', WRITES, async ({ request, baseURL }, info) => {
      const target = grantTargetEmail(info.parallelIndex);
      await removeRoles(target);
      const res = await apiGrant(request, baseURL, { email: `  ${target.toUpperCase()} `, role: 'inventory_operator' });
      expect(res.status()).toBe(201);
      const body = (await res.json()) as Body;
      const dto = body.data as Record<string, unknown>;
      expect(Object.keys(dto).sort()).toEqual(['displayName', 'email', 'grantedAt', 'grantedByEmail', 'id', 'role', 'userId']);
      expect(dto).toMatchObject({ email: target, role: 'inventory_operator', userId: await idOf(target), grantedByEmail: SA });

      const rows = await roleRowsOf(target);
      expect(rows).toEqual([{ id: dto.id, role: 'inventory_operator', granted_by: await idOf(SA) }]);
      const audit = await auditRowsFor(String(dto.id));
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        action: 'staff_role.granted',
        actor_id: await idOf(SA),
        subject_user_id: await idOf(target),
        reason: null,
        details: { role: 'inventory_operator', source: 'app' },
      });
      expect(JSON.stringify(audit[0].details)).not.toContain('@'); // NFR-PR1: ids and role only, never email
    });

    test('AC-16 the target has the new role\'s access on their next request', WRITES, async ({ request, baseURL, browser }, info) => {
      const target = grantTargetEmail(info.parallelIndex);
      await removeRoles(target);
      const ctx = await contextSignedInAs(browser, target, baseURL);
      try {
        expect((await ctx.request.get('/admin/inventory', { maxRedirects: 0 })).status()).toBe(403);
        expect((await apiGrant(request, baseURL, { email: target, role: 'inventory_operator' })).status()).toBe(201);
        expect((await ctx.request.get('/admin/inventory', { maxRedirects: 0 })).status()).toBe(200);
      } finally {
        await ctx.close();
      }
    });

    test('AC-18 / C4 granting a role already held: 200 with the same row, no new row, no new audit entry', WRITES, async ({ request, baseURL }, info) => {
      const target = grantTargetEmail(info.parallelIndex);
      await removeRoles(target);
      const first = (await (await apiGrant(request, baseURL, { email: target, role: 'prohithar' })).json()) as Body;
      const id = String((first.data as Record<string, unknown>).id);
      const again = await apiGrant(request, baseURL, { email: target, role: 'prohithar' });
      expect(again.status()).toBe(200);
      expect(((await again.json()) as Body).data).toMatchObject({ id, role: 'prohithar', email: target });
      expect(await roleRowsOf(target)).toHaveLength(1);
      expect(await auditRowsFor(id)).toHaveLength(1);
    });

    test('AC-20 / C3 DELETE with a reason: 204, row gone, one revoked audit row with the trimmed reason; again → 404', WRITES, async ({ request, baseURL }, info) => {
      const target = grantTargetEmail(info.parallelIndex);
      const id = await seedRole(target, 'fulfilment_operator');
      const res = await apiRevoke(request, baseURL, id, `   ${REASON}  `);
      expect(res.status()).toBe(204);
      expect(await res.text()).toBe('');
      expect(await roleRowsOf(target)).toEqual([]);
      const revoked = (await auditRowsFor(id)).filter((a) => a.action === 'staff_role.revoked');
      expect(revoked).toHaveLength(1);
      expect(revoked[0]).toMatchObject({
        actor_id: await idOf(SA),
        subject_user_id: await idOf(target),
        reason: REASON,
        details: { role: 'fulfilment_operator', source: 'app' },
      });

      const again = await apiRevoke(request, baseURL, id, REASON);
      expect(again.status()).toBe(404);
      expect(((await again.json()) as Body).error?.code).toBe('NOT_FOUND');
    });

    for (const [label, reason] of [
      ['no reason', undefined],
      ['a 4-character reason', 'abcd'],
      ['a reason of spaces', '        '],
    ] as const) {
      test(`C3 DELETE with ${label}: 400 VALIDATION_FAILED, the role stays, no audit row`, WRITES, async ({ request, baseURL }, info) => {
        const target = grantTargetEmail(info.parallelIndex);
        const id = await seedRole(target, 'priest_coordinator');
        const res = await apiRevoke(request, baseURL, id, reason);
        expect(res.status()).toBe(400);
        const body = (await res.json()) as Body;
        expect(body.error?.code).toBe('VALIDATION_FAILED');
        if (reason !== undefined) expect(body.error?.details?.fieldErrors?.reason).toBeTruthy();
        expect((await roleRowsOf(target)).map((r) => r.id)).toEqual([id]);
        expect((await auditRowsFor(id)).filter((a) => a.action === 'staff_role.revoked')).toEqual([]);
      });
    }

    test('NFR-S5 DELETE from a foreign Origin: 403 FORBIDDEN_ORIGIN, the role stays', WRITES, async ({ request }, info) => {
      const target = grantTargetEmail(info.parallelIndex);
      const id = await seedRole(target, 'prohithar');
      const res = await request.delete(`${STAFF_API}/${id}`, {
        data: { reason: REASON },
        headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      });
      expect(res.status()).toBe(403);
      expect(((await res.json()) as Body).error?.code).toBe('FORBIDDEN_ORIGIN');
      expect(await roleRowsOf(target)).toHaveLength(1);
    });

    test('AC-15 GET lists the new row; ?role= filters', WRITES, async ({ request }, info) => {
      const target = grantTargetEmail(info.parallelIndex);
      const id = await seedRole(target, 'priest_coordinator');
      const all = (await (await request.get(STAFF_API)).json()) as Body;
      expect((all.data as Record<string, unknown>[]).some((r) => r.id === id && r.email === target)).toBe(true);
      const filtered = (await (await request.get(`${STAFF_API}?role=priest_coordinator`)).json()) as Body;
      const rows = filtered.data as Record<string, unknown>[];
      expect(rows.some((r) => r.id === id)).toBe(true);
      expect(rows.every((r) => r.role === 'priest_coordinator')).toBe(true);
    });
  });

  test.describe('validation and lookups (nothing is written)', () => {
    test('AC-17 unknown email: 404 USER_NOT_FOUND with the AC text; no user is created', WRITES, async ({ request, baseURL }) => {
      const nobody = 'e2e-nobody@sannidhi.test';
      const res = await request.post(STAFF_API, {
        data: { email: nobody, role: 'prohithar' },
        headers: { 'content-type': 'application/json', origin: new URL(baseURL!).origin },
      });
      expect(res.status()).toBe(404);
      expect(((await res.json()) as Body).error).toEqual({ code: 'USER_NOT_FOUND', message: messages.staff.errors.userNotFound });
      await expect(idOf(nobody)).rejects.toThrow(/no profile/);
    });

    test('AC-19 invalid email or role: 400 VALIDATION_FAILED with fieldErrors', WRITES, async ({ request, baseURL }) => {
      const headers = { 'content-type': 'application/json', origin: new URL(baseURL!).origin };
      const badEmail = (await (await request.post(STAFF_API, { data: { email: 'nope', role: 'prohithar' }, headers })).json()) as Body;
      expect(badEmail.error?.code).toBe('VALIDATION_FAILED');
      expect(badEmail.error?.details?.fieldErrors?.email).toBeTruthy();
      const badRole = await request.post(STAFF_API, { data: { email: FIXTURE_USERS.customer.email, role: 'owner' }, headers });
      expect(badRole.status()).toBe(400);
      expect(((await badRole.json()) as Body).error?.details?.fieldErrors?.role).toBeTruthy();
    });

    test('NFR-S5 POST without an Origin header: 403 FORBIDDEN_ORIGIN', WRITES, async ({ request }) => {
      const res = await request.post(STAFF_API, { data: { email: FIXTURE_USERS.customer.email, role: 'prohithar' }, headers: { 'content-type': 'application/json' } });
      expect(res.status()).toBe(403);
      expect(((await res.json()) as Body).error?.code).toBe('FORBIDDEN_ORIGIN');
    });
  });
});

// AC-22 (a)/(c): every non-admin principal gets 403 on POST and DELETE, nothing changes, no audit row.
const NON_ADMINS: SignedInPrincipal[] = ['inventory_operator', 'fulfilment_operator', 'priest_coordinator', 'prohithar', 'customer'];
for (const principal of NON_ADMINS) {
  test.describe(`as ${principal}`, () => {
    test.use({ storageState: stateFor(principal) });
    test.beforeEach(() => desktopOnly());
    test.afterEach(async ({}, info) => {
      await removeRoles(grantTargetEmail(info.parallelIndex));
    });

    test(`AC-22 ${principal}: POST and DELETE are 403 FORBIDDEN; no row and no audit entry change`, WRITES, async ({ request, baseURL }, info) => {
      const target = grantTargetEmail(info.parallelIndex);
      const id = await seedRole(target, 'prohithar');
      const auditBefore = (await auditRowsFor(id)).length;

      const grant = await apiGrant(request, baseURL, { email: target, role: 'store_admin' });
      expect(grant.status()).toBe(403);
      expect(((await grant.json()) as Body).error?.code).toBe('FORBIDDEN');
      const revoke = await apiRevoke(request, baseURL, id, REASON);
      expect(revoke.status()).toBe(403);
      expect(((await revoke.json()) as Body).error?.code).toBe('FORBIDDEN');

      expect((await roleRowsOf(target)).map((r) => r.role)).toEqual(['prohithar']);
      expect(await auditRowsFor(id)).toHaveLength(auditBefore);
    });
  });
}
