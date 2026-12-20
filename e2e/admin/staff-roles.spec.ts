// Staff & roles page (plan step 14; spec Part B §7; AC-15–AC-21; C3 reason; C4 info note).
// Page contract (accessible names are the locators): h1 "Staff & roles"; grant form with "Staff member's
// email", "Role" (a native select: "Choose a role" + the five role labels) and "Grant role"; heading
// "Current staff (N)"; one "Revoke" button per person-role pair named "Revoke <Role> from <email>"; the
// only store_admin's role shows "Last store admin — can't be revoked" instead; a region named by the audit
// heading (messages.staff.auditTitle) listing the last 20 role changes (revokes show their reason);
// revoke ConfirmDialog named "Revoke <Role> from <email>?" with "Reason (required)", "Cancel", "Revoke role".
// Hosted-safe tests only read or open/cancel the dialog on the fixed fixture users. Every grant/revoke is
// @writes on this worker's grant-target; the last-admin cases need every store_admin → @local-only too
// (they run alone in the `exclusive` project).
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { roleLabel, staffCopy } from '../../tests/fixtures/staff-copy';
import { FIXTURE_USERS, grantTargetEmail, STAFF_ROLES, storageStatePath } from '../../tests/fixtures/users';
import {
  adminDb,
  auditRowsFor,
  confirmRevoke,
  contextSignedInAs,
  expectDescribedError,
  grantViaUi,
  idOf,
  removeRoles,
  revokeButton,
  revokeDialog,
  roleRowsOf,
  seedRole,
  staffPage,
  statusMessage,
} from '../helpers/staff';

const WRITES = { tag: '@writes' };
const EXCLUSIVE = { tag: ['@writes', '@local-only'] };
const SA = FIXTURE_USERS.store_admin.email;
const INV = FIXTURE_USERS.inventory_operator.email;
const isDesktop = (w: number | undefined) => (w ?? 1280) >= 1024;

test.use({ storageState: storageStatePath('store_admin') });

test.describe('read-only (hosted-safe)', () => {
  test('AC-15 page: h1, title, grant form, "Current staff (N)" heading', async ({ page }) => {
    const res = await page.goto('/admin/staff');
    expect(res?.status()).toBe(200);
    const s = staffPage(page);
    await expect(s.h1).toBeVisible();
    await expect(page).toHaveTitle(`${messages.staff.title} · Sannidhi`);
    await expect(s.email).toBeVisible();
    await expect(s.role).toBeVisible();
    await expect(s.grant).toBeVisible();
    await expect(s.currentStaffHeading).toHaveText(/^Current staff \(\d+\)$/);
  });

  test('Part B §7 the Role select offers "Choose a role" and the five plain role names', async ({ page }) => {
    await page.goto('/admin/staff');
    const options = (await staffPage(page).role.locator('option').allInnerTexts()).map((o) => o.trim());
    expect(options).toEqual([messages.staff.chooseRole, ...STAFF_ROLES.map((r) => roleLabel(r))]);
  });

  test('AC-15 lists every fixture staff member with role and email; display names shown', async ({ page }) => {
    await page.goto('/admin/staff');
    const main = page.getByRole('main');
    for (const role of STAFF_ROLES.filter((r) => r !== 'store_admin')) {
      const user = FIXTURE_USERS[role];
      await expect(revokeButton(page, role, user.email)).toBeVisible();
      await expect(main.getByText(user.email).first()).toBeVisible();
    }
    await expect(main.getByText(FIXTURE_USERS.inventory_operator.displayName).first()).toBeVisible();
    await expect(main.getByText(SA).first()).toBeVisible();
    // The customer fixture has no role: not listed.
    await expect(main.getByText(FIXTURE_USERS.customer.email)).toHaveCount(0);
  });

  test('AC-15 the last 20 role changes are listed in their own region', async ({ page }) => {
    await page.goto('/admin/staff');
    const audit = staffPage(page).audit;
    await expect(audit).toBeVisible();
    await expect(audit.getByRole('heading', { name: staffCopy.auditTitle })).toBeVisible();
    expect(await audit.getByRole('listitem').count()).toBeLessThanOrEqual(20);
  });

  test('Part B §7 the revoke dialog: title, body, reason field focused; Cancel changes nothing', async ({ page }) => {
    await page.goto('/admin/staff');
    await revokeButton(page, 'inventory_operator', INV).click();
    const d = revokeDialog(page, 'inventory_operator', INV);
    await expect(d.dialog).toBeVisible();
    await expect(d.dialog).toContainText(messages.staff.revokeBody);
    await expect(d.dialog).toContainText(messages.staff.reasonHelper);
    await expect(d.reason).toBeFocused();
    await expect(d.dialog).not.toContainText(messages.staff.selfRevoke); // not their own role
    await d.cancel.click();
    await expect(d.dialog).toBeHidden();
    await expect(revokeButton(page, 'inventory_operator', INV)).toBeVisible();
  });

  test('AC-17 unknown email: inline "No account with that email…" under the email field; nothing granted', async ({ page }) => {
    await page.goto('/admin/staff');
    const s = staffPage(page);
    await s.email.fill('e2e-nobody@sannidhi.test');
    await s.role.selectOption({ label: roleLabel('prohithar') });
    await s.grant.click();
    await expectDescribedError(page, s.email, messages.staff.errors.userNotFound);
  });
});

