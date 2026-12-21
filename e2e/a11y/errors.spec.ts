// A11Y-10 (error announcements) and A11Y-11 (success announcements) — sign-in parts (plan step 11).
// Field errors on the email step send no mail → hosted-safe. Code-step cases submit the email form →
// @local-mail (+ @writes: per-worker grant-target). Step 14: staff-page parts (field errors hosted-safe;
// grant/revoke announcements @writes).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { deleteMessagesTo, messagesTo } from '../../tests/fixtures/mailpit';
import { roleLabel, staffCopy } from '../../tests/fixtures/staff-copy';
import { FIXTURE_USERS, grantTargetEmail, storageStatePath } from '../../tests/fixtures/users';
import { markCodeSent, requestCode, signInForm } from '../helpers/sign-in-form';
import { confirmRevoke, grantViaUi, removeRoles, revokeButton, revokeDialog, staffPage, statusMessage } from '../helpers/staff';

const LOCAL = { tag: ['@local-mail', '@writes'] };

/** The field is aria-invalid, its aria-describedby points at text holding `message`, and it has focus. */
async function expectFieldError(page: Page, field: Locator, message: string) {
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  const ids = ((await field.getAttribute('aria-describedby')) ?? '').split(/\s+/).filter(Boolean);
  expect(ids.length, 'aria-describedby is set').toBeGreaterThan(0);
  const described = await page.evaluate(
    (list) => list.map((id) => document.getElementById(id)?.textContent ?? '').join(' '),
    ids,
  );
  expect(described).toContain(message);
  await expect(field).toBeFocused();
}

test.describe('sign-in errors', () => {
  for (const bad of ['', 'not-an-email', 'name@']) {
    test(`A11Y-10 / AC-4 email ${JSON.stringify(bad)}: linked inline error, aria-invalid, focus on the field`, async ({ page }) => {
      await page.goto('/sign-in');
      const f = signInForm(page);
      await f.email.fill(bad);
      await f.sendCode.click();
      markCodeSent(bad);
      await expectFieldError(page, f.email, messages.signIn.errors.invalidEmail);
      await expect(f.emailHeading).toBeVisible(); // still step 1: no request was made
    });
  }

  test('A11Y-10 / AC-4 a malformed email sends no mail', { tag: ['@local-mail'] }, async ({ page }) => {
    const almost = 'e2e-malformed@sannidhi'; // no TLD: invalid for the form, but a real Mailpit address shape
    await deleteMessagesTo(almost);
    await page.goto('/sign-in');
    const f = signInForm(page);
    await f.email.fill(almost);
    await f.sendCode.click();
    markCodeSent(almost);
    await expectFieldError(page, f.email, messages.signIn.errors.invalidEmail);
    await page.waitForTimeout(1500);
    expect(await messagesTo(almost)).toEqual([]);
  });

  test('A11Y-10 an expired or used link shows a form-level alert on /sign-in', async ({ page }) => {
    await page.goto('/sign-in?error=link_invalid');
    await expect(page.getByRole('alert').filter({ hasText: messages.signIn.errors.linkInvalid })).toBeVisible();
  });

  test('A11Y-10 / C5 wrong code: linked inline error, aria-invalid, focus on the code field', LOCAL, async ({ page }, info) => {
    const mail = await requestCode(page, grantTargetEmail(info.parallelIndex));
    const f = signInForm(page);
    await f.code.fill(mail.code === '000000' ? '111111' : '000000');
    await f.submitCode.click();
    await expectFieldError(page, f.code, messages.signIn.errors.codeInvalid);
  });

  test('A11Y-10 / AC-4 a code that is not 6 digits: format error, aria-invalid, focus', LOCAL, async ({ page }, info) => {
    await requestCode(page, grantTargetEmail(info.parallelIndex));
    const f = signInForm(page);
    await f.code.fill('12');
    await f.submitCode.click();
    await expectFieldError(page, f.code, messages.signIn.errors.codeFormat);
  });

  test('A11Y-11 / Part B §4 resend: disabled with a countdown, then "New code sent." in a status region', LOCAL, async ({ page }, info) => {
    test.setTimeout(100_000);
    const email = grantTargetEmail(info.parallelIndex);
    await requestCode(page, email);
    const f = signInForm(page);
    await expect(f.resend).toBeDisabled();
    await expect(f.resend).toHaveText(/\d+\s*s/); // visible countdown "Resend code in N s"
    await expect(f.resend).toBeEnabled({ timeout: 70_000 });
    await deleteMessagesTo(email);
    await f.resend.click();
    markCodeSent(email);
    await expect(page.getByRole('status').filter({ hasText: messages.signIn.codeResent })).toBeVisible();
    await expect.poll(async () => (await messagesTo(email)).length, { timeout: 15_000 }).toBe(1);
  });
});

// ---------- Step 14: Staff & roles errors (A11Y-10) and announcements (A11Y-11) ----------
// Field errors write nothing (server-side validation before any grant/revoke) → hosted-safe.
// Successful grant/revoke announcements are @writes on this worker's grant-target.
test.describe('staff page errors (store_admin)', () => {
  test.use({ storageState: storageStatePath('store_admin') });
  const INV = FIXTURE_USERS.inventory_operator.email;

  test('A11Y-10 grant with an invalid email: linked inline error, aria-invalid, focus on the field', async ({ page }) => {
    await page.goto('/admin/staff');
    const s = staffPage(page);
    await s.email.fill('not-an-email');
    await s.role.selectOption({ label: roleLabel('prohithar') });
    await s.grant.click();
    await expectFieldError(page, s.email, messages.staff.errors.invalidEmail);
  });

  test('A11Y-10 grant with no role chosen: "Choose a role." on the Role select, focused', async ({ page }) => {
    await page.goto('/admin/staff');
    const s = staffPage(page);
    await s.email.fill(INV);
    await s.grant.click();
    await expectFieldError(page, s.role, messages.staff.errors.chooseRole);
  });

  for (const reason of ['', 'abc']) {
    test(`A11Y-10 / C3 revoke with reason ${JSON.stringify(reason)}: inline error on "Reason (required)", focused, dialog stays open, nothing revoked`, async ({ page }) => {
      await page.goto('/admin/staff');
      await revokeButton(page, 'inventory_operator', INV).click();
      const d = revokeDialog(page, 'inventory_operator', INV);
      await d.reason.fill(reason);
      await d.confirm.click();
      await expectFieldError(page, d.reason, messages.staff.errors.reasonTooShort);
      await expect(d.dialog).toBeVisible();
      await d.cancel.click();
      await expect(revokeButton(page, 'inventory_operator', INV)).toBeVisible();
    });
  }

  test.describe('announcements (@writes)', () => {
    test.afterEach(async ({}, info) => {
      await removeRoles(grantTargetEmail(info.parallelIndex));
    });

    test('A11Y-11 a successful grant and revoke are announced in role="status" regions', { tag: '@writes' }, async ({ page }, info) => {
      const target = grantTargetEmail(info.parallelIndex);
      await removeRoles(target);
      await page.goto('/admin/staff');
      await grantViaUi(page, target, 'priest_coordinator');
      const granted = statusMessage(page, staffCopy.granted(roleLabel('priest_coordinator'), target));
      await expect(granted).toBeVisible();
      await expect(granted).toHaveAttribute('aria-live', /polite/);
      await confirmRevoke(page, 'priest_coordinator', target, 'Announcement check');
      await expect(statusMessage(page, staffCopy.revoked(roleLabel('priest_coordinator'), target))).toBeVisible();
    });
  });
});
