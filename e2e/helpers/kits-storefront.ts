// Shared helpers for the 04a storefront kit e2e specs (plan steps 24–25). Tester-owned. Fixture-independent and
// read-only: this file must never import tests/fixtures/kits.ts or e2e/helpers/admin-kits.ts, so the prod-safe
// @smoke gate (e2e/smoke/kits-gate.spec.ts) may use it too.
import { expect, type Locator, type Page } from '@playwright/test';

/** KitCard = <article> with one link to /kits/<slug> (tests/unit/components/kits/kit-card.test.tsx). */
export function kitCards(scope: Page | Locator): Locator {
  return scope.locator('article:has(a[href^="/kits/"])');
}

/** PoojaCard = <article> with one link to /poojas/<slug>. */
export function poojaCards(scope: Page | Locator): Locator {
  return scope.locator('article:has(a[href^="/poojas/"])');
}

async function slugsOf(scope: Page | Locator, prefix: '/kits/' | '/poojas/'): Promise<string[]> {
  const sel = prefix === '/kits/' ? kitCards(scope) : poojaCards(scope);
  const hrefs = await sel.locator(`a[href^="${prefix}"]`).evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
  return hrefs.map((h) => new URL(h, 'http://placeholder.test').pathname.slice(prefix.length));
}

/** Kit card slugs in DOM order. */
export const kitCardSlugs = (scope: Page | Locator) => slugsOf(scope, '/kits/');
/** Pooja card slugs in DOM order. */
export const poojaCardSlugs = (scope: Page | Locator) => slugsOf(scope, '/poojas/');

/** The kit card for one slug. */
export function kitCard(scope: Page | Locator, slug: string): Locator {
  return scope.locator(`article:has(a[href="/kits/${slug}"])`);
}

/**
 * AC-19 / plan P12: a stock number or a kit availability in storefront HTML (incl. the RSC flight payload, where quotes
 * may be backslash-escaped) or API JSON. `quantity` is allowed: on kit pages it is the recipe quantity ("Qty 2").
 */
export const KIT_STOCK_FIELD =
  /\b(on_hand|onHand|reserved|low_stock_threshold|lowStockThreshold|available|available_kits|availableKits|can_make|canMake|limiting\w*)\\?["']?\s*[:=]\s*-?\d/;
/** AC-19: any of those keys in API JSON at all (values irrelevant), plus staff ids and the allocation share. */
export const KIT_STOCK_KEY_JSON =
  /"(on_hand|onHand|reserved|available\w*|availableKits|available_kits|low_stock_threshold|lowStockThreshold|threshold|updated_by|updatedBy|share_paise|sharePaise)"\s*:/;

/** NFR-S5: storefront kit pages render per request; their HTML is never CDN-cacheable. */
export function expectNotCdnCacheable(res: { headers(): Record<string, string>; url(): string } | null) {
  expect(res, 'response').not.toBeNull();
  const cc = res!.headers()['cache-control'] ?? '';
  expect(cc, `${res!.url()} cache-control`).not.toMatch(/s-maxage/);
}

/** The polite status regions' text (A11Y-4 announcement). */
export async function politeTexts(page: Page): Promise<string[]> {
  return page.getByRole('status').evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean));
}
