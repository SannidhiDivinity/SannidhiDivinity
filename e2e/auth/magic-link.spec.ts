// AC-3 (magic link, C1 /auth/confirm), AC-2 at 360 px (link sign-in shows the account menu), A11Y-11 toast.
// Hosted-safe: the link comes from the admin API's generateLink (no email sent, NFR-PR3), fixture users only.
// Every session opened here is revoked by global teardown (zero-growth rule 3).
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { FIXTURE_USERS, localPart } from '../../tests/fixtures/users';
import { accountMenuButton, authCookies, confirmPathFor, signInWithLink, withUserLock } from '../helpers/auth';

const customer = FIXTURE_USERS.customer.email;
const storeAdmin = FIXTURE_USERS.store_admin.email;

test.describe('magic link', () => {
  test('AC-3 opened in the same browser that asked for the code, it lands on the stored next', async ({ page, context, baseURL }) => {
    // The sannidhi_next cookie is what requestOtp leaves in this browser (FR-2); planted here so no email is sent.
    await context.addCookies([{ name: 'sannidhi_next', value: '/admin', url: baseURL!, httpOnly: true, sameSite: 'Lax' }]);
    const landed = await signInWithLink(page, storeAdmin);
    expect(landed.pathname).toBe('/admin');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(localPart(storeAdmin)); // admin dashboard
    expect((await context.cookies()).some((c) => c.name === 'sannidhi_next' && c.value !== '')).toBe(false);
  });

  test('AC-3 opened in a different browser (no stored next), it lands on /', async ({ page, context }) => {
    const landed = await signInWithLink(page, customer);
    expect(landed.pathname).toBe('/');
    expect(landed.search).toBe('');
    expect((await authCookies(context)).length).toBeGreaterThan(0);
  });

  test('AC-2 after a link sign-in the header shows the account menu (both viewports, incl. 360 px)', async ({ page }) => {
    await signInWithLink(page, customer);
    await expect(accountMenuButton(page)).toBeVisible();
    await expect(page.getByRole('banner').getByRole('link', { name: messages.header.signIn })).toHaveCount(0);
  });

  test('A11Y-11 a successful sign-in announces "You\'re signed in." in a status region, once', async ({ page }) => {
    await signInWithLink(page, customer);
    await expect(page.getByRole('status').filter({ hasText: messages.toast.signedIn })).toBeVisible();
    await page.reload();
    await expect(page.getByText(messages.toast.signedIn)).toHaveCount(0); // one-shot flash
  });

  test('AC-3 a link can be used once: the second use goes to /sign-in?error=link_invalid', async ({ page, browser, baseURL }, info) => {
    const path = await withUserLock(customer, async () => {
      const p = await confirmPathFor(customer);
      await page.goto(p);
      return p;
    });
    await expect(page).toHaveURL((u) => u.pathname === '/');
    const other = await browser.newContext({ baseURL, extraHTTPHeaders: info.project.use.extraHTTPHeaders });
    try {
      const p2 = await other.newPage();
      await p2.goto(path);
      await expect(p2).toHaveURL((u) => u.pathname === '/sign-in' && u.searchParams.get('error') === 'link_invalid');
      await expect(p2.getByRole('alert').filter({ hasText: messages.signIn.errors.linkInvalid })).toBeVisible();
      expect(await authCookies(other)).toEqual([]);
    } finally {
      await other.close();
    }
  });

  for (const query of ['?token_hash=not-a-real-token&type=email', '?token_hash=x&type=recovery', '']) {
    test(`AC-3 an invalid link (${query || 'no parameters'}) shows the expired-link alert and no session`, async ({ page, context }) => {
      await page.goto(`/auth/confirm${query}`);
      await expect(page).toHaveURL((u) => u.pathname === '/sign-in' && u.searchParams.get('error') === 'link_invalid');
      await expect(page.getByRole('alert').filter({ hasText: messages.signIn.errors.linkInvalid })).toBeVisible();
      await expect(page.getByLabel(messages.signIn.emailLabel, { exact: true })).toBeVisible();
      expect(await authCookies(context)).toEqual([]);
    });
  }
});
