// AC-38 (C7): a signed-in user who requests /sign-in is sent to / with a 307, `next` ignored, the form is
// never rendered and no code is sent. Hosted-safe: GET only, shared fixture sessions from global setup.
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { ANON_STATE, storageStatePath, type SignedInPrincipal } from '../../tests/fixtures/users';

const SIGNED_IN: SignedInPrincipal[] = ['customer', 'store_admin'];

for (const principal of SIGNED_IN) {
  test.describe(`signed in as ${principal}`, () => {
    test.use({ storageState: storageStatePath(principal) });

    for (const path of ['/sign-in', '/sign-in?next=%2Fadmin', '/sign-in?next=https%3A%2F%2Fevil.example']) {
      test(`AC-38 GET ${path} → 307 to /`, async ({ page }) => {
        const res = await page.request.get(path, { maxRedirects: 0 });
        expect(res.status()).toBe(307);
        const to = new URL(res.headers()['location'], new URL(path, 'http://placeholder.test').href);
        expect(to.pathname + to.search).toBe('/');
      });
    }

    test('AC-38 navigating to /sign-in shows the home page, never the email form', async ({ page }) => {
      await page.goto('/sign-in?next=%2Fadmin');
      await expect(page).toHaveURL((u) => u.pathname === '/' && u.search === '');
      await expect(page.getByLabel(messages.signIn.emailLabel, { exact: true })).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1, name: messages.home.heroTitle })).toBeVisible();
    });
  });
}

test.describe('signed out', () => {
  test.use({ storageState: { ...ANON_STATE, cookies: [], origins: [] } });

  test('AC-38 control: signed out, /sign-in renders step 1 (200)', async ({ page }) => {
    const res = await page.goto('/sign-in');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: messages.signIn.emailHeading })).toBeVisible();
    await expect(page.getByLabel(messages.signIn.emailLabel, { exact: true })).toBeVisible();
  });
});
