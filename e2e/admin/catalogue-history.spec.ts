// 03a step 20 — product History page (AC-14, C2, C13; D1, D3; Part B §8). The scenario's HIST variant carries 21
// audit entries (tests/fixtures/admin-catalogue.ts): oldest "System" (created as postgres), 19 price edits by the
// fixture SA (₹101 … ₹119), newest an "app" entry whose actor has no profile ("Former staff member").
// @writes: seeds on the ephemeral stack only (dev has no created entries, Part C §3).
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, HISTORY_ACTOR, SA_EMAIL, SCENARIO, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectAccessDenied, paths, seedScenario } from '../helpers/admin-catalogue';
import { rupees } from '../helpers/catalogue';

const W = { tag: ['@writes'] };
const h = messages.adminCatalogue.history;

let s: AdminScenario;
test.beforeEach(async () => {
  s = await seedScenario();
});

test.describe('as store_admin', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('AC-14 page 1: 20 entries newest first — former staff, then the SA\'s price edits; title and intro', W, async ({ page }) => {
    const p = s.products.history;
    const res = await page.goto(paths.history(p.id));
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle(`${p.name} · History · ${COPY.titleSuffix}`);
    await expect(page.getByRole('heading', { level: 2, name: 'History' })).toBeVisible();
    await expect(page.getByRole('main')).toContainText(COPY.historyIntro);
    const entries = page.getByRole('main').locator('ol > li');
    await expect(entries).toHaveCount(SCENARIO.historyPageSize);
    const sku = s.variants.hist.sku;
    const last = s.historyPrices[s.historyPrices.length - 1];
    // newest: the former-staff entry (price last → last + 100)
    await expect(entries.nth(0)).toContainText(HISTORY_ACTOR.formerStaff);
    await expect(entries.nth(0)).toContainText(`${h.price(sku)} ${rupees(last)}`);
    await expect(entries.nth(0)).toContainText(rupees(last + 100));
    // then the SA's edits, newest first: ₹119 (from ₹118), ₹118, …
    for (let i = 1; i < SCENARIO.historyPageSize; i++) {
      const price = s.historyPrices[s.historyPrices.length - i];
      const prev = i === s.historyPrices.length ? 10000 : s.historyPrices[s.historyPrices.length - i - 1] ?? 10000;
      await expect(entries.nth(i)).toContainText(SA_EMAIL);
      await expect(entries.nth(i)).toContainText(`${h.price(sku)} ${rupees(prev)}`);
      await expect(entries.nth(i)).toContainText(rupees(price));
    }
    // AC-14 / Part B §8: arrow is aria-hidden with sr-only "changed to"; time element in IST format
    await expect(entries.nth(1).locator('[aria-hidden="true"]', { hasText: '→' })).toHaveCount(1);
    await expect(entries.nth(1)).toContainText(h.changedTo);
    await expect(entries.nth(1).locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/);
    await expect(entries.nth(1).locator('time')).toHaveText(/^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{1,2}:\d{2} (am|pm)$/);
  });

  test('AC-14 page 2: the oldest entry, "System", is the variant creation', W, async ({ page }) => {
    const p = s.products.history;
    await page.goto(`${paths.history(p.id)}?page=2`);
    const entries = page.getByRole('main').locator('ol > li');
    await expect(entries).toHaveCount(SCENARIO.historyEntries - SCENARIO.historyPageSize);
    await expect(entries.first()).toContainText(HISTORY_ACTOR.system);
    await expect(page.getByRole('navigation', { name: 'Pagination' })).toBeVisible();
  });

  test('AC-14 another product\'s variants never appear; a product without changes shows the empty state', W, async ({ page }) => {
    await page.goto(paths.history(s.products.upload.id));
    await expect(page.getByRole('main')).toContainText(h.empty);
    await expect(page.getByRole('main')).not.toContainText(s.variants.hist.sku);
  });

  test('AC-14 product activation entries read "Product activated"', W, async ({ page }) => {
    const p = s.products.ready;
    await page.goto(paths.product(p.id));
    await page.getByRole('button', { name: messages.adminCatalogue.activation.activate }).click();
    await page.getByRole('dialog').getByRole('button', { name: messages.adminCatalogue.activation.confirmActivate, exact: true }).click();
    await expect(page.getByText(COPY.productActivated(p.name))).toBeVisible();
    await page.goto(paths.history(p.id));
    const first = page.getByRole('main').locator('ol > li').first();
    await expect(first).toContainText(h.productActivated);
    await expect(first).toContainText(SA_EMAIL);
  });

  test('C2 the History tab is in the product sub-nav for store_admin', W, async ({ page }) => {
    await page.goto(paths.product(s.products.history.id));
    await expect(page.getByRole('navigation', { name: COPY.productSections }).getByRole('link', { name: 'History' })).toHaveAttribute(
      'href',
      paths.history(s.products.history.id),
    );
  });
});

test.describe('as inventory_operator (C2, D3)', () => {
  test.use({ storageState: storageStatePath('inventory_operator') });

  test('AC-14 no History tab; /history returns the 403 page', W, async ({ page }) => {
    await page.goto(paths.product(s.products.history.id));
    await expect(page.getByRole('navigation', { name: COPY.productSections }).getByRole('link', { name: 'History' })).toHaveCount(0);
    const res = await page.goto(paths.history(s.products.history.id));
    await expectAccessDenied(page, res?.status());
  });
});
