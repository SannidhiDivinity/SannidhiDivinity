// 04a step 25 — storefront visibility that depends on GLOBAL storefront state (spec Part C §1 `@writes @local-only`
// cases (a)–(c); Part A AC-20 menu and home card, AC-23 lists after an activation, AC-14 drift reaching storefront
// HTML; Part B §3, §4, §6 empty states; A11Y-9 no-data branch; plan step 25, P12: every @local-only storefront case
// lives here, never under e2e/catalogue/**).
// Ephemeral stacks only: @writes @local-only runs in the `exclusive` project (one worker, after the parallel projects),
// because it hides every kit and pooja for a moment. Every change is undone in `finally` (deactivateAllKitsLocalOnly's
// restore re-activates exactly the rows it hid). Own rows come from seedKitScenario (E2E4A- SKUs, sort ≥ 9000).
// Builder contract: tests/unit/components/layout/main-nav-offerings.test.tsx (header, home card, rail) and the page
// contracts in e2e/catalogue/{kits,poojas}.spec.ts (empty states: h2 messages.kits.kitList.emptyTitle /
// messages.kits.poojaList.emptyTitle, text messages.kits.emptyText, link "Shop products" → /shop, HTTP 200; the h1
// stays "Pooja Kits" / "Poojas").
import { expect, test, type Page } from '@playwright/test';
import { K } from '../../tests/fixtures/kits-copy';
import { mainNav } from '../helpers/catalogue';
import { deactivateAllKitsLocalOnly, kitSql, seedKitScenario } from '../helpers/admin-kits';
import { kitCardSlugs, poojaCardSlugs } from '../helpers/kits-storefront';

const LOCAL = { tag: ['@writes', '@local-only'] };
const NAV = { kits: 'Pooja Kits', poojas: 'Poojas' };
const COMING_SOON = 'Coming soon';
const offeringsCard = (page: Page, title: string) =>
  page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true }) });

async function expectNoKitLinksInNav(page: Page) {
  const nav = await mainNav(page);
  await expect(nav.getByRole('link', { name: new RegExp(`^${NAV.kits}`) })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: new RegExp(`^${NAV.poojas}`) })).toHaveCount(0);
  await expect(nav.getByRole('listitem').filter({ hasText: NAV.kits })).toContainText(COMING_SOON);
  await expect(nav.getByRole('listitem').filter({ hasText: NAV.poojas }).first()).toContainText(COMING_SOON);
}

