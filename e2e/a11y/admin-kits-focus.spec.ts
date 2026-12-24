// 04a steps 19 + 20 — A11Y-12 "the price check reads plainly" on the tier editor and the price-check page (spec Part A
// AC-11, AC-13; Part B §10.4, §11; Part C §2; plan steps 19–20, P8).
//   * Tier editor (@writes: seeded kit, live previews run as server actions): the panel's result line (the only
//     role="status" inside the region "Price check") is the §10.4 text for each status, with an icon (<svg>); the
//     "Change the limit" link appears with the over-limit text; the profit note is present; "margin" never appears and
//     "profit" only in that note; 5 quick quantity changes send ONE preview request (debounced 500 ms) and the result
//     line settles once.
//   * Price-check page (hosted-safe, GET only): the profit note is present; no "margin"; "profit" only in the note.
// Scenario tier ready.basic: fixed ₹100, included CAM 1 × ₹50 (MRP ₹60) + WCK 2 × ₹30 (MRP ₹40) → items ₹110, MRP ₹140;
// limit 1500 bp (the default; the @local-only limit test restores it).
import { expect, test, type Page, type Request } from '@playwright/test';
import { PROFIT_NOTE, TIER } from '../../tests/fixtures/admin-kits-copy';
import { rupees } from '../../tests/fixtures/admin-kits-editor';
import { storageStatePath } from '../../tests/fixtures/users';
import { kitPaths, seedKitScenario, type KitScenario } from '../helpers/admin-kits';

const W = { tag: ['@writes'] };

test.use({ storageState: storageStatePath('store_admin') });

const region = (page: Page) => page.getByRole('region', { name: TIER.priceCheck, exact: true });
const resultLine = (page: Page) => region(page).getByRole('status');

async function expectPlainWording(page: Page) {
  await expect(page.getByText(PROFIT_NOTE, { exact: true })).toBeVisible();
  const text = await page.getByRole('main').innerText();
  expect(text).not.toMatch(/margin/i);
  expect(text.match(/profit/gi) ?? []).toHaveLength(1);
}

test.describe('A11Y-12 tier editor price check (@writes)', () => {
  let s: KitScenario;
  test.beforeEach(async () => {
    s = await seedKitScenario();
  });

  test('A11Y-12 result line text + icon per status; "Change the limit" with the over-limit text; profit note', W, async ({ page }) => {
    const k = s.kits.ready;
    await page.goto(kitPaths.tier(k.id, k.tiers.basic.id));
    await expectPlainWording(page);

    // saved figures, shown without a request: ₹100 < ₹110 items, no discount over the limit
    await expect(resultLine(page)).toHaveText(TIER.resultOk('15'));
    await expect(resultLine(page).locator('svg')).toHaveCount(1);

    const kitPrice = page.getByLabel(TIER.kitPrice, { exact: true });
    await kitPrice.fill('115');
    await expect(resultLine(page)).toHaveText(TIER.resultAboveItems(rupees(500)));
    await expect(resultLine(page).locator('svg')).toHaveCount(1);

    await kitPrice.fill('150');
    await expect(resultLine(page)).toHaveText(TIER.resultAboveMrp(rupees(1000)));
    await expect(resultLine(page).locator('svg')).toHaveCount(1);

    await page.getByRole('radio', { name: TIER.calculated, exact: true }).check();
    await page.getByRole('radio', { name: TIER.percentOff, exact: true }).check();
    await page.getByLabel(TIER.discountPercent, { exact: true }).fill('20'); // ₹110 − 20 % = ₹88 → 2000 bp > 1500
    await expect(resultLine(page)).toHaveText(TIER.resultOverLimit('20', '15'));
    await expect(resultLine(page).locator('svg')).toHaveCount(1);
    await expect(region(page).getByRole('link', { name: TIER.changeLimit, exact: true })).toHaveAttribute('href', kitPaths.priceCheck);

    await expectPlainWording(page);
  });

  test('A11Y-12 five quick quantity changes → one preview request; the result settles once', W, async ({ page }) => {
    const k = s.kits.ready;
    const cam = s.variants.CAM.sku;
    await page.goto(kitPaths.tier(k.id, k.tiers.basic.id));
    await expect(resultLine(page)).toHaveText(TIER.resultOk('15'));

    const previews: string[] = [];
    const onRequest = (req: Request) => {
      if (req.method() === 'POST' && req.headers()['next-action'] && (req.postData() ?? '').includes('pricingMode')) previews.push(req.url());
    };
    page.on('request', onRequest);
    const texts: string[] = [];
    await resultLine(page).evaluate((el) => {
      const seen: string[] = [];
      (window as unknown as { __resultTexts: string[] }).__resultTexts = seen;
      new MutationObserver(() => seen.push(el.textContent ?? '')).observe(el, { childList: true, subtree: true, characterData: true });
    });
    try {
      const increase = page.getByRole('button', { name: TIER.increase(cam), exact: true });
      for (let i = 0; i < 5; i++) await increase.click();
      await expect(page.getByLabel(TIER.quantityFor(cam), { exact: true })).toHaveValue('6');
      // CAM 6 × ₹50 + WCK 2 × ₹30 = ₹360 items (MRP ₹440); ₹100 fixed → discount (36000 − 10000) × 10000 / 36000
      // = 7222 bp, over the 1500 bp limit (AC-13), shown as "72.3": the over-limit percent rounds up to one tenth
      // (review 2026-12-24) so an over-limit discount never reads as at or under the limit
      await expect(page.getByRole('region', { name: TIER.priceCheck, exact: true })).toContainText(rupees(36000));
      await page.waitForTimeout(1500);
      texts.push(...(await page.evaluate(() => (window as unknown as { __resultTexts: string[] }).__resultTexts)));
    } finally {
      page.off('request', onRequest);
    }
    expect(previews).toHaveLength(1);
    // announced once after the edits settle: the line never shows intermediate results
    expect(new Set(texts.filter((t) => t.trim() !== '')).size).toBeLessThanOrEqual(1);
    await expect(resultLine(page)).toHaveText(TIER.resultOverLimit('72.3', '15'));
  });
});

test.describe('A11Y-12 price-check page', () => {
  test('A11Y-12 the price-check page shows the profit note; no "margin"; "profit" only in the note', async ({ page }) => {
    await page.goto(kitPaths.priceCheck);
    await expectPlainWording(page);
  });
});
