// AC-13 per-request role check (plan step 13): roles come from Postgres on every request, never from the
// JWT or a cookie, so a revoke applies to an open session on its very next request.
// @writes: seeds and revokes roles on this worker's grant-target user (ephemeral stacks only).
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { grantTargetEmail, storageStatePath } from '../../tests/fixtures/users';
import { apiRevoke, contextSignedInAs, removeRoles, seedRole } from '../helpers/staff';

const WRITES = { tag: '@writes' };

test.describe('AC-13 role revoked mid-session', () => {
  test.afterEach(async ({}, info) => {
    await removeRoles(grantTargetEmail(info.parallelIndex));
  });

  test('AC-13 revoked by the service client: the open session\'s next page request is 403 Access denied', WRITES, async ({ browser, baseURL }, info) => {
    const target = grantTargetEmail(info.parallelIndex);
    await seedRole(target, 'inventory_operator');
    const ctx = await contextSignedInAs(browser, target, baseURL);
    try {
      const page = await ctx.newPage();
      expect((await page.goto('/admin/inventory'))?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.admin.sections.inventory);

      await removeRoles(target, ['inventory_operator']); // same session, no sign-out, no new token

      const res = await page.goto('/admin/inventory');
      expect(res?.status()).toBe(403);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.accessDenied.title);
      // No staff role left at all → the admin layout refuses /admin too.
      expect((await page.goto('/admin'))?.status()).toBe(403);
    } finally {
      await ctx.close();
    }
  });

  test('AC-13 revoked by a store_admin through the API: the target\'s next API/page request is refused', WRITES, async ({ browser, baseURL }, info) => {
    const target = grantTargetEmail(info.parallelIndex);
    const id = await seedRole(target, 'store_admin');
    const ctx = await contextSignedInAs(browser, target, baseURL);
    const adminCtx = await browser.newContext({ baseURL, storageState: storageStatePath('store_admin') });
    try {
      expect((await ctx.request.get('/api/v1/admin/staff-roles')).status()).toBe(200);
      const revoke = await apiRevoke(adminCtx.request, baseURL, id, 'Temporary admin access ended');
      expect(revoke.status()).toBe(204);
      const after = await ctx.request.get('/api/v1/admin/staff-roles');
      expect(after.status()).toBe(403);
      expect(((await after.json()) as { error?: { code?: string } }).error?.code).toBe('FORBIDDEN');
      expect((await ctx.request.get('/admin/staff', { maxRedirects: 0 })).status()).toBe(403);
    } finally {
      await adminCtx.close();
      await ctx.close();
    }
  });
});
