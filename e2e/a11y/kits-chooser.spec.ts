// 04a step 24 — the kit page tier chooser and contents (spec Part B §7.2–§7.4, §15 "Storefront tier change", §17
// A11Y-4 tier chooser, A11Y-5 out-of-stock tier, A11Y-6 included vs extras; Part C row A11Y-4/5/6
// "kits-chooser.spec.ts on kit A / kit B fixtures"). Read-only on the fixture kits: hosted-safe, untagged, both
// projects (360 and 1280).
// Builder contract: tests/unit/components/kits/{tier-chooser,kit-details,kit-contents,kit-price-block}.test.tsx; native
// radios (arrow keys are the browser's), ?tier= written with history.replaceState (no new entry), one polite
// announcement "{Tier} selected. {price}. {stock}." per change, focus stays on the radio.
import { expect, test, type Page } from '@playwright/test';
import { KIT_A, KIT_B } from '../../tests/fixtures/kits';
import { K } from '../../tests/fixtures/kits-copy';
import { STOCK_COUNT_TEXT } from '../helpers/catalogue';
import { politeTexts } from '../helpers/kits-storefront';

const group = (page: Page) => page.getByRole('group', { name: K.chooseYourKit });
const radio = (page: Page, name: string) => group(page).getByRole('radio', { name: new RegExp(`^${name}`) });
const mainText = async (page: Page) => (await page.getByRole('main').innerText()).replace(/\s+/g, ' ');
const historyLength = (page: Page) => page.evaluate(() => window.history.length);

test.describe('A11Y-4 tier chooser', () => {
  test('A11Y-4 kit A: the "Choose your kit" group holds 3 radios, Standard checked', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    await expect(group(page)).toBeVisible();
    await expect(group(page).getByRole('radio')).toHaveCount(3);
    await expect(radio(page, 'Standard')).toBeChecked();
    await expect(group(page)).toContainText(K.popular);
  });

  test('A11Y-4 arrow keys move the selection; price, stock, saving and contents follow; URL ?tier= replaced; one announcement', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    const before = await historyLength(page);
    await radio(page, 'Standard').focus();
    await page.keyboard.press('ArrowDown');
    await expect(radio(page, 'Complete')).toBeChecked();
    await expect(radio(page, 'Complete')).toBeFocused();
    await expect(page).toHaveURL((u) => u.pathname === `/kits/${KIT_A.slug}` && u.searchParams.get('tier') === 'complete');
    expect(await historyLength(page)).toBe(before);
    const t = await mainText(page);
    expect(t).toContain('₹1,195');
    expect(t).toContain(K.youSave('₹299', '₹1,494'));
    expect(t).toContain(K.includedSummary(13));
    await expect(page.getByRole('heading', { level: 2, name: K.optionalExtras })).toHaveCount(0);
    await expect.poll(() => politeTexts(page)).toEqual([K.tierSelected('Complete', '₹1,195', K.stock.out_of_stock)]);

    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(radio(page, 'Basic')).toBeChecked();
    await expect(page).toHaveURL((u) => u.searchParams.get('tier') === 'basic');
    expect(await historyLength(page)).toBe(before);
    const b = await mainText(page);
    expect(b).toContain('₹244');
    expect(b).not.toContain('You save');
    expect(b).toContain(K.includedSummary(4));
    await expect.poll(() => politeTexts(page)).toEqual([K.tierSelected('Basic', '₹244', K.stock.in_stock)]);
  });

  test('A11Y-4 kit B (one tier): no chooser group', async ({ page }) => {
    await page.goto(`/kits/${KIT_B.slug}`);
    await expect(group(page)).toHaveCount(0);
    await expect(page.getByRole('radio')).toHaveCount(0);
  });
});

test.describe('A11Y-5 out-of-stock tier', () => {
  test('A11Y-5 Complete says "Out of stock" on its card, stays selectable, and shows the "another kit" line', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    // `has` is resolved inside each label, so the inner locator must not start from the page-scoped group.
    const completeCard = group(page).locator('label').filter({ has: page.getByRole('radio', { name: /^Complete/ }) });
    await expect(completeCard).toHaveCount(1);
    await expect(completeCard).toContainText(K.stock.out_of_stock);
    await expect(radio(page, 'Complete')).toBeEnabled();
    await radio(page, 'Complete').check();
    await expect(page.getByRole('main')).toContainText(K.tierOutOfStock);
    const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    expect(body).not.toMatch(STOCK_COUNT_TEXT);
  });

  test('A11Y-5 / K5 the unavailable included item of Complete says "Out of stock"; no item says "Only a few left"', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}?tier=complete`);
    const rows = page.getByRole('region', { name: K.whatsInTheKit }).getByRole('listitem');
    await expect(rows).toHaveCount(KIT_A.tiers[2].included.length);
    await expect(rows.filter({ hasText: K.stock.out_of_stock })).toHaveCount(1);
    await expect(rows.filter({ hasText: K.stock.low_stock })).toHaveCount(0);
  });
});

test.describe('A11Y-6 included items versus optional extras', () => {
  test('A11Y-6 Standard: two h2 sections in order; the extras offer no choice and say they are not in the price', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    const h2s = await page.getByRole('main').getByRole('heading', { level: 2 }).allInnerTexts();
    expect(h2s.map((h) => h.trim())).toEqual([K.whatsInTheKit, K.optionalExtras]);
    const extras = page.getByRole('region', { name: K.optionalExtras });
    await expect(extras).toContainText(K.optionalExtrasIntro);
    for (const role of ['checkbox', 'radio', 'spinbutton', 'button'] as const) await expect(extras.getByRole(role), role).toHaveCount(0);
    const rows = extras.getByRole('listitem');
    await expect(rows).toHaveCount(KIT_A.tiers[1].optional.length);
    for (const row of await rows.all()) {
      const interactive = await row.locator('a, button, input, select, textarea, [tabindex]').evaluateAll((els) =>
        els.map((e) => `${e.tagName}:${e.getAttribute('href') ?? ''}`),
      );
      for (const el of interactive) expect(el).toMatch(/^A:\/products\//);
    }
  });

  test('A11Y-6 the out-of-stock extra leaves the tier "In stock"', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    const extras = page.getByRole('region', { name: K.optionalExtras });
    await expect(extras.getByRole('listitem').filter({ hasText: K.stock.out_of_stock })).toHaveCount(1);
    const included = page.getByRole('region', { name: K.whatsInTheKit });
    await expect(included).not.toContainText(K.stock.out_of_stock);
    // The price block (outside both regions) shows the tier as in stock.
    const t = await mainText(page);
    expect(t).toContain(K.stock.in_stock);
    expect(t).not.toContain(K.tierOutOfStock);
    expect(t).not.toContain(K.allOutOfStock);
  });
});
