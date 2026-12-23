// 04a step 15 — AC-27 anon gate for the ten /admin/kits routes (spec Part C §1 "@smoke = anon gate only", §4 prod
// smoke; plan step 15 "kits-gate.spec.ts admin part"). The storefront and /api/v1 part of this file is added at step 24.
// Prod-safe: no sign-in, no fixture users, no fixture kits, GET only. Ids are well-formed but invented: the proxy
// redirects anon before any page or database read, so they never need to exist.
import { expect, test } from '@playwright/test';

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
