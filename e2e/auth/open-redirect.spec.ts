// AC-5 open-redirect safety (FR-2). Hosted-safe: no email is sent. The hostile `next` is placed where the
// app keeps it between the two steps (the sannidhi_next cookie, FR-2) and in the link's query string;
// sign-in must still land on this site's `/`.
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { FIXTURE_USERS } from '../../tests/fixtures/users';
import { confirmPathFor, signInWithLink, withUserLock } from '../helpers/auth';

const HOSTILE = ['https://evil.example', '//evil.example', '/\\evil.example', 'evil.example', '/%2F/evil.example'];
const customer = FIXTURE_USERS.customer.email;

test.describe('open redirect', () => {
  for (const next of HOSTILE) {
    test(`AC-5 stored next ${JSON.stringify(next)} → lands on this site's /`, async ({ page, context, baseURL }) => {
      await context.addCookies([
        { name: 'sannidhi_next', value: encodeURIComponent(next), url: baseURL!, httpOnly: true, sameSite: 'Lax' },
      ]);
      const landed = await signInWithLink(page, customer);
      expect(landed.origin).toBe(new URL(baseURL!).origin);
      expect(landed.pathname).toBe('/');
    });
  }

  test('AC-5 a next parameter on the link itself is ignored', async ({ page, baseURL }) => {
    await withUserLock(customer, async () => {
      await page.goto(`${await confirmPathFor(customer)}&next=${encodeURIComponent('https://evil.example')}`);
    });
    const landed = new URL(page.url());
    expect(landed.origin).toBe(new URL(baseURL!).origin);
    expect(landed.pathname).toBe('/');
  });

  for (const next of HOSTILE) {
    test(`AC-5 /sign-in?next=${JSON.stringify(next)} renders the normal form and links nowhere off-site`, async ({ page, baseURL }) => {
      const res = await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1, name: messages.signIn.emailHeading })).toBeVisible();
      const offSite = await page.locator('a[href]').evaluateAll(
        (links, origin) => links.map((a) => (a as HTMLAnchorElement).href).filter((h) => new URL(h).origin !== origin),
        new URL(baseURL!).origin,
      );
      expect(offSite).toEqual([]);
    });
  }
});
