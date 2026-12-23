// 03b step 18 — low-stock list, inventory sub-nav and row links, admin home card (spec Part A AC-12, AC-13, AC-14,
// AC-15, AC-37, FR-10, NFR-S5; Part B §1, §3, §6, §7; A11Y-13, A11Y-20).
// Three parts:
//   1. hosted-safe (no tag): GET-only visits as the fixed fixture users against the 02 fixture catalogue
//      (SAM-GHEE-200ML at its alert → listed, SAM-GHEE-500ML one above → not, brass-panchapatra UTN-PANCHA-* out of
//      stock → listed first; inactive exclusion only on seeded rows, as the 02 inactive fixtures hold 10). Navigation by URL (`?show=`, `?page=`),
//      never a form submit; structure and fixture facts only, never totals across requests.
//   2. @writes: a seeded scenario (tests/fixtures/admin-stock.ts) for row content, links, the Show filter and AC-15.
//   3. @writes @local-only (project `exclusive`, alone): A11Y-20 / AC-13 on screen — the whole list equals the rule
//      query, and the list total = the card number = the sub-nav count.
// The empty and no-result states are unit-tested (tests/unit/components/admin-stock/LowStockEmpty.test.tsx;
// orchestrator decision at the plan gate): no shared stack can reach them.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY } from '../../tests/fixtures/admin-catalogue';
import { CARD, INVENTORY_SUBNAV, LINKS, LOW_STOCK } from '../../tests/fixtures/admin-stock-copy';
import { KUTHU_VILAKKU, LOW_STOCK_BOUNDARY } from '../../tests/fixtures/catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import {
  adjustViaSql,
  drift,
  isMobile,
  lowStockRuleCounts,
  lowStockSkus,
  paths,
  receiveViaSql,
  seedStockScenario,
  UUID,
  type StockScenario,
} from '../helpers/admin-catalogue';

const W = { tag: ['@writes'] };
const LOCAL = { tag: ['@writes', '@local-only'] };

const GHEE_LOW = LOW_STOCK_BOUNDARY.atThreshold.sku; // SAM-GHEE-200ML
const GHEE_OK = LOW_STOCK_BOUNDARY.aboveThreshold.sku; // SAM-GHEE-500ML
const PANCHA = ['UTN-PANCHA-SMALL', 'UTN-PANCHA-LARGE']; // brass-panchapatra, both 0 on hand
/** Page cap for a walk of the whole list: the walk stops at the first short page, this only bounds a runaway. */
const ALL_PAGES = 1000;
const VARIANT_PATH = new RegExp(`^/admin/inventory/variants/(${UUID.source})/(receive|adjust|history)$`);

const subnav = (page: Page) => page.getByRole('navigation', { name: INVENTORY_SUBNAV.label });
const lowStockLink = (scope: Locator) => scope.getByRole('link', { name: /^Low stock( \(\d+\))?$/ });

/** The low-stock list row (table row below and above 1024 px: cards are display:contents tables) holding a SKU. */
const rowOf = (page: Page, sku: string) =>
  page.getByRole('main').locator('tr').filter({ has: page.getByRole('link', { name: LINKS.adjustName(sku), exact: true }) });

/** Opens the low-stock page (with `search`) that lists `sku`, paging by URL. Returns false when no page lists it. */
async function openPageListing(page: Page, sku: string, search: Record<string, string> = {}, maxPages = ALL_PAGES): Promise<boolean> {
  // Same stop rule as lowStockSkus: a short page (< 25 rows) or a repeat of the previous page (past-last shows the last).
  let previous = '';
  for (let n = 1; n <= maxPages; n++) {
    const qs = new URLSearchParams({ ...search, ...(n > 1 ? { page: String(n) } : {}) }).toString();
    await page.goto(`${paths.lowStock}${qs ? `?${qs}` : ''}`);
    const main = page.getByRole('main');
    if ((await main.getByRole('link', { name: LINKS.adjustName(sku), exact: true }).count()) > 0) return true;
    const names = await main.getByRole('link', { name: /^Adjust stock for / }).evaluateAll((els) =>
      els.map((e) => e.getAttribute('aria-label') ?? e.textContent ?? ''),
    );
    const key = [...new Set(names)].join('|');
    if (names.length === 0 || key === previous || new Set(names).size < 25) return false;
    previous = key;
  }
  return false;
}

