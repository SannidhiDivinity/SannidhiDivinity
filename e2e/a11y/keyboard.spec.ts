// A11Y-2 (keyboard-only sign-in), A11Y-3 (step-2 focus), A11Y-17 (code input) — sign-in parts (plan step 11).
// The code step is reached by submitting the email form → @local-mail; a per-worker grant-target user is used
// so parallel OTP requests don't overwrite each other → @writes. Step 14 adds A11Y-4 (role grant) here.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { deleteMessagesTo, waitForSignInEmail } from '../../tests/fixtures/mailpit';
import { grantTargetEmail } from '../../tests/fixtures/users';
import { accountMenuButton } from '../helpers/auth';
import { requestCode, signInForm } from '../helpers/sign-in-form';

const LOCAL = { tag: ['@local-mail', '@writes'] };

/** Presses Tab until `target` has focus (keyboard only); fails after `max` presses. */
async function tabTo(page: Page, target: Locator, max = 40) {
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

async function focusedName(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return '';
    const label = el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent : null;
    return (el.getAttribute('aria-label') ?? label ?? el.textContent ?? '').trim();
  });
}

test.describe('keyboard sign-in', () => {
  test('A11Y-2 keyboard only: email → Send code → code → Sign in lands on / signed in, in visual order', LOCAL, async ({ page }, info) => {
    const email = grantTargetEmail(info.parallelIndex);
    const f = signInForm(page);
    await deleteMessagesTo(email);
    const since = new Date();
    await page.goto('/sign-in');

    await tabTo(page, f.email);
    await page.keyboard.type(email);
    await page.keyboard.press('Tab');
    await expect(f.sendCode).toBeFocused(); // email → Send code
    await page.keyboard.press('Enter');
    await expect(f.codeHeading).toBeVisible();

    const mail = await waitForSignInEmail(email, { since });
    await tabTo(page, f.code);
    await page.keyboard.type(mail.code);
    await page.keyboard.press('Tab');
    await expect(f.submitCode).toBeFocused(); // code → Sign in
    await page.keyboard.press('Tab');
    expect(await focusedName(page)).toMatch(/^Resend code/); // → Resend code (or its countdown)…
    await page.keyboard.press('Shift+Tab');
    await expect(f.submitCode).toBeFocused();
    await page.keyboard.press('Enter');

    await page.waitForURL((u) => u.pathname === '/');
    await expect(accountMenuButton(page)).toBeVisible();
  });

  test('A11Y-2 step-2 focus order: code → Sign in → Resend code → Use a different email', LOCAL, async ({ page }, info) => {
    test.setTimeout(100_000);
    await requestCode(page, grantTargetEmail(info.parallelIndex));
    const f = signInForm(page);
    await expect(f.resend).toBeEnabled({ timeout: 70_000 }); // disabled controls are skipped by Tab
    await f.code.focus();
    await page.keyboard.press('Tab');
    await expect(f.submitCode).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(f.resend).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(f.useDifferentEmail).toBeFocused();
  });

  test('A11Y-3 after step 1, focus is on "Check your email" (or the code field)', LOCAL, async ({ page }, info) => {
    await requestCode(page, grantTargetEmail(info.parallelIndex));
    const f = signInForm(page);
    const onHeading = await f.codeHeading.evaluate((el) => el === document.activeElement);
    const onCode = await f.code.evaluate((el) => el === document.activeElement);
    expect(onHeading || onCode, 'focus moved to the step-2 heading or code field').toBe(true);
  });

  test('A11Y-3 "Use a different email" returns to step 1 with the email kept and focused', LOCAL, async ({ page }, info) => {
    const email = grantTargetEmail(info.parallelIndex);
    await requestCode(page, email);
    const f = signInForm(page);
    await f.useDifferentEmail.click();
    await expect(f.emailHeading).toBeVisible();
    await expect(f.email).toHaveValue(email);
    await expect(f.email).toBeFocused();
  });

  test('A11Y-17 code field: numeric keypad, one-time-code autofill, 6 characters, paste fills it', LOCAL, async ({ page, context }, info) => {
    await requestCode(page, grantTargetEmail(info.parallelIndex));
    const f = signInForm(page);
    await expect(f.code).toHaveAttribute('inputmode', 'numeric');
    await expect(f.code).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(f.code).toHaveAttribute('maxlength', '6');
    await expect(page.getByLabel(messages.signIn.codeLabel)).toHaveCount(1); // one field, not six boxes

    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(() => navigator.clipboard.writeText('123456'));
    await f.code.focus();
    await page.keyboard.press('ControlOrMeta+V');
    await expect(f.code).toHaveValue('123456');
  });
});