test.describe('grant and revoke (@writes)', () => {
  test.afterEach(async ({}, info) => {
    await removeRoles(grantTargetEmail(info.parallelIndex));
  });

  test('AC-16 grant: toast "Granted <Role> to <email>.", new row with granted-by, form cleared, focus on email', WRITES, async ({ page }, info) => {
    const target = grantTargetEmail(info.parallelIndex);
    await removeRoles(target);
    await page.goto('/admin/staff');
    await grantViaUi(page, target, 'fulfilment_operator');

    await expect(statusMessage(page, staffCopy.granted(roleLabel('fulfilment_operator'), target))).toBeVisible();
    const button = revokeButton(page, 'fulfilment_operator', target);
    await expect(button).toBeVisible();
    const s = staffPage(page);
    await expect(s.email).toHaveValue('');
    await expect(s.email).toBeFocused();

    const rows = await roleRowsOf(target);
    expect(rows).toEqual([expect.objectContaining({ role: 'fulfilment_operator', granted_by: await idOf(SA) })]);
    if (isDesktop(page.viewportSize()?.width)) {
      await expect(page.getByRole('row').filter({ has: button })).toContainText(SA); // "Granted <date> by <email>"
    }
    await expect(s.audit.getByRole('listitem').filter({ hasText: target }).first()).toBeVisible();
  });

  test('C4 granting a role already held shows an info note (status), not an error; nothing new is written', WRITES, async ({ page }, info) => {
    const target = grantTargetEmail(info.parallelIndex);
    const id = await seedRole(target, 'prohithar');
    const auditBefore = (await auditRowsFor(id)).length;
    await page.goto('/admin/staff');
    await grantViaUi(page, target, 'prohithar');

    await expect(statusMessage(page, staffCopy.alreadyHolds(target, roleLabel('prohithar')))).toBeVisible();
    const s = staffPage(page);
    await expect(s.email).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('alert').filter({ hasText: target })).toHaveCount(0);
    expect(await roleRowsOf(target)).toHaveLength(1);
    expect(await auditRowsFor(id)).toHaveLength(auditBefore);
  });

  test('AC-20 / C3 revoke with a reason: toast, row removed, reason saved and listed in recent changes', WRITES, async ({ page }, info) => {
    const target = grantTargetEmail(info.parallelIndex);
    const id = await seedRole(target, 'priest_coordinator');
    const reason = `Rota change ${info.parallelIndex}-${Date.now()}`;
    await page.goto('/admin/staff');
    await confirmRevoke(page, 'priest_coordinator', target, `  ${reason} `);

    await expect(statusMessage(page, staffCopy.revoked(roleLabel('priest_coordinator'), target))).toBeVisible();
    await expect(revokeDialog(page, 'priest_coordinator', target).dialog).toBeHidden();
    await expect(revokeButton(page, 'priest_coordinator', target)).toHaveCount(0);
    expect(await roleRowsOf(target)).toEqual([]);
    const revoked = (await auditRowsFor(id)).filter((a) => a.action === 'staff_role.revoked');
    expect(revoked).toEqual([expect.objectContaining({ reason, actor_id: await idOf(SA) })]);
    await expect(staffPage(page).audit.getByRole('listitem').filter({ hasText: reason })).toBeVisible();
  });

  test('C3 a too-short reason keeps the dialog open with an inline error; the role stays', WRITES, async ({ page }, info) => {
    const target = grantTargetEmail(info.parallelIndex);
    await seedRole(target, 'inventory_operator');
    await page.goto('/admin/staff');
    await revokeButton(page, 'inventory_operator', target).click();
    const d = revokeDialog(page, 'inventory_operator', target);
    await d.reason.fill('abc');
    await d.confirm.click();
    await expect(d.dialog).toBeVisible();
    await expectDescribedError(page, d.reason, messages.staff.errors.reasonTooShort);
    await expect(d.reason).toHaveValue('abc');
    expect((await roleRowsOf(target)).map((r) => r.role)).toEqual(['inventory_operator']);
  });

  test('Part B §7 a second store_admin revoking their own role sees "You are revoking your own access."', WRITES, async ({ browser, baseURL }, info) => {
    const target = grantTargetEmail(info.parallelIndex);
    await seedRole(target, 'store_admin');
    const ctx = await contextSignedInAs(browser, target, baseURL);
    try {
      const page = await ctx.newPage();
      await page.goto('/admin/staff');
      await revokeButton(page, 'store_admin', target).click();
      const d = revokeDialog(page, 'store_admin', target);
      await expect(d.dialog).toContainText(messages.staff.selfRevoke);
      await d.cancel.click();
      expect((await roleRowsOf(target)).map((r) => r.role)).toEqual(['store_admin']);
    } finally {
      await ctx.close();
    }
  });
});