/** Checks the three stock links of one row: names with the SKU, variant page paths, from=low-stock. */
async function expectStockLinks(page: Page, sku: string, variantId?: string) {
  for (const name of [LINKS.receiveName(sku), LINKS.adjustName(sku), LINKS.historyName(sku)]) {
    const href = await page.getByRole('main').getByRole('link', { name, exact: true }).first().getAttribute('href');
    const url = new URL(href ?? '', 'http://placeholder.test');
    const m = VARIANT_PATH.exec(url.pathname);
    expect(m, `${name} → ${href}`).not.toBeNull();
    if (variantId) expect(m![1]).toBe(variantId);
    expect(url.searchParams.get('from'), name).toBe('low-stock');
  }
}

// ------------------------------------------------------------------------------------------------------------
// 1. Hosted-safe
// ------------------------------------------------------------------------------------------------------------
for (const principal of ['store_admin', 'inventory_operator'] as const) {
  test.describe(`hosted-safe as ${principal}`, () => {
    test.use({ storageState: storageStatePath(principal) });

    test('AC-12 /admin/inventory/low-stock: h1, intro, sub-nav with "Low stock (n)" current, Show filter, summary', async ({ page }) => {
      const res = await page.goto(paths.lowStock);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(LOW_STOCK.h1);
      await expect(page.getByRole('main')).toContainText(LOW_STOCK.intro);
      const nav = subnav(page);
      await expect(nav.getByRole('link', { name: INVENTORY_SUBNAV.all, exact: true })).toHaveAttribute('href', paths.inventory);
      await expect(nav.getByRole('link', { name: INVENTORY_SUBNAV.all, exact: true })).not.toHaveAttribute('aria-current', 'page');
      await expect(lowStockLink(nav)).toHaveAttribute('aria-current', 'page');
      await expect(page.getByLabel(LOW_STOCK.show, { exact: true })).toBeVisible();
      // summary and sub-nav come from the same render: same total (Part B §6, A11Y-20 within one response)
      const summary = page.getByRole('main').getByText(/^\d+ variants: \d+ out of stock, \d+ low$/);
      await expect(summary).toBeVisible();
      const [, total, out, low] = /^(\d+) variants: (\d+) out of stock, (\d+) low$/.exec((await summary.textContent())!.trim())!;
      expect(Number(out) + Number(low)).toBe(Number(total));
      await expect(lowStockLink(nav)).toHaveText(INVENTORY_SUBNAV.lowStock(Number(total)));
    });

    test('AC-12 fixture facts: at the alert listed, one above not, out of stock listed before low', async ({ page }) => {
      // The whole list, walked to its last page (never a fixed page count): on an ephemeral stack, parallel @writes
      // tests (03a E2E3A-*-OUT rows, 03b scenarios) put hundreds of out-of-stock rows ahead of the ghee row
      // (available 5). Their concurrent writes also shift offset pages between requests: an added row repeats one row
      // (harmless here), a row leaving the list can skip one, so the walk is retried; a real ordering or rule fault
      // fails every attempt.
      test.setTimeout(240_000);
      await expect(async () => {
        const skus = await lowStockSkus(page, {}, ALL_PAGES);
        expect(skus).toContain(GHEE_LOW);
        expect(skus).not.toContain(GHEE_OK);
        for (const s of PANCHA) {
          expect(skus).toContain(s);
          expect(skus.indexOf(s)).toBeLessThan(skus.indexOf(GHEE_LOW));
        }
      }).toPass({ intervals: [1_000], timeout: 180_000 });
    });

    test('AC-12 Show filter by URL: show=out lists out-of-stock only, show=low lists low only', async ({ page }) => {
      const out = await lowStockSkus(page, { show: 'out' }, ALL_PAGES);
      for (const s of PANCHA) expect(out).toContain(s);
      expect(out).not.toContain(GHEE_LOW);
      const low = await lowStockSkus(page, { show: 'low' }, ALL_PAGES);
      expect(low).toContain(GHEE_LOW);
      for (const s of PANCHA) expect(low).not.toContain(s);
      expect(low).not.toContain(GHEE_OK);
    });

    test('AC-12 a row has Receive / Adjust / History links named with the SKU, to that variant, with from=low-stock', async ({ page }) => {
      expect(await openPageListing(page, GHEE_LOW, { show: 'low' })).toBe(true);
      await expectStockLinks(page, GHEE_LOW);
      const row = rowOf(page, GHEE_LOW);
      await expect(row).toHaveCount(1);
      await expect(row.getByRole('link', { name: LINKS.receiveName(GHEE_LOW), exact: true })).toHaveText(LINKS.receive);
    });

    test(`AC-12 / A11Y-13 "Change low-stock alert for {SKU}" ${principal === 'store_admin' ? 'links to the 03a variant edit form' : 'is not shown'}`, async ({ page }) => {
      expect(await openPageListing(page, GHEE_LOW, { show: 'low' })).toBe(true);
      const alert = page.getByRole('main').getByRole('link', { name: LINKS.changeAlertName(GHEE_LOW), exact: true });
      if (principal === 'store_admin') {
        await expect(alert).toHaveAttribute('href', new RegExp(`^/admin/catalogue/products/${UUID.source}/variants/${UUID.source}$`));
        await expect(alert).toHaveText(LINKS.changeAlert);
      } else {
        await expect(alert).toHaveCount(0);
        await expect(page.getByRole('main').getByRole('link', { name: /^Change low-stock alert for / })).toHaveCount(0);
      }
    });

    test('FR-10 /admin/inventory: sub-nav "All variants" current and "Low stock (n)"; the 03a intro text stays', async ({ page }) => {
      await page.goto(paths.inventory);
      const nav = subnav(page);
      await expect(nav.getByRole('link', { name: INVENTORY_SUBNAV.all, exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(lowStockLink(nav)).toHaveAttribute('href', paths.lowStock);
      await expect(lowStockLink(nav)).toHaveText(/^Low stock \(\d+\)$/);
      await expect(page.getByRole('main')).toContainText(COPY.inventoryIntro);
    });

    test('AC-37 /admin/inventory rows: "Adjust stock for {SKU}" and "Stock history for {SKU}" per row; "Receive stock for" counts unchanged', async ({ page }) => {
      await page.goto(`${paths.inventory}?q=LMP-KUTHU`);
      const main = page.getByRole('main');
      await expect(main.getByRole('link', { name: /^Receive stock for / })).toHaveCount(KUTHU_VILAKKU.variants.length);
      for (const v of KUTHU_VILAKKU.variants) {
        const receive = await main.getByRole('link', { name: LINKS.receiveName(v.sku), exact: true }).getAttribute('href');
        const id = new RegExp(`^/admin/inventory/variants/(${UUID.source})/receive`).exec(receive ?? '')?.[1];
        expect(id, v.sku).toBeTruthy();
        await expect(main.getByRole('link', { name: LINKS.adjustName(v.sku), exact: true })).toHaveAttribute(
          'href',
          new RegExp(`^/admin/inventory/variants/${id}/adjust(\\?from=inventory)?$`),
        );
        await expect(main.getByRole('link', { name: LINKS.historyName(v.sku), exact: true })).toHaveAttribute(
          'href',
          new RegExp(`^/admin/inventory/variants/${id}/history(\\?from=inventory)?$`),
        );
      }
      await expect(main.getByRole('link', { name: LINKS.adjustName(KUTHU_VILAKKU.variants[0].sku), exact: true })).toHaveText(LINKS.adjust);
      await expect(main.getByRole('link', { name: LINKS.historyName(KUTHU_VILAKKU.variants[0].sku), exact: true })).toHaveText(LINKS.history);
    });

    test('AC-14 /admin: the "Stock to check" card links to the low-stock list; the 01 dashboard text stays', async ({ page }) => {
      const res = await page.goto('/admin');
      expect(res?.status()).toBe(200);
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 2, name: CARD.title })).toBeVisible();
      // the 02 fixture always has out-of-stock rows (brass-panchapatra), so the card is never in its "none" state
      await expect(main.getByRole('link', { name: CARD.seeLowStock })).toHaveAttribute('href', paths.lowStock);
      await expect(main).toContainText(/\d+ variants/);
      await expect(main.getByText(messages.admin.dashboardEmpty)).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    });

    test('NFR-S5 /admin and /admin/inventory/low-stock are dynamic: no s-maxage / public cache header', async ({ page }) => {
      for (const url of ['/admin', paths.lowStock, paths.inventory]) {
        const res = await page.goto(url);
        expect(res?.headers()['cache-control'] ?? '', url).not.toMatch(/s-maxage|\bpublic\b/);
      }
    });
  });
}

