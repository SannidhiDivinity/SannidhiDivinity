// 04a step 24 — AC-19 / NFR-S3: no kit or pooja page (HTML incl. the RSC flight payload) and no kit API JSON carries a
// stock number, a kit availability, a low-stock threshold, a staff id, an allocation share or a fixture row id; stock
// is told only as the three status texts (02 AC-13 pattern; spec Part C row AC-19 "E kits-no-stock-leak.spec.ts";
// plan P12: the kit pattern allows `quantity` (recipe quantity) and forbids available_kits / availableKits).
// The fixture kits hold reserved stock, a low-stock item (rose water: 3 left, alert 5), zero-stock items and a hidden
// item, so a leak would have real numbers to show. Read-only GETs: hosted-safe, untagged, desktop only (server
// output is viewport-independent).
import { expect, test } from '@playwright/test';
import { STOCK_COUNT_TEXT } from '../helpers/catalogue';
import { KIT_STOCK_FIELD, KIT_STOCK_KEY_JSON } from '../helpers/kits-storefront';
import { KIT_A, KIT_B, KIT_C, POOJAS } from '../../tests/fixtures/kits';

const PAGES = [
  '/',
  '/kits',
  `/kits/${KIT_A.slug}`,
  `/kits/${KIT_A.slug}?tier=complete`,
  `/kits/${KIT_B.slug}`,
  '/poojas',
  '/poojas?type=homam',
  `/poojas/${POOJAS.ganapathy.slug}`,
  `/poojas/${POOJAS.varalakshmi.slug}`,
];
const APIS = ['/api/v1/kits', `/api/v1/kits/${KIT_A.slug}`, `/api/v1/kits/${KIT_B.slug}`, '/api/v1/poojas', `/api/v1/poojas/${POOJAS.ganapathy.slug}`];
/** Fixture row ids that must never reach a public page or payload (AC-19 "no *_id"). */
const FIXTURE_IDS: string[] = [...[KIT_A, KIT_B, KIT_C].flatMap((k) => [k.id, ...k.tiers.map((t) => t.id)]), ...Object.values(POOJAS).map((p) => p.id)];
/** Words that only staff screens use (AC-19, Part B §0): never on a storefront kit page. */
const STAFF_WORDS = /\b(can make|limiting item|price check|items total|mrp total)\b/i;

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'desktop', 'server output is viewport-independent; scanned once, on desktop');
});

test.describe('AC-19 HTML and flight payload', () => {
  for (const path of PAGES) {
    test(`AC-19 ${path}: no stock, availability, threshold or row-id fields`, async ({ request }) => {
      const res = await request.get(path);
      expect(res.status()).toBe(200);
      const html = await res.text();
      expect(html).not.toMatch(KIT_STOCK_FIELD);
      expect(html).not.toMatch(/low_stock_threshold|lowStockThreshold|on_hand|onHand|available_kits|availableKits|share_paise|sharePaise|updated_by|updatedBy/);
      for (const id of FIXTURE_IDS) expect(html, id).not.toContain(id);
    });
  }

  test('AC-24 the hidden item of kit B leaks neither its SKU nor its price', async ({ request }) => {
    const html = await (await request.get(`/kits/${KIT_B.slug}`)).text();
    expect(html).not.toContain(KIT_B.hiddenItem.sku);
    expect(html).not.toContain('"pricePaise":25000');
    expect(html).not.toContain('\\"pricePaise\\":25000');
  });

  test('AC-19 client navigation (RSC) and a tier change carry no stock fields either', async ({ page }) => {
    const bodies: string[] = [];
    page.on('response', async (r) => {
      const ct = r.headers()['content-type'] ?? '';
      if (r.request().resourceType() === 'fetch' && /text\/x-component|application\/json|text\/plain/.test(ct)) bodies.push(await r.text().catch(() => ''));
    });
    await page.goto('/kits');
    await page.locator(`a[href="/kits/${KIT_A.slug}"]`).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(KIT_A.name);
    await page.getByRole('radio', { name: /^Complete/ }).check();
    await page.getByRole('main').locator(`a[href="/poojas/${POOJAS.ganapathy.slug}"]`).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(POOJAS.ganapathy.name);
    for (const b of bodies) expect(b).not.toMatch(KIT_STOCK_FIELD);
  });
});

test.describe('A11Y-5 / A11Y-8 visible text', () => {
  for (const path of PAGES) {
    test(`A11Y-8 ${path}: stock is told only as status text, never a count; no staff wording`, async ({ page }) => {
      await page.goto(path);
      const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      expect(text).not.toMatch(STOCK_COUNT_TEXT);
      expect(text).not.toMatch(STAFF_WORDS);
      const labels = await page
        .getByRole('main')
        .locator('[aria-label], [title]')
        .evaluateAll((els) => els.map((e) => `${e.getAttribute('aria-label') ?? ''} ${e.getAttribute('title') ?? ''}`));
      for (const l of labels) expect(l).not.toMatch(STOCK_COUNT_TEXT);
    });
  }
});

test.describe('AC-19 API JSON', () => {
  for (const url of APIS) {
    test(`AC-19 ${url}: no stock keys, no fixture row ids`, async ({ request }) => {
      const res = await request.get(url);
      expect(res.status()).toBe(200);
      const body = await res.text();
      expect(body).not.toMatch(KIT_STOCK_KEY_JSON);
      expect(body).not.toMatch(KIT_STOCK_FIELD);
      for (const id of FIXTURE_IDS) expect(body, id).not.toContain(id);
    });
  }
});
