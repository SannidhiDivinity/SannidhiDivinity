// 03b step 17 — AC-27 / AC-16 / AC-11: the four new 03b routes × 7 principals over HTTP (the unit twin is
// tests/unit/admin/stock-ops-pages-require-role.test.ts). Hosted-safe (AC-34): GET only, the fixed fixture users,
// the variant id read from the 02 fixture catalogue through the SA's own GET page (the 03a "Receive stock for {SKU}"
// link on /admin/inventory?q=…), no SQL, no submit. No @writes. Titles per Part B §11 (A11Y-17); a refused page is
// the 01 AccessDenied page naming nothing (Part B §1, A11Y-13).
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { TURMERIC } from '../../tests/fixtures/catalogue';
import { H1, TITLES } from '../../tests/fixtures/admin-stock-copy';
import { PRINCIPALS, storageStatePath, type Principal } from '../../tests/fixtures/users';
import { contextAs, MISSING_ID, paths, variantIdFromInventory } from '../helpers/admin-catalogue';

let variantId: string;

test.beforeAll(async ({ browser }) => {
  const ctx = await contextAs(browser, 'store_admin');
  const page = await ctx.newPage();
  variantId = await variantIdFromInventory(page, TURMERIC.sku);
  await ctx.close();
});

// Part A AC-27: | route | IO allowed | h1 | title |   (SA ✓ everywhere; FO / PC / PR / customer 403; anon → sign-in)
const ROUTES: [name: string, path: (id: string) => string, io: boolean, h1: string, title: string][] = [
  ['/admin/inventory/low-stock', () => paths.lowStock, true, H1.lowStock, TITLES.lowStock],
  ['/admin/inventory/variants/<id>/adjust', (id) => paths.adjust(id), true, H1.adjust, TITLES.adjust(TURMERIC.sku)],
  ['/admin/inventory/variants/<id>/history', (id) => paths.stockHistory(id), true, H1.history, TITLES.history(TURMERIC.sku)],
  ['/admin/catalogue/prices', () => paths.prices, false, H1.prices, TITLES.prices],
];

function expected(principal: Principal, io: boolean): 'allow' | 'deny' | 'sign-in' {
  if (principal === 'anon') return 'sign-in';
  if (principal === 'store_admin') return 'allow';
  if (principal === 'inventory_operator') return io ? 'allow' : 'deny';
  return 'deny';
}

for (const principal of PRINCIPALS) {
  test.describe(`as ${principal}`, () => {
    for (const [name, path, io, h1Text, title] of ROUTES) {
      const want = expected(principal, io);
      const label = want === 'allow' ? '200' : want === 'deny' ? '403 Access denied' : '307 → /sign-in';
      test(`AC-27 ${name} as ${principal} → ${label}`, async ({ browser }) => {
        test.skip(test.info().project.name === 'mobile-360', 'the matrix runs once, on desktop');
        const url = path(variantId);
        const ctx = await contextAs(browser, principal);
        const page = await ctx.newPage();
        try {
          if (want === 'sign-in') {
            const res = await page.request.get(url, { maxRedirects: 0 });
            expect(res.status()).toBe(307);
            const to = new URL(res.headers()['location'], 'http://placeholder.test');
            expect(to.pathname + to.search).toBe(`/sign-in?next=${encodeURIComponent(url)}`);
            return;
          }
          const res = await page.goto(url);
          const h1 = page.getByRole('heading', { level: 1 });
          if (want === 'allow') {
            expect(res?.status()).toBe(200);
            await expect(h1).toHaveCount(1);
            await expect(h1).toHaveText(h1Text);
            await expect(page).toHaveTitle(title);
          } else {
            // 403: the 01 AccessDenied page, naming nothing about the refused section (Part B §1).
            expect(res?.status()).toBe(403);
            await expect(h1).toHaveText(messages.accessDenied.title);
            await expect(page).toHaveTitle(`${messages.accessDenied.metaTitle} · Sannidhi`);
            await expect(page.getByRole('main')).not.toContainText(TURMERIC.sku);
            await expect(page.getByRole('main')).not.toContainText(TURMERIC.name);
          }
        } finally {
          await ctx.close();
        }
      });
    }
  });
}

test.describe('unknown and malformed variant ids', () => {
  test.use({ storageState: storageStatePath('inventory_operator') });

  test('AC-8 Part B §1 a well-formed id with no row → the admin 404 inside the shell', async ({ page }) => {
    for (const url of [paths.adjust(MISSING_ID), paths.stockHistory(MISSING_ID)]) {
      const res = await page.goto(url);
      expect(res?.status(), url).toBe(404);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.notFound.title);
    }
  });

  test('Part B §1 a malformed id → the admin 404, never a 500', async ({ page }) => {
    for (const url of ['/admin/inventory/variants/not-a-uuid/adjust', '/admin/inventory/variants/123/history']) {
      const res = await page.goto(url);
      expect(res?.status(), url).toBe(404);
    }
  });
});

test.describe('NFR-S5 admin stock pages are dynamic (no shared cache)', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('NFR-S5 low stock, adjust, history and prices responses carry no s-maxage / public cache header', async ({ page }) => {
    for (const url of [paths.lowStock, paths.adjust(variantId), paths.stockHistory(variantId), paths.prices]) {
      const res = await page.goto(url);
      expect(res?.status(), url).toBe(200);
      const cc = res?.headers()['cache-control'] ?? '';
      expect(cc, url).not.toMatch(/s-maxage|\bpublic\b/);
    }
  });
});
