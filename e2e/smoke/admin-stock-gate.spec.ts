// 03b step 17 — AC-27 anon gate for the four new 03b routes (spec Part C §1 "@smoke = anon gate only", §4 prod smoke).
// Prod-safe: no sign-in, no fixture users, no fixture catalogue, GET only. Ids are well-formed but invented: the proxy
// redirects anon before any page or database read, so they never need to exist.
import { expect, test } from '@playwright/test';

const SMOKE = { tag: '@smoke' };
const VID = '00000000-0000-4000-8000-0000000e3b01';

const ROUTES = [
  '/admin/inventory/low-stock',
  `/admin/inventory/variants/${VID}/adjust`,
  `/admin/inventory/variants/${VID}/history`,
  '/admin/catalogue/prices',
];

test.describe('03b anon gate', () => {
  for (const path of ROUTES) {
    test(`AC-27 ${path.replace(VID, '<variantId>')} as anon → 307 /sign-in?next=<path>`, SMOKE, async ({ request }) => {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status()).toBe(307);
      const to = new URL(res.headers()['location'], 'http://placeholder.test');
      expect(to.pathname + to.search).toBe(`/sign-in?next=${encodeURIComponent(path)}`);
    });
  }

  test('AC-27 /admin/inventory/low-stock?show=out as anon keeps the query in next', SMOKE, async ({ request }) => {
    const res = await request.get('/admin/inventory/low-stock?show=out', { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    const to = new URL(res.headers()['location'], 'http://placeholder.test');
    expect(to.searchParams.get('next')).toBe('/admin/inventory/low-stock?show=out');
  });

  test('AC-27 /admin/catalogue/prices with rule params as anon → sign-in, nothing rendered', SMOKE, async ({ request }) => {
    const path = '/admin/catalogue/prices?mode=percent&direction=up&value=10';
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    const to = new URL(res.headers()['location'], 'http://placeholder.test');
    expect(to.pathname).toBe('/sign-in');
    expect(to.searchParams.get('next')).toBe(path);
  });
});
