// 02 step 14 — A11Y-4 filter drawer focus (360 px only; C10: drawer below 1024 px). Spec Part B §2/§4.
// Read-only GETs on the fixture catalogue: hosted-safe, untagged.
// Builder contract: on /shop below 1024 px, the button "Filters" / "Filters (n)" (aria-expanded) opens a modal
// <dialog> (showModal) holding heading "Filters" (focused on open), "Close filters", the filter form and
// "Show N products". Escape / "Close filters" close it with no filter change and focus back on the trigger;
// "Show N products" applies the form (URL updates) and focus returns to the trigger.
import { expect, test, type Page } from '@playwright/test';
import { PAGINATED_CATEGORY } from '../../tests/fixtures/catalogue';
import { c, cards } from '../helpers/catalogue';

test.beforeEach(({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1280) >= 1024, 'A11Y-4: the drawer exists below 1024 px only (C10)');
});

const PATH = `/shop/${PAGINATED_CATEGORY.slug}`;
const trigger = (page: Page) => page.getByRole('button', { name: /^Filters( \(\d+\))?$/ });
const drawer = (page: Page) => page.getByRole('dialog');

async function open(page: Page) {
  await page.goto(PATH);
  await trigger(page).click();
  await expect(drawer(page)).toBeVisible();
}

async function activeInside(page: Page): Promise<boolean> {
  return page.evaluate(() => !!document.activeElement?.closest('dialog[open]'));
}

test('A11Y-4 opening moves focus to the "Filters" heading and marks the trigger expanded', async ({ page }) => {
  await open(page);
  await expect(drawer(page).getByRole('heading', { name: c.filters.title })).toBeFocused();
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true');
  for (const name of [c.filters.category, c.filters.price, c.filters.availability]) {
    await expect(drawer(page).getByRole('group', { name })).toBeVisible();
  }
});

test('A11Y-4 Tab cycles inside the drawer; the page behind is inert', async ({ page }) => {
  await open(page);
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    expect(await activeInside(page), `Tab ${i + 1} left the drawer`).toBe(true);
  }
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await activeInside(page), `Shift+Tab ${i + 1} left the drawer`).toBe(true);
  }
  const mainInert = await page.evaluate(() => {
    const main = document.querySelector('main');
    const link = main?.querySelector('a[href^="/products/"]') as HTMLAnchorElement | null;
    link?.focus();
    return document.activeElement !== link;
  });
  expect(mainInert).toBe(true);
});

test('A11Y-4 Escape closes, focus returns to "Filters" (collapsed), nothing changed', async ({ page }) => {
  await open(page);
  await drawer(page).getByLabel(c.filters.inStockOnly, { exact: true }).check();
  await page.keyboard.press('Escape');
  await expect(drawer(page)).toBeHidden();
  await expect(trigger(page)).toBeFocused();
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(page).toHaveURL((u) => u.pathname === PATH && u.search === '');
});

test('A11Y-4 "Close filters" closes, focus returns to "Filters", nothing changed', async ({ page }) => {
  await open(page);
  await drawer(page).getByLabel(c.filters.inStockOnly, { exact: true }).check();
  await drawer(page).getByRole('button', { name: c.filters.close }).click();
  await expect(drawer(page)).toBeHidden();
  await expect(trigger(page)).toBeFocused();
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(page).toHaveURL((u) => u.pathname === PATH && u.search === '');
});

test('A11Y-4 "Show N products" applies the choices, closes, and returns focus to "Filters"', async ({ page }) => {
  await open(page);
  await drawer(page).getByLabel(c.filters.inStockOnly, { exact: true }).check();
  await drawer(page).getByRole('button', { name: /^Show \d+ products?$/ }).click();
  await expect(page).toHaveURL((u) => u.pathname === PATH && u.searchParams.get('in_stock') === '1');
  await expect(drawer(page)).toBeHidden();
  await expect(trigger(page)).toBeFocused();
  await expect(trigger(page)).toHaveAccessibleName(c.filters.withCount(1));
  await expect(cards(page.getByRole('main')).filter({ hasText: c.stock.out_of_stock })).toHaveCount(0);
});
