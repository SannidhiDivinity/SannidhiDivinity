// 03a step 23 — shared accessibility helpers and the read-only admin screen list (spec Part B §14 A11Y-1, 2, 9, 14,
// 15, 16; AC-33, AC-41; Part C §2 rows A11Y-1…19). Tester-owned.
// Everything here is GET-only and hosted-safe: ids are resolved from the 02 fixture catalogue
// (tests/fixtures/catalogue.ts) by opening list pages as the signed-in fixture user, never by a database call.
// Write-state screens (seeded rows, forms submitted, dialogs opened) live in the @writes specs themselves.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { KUTHU_VILAKKU, SUB_CATEGORIES } from '../../tests/fixtures/catalogue';
import { categoryIdFromTree, paths, productIdFromList, variantIdFromPage } from './admin-catalogue';
import { AXE_TAGS } from './catalogue';

export const SUFFIX = ' · Admin · Sannidhi';
/** AC-41 / C4: the two section roots keep the 01 "{Section} · Sannidhi" title. */
export const ROOT_TITLES = { catalogue: 'Catalogue · Sannidhi', inventory: 'Inventory · Sannidhi' } as const;
/** AC-41 product sub-page title "{Product name} · {Details|Variants|Images|History} · Admin · Sannidhi". */
export const productTitle = (name: string, tab: 'Details' | 'Variants' | 'Images' | 'History') => `${name} · ${tab}${SUFFIX}`;
export const pageTitle = (page: string) => `${page}${SUFFIX}`;

export const BRASS_LAMPS = SUB_CATEGORIES[0];
export const KUTHU_SKU = KUTHU_VILAKKU.variants[0].sku;

export type FixtureIds = { kuthu: string; kuthuVariant: string; brassLamps: string };

/** GET-only: product, variant and category ids of the 02 fixture catalogue, read from the admin pages. */
export async function fixtureIds(page: Page): Promise<FixtureIds> {
  const kuthu = await productIdFromList(page, 'kuthu', KUTHU_VILAKKU.name);
  const kuthuVariant = await variantIdFromPage(page, kuthu, KUTHU_SKU);
  const brassLamps = await categoryIdFromTree(page, BRASS_LAMPS.name);
  return { kuthu, kuthuVariant, brassLamps };
}

export type AdminScreen = {
  id: string;
  path: string;
  /** Exact document.title (AC-41); a RegExp where the spec fixes only the frame. */
  title: string | RegExp;
  /** Exact h1 text, where Part B names it. */
  h1?: string;
  /** Product sub-pages carry the "Product sections" nav; catalogue pages the "Catalogue sections" nav. */
  productNav?: boolean;
  catalogueNav?: boolean;
};

/**
 * Read-only screens per role (Part C §2 A11Y-1: list, categories, product details/variants/images/history,
 * inventory, receive form untouched; IO views). Opening an SA edit form without touching it is a GET.
 */
