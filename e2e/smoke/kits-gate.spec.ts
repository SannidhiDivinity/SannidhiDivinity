// 04a step 15 — AC-27 anon gate for the ten /admin/kits routes (spec Part C §1 "@smoke = anon gate only", §4 prod
// smoke; plan step 15 "kits-gate.spec.ts admin part"). Step 24 adds the storefront and /api/v1 part (Part C §1:
// "/kits, /poojas → 200 (empty state is valid on prod), /api/v1/kits → 200 {data:[]…} shape").
// Prod-safe: no sign-in, no fixture users, no fixture kits, GET only. Ids are well-formed but invented: the proxy
// redirects anon before any page or database read, so they never need to exist. Slugs below are invented and never
// seeded, so they are 404 everywhere. The storefront checks hold with or without kits (list or empty state).
import { expect, test } from '@playwright/test';
import { K } from '../../tests/fixtures/kits-copy';
import { expectPublicCache } from '../helpers/catalogue';

const SMOKE = { tag: '@smoke' };
const KID = '00000000-0000-4000-8000-0000000e4a01';
const TID = '00000000-0000-4000-8000-0000000e4a02';
const PID = '00000000-0000-4000-8000-0000000e4a03';

const ROUTES: { path: string; shown: string }[] = [
  { path: '/admin/kits', shown: '/admin/kits ' },
  { path: '/admin/kits/new', shown: '/admin/kits/new' },
  { path: `/admin/kits/${KID}`, shown: '/admin/kits/<id> ' },
  { path: `/admin/kits/${KID}/tiers/new`, shown: '/admin/kits/<id>/tiers/new' },
  { path: `/admin/kits/${KID}/tiers/${TID}`, shown: '/admin/kits/<id>/tiers/<tierId>' },
  { path: '/admin/kits/price-check', shown: '/admin/kits/price-check' },
  { path: '/admin/kits/poojas', shown: '/admin/kits/poojas ' },
  { path: '/admin/kits/poojas/new', shown: '/admin/kits/poojas/new' },
  { path: `/admin/kits/poojas/${PID}`, shown: '/admin/kits/poojas/<id>' },
  { path: '/admin/kits/types', shown: '/admin/kits/types' },
];

test.describe('04a anon gate (admin)', () => {
  for (const { path, shown } of ROUTES) {
    test(`AC-27 ${shown.trim()} as anon → 307 /sign-in?next=<path>`, SMOKE, async ({ request }) => {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status()).toBe(307);
      const to = new URL(res.headers()['location'], 'http://placeholder.test');
      expect(to.pathname + to.search).toBe(`/sign-in?next=${encodeURIComponent(path)}`);
    });
  }

  test('AC-27 /admin/kits with list filters as anon keeps the query in next', SMOKE, async ({ request }) => {
    const path = '/admin/kits?q=homam&status=inactive';
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    const to = new URL(res.headers()['location'], 'http://placeholder.test');
    expect(to.pathname).toBe('/sign-in');
    expect(to.searchParams.get('next')).toBe(path);
  });

  test('AC-27 /admin/kits/price-check?status=above_mrp_total as anon keeps the query in next', SMOKE, async ({ request }) => {
    const path = '/admin/kits/price-check?status=above_mrp_total';
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    const to = new URL(res.headers()['location'], 'http://placeholder.test');
    expect(to.searchParams.get('next')).toBe(path);
  });
});

const MISSING_KIT = 'smoke-no-such-kit-04a';
const MISSING_POOJA = 'smoke-no-such-pooja-04a';
const META_KEYS = ['facets', 'page', 'pageSize', 'total', 'totalPages'];

test.describe('04a anon storefront and API (prod-safe)', () => {
  test('AC-23 /kits as anon → 200, one h1 "Pooja Kits" (kit list or the empty state)', SMOKE, async ({ page }) => {
    const res = await page.goto('/kits');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(K.kitsTitle);
    await expect(page).toHaveTitle(K.titles.kits);
  });

  test('AC-21 /poojas as anon → 200, one h1 "Poojas" (pooja list or the empty state)', SMOKE, async ({ page }) => {
    const res = await page.goto('/poojas');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(K.poojasTitle);
    await expect(page).toHaveTitle(K.titles.poojas);
  });

  test('AC-24 / AC-22 an unknown kit or pooja page → 404', SMOKE, async ({ request }) => {
    expect((await request.get(`/kits/${MISSING_KIT}`)).status()).toBe(404);
    expect((await request.get(`/poojas/${MISSING_POOJA}`)).status()).toBe(404);
  });

  for (const path of ['/api/v1/kits', '/api/v1/poojas']) {
    test(`AC-25 GET ${path} as anon → 200 { data: [...], meta }, CDN-cacheable`, SMOKE, async ({ request }) => {
      const res = await request.get(path);
      expect(res.status()).toBe(200);
      expectPublicCache(res);
      const body = (await res.json()) as { data: unknown; meta: Record<string, unknown> };
      expect(Array.isArray(body.data)).toBe(true);
      expect(Object.keys(body.meta).sort()).toEqual(META_KEYS);
      expect(body.meta.page).toBe(1);
    });
  }

  test('AC-25 GET /api/v1/kits/<unknown> → 404 NOT_FOUND, no-store', SMOKE, async ({ request }) => {
    const res = await request.get(`/api/v1/kits/${MISSING_KIT}`);
    expect(res.status()).toBe(404);
    expect(res.headers()['cache-control'] ?? '').toMatch(/no-store/);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('NOT_FOUND');
  });
});
