// A11Y-5 (labels): every form field resolves by its visible label text; icon-only buttons have names.
// Hosted-safe: GET pages, open menus/dialogs, nothing submitted. The code field (step 2) is covered in
// keyboard.spec.ts (A11Y-17, @local-mail).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { FIXTURE_USERS, storageStatePath } from '../../tests/fixtures/users';
import { revokeButton, revokeButtons, revokeDialog, staffPage } from '../helpers/staff';

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024;

/** The label text is visible on screen (not only an aria-label) and names exactly one control. */
async function expectVisibleLabel(page: Page, field: Locator, text: string) {
  await expect(field).toHaveCount(1);
  await expect(field).toBeVisible();
  await expect(page.locator('label').filter({ hasText: text }).first()).toBeVisible();
}

test('A11Y-5 sign-in: "Email address" labels the email field', async ({ page }) => {
  await page.goto('/sign-in');
  await expectVisibleLabel(page, page.getByLabel(messages.signIn.emailLabel, { exact: true }), messages.signIn.emailLabel);
});

test('A11Y-5 icon-only buttons are named: "Menu" and, below 1024 px, "Close menu"', async ({ page }) => {
  await page.goto('/');
  if (isMobile(page)) {
    const menu = page.getByRole('banner').getByRole('button', { name: messages.header.menu, exact: true });
    await expect(menu).toBeVisible();
    await menu.click();
    await expect(page.getByRole('button', { name: messages.header.closeMenu, exact: true })).toBeVisible();
  }
  // No button anywhere on the page is nameless.
  const unnamed = await page.getByRole('button').evaluateAll((els) =>
    els.filter((e) => (e as HTMLElement).offsetParent !== null && !(e.getAttribute('aria-label') || e.textContent?.trim() || e.getAttribute('aria-labelledby'))).length,
  );
  expect(unnamed).toBe(0);
});

test.describe('signed in', () => {
  test.use({ storageState: storageStatePath('customer') });

  test('A11Y-5 the account button is named "Account menu"', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('banner').getByRole('button', { name: messages.accountMenu.label })).toBeVisible();
  });
});

test.describe('staff page (store_admin)', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('A11Y-5 grant form: "Staff member\'s email" and "Role" label their controls', async ({ page }) => {
    await page.goto('/admin/staff');
    const s = staffPage(page);
    await expectVisibleLabel(page, s.email, messages.staff.emailLabel);
    await expectVisibleLabel(page, s.role, messages.staff.roleLabel);
    await expect(s.email).toHaveAttribute('type', 'email');
  });

  test('A11Y-5 every Revoke button names its role and person ("Revoke <Role> from <email>")', async ({ page }) => {
    await page.goto('/admin/staff');
    const inv = FIXTURE_USERS.inventory_operator.email;
    await expect(revokeButton(page, 'inventory_operator', inv)).toBeVisible();
    await expect(revokeButton(page, 'inventory_operator', inv)).toHaveText(/^Revoke/); // visible text "Revoke" (Part B §7)
    // No bare "Revoke" button without the role and person in its name.
    await expect(page.getByRole('button', { name: messages.staff.revoke, exact: true })).toHaveCount(0);
    expect(await revokeButtons(page).count()).toBeGreaterThan(0);
  });

  test('A11Y-5 revoke dialog: "Reason (required)" labels the reason field', async ({ page }) => {
    await page.goto('/admin/staff');
    const inv = FIXTURE_USERS.inventory_operator.email;
    await revokeButton(page, 'inventory_operator', inv).click();
    const d = revokeDialog(page, 'inventory_operator', inv);
    await expectVisibleLabel(page, d.reason, messages.staff.reasonLabel);
  });
});
