// AC-1, AC-2, AC-4 (wrong code), AC-7 (new user) — email OTP sign-in through the UI (plan step 11).
// Submits the email form, so every test is @local-mail (Mailpit; never on hosted, NFR-PR3).
// Each worker signs in its own grant-target user (parallel OTP requests for one user overwrite each other),
// so the tests also carry @writes (ephemeral stacks only, zero-growth rule 1).
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { createAdminClient, findUserId, rolesOf } from '../../tests/fixtures/admin-client';
import { countMessagesTo } from '../../tests/fixtures/mailpit';
import { grantTargetEmail } from '../../tests/fixtures/users';
import { accountMenuButton, authCookies, openAccountMenu } from '../helpers/auth';
import { requestCode, signInForm } from '../helpers/sign-in-form';

const LOCAL = { tag: ['@local-mail', '@writes'] };

test.describe('email OTP sign-in', () => {
  test('AC-1 submitting an email moves to the code step for that email and sends one code + link', LOCAL, async ({ page }, info) => {
    const email = grantTargetEmail(info.parallelIndex);
    const mail = await requestCode(page, email);
    const f = signInForm(page);
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByText(messages.signIn.codeSentTo(email))).toBeVisible();
    await expect(f.code).toBeVisible();
    expect(mail.code).toMatch(/^\d{6}$/);
    expect(new URL(mail.link).pathname).toBe('/auth/confirm');
    expect(new URL(mail.link).searchParams.get('type')).toBe('email');
    expect(await countMessagesTo(email)).toBe(1);
  });

  test('AC-2 the right code signs in, lands on next and the header shows the account menu with Sign out', LOCAL, async ({ page, context }, info) => {
    const email = grantTargetEmail(info.parallelIndex);
    const next = '/?from=sign-in';
    const mail = await requestCode(page, email, next);
    const f = signInForm(page);
    await f.code.fill(mail.code);
    await f.submitCode.click();
    await page.waitForURL((u) => u.pathname === '/' && u.searchParams.get('from') === 'sign-in');
    expect((await authCookies(context)).length).toBeGreaterThan(0);
    await expect(page.getByRole('status').filter({ hasText: messages.toast.signedIn })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('link', { name: messages.header.signIn })).toHaveCount(0);
    const menu = await openAccountMenu(page);
    await expect(menu.getByRole('menuitem', { name: messages.accountMenu.signOut })).toBeVisible();
    await expect(menu).toContainText(email);
  });

  test('AC-4 a wrong code shows the one error message, creates no session and allows a new code', LOCAL, async ({ page, context }, info) => {
    test.setTimeout(100_000); // resend countdown: OTP_RESEND_SECONDS (CI 2 s, default 60 s)
    const email = grantTargetEmail(info.parallelIndex);
    const mail = await requestCode(page, email);
    const wrong = mail.code === '000000' ? '111111' : '000000';
    const f = signInForm(page);
    await f.code.fill(wrong);
    await f.submitCode.click();
    await expect(page.getByText(messages.signIn.errors.codeInvalid)).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in/);
    expect(await authCookies(context)).toEqual([]);
    await expect(accountMenuButton(page)).toHaveCount(0);
    // "the user can request a new code": the resend control is there (enabled once the countdown ends).
    await expect(f.resend).toBeVisible();
    await expect(f.resend).toBeEnabled({ timeout: 70_000 });
  });

  test('AC-1 an unknown email gets exactly the same screen as a known one', LOCAL, async ({ page }, info) => {
    test.setTimeout(60_000);
    const known = grantTargetEmail(info.parallelIndex);
    const unknown = `e2e-new-${Date.now()}-${info.parallelIndex}-${info.project.name}@sannidhi.test`;
    const screens: string[] = [];
    for (const email of [known, unknown]) {
      await requestCode(page, email);
      const text = (await page.getByRole('main').innerText()).replaceAll(email, '<email>');
      screens.push(text.replace(/\d+ s\b/g, 'N s'));
    }
    expect(screens[1]).toBe(screens[0]);
  });

  test('AC-7 a brand-new email gets a 6-digit code, signs in, and has a profile with no staff role', LOCAL, async ({ page }, info) => {
    const email = `e2e-new-${Date.now()}-${info.parallelIndex}-${info.project.name}@sannidhi.test`;
    const mail = await requestCode(page, email);
    expect(mail.code).toMatch(/^\d{6}$/); // first-time users get the same template (risk row: confirmation template)
    const f = signInForm(page);
    await f.code.fill(mail.code);
    await f.submitCode.click();
    await page.waitForURL((u) => u.pathname === '/');
    await expect(accountMenuButton(page)).toBeVisible();
    const admin = createAdminClient();
    const id = await findUserId(admin, email);
    expect(id, 'profile row created by the auth trigger').toBeTruthy();
    const { data } = await admin.from('profiles').select('preferred_locale').eq('id', id!).single();
    expect(data?.preferred_locale).toBe('en');
    expect(await rolesOf(admin, id!)).toEqual([]);
  });
});
