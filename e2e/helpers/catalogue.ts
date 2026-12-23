// Shared helpers for the 02 storefront e2e specs (plan steps 13–15). Fixture-independent: this file must never
// import tests/fixtures/catalogue.ts, because e2e/smoke/smoke.spec.ts (prod-safe @smoke) uses it too.
import { expect, type APIResponse, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { e2eTarget } from '../../tests/fixtures/users';

export const c = messages.catalogue;
export const API = '/api/v1/catalogue';
export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

/** What the app sends on a cacheable catalogue GET (02 spec: CDN-cacheable for 60 s). */
const APP_CACHE = 'public, s-maxage=60, stale-while-revalidate=300';
/**
 * What a client sees behind Vercel: its CDN consumes s-maxage and stale-while-revalidate and removes them from the
 * response (https://vercel.com/docs/caching/cache-control-headers). Exact on purpose: `no-store`, `private`, or
 * Vercel's default for a route that sets no header (`public, max-age=0, must-revalidate`) still fail.
 */
const VERCEL_CLIENT_CACHE = 'public';

/** AC-14: a catalogue GET is CDN-cacheable. The app's own header is asserted in full on every local and CI run. */
export function expectPublicCache(res: APIResponse): void {
  expect(res.headers()['cache-control'], res.url()).toBe(e2eTarget() === 'hosted' ? VERCEL_CLIENT_CACHE : APP_CACHE);
}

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

// ---- 02 step 18 helpers (fixture-independent) ----------------------------------------------------------------

/** A11Y-2: the page never scrolls sideways at this viewport. */
export async function expectNoHorizontalScroll(page: Page, label = page.url()) {
  const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
  expect(scroll, `${label}: documentElement.scrollWidth ≤ viewport ${width}`).toBeLessThanOrEqual(width);
}

/**
 * A11Y-2: anything inside `main` that is wider than its own box (rail, gallery thumbnails) must scroll or clip
 * inside that box (overflow-x auto/scroll/hidden/clip), never push the page.
 */
export async function overflowingWithoutOwnScroll(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll('main *'))) {
      const h = el as HTMLElement;
      if (h.clientWidth === 0 || h.scrollWidth <= h.clientWidth + 1) continue;
      const ox = getComputedStyle(h).overflowX;
      if (['auto', 'scroll', 'hidden', 'clip'].includes(ox)) continue;
      out.push(`${h.tagName.toLowerCase()}${h.id ? `#${h.id}` : ''}.${h.className?.toString().split(' ').slice(0, 3).join('.')} (${h.scrollWidth} > ${h.clientWidth})`);
    }
    return out;
  });
}

/** A11Y-14: the clickable box of a control: its first <label> when it is a labelled input, else the element. */
export async function targetBox(loc: Locator): Promise<{ width: number; height: number }> {
  return loc.evaluate((el) => {
    const input = el as HTMLInputElement;
    const label = input.labels && input.labels.length > 0 ? input.labels[0] : null;
    const r = (label ?? el).getBoundingClientRect();
    return { width: r.width, height: r.height };
  });
}

/** A11Y-3: presses Tab (at most `max` times) until `target` has focus; fails if it never does. */
export async function tabTo(page: Page, target: Locator, max = 120) {
  for (let i = 0; i <= max; i++) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`tabTo: ${String(target)} never received focus after ${max} Tabs`);
}

/** A11Y-16: longest transition/animation duration (s) on the element and its descendants. */
export async function maxMotionSeconds(loc: Locator): Promise<number> {
  return loc.first().evaluate((root) => {
    const secs = (v: string) => Math.max(0, ...v.split(',').map((t) => (t.trim().endsWith('ms') ? parseFloat(t) / 1000 : parseFloat(t) || 0)));
    let max = 0;
    for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
      const cs = getComputedStyle(el);
      const anim = cs.animationName && cs.animationName !== 'none' ? secs(cs.animationDuration) : 0;
      max = Math.max(max, secs(cs.transitionDuration), anim);
    }
    return max;
  });
}
