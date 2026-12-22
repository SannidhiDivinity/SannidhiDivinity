// 03a step 15 — AC-24 / D3 / C2: every Part B §1 route × 7 principals over HTTP (the unit twin is
// tests/unit/admin/catalogue-pages-require-role.test.ts). Hosted-safe (AC-31): GET only, fixed fixture users,
// ids read from the 02 fixture catalogue through the SA's own GET pages. No @writes.
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { KUTHU_VILAKKU, SUB_CATEGORIES } from '../../tests/fixtures/catalogue';
import { PRINCIPALS, storageStatePath, type Principal } from '../../tests/fixtures/users';
import { categoryIdFromTree, contextAs, MISSING_ID, paths, productIdFromList, variantIdFromPage } from '../helpers/admin-catalogue';

type Ids = { product: string; variant: string; category: string };
let ids: Ids;

test.beforeAll(async ({ browser }) => {
  const ctx = await contextAs(browser, 'store_admin');
  const page = await ctx.newPage();
  const product = await productIdFromList(page, 'kuthu', KUTHU_VILAKKU.name);
  const variant = await variantIdFromPage(page, product, KUTHU_VILAKKU.variants[0].sku);
  const category = await categoryIdFromTree(page, SUB_CATEGORIES[0].name);
  ids = { product, variant, category };
  await ctx.close();
});

// | route | IO allowed |   (SA ✓ everywhere; FO / PC / PR / customer 403; anon → sign-in)
const ROUTES: [name: string, path: (i: Ids) => string, io: boolean][] = [
  ['/admin/catalogue', () => paths.products, true],
  ['/admin/catalogue/products/new', () => paths.productNew, false],
  ['/admin/catalogue/products/<id>', (i) => paths.product(i.product), true],
  ['/admin/catalogue/products/<id>/variants', (i) => paths.variants(i.product), true],
  ['/admin/catalogue/products/<id>/variants/new', (i) => paths.variantNew(i.product), false],
  ['/admin/catalogue/products/<id>/variants/<variantId>', (i) => paths.variant(i.product, i.variant), true],
  ['/admin/catalogue/products/<id>/images', (i) => paths.images(i.product), true],
  ['/admin/catalogue/products/<id>/history', (i) => paths.history(i.product), false],
  ['/admin/catalogue/categories', () => paths.categories, true],
  ['/admin/catalogue/categories/new', () => paths.categoryNew, false],
  ['/admin/catalogue/categories/<id>', (i) => paths.category(i.category), true],
  ['/admin/inventory', () => paths.inventory, true],
  ['/admin/inventory/variants/<variantId>/receive', (i) => paths.receive(i.variant), true],
];

function expected(principal: Principal, io: boolean): 'allow' | 'deny' | 'sign-in' {
  if (principal === 'anon') return 'sign-in';
  if (principal === 'store_admin') return 'allow';
  if (principal === 'inventory_operator') return io ? 'allow' : 'deny';
  return 'deny';
}

for (const principal of PRINCIPALS) {
  test.describe(`as ${principal}`, () => {
    for (const [name, path, io] of ROUTES) {
      const want = expected(principal, io);
      const label = want === 'allow' ? '200' : want === 'deny' ? '403 Access denied' : '307 → /sign-in';
      test(`AC-24 ${name} as ${principal} → ${label}`, async ({ browser }) => {
        test.skip(test.info().project.name === 'mobile-360', 'the matrix runs once, on desktop');
        const url = path(ids);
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
            await expect(h1).not.toHaveText(messages.accessDenied.title);
            await expect(h1).not.toHaveText(messages.notFound.title);
          } else {
            // 403: the 01 AccessDenied page, naming nothing about the refused section (Part B §1).
            expect(res?.status()).toBe(403);
            await expect(h1).toHaveText(messages.accessDenied.title);
            await expect(page).toHaveTitle(`${messages.accessDenied.metaTitle} · Sannidhi`);
            await expect(page.getByRole('main')).not.toContainText(KUTHU_VILAKKU.name);
          }
        } finally {
          await ctx.close();
        }
      });
    }
  });
}

test.describe('unknown ids', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('Part B §1 a well-formed id with no row → the admin 404 inside the shell', async ({ page }) => {
    for (const url of [
      paths.product(MISSING_ID),
      paths.category(MISSING_ID),
      paths.receive(MISSING_ID),
    ]) {
      const res = await page.goto(url);
      expect(res?.status(), url).toBe(404);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.notFound.title);
    }
  });

  test('Part B §1 a malformed id → the admin 404, never a 500', async ({ page }) => {
    for (const url of ['/admin/catalogue/products/not-a-uuid', '/admin/catalogue/categories/123', '/admin/inventory/variants/x/receive']) {
      const res = await page.goto(url);
      expect(res?.status(), url).toBe(404);
    }
  });
});