test.describe('A11Y-9 / AC-20 / AC-23 nothing visible, then one activation', () => {
  test('A11Y-9 with no visible kit or pooja the nav, home card and rail stay "Coming soon"; AC-20/AC-23 one activation brings them live', LOCAL, async ({ page, request }) => {
    const s = await seedKitScenario();
    const ready = s.kits.ready;
    const pooja = s.poojas.poojaOn;
    const restore = await deactivateAllKitsLocalOnly();
    try {
      // ---- no data (A11Y-9)
      await page.goto('/');
      await expectNoKitLinksInNav(page);
      const kitsCard = offeringsCard(page, 'Pooja Kits');
      await expect(kitsCard).toContainText(COMING_SOON);
      await expect(kitsCard).toContainText(K.kitsText);
      await expect(kitsCard.getByRole('link')).toHaveCount(0);
      await expect(page.getByRole('heading', { name: K.popularKits })).toHaveCount(0);
      await expect(page.getByRole('main').locator('a[href^="/kits"], a[href^="/poojas"]')).toHaveCount(0);

      // Direct URLs still answer 200 with their empty states (Part B §4, §6).
      let res = await page.goto('/kits');
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(K.kitsTitle);
      await expect(page.getByRole('heading', { level: 2, name: K.kitListEmptyTitle })).toBeVisible();
      await expect(page.getByRole('main')).toContainText(K.emptyText);
      await expect(page.getByRole('main').getByRole('link', { name: K.shopProducts })).toHaveAttribute('href', '/shop');
      expect(await kitCardSlugs(page.getByRole('main'))).toEqual([]);

      res = await page.goto('/poojas');
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(K.poojasTitle);
      await expect(page.getByRole('heading', { level: 2, name: K.poojaListEmptyTitle })).toBeVisible();
      await expect(page.getByRole('main').getByRole('link', { name: K.shopProducts })).toHaveAttribute('href', '/shop');
      await expect(page.getByRole('navigation', { name: K.poojaTypes })).toHaveCount(0);

      const empty = (await (await request.get('/api/v1/kits')).json()) as { data: unknown[]; meta: { total: number } };
      expect(empty.data).toEqual([]);
      expect(empty.meta.total).toBe(0);
      expect((await request.get(`/kits/${ready.slug}`)).status()).toBe(404);

      // ---- one activation (AC-20, AC-23): the scenario pooja and its "ready" kit (default tier Basic, fixed ₹100)
      await kitSql('update public.poojas set is_active = true where id = $1 and not is_active', [pooja.id]);
      await kitSql('update public.kits set is_active = true where id = $1 and not is_active', [ready.id]);

      await page.goto('/');
      const nav = await mainNav(page);
      await expect(nav.getByRole('link', { name: NAV.kits, exact: true })).toHaveAttribute('href', '/kits');
      await expect(nav.getByRole('link', { name: NAV.poojas, exact: true })).toHaveAttribute('href', '/poojas');
      await page.goto('/');
      await expect(offeringsCard(page, 'Pooja Kits').getByRole('link', { name: K.exploreKits })).toHaveAttribute('href', '/kits');
      expect(await kitCardSlugs(page.getByRole('region', { name: K.popularKits }))).toEqual([ready.slug]);

      await page.goto('/kits');
      expect(await kitCardSlugs(page.getByRole('main'))).toEqual([ready.slug]);
      await page.goto('/poojas');
      expect(await poojaCardSlugs(page.getByRole('main'))).toEqual([pooja.slug]);
      res = await page.goto(`/kits/${ready.slug}`);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('main')).toContainText('₹100');
      const live = (await (await request.get('/api/v1/kits')).json()) as { data: { slug: string }[] };
      expect(live.data.map((k) => k.slug)).toEqual([ready.slug]);
    } finally {
      await kitSql('update public.kits set is_active = false where id = $1 and is_active', [ready.id]);
      await restore();
    }
  });
});

test.describe('AC-14 drift reaches the storefront', () => {
  test('AC-14 a product price edit moves a calculated kit price on the next page load; the API keeps its 60 s cache header', LOCAL, async ({ page, request }) => {
    const s = await seedKitScenario();
    const kit = s.kits.live2; // active, one tier "Main": calculated, no discount, Camphor × 1 (₹50)
    const cam = s.variants.CAM;
    let res = await page.goto(`/kits/${kit.slug}`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('main')).toContainText('₹50');

    // ₹55 stays within Camphor's MRP (₹60): the database refuses a price above MRP (02 CHECK).
    await kitSql('update public.product_variants set price_paise = $2 where id = $1', [cam.id, 5500]);
    try {
      res = await page.goto(`/kits/${kit.slug}`);
      expect(res?.status()).toBe(200);
      const text = (await page.getByRole('main').innerText()).replace(/\s+/g, ' ');
      expect(text).toContain('₹55');
      expect(text).not.toMatch(/₹50(?!\d)/);
      expect(res?.headers()['cache-control'] ?? '').not.toMatch(/s-maxage/);

      const api = await request.get(`/api/v1/kits/${kit.slug}`);
      expect(api.status()).toBe(200);
      expect(api.headers()['cache-control']).toBe('public, s-maxage=60, stale-while-revalidate=300');
      const body = (await api.json()) as { data: { tiers: { pricePaise: number }[] } };
      expect(body.data.tiers[0].pricePaise).toBe(5500);
    } finally {
      await kitSql('update public.product_variants set price_paise = $2 where id = $1', [cam.id, cam.pricePaise]);
    }
  });
});
