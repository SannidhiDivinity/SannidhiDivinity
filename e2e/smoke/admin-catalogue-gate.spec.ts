// 03a step 15 — AC-24 anon gate for every Part B §1 route (spec Part C §1: `@smoke` = anon gate only).
// Prod-safe: no sign-in, no fixture users, no fixture catalogue, GET only. Ids are well-formed but invented: the
// proxy redirects anon before any page or database read, so they never need to exist.
import { expect, test } from '@playwright/test';

const SMOKE = { tag: '@smoke' };
const ID = '00000000-0000-4000-8000-0000000e3a01';
const VID = '00000000-0000-4000-8000-0000000e3a02';

const ROUTES = [
  '/admin/catalogue',
  '/admin/catalogue/products/new',
  `/admin/catalogue/products/${ID}`,
  `/admin/catalogue/products/${ID}/variants`,
  `/admin/catalogue/products/${ID}/variants/new`,
  `/admin/catalogue/products/${ID}/variants/${VID}`,
  `/admin/catalogue/products/${ID}/images`,
  `/admin/catalogue/products/${ID}/history`,
  '/admin/catalogue/categories',
  '/admin/catalogue/categories/new',
  `/admin/catalogue/categories/${ID}`,
  '/admin/inventory',
  `/admin/inventory/variants/${VID}/receive`,
];

test.describe('03a anon gate', () => {
  for (const path of ROUTES) {
    test(`AC-24 ${path.replace(ID, '<id>').replace(VID, '<variantId>')} as anon → 307 /sign-in?next=<path>`, SMOKE, async ({ request }) => {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status()).toBe(307);
      const to = new URL(res.headers()['location'], 'http://placeholder.test');
      expect(to.pathname + to.search).toBe(`/sign-in?next=${encodeURIComponent(path)}`);
    });
  }

  test('AC-24 /admin/catalogue?q=lamp as anon keeps the query in next', SMOKE, async ({ request }) => {
    const res = await request.get('/admin/catalogue?q=lamp', { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    const to = new URL(res.headers()['location'], 'http://placeholder.test');
    expect(to.searchParams.get('next')).toBe('/admin/catalogue?q=lamp');
  });
});