test.describe('last store admin (@writes @local-only, exclusive project)', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'exclusive', 'needs every store_admin to itself: runs in the `exclusive` project');
  });

  async function onlyFixtureAdmin() {
    const { data, error } = await adminDb().from('staff_roles').select('id, user_id').eq('role', 'store_admin');
    if (error) throw new Error(error.message);
    const saId = await idOf(SA);
    expect((data ?? []).filter((r) => r.user_id !== saId), 'only the store_admin fixture holds store_admin').toEqual([]);
  }

  test('AC-21 the only store_admin role shows "Last store admin — can\'t be revoked" and no Revoke button', EXCLUSIVE, async ({ page }) => {
    await onlyFixtureAdmin();
    await page.goto('/admin/staff');
    await expect(revokeButton(page, 'store_admin', SA)).toHaveCount(0);
    await expect(page.getByRole('main').getByText(messages.staff.errors.lastAdmin).first()).toBeVisible();
  });

  test('AC-21 if the server refuses (the other admin left meanwhile), the dialog shows the alert and stays open', EXCLUSIVE, async ({ page }, info) => {
    const target = grantTargetEmail(info.parallelIndex);
    await seedRole(target, 'store_admin');
    try {
      await page.goto('/admin/staff');
      await revokeButton(page, 'store_admin', SA).click(); // two admins: the button is offered
      const d = revokeDialog(page, 'store_admin', SA);
      await expect(d.dialog).toContainText(messages.staff.selfRevoke);
      await removeRoles(target); // the other admin is removed behind the page's back
      await d.reason.fill('Handing over the store');
      await d.confirm.click();
      await expect(d.dialog.getByRole('alert')).toContainText(messages.staff.errors.lastAdmin);
      await expect(d.dialog).toBeVisible();
      await expect(d.reason).toHaveValue('Handing over the store');
      expect((await roleRowsOf(SA)).map((r) => r.role)).toContain('store_admin');
    } finally {
      await removeRoles(target);
      await seedRole(SA, 'store_admin');
    }
  });
});
