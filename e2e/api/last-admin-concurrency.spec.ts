// AC-21 last store_admin under concurrency (plan step 13; spec Part C §6 gap 1).
// Needs control of EVERY store_admin row, so it is @local-only (+ @writes) and must run alone:
// playwright.config.ts gives @local-only tests their own project `exclusive` that depends on the
// mobile-360 and desktop projects (which exclude @local-only), so nothing else runs at the same time.
// Enforced by tests/unit/ci/smoke-tags.test.ts. Hosted runs exclude @local-only (Raja's own store_admin
// makes "last admin" unreachable there anyway).
//
// Scenario: exactly two store_admins, A (the store_admin fixture) and B (this worker's grant-target).
// Each revokes their OWN store_admin role at the same moment. Whatever the interleaving, exactly one
// DELETE succeeds (204) and the other gets 409 LAST_STORE_ADMIN, and one store_admin remains: without
// the advisory lock in the trigger both could commit and leave zero admins. Repeated for confidence.
import { expect, test } from '@playwright/test';
import { FIXTURE_USERS, grantTargetEmail, storageStatePath } from '../../tests/fixtures/users';
import { adminDb, apiRevoke, auditRowsFor, contextSignedInAs, removeRoles, roleRowsOf, seedRole } from '../helpers/staff';

const TAGS = { tag: ['@writes', '@local-only'] };
const A = FIXTURE_USERS.store_admin.email;
const ROUNDS = 3;

async function storeAdminRows(): Promise<{ id: string; user_id: string }[]> {
  const { data, error } = await adminDb().from('staff_roles').select('id, user_id').eq('role', 'store_admin');
  if (error) throw new Error(error.message);
  return data ?? [];
}

test.describe('AC-21 last store_admin (exclusive)', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('AC-21 two store_admins revoke their own role at once: exactly one 204 and one 409, one admin remains', TAGS, async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== 'exclusive', 'runs only in the `exclusive` project (needs every store_admin to itself)');
    test.setTimeout(120_000);
    const B = grantTargetEmail(info.parallelIndex);
    const contextA = await browser.newContext({ baseURL, storageState: storageStatePath('store_admin') });
    let contextB: Awaited<ReturnType<typeof contextSignedInAs>> | undefined;
    try {
      for (let round = 1; round <= ROUNDS; round++) {
        // Baseline: A and B are the only store_admins.
        const idA = await seedRole(A, 'store_admin');
        const idB = await seedRole(B, 'store_admin');
        const others = (await storeAdminRows()).filter((r) => r.id !== idA && r.id !== idB);
        expect(others, 'no other store_admin may exist while this test runs (leftover from another test?)').toEqual([]);
        contextB ??= await contextSignedInAs(browser, B, baseURL);

        const [resA, resB] = await Promise.all([
          apiRevoke(contextA.request, baseURL, idA, `Concurrency round ${round} A`),
          apiRevoke(contextB.request, baseURL, idB, `Concurrency round ${round} B`),
        ]);
        const statuses = [resA.status(), resB.status()].sort();
        expect(statuses, `round ${round}`).toEqual([204, 409]);
        const loser = resA.status() === 409 ? resA : resB;
        expect(((await loser.json()) as { error?: { code?: string } }).error?.code).toBe('LAST_STORE_ADMIN');

        const remaining = await storeAdminRows();
        expect(remaining, `round ${round}: exactly one store_admin remains`).toHaveLength(1);
        const revokedId = resA.status() === 204 ? idA : idB;
        const keptId = revokedId === idA ? idB : idA;
        expect(remaining[0].id).toBe(keptId);
        // The refused revoke changed nothing: no revoked audit row for the kept role.
        expect((await auditRowsFor(keptId)).filter((a) => a.action === 'staff_role.revoked')).toEqual([]);
        expect((await auditRowsFor(revokedId)).filter((a) => a.action === 'staff_role.revoked')).toHaveLength(1);

        // Restore A for the next round (B's role is removed in finally / re-seeded above).
        await seedRole(A, 'store_admin');
        await removeRoles(B);
      }
    } finally {
      await seedRole(A, 'store_admin'); // the fixture baseline always ends with A as store_admin
      await removeRoles(B);
      await contextB?.close();
      await contextA.close();
    }
    expect((await roleRowsOf(A)).map((r) => r.role)).toContain('store_admin');
  });
});