for (const principal of ['fulfilment_operator', 'priest_coordinator', 'prohithar'] as const) {
  test.describe(`hosted-safe as ${principal}`, () => {
    test.use({ storageState: storageStatePath(principal) });

    test(`AC-14 / A11Y-13 /admin as ${principal}: no "Stock to check" card, the 01 dashboard text stays`, async ({ page }) => {
      const res = await page.goto('/admin');
      expect(res?.status()).toBe(200);
      const main = page.getByRole('main');
      await expect(main.getByText(messages.admin.dashboardEmpty)).toBeVisible();
      await expect(main.getByRole('heading', { name: CARD.title })).toHaveCount(0);
      await expect(main.getByRole('link', { name: CARD.seeLowStock })).toHaveCount(0);
      await expect(main.getByText(CARD.error)).toHaveCount(0);
    });
  });
}

// ------------------------------------------------------------------------------------------------------------
// 2. @writes: seeded rows (ephemeral stacks only)
// ------------------------------------------------------------------------------------------------------------
test.describe('seeded low-stock rows', () => {
  let s: StockScenario;
  test.beforeAll(async () => {
    s = await seedStockScenario();
  });
  test.afterAll(async () => {
    expect(await drift()).toEqual([]);
  });

  for (const principal of ['store_admin', 'inventory_operator'] as const) {
    test.describe(`as ${principal}`, () => {
      test.use({ storageState: storageStatePath(principal) });

      test('AC-12 the rule on seeded rows: out of stock and threshold 0 first, then by available; inactive rows never', W, async ({ page }) => {
        // Offset pages read in separate requests while parallel tests write: a row added ahead of ours moves our last
        // row on page n to the top of page n + 1, so it is read twice (CI cf46b90: "-RES" twice). admin_low_stock's
        // order is total (… , id; pgTAP 32 proves the paged list equals the rule), so a repeat across pages is a
        // walk artifact: keep the first sighting. A row leaving the list can skip one of ours: retry the walk.
        const v = s.variants;
        await expect(async () => {
          const skus = await lowStockSkus(page, {}, 200);
          const mine = [...new Set(skus.filter((sku) => sku.startsWith(s.skuPrefix)))];
          // available: OUT 0, T0 0 (threshold 0), RES 10 − 8 = 2, long SKU 4, ATT 5 = alert
          expect(mine).toEqual([v.out.sku, v.t0.sku, v.res.sku, v.long.sku, v.atT.sku]);
          for (const excluded of [v.grl, v.hist, v.inactiveVariant, v.inactiveProductVariant]) expect(skus).not.toContain(excluded.sku);
          for (const b of s.bulk.all) expect(skus).not.toContain(b.sku);
        }).toPass({ intervals: [1_000], timeout: 90_000 });
      });

      test('AC-12 a row shows SKU, product, label and its figures; reserved stock reduces available (10 / 8 / alert 5)', W, async ({ page }) => {
        const v = s.variants.res;
        expect(await openPageListing(page, v.sku, { show: 'low' }, 200)).toBe(true);
        const row = rowOf(page, v.sku);
        await expect(row).toHaveCount(1);
        await expect(row).toContainText(v.sku);
        await expect(row).toContainText(s.products.main.name);
        await expect(row).toContainText(v.label);
        if (isMobile(page)) {
          await expect(row).toContainText(LOW_STOCK.available(2, 5));
          await expect(row).toContainText(LOW_STOCK.reservedForOrders(8));
        } else {
          const cells = (await row.locator('td').allTextContents()).map((t) => t.trim());
          expect(cells).toEqual(expect.arrayContaining(['2', '8', '5']));
        }
        await expectStockLinks(page, v.sku, v.id);
      });

      test('AC-12 Tamil product name and label carry lang="ta" (A11Y-18)', W, async ({ page }) => {
        const v = s.variants.out;
        expect(await openPageListing(page, v.sku, { show: 'out' }, 200)).toBe(true);
        const row = rowOf(page, v.sku);
        await expect(row.locator('[lang="ta"]').filter({ hasText: s.products.main.nameTa! })).toHaveCount(1);
      });

      test('AC-12 Show filter: show=out lists OUT and T0, not RES; show=low lists RES and ATT, not OUT', W, async ({ page }) => {
        const out = await lowStockSkus(page, { show: 'out' }, 200);
        expect(out).toEqual(expect.arrayContaining([s.variants.out.sku, s.variants.t0.sku]));
        expect(out).not.toContain(s.variants.res.sku);
        const low = await lowStockSkus(page, { show: 'low' }, 200);
        expect(low).toEqual(expect.arrayContaining([s.variants.res.sku, s.variants.atT.sku]));
        expect(low).not.toContain(s.variants.out.sku);
      });

      test(`AC-12 "Change low-stock alert for {SKU}" ${principal === 'store_admin' ? 'opens the variant edit form' : 'is absent for IO'}`, W, async ({ page }) => {
        const v = s.variants.atT;
        expect(await openPageListing(page, v.sku, { show: 'low' }, 200)).toBe(true);
        const alert = page.getByRole('main').getByRole('link', { name: LINKS.changeAlertName(v.sku), exact: true });
        if (principal === 'store_admin') {
          await expect(alert).toHaveAttribute('href', paths.variant(v.productId, v.id));
        } else {
          await expect(alert).toHaveCount(0);
        }
      });
    });
  }

  test.describe('fresh reads', () => {
    test.use({ storageState: storageStatePath('inventory_operator') });

    test('AC-15 after a receive the next GET drops the row; after an adjust to 0 it is back with the out-of-stock rows', W, async ({ page }) => {
      const fresh = await seedStockScenario();
      const v = fresh.variants.atT; // on hand 5 = alert 5
      expect(await lowStockSkus(page, { show: 'low' }, 200)).toContain(v.sku);
      await receiveViaSql(v.id, 10); // 15 > 5
      expect(await lowStockSkus(page, {}, 200)).not.toContain(v.sku);
      await adjustViaSql(v.id, -15, 'count_correction', 'E2E count to zero');
      const out = await lowStockSkus(page, { show: 'out' }, 200);
      expect(out).toContain(v.sku);
      const res = await page.goto(paths.lowStock);
      expect(res?.headers()['cache-control'] ?? '').not.toMatch(/s-maxage|\bpublic\b/);
    });
  });
});