export function readOnlyScreens(ids: FixtureIds, role: 'store_admin' | 'inventory_operator'): AdminScreen[] {
  const k = KUTHU_VILAKKU.name;
  const screens: AdminScreen[] = [
    { id: 'products', path: paths.products, title: ROOT_TITLES.catalogue, h1: 'Catalogue', catalogueNav: true },
    { id: 'products-search', path: `${paths.products}?q=brass`, title: ROOT_TITLES.catalogue, h1: 'Catalogue', catalogueNav: true },
    { id: 'products-no-match', path: `${paths.products}?q=zzqxvw`, title: ROOT_TITLES.catalogue, h1: 'Catalogue', catalogueNav: true },
    { id: 'products-page-2', path: `${paths.products}?page=2`, title: ROOT_TITLES.catalogue, h1: 'Catalogue', catalogueNav: true },
    { id: 'categories', path: paths.categories, title: pageTitle('Categories'), catalogueNav: true },
    { id: 'category', path: paths.category(ids.brassLamps), title: pageTitle(BRASS_LAMPS.name) },
    { id: 'product-details', path: paths.product(ids.kuthu), title: productTitle(k, 'Details'), h1: k, productNav: true },
    { id: 'product-variants', path: paths.variants(ids.kuthu), title: productTitle(k, 'Variants'), h1: k, productNav: true },
    { id: 'product-images', path: paths.images(ids.kuthu), title: productTitle(k, 'Images'), h1: k, productNav: true },
    {
      id: 'variant-edit',
      path: paths.variant(ids.kuthu, ids.kuthuVariant),
      title: new RegExp(`^${escapeRe(k)} · .+${escapeRe(SUFFIX)}$`),
      productNav: true,
    },
    { id: 'inventory', path: paths.inventory, title: ROOT_TITLES.inventory, h1: 'Inventory' },
    { id: 'inventory-search', path: `${paths.inventory}?q=${KUTHU_SKU.toLowerCase()}`, title: ROOT_TITLES.inventory, h1: 'Inventory' },
    { id: 'inventory-out-of-stock', path: `${paths.inventory}?stock=out_of_stock`, title: ROOT_TITLES.inventory, h1: 'Inventory' },
    { id: 'receive', path: paths.receive(ids.kuthuVariant), title: pageTitle('Receive stock'), h1: 'Receive stock' },
  ];
  if (role === 'store_admin') {
    // History opened hosted only for axe/title: dev may have no entries (Part C §3), so the empty state is accepted.
    screens.push({ id: 'product-history', path: paths.history(ids.kuthu), title: productTitle(k, 'History'), h1: k, productNav: true });
  }
  return screens;
}

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const isNarrow = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024;

/** A11Y-1 / AC-33 / C10: 0 axe violations of any impact (wcag2a, 2aa, 21aa, 22aa). Attaches the result. */
export async function expectAxeClean(page: Page, id: string) {
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  await test.info().attach(`axe-${id}.json`, { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
  const all = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(all, `${id}: axe violations`).toEqual([]);
}

export type TargetBox = { name: string; x: number; y: number; width: number; height: number };

/**
 * A11Y-9: the interactive targets in `scope` (default main) that a pointer can hit: buttons, links, selects,
 * checkboxes, radios, summaries and file-input labels (the visible <label> of a visually hidden file input).
 * Excluded: elements that are not rendered or are visually hidden (≤ 1 px), and links inside running text
 * (`p`), which WCAG 2.5.8 exempts as inline targets.
 */
export async function interactiveTargets(page: Page, scope?: Locator): Promise<TargetBox[]> {
  const root = scope ?? page.getByRole('main');
  return root.evaluate((el) => {
    const out: { name: string; x: number; y: number; width: number; height: number }[] = [];
    const seen = new Set<Element>();
    const add = (target: Element, name: string) => {
      if (seen.has(target)) return;
      seen.add(target);
      const r = target.getBoundingClientRect();
      const cs = getComputedStyle(target);
      if (cs.visibility === 'hidden' || cs.display === 'none' || r.width <= 1 || r.height <= 1) return;
      out.push({ name, x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height });
    };
    const label = (e: Element) => (e.getAttribute('aria-label') ?? (e.textContent ?? '').trim()).slice(0, 60);
    for (const e of Array.from(el.querySelectorAll('button, a[href], select, summary, input[type=checkbox], input[type=radio], input[type=file]'))) {
      if (e.closest('[hidden], [inert], dialog:not([open])')) continue;
      if (e.tagName === 'A' && e.closest('p')) continue;
      const input = e as HTMLInputElement;
      if (e.tagName === 'INPUT' && input.labels && input.labels.length > 0) {
        const r = e.getBoundingClientRect();
        // a visually hidden native input is reached through its styled <label>; a visible one counts itself
        if (r.width <= 1 || r.height <= 1) {
          add(input.labels[0], label(input.labels[0]));
          continue;
        }
      }
      add(e, label(e));
    }
    return out;
  });
}

/** A11Y-9: every target ≥ 44 × 44 px and no two targets overlap. */
export async function expectTargets(page: Page, label: string, scope?: Locator) {
  const boxes = await interactiveTargets(page, scope);
  expect(boxes.length, `${label}: at least one target`).toBeGreaterThan(0);
  const small = boxes.filter((b) => b.width < 43.5 || b.height < 43.5).map((b) => `"${b.name}" ${Math.round(b.width)}×${Math.round(b.height)}`);
  expect(small, `${label}: targets under 44 × 44 px`).toEqual([]);
  const overlaps: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (w > 0.5 && h > 0.5) overlaps.push(`"${a.name}" ∩ "${b.name}"`);
    }
  }
  expect(overlaps, `${label}: overlapping targets`).toEqual([]);
}

