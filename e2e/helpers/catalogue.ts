// Shared helpers for the 02 storefront e2e specs (plan steps 13–15). Fixture-independent: this file must never
// import tests/fixtures/catalogue.ts, because e2e/smoke/smoke.spec.ts (prod-safe @smoke) uses it too.
import { expect, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';

export const c = messages.catalogue;
export const API = '/api/v1/catalogue';
export const CACHE = 'public, s-maxage=60, stale-while-revalidate=300';
export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

/** en-IN rupees from paise, written out here (not imported from src) so the tests do not share the app's helper. */
export function rupees(paise: number): string {
  const whole = paise % 100 === 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(paise / 100);
}

/**
 * AC-13 / A11Y-8: a stock field with a number, as it would appear in storefront HTML, in the RSC flight payload
 * (JSON inside a JS string, so quotes may be backslash-escaped) or in API JSON: `"onHand":5`, `\\"reserved\\":1`.
 */
export const STOCK_FIELD = /\b(on_hand|onHand|reserved|low_stock_threshold|lowStockThreshold|available|quantity)\\?["']?\s*[:=]\s*-?\d/;
/** AC-13: any stock key at all in API JSON (values irrelevant). */
export const STOCK_KEY_JSON = /"(on_hand|onHand|reserved|available|low_stock_threshold|lowStockThreshold|quantity)"\s*:/;
/** A11Y-8: visible text that states a stock quantity ("Only 3 left", "5 in stock", "2 available", "3 left"). */
export const STOCK_COUNT_TEXT = /\bonly\s+\d+|\b\d+\s*(left|in stock|available)\b/i;

export const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024;

/** Product cards inside a scope (ProductCard = <article> with one link). */
export function cards(scope: Page | Locator): Locator {
  return scope.locator('article:has(a[href^="/products/"])');
}

/** Slugs of the product cards in DOM order. */
export async function cardSlugs(scope: Page | Locator): Promise<string[]> {
  const hrefs = await cards(scope).locator('a[href^="/products/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
  return hrefs.map((h) => new URL(h, 'http://placeholder.test').pathname.replace('/products/', ''));
}

/** The main-nav "Shop Products" item, opening the Menu drawer first below 1024 px. */
export async function mainNav(page: Page): Promise<Locator> {
  if (isMobile(page)) await page.getByRole('button', { name: messages.header.menu }).click();
  const nav = page.getByRole('navigation', { name: messages.header.mainNavLabel });
  await expect(nav).toBeVisible();
  return nav;
}

/** A11Y-17 / spec Part B §0: nothing from the cart, wishlist, quantity, rating or delivery-estimate world. */
export async function expectOutOfScopeAbsent(page: Page) {
  for (const name of [/add to cart/i, /wishlist/i, /\bcart\b/i]) {
    await expect(page.getByRole('button', { name }), String(name)).toHaveCount(0);
    await expect(page.getByRole('link', { name }), String(name)).toHaveCount(0);
  }
  await expect(page.getByRole('spinbutton')).toHaveCount(0);
  const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  expect(body).not.toMatch(/\breviews?\b/i);
  expect(body).not.toMatch(/\brating\b/i);
  expect(body).not.toMatch(/ships in/i);
  await expect(page.locator('[role="img"][aria-label*="star" i], [aria-label*="rating" i]')).toHaveCount(0);
}

/** Exactly one h1 and a `<x> · Sannidhi` title. */
export async function expectOneH1(page: Page, name?: string | RegExp) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  if (name !== undefined) await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  await expect(page).toHaveTitle(/ · Sannidhi$/);
}

/** Text of the polite status regions on the page (A11Y-6). */
export async function statusTexts(page: Page): Promise<string[]> {
  return page.getByRole('status').evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()));
}

export const randomSlug = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
