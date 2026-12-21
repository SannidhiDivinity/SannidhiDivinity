// AC-6 sign-out (FR-3), A11Y-11 sign-out toast. Hosted-safe: a NEW session is opened with an admin-generated
// link (no email) and signed out through the AccountMenu. Sign-out ends this session only (scope 'local'), so
// the shared fixture session from global setup stays valid for other tests.
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { FIXTURE_USERS, storageStatePath } from '../../tests/fixtures/users';
import { accountMenuButton, authCookies, signInWithLink, signOutViaMenu } from '../helpers/auth';

const customer = FIXTURE_USERS.customer.email;

test.describe('sign-out', () => {
  test('AC-6 Sign out clears the auth cookies, lands on / and a later /admin asks to sign in', async ({ page, context }) => {
    await signInWithLink(page, customer);
    await expect(accountMenuButton(page)).toBeVisible();
    await signOutViaMenu(page);

    await expect(page).toHaveURL((u) => u.pathname === '/');
    expect(await authCookies(context)).toEqual([]);
    await expect(page.getByRole('banner').getByRole('link', { name: messages.header.signIn })).toBeVisible();
    await expect(accountMenuButton(page)).toHaveCount(0);

    const res = await page.request.get('/admin', { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    const to = new URL(res.headers()['location'], page.url());
    expect(to.pathname + to.search).toBe('/sign-in?next=%2Fadmin');
  });

  test('A11Y-11 sign-out announces "You\'ve signed out." in a status region', async ({ page }) => {
    await signInWithLink(page, customer);
    await signOutViaMenu(page);
    await expect(page.getByRole('status').filter({ hasText: messages.toast.signedOut })).toBeVisible();
  });

  test('Zero-growth 3 signing out one browser leaves the other fixture sessions signed in', async ({ page, browser, baseURL }, info) => {
    await signInWithLink(page, customer);
    await signOutViaMenu(page);
    const shared = await browser.newContext({
      baseURL,
      storageState: storageStatePath('customer'),
      extraHTTPHeaders: info.project.use.extraHTTPHeaders,
    });
    try {
      const p = await shared.newPage();
      await p.goto('/');
      await expect(accountMenuButton(p)).toBeVisible();
    } finally {
      await shared.close();
    }
  });
});
