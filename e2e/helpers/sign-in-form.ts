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

// Supabase Auth allows one code per email per `max_frequency` (supabase/config.toml, 1 s locally).
// Each worker remembers when it last sent a code to each email (requestCode, keyboard Enter, Resend:
// specs that send without requestCode call markCodeSent right after their send action), and
// requestCode waits only the rest of the window since that send. Not a retry: the server cooldown stays real.
const OTP_COOLDOWN_MS = 1_100;
const lastSentAt = new Map<string, number>(); // module-level: one map per Playwright worker

/** Record that a sign-in code was just sent to `email` (call right after the send action). */
export function markCodeSent(email: string): void {
  lastSentAt.set(email, Date.now());
}

/** Wait out what is left of the per-email cooldown since this worker's last send to `email`. */
export async function waitForCodeCooldown(page: Page, email: string): Promise<void> {
  const last = lastSentAt.get(email);
  if (last === undefined) return;
  const remaining = last + OTP_COOLDOWN_MS - Date.now();
  if (remaining > 0) await page.waitForTimeout(remaining);
}

/** Step 1 through the UI; returns the email Mailpit received (code + /auth/confirm link). @local-mail only. */
export async function requestCode(page: Page, email: string, next?: string): Promise<SignInEmail> {
  await waitForCodeCooldown(page, email);
  await deleteMessagesTo(email);
  const since = new Date();
  await page.goto(signInPath(next));
  const f = signInForm(page);
  await f.email.fill(email);
  await f.sendCode.click();
  markCodeSent(email);
  await expect(f.codeHeading).toBeVisible();
  return waitForSignInEmail(email, { since });
}