// ------------------------------------------------------------------------------------------------------------
// 3. @writes @local-only: global totals (project `exclusive`, alone after the parallel projects)
// ------------------------------------------------------------------------------------------------------------
test.describe('low-stock totals on screen', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('A11Y-20 / AC-13 the whole list equals the rule; out of stock first; list total = card = sub-nav count', LOCAL, async ({ page }) => {
    const s = await seedStockScenario();
    const rule = await lowStockRuleCounts();
    const total = rule.out + rule.low;

    const onScreen = await lowStockSkus(page, {}, 1000);
    expect(new Set(onScreen)).toEqual(new Set(rule.skus));
    expect(onScreen).toHaveLength(total);
    // out of stock first: every out-of-stock SKU comes before every low one
    const outOnScreen = await lowStockSkus(page, { show: 'out' }, 1000);
    expect(onScreen.slice(0, outOnScreen.length).sort()).toEqual([...outOnScreen].sort());
    expect(outOnScreen).toHaveLength(rule.out);
    // the scenario's fixed cases
    expect(onScreen).toEqual(expect.arrayContaining([s.variants.t0.sku, s.variants.res.sku, s.variants.atT.sku, s.variants.out.sku]));
    expect(onScreen).not.toContain(s.variants.inactiveProductVariant.sku);
    expect(onScreen).not.toContain(s.variants.inactiveVariant.sku);

    await page.goto(paths.lowStock);
    await expect(page.getByRole('main').getByText(LOW_STOCK.summary(total, rule.out, rule.low))).toBeVisible();
    await expect(lowStockLink(subnav(page))).toHaveText(INVENTORY_SUBNAV.lowStock(total));

    await page.goto(paths.inventory);
    await expect(lowStockLink(subnav(page))).toHaveText(INVENTORY_SUBNAV.lowStock(total));

    await page.goto('/admin');
    const main = page.getByRole('main');
    await expect(main).toContainText(CARD.total(total));
    await expect(main).toContainText(CARD.split(rule.out, rule.low));
    expect(await drift()).toEqual([]);
  });
});