/** A11Y-9: a primary button/link is at least 48 px tall. */
export async function expectPrimaryHeight(loc: Locator, label: string) {
  const box = await loc.boundingBox();
  expect(box, `${label} is rendered`).not.toBeNull();
  expect(box!.height, `${label} height`).toBeGreaterThanOrEqual(47.5);
}

/** A11Y-15: one h1; no heading level skipped; at a single-column width, h2s in visual (top-to-bottom) order. */
export async function expectHeadingOutline(page: Page, id: string) {
  await expect(page.getByRole('heading', { level: 1 }), `${id}: exactly one h1`).toHaveCount(1);
  const headings = await page
    .locator('h1, h2, h3, h4, h5, h6')
    .filter({ visible: true })
    .evaluateAll((els) => els.map((e) => ({ level: Number(e.tagName.slice(1)), top: e.getBoundingClientRect().top + window.scrollY, text: (e.textContent ?? '').trim() })));
  let prev = 0;
  for (const h of headings) {
    expect(h.level, `${id}: "${h.text}" skips a level after h${prev}`).toBeLessThanOrEqual(Math.max(prev, 1) + 1);
    prev = h.level;
  }
  expect(headings[0]?.level, `${id}: the h1 comes before every other heading`).toBe(1);
  if ((page.viewportSize()?.width ?? 1280) < 640) {
    const tops = headings.filter((h) => h.level === 2).map((h) => h.top);
    expect(tops, `${id}: h2 headings in visual order`).toEqual([...tops].sort((a, b) => a - b));
  }
}

/** A11Y-15: every nav landmark on the page has a unique accessible name. */
export async function expectUniqueNavLabels(page: Page, id: string) {
  const navs = page.getByRole('navigation');
  const n = await navs.count();
  const names: string[] = [];
  for (let i = 0; i < n; i++) {
    const nav = navs.nth(i);
    const name = (await nav.getAttribute('aria-label')) ?? (await nav.getAttribute('aria-labelledby')) ?? '';
    names.push(name);
  }
  expect(names.filter((x) => x === ''), `${id}: navigation landmarks without a label`).toEqual([]);
  expect(names.filter((x, i) => names.indexOf(x) !== i), `${id}: duplicate navigation labels`).toEqual([]);
}

/** A11Y-16: texts of the polite live regions (aria-live="polite" or role="status"). */
export async function politeTexts(page: Page): Promise<string[]> {
  return page
    .locator('[aria-live="polite"], [role="status"]')
    .evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean));
}

/** A11Y-6: focus is never left on <body> (or lost) after an action. */
export async function expectFocusNotOnBody(page: Page, label: string) {
  const tag = await page.evaluate(() => document.activeElement?.tagName ?? 'NONE');
  expect(tag, `${label}: focus is on an element, not the body`).not.toMatch(/^(BODY|NONE|HTML)$/);
}

/** A11Y-11: focus is inside `dialog` now and stays inside it for `presses` Tabs (background inert). */
export async function expectFocusTrapped(page: Page, dialog: Locator, presses = 12) {
  const inside = () => dialog.evaluate((d) => d.contains(document.activeElement));
  expect(await inside(), 'focus moves into the dialog when it opens').toBe(true);
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press(i % 3 === 2 ? 'Shift+Tab' : 'Tab');
    expect(await inside(), `focus stays in the dialog (Tab ${i + 1})`).toBe(true);
  }
}
