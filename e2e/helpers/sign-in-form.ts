// Locators and steps for the two-step sign-in form (Part B §4). Accessible names are the contract.
// Submitting the email form sends mail, so every caller of requestCode() is tagged @local-mail
// (and @writes when it uses a grant-target or brand-new user).
import { expect, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { deleteMessagesTo, waitForSignInEmail, type SignInEmail } from '../../tests/fixtures/mailpit';

const m = messages.signIn;

export const signInForm = (page: Page) => ({
  emailHeading: page.getByRole('heading', { level: 1, name: m.emailHeading }),
  email: page.getByLabel(m.emailLabel, { exact: true }),
  sendCode: page.getByRole('button', { name: m.sendCode }),
  codeHeading: page.getByRole('heading', { level: 1, name: m.codeHeading }),
  code: page.getByLabel(m.codeLabel, { exact: true }),
  submitCode: page.getByRole('button', { name: m.submitCode, exact: true }),
  resend: page.getByRole('button', { name: /^Resend code/ }),
  useDifferentEmail: page.getByRole('button', { name: m.useDifferentEmail }),
});

export function signInPath(next?: string): string {
  return next ? `/sign-in?next=${encodeURIComponent(next)}` : '/sign-in';
}

/** Step 1 through the UI; returns the email Mailpit received (code + /auth/confirm link). @local-mail only. */
// Supabase Auth allows one code per email per `max_frequency` (supabase/config.toml, 1 s locally).
// The previous test on this worker may have sent a code to the same fixture email moments ago
// (by requestCode, keyboard Enter or Resend), so wait out that window before sending. Not a retry.
const OTP_COOLDOWN_MS = 1_100;

export async function requestCode(page: Page, email: string, next?: string): Promise<SignInEmail> {
  await page.waitForTimeout(OTP_COOLDOWN_MS);
  await deleteMessagesTo(email);
  const since = new Date();
  await page.goto(signInPath(next));
  const f = signInForm(page);
  await f.email.fill(email);
  await f.sendCode.click();
  await expect(f.codeHeading).toBeVisible();
  return waitForSignInEmail(email, { since });
}
