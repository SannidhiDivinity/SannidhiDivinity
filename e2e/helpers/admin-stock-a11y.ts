// 03b step 25 — shared GET-only helpers for the 03b accessibility sweep (spec Part B §12 A11Y-1, -2, -14, -15, -16,
// -17, -18; Part C §2 rows A11Y-1…A11Y-20). Tester-owned.
// Everything here is hosted-safe: ids come from the 02 fixture catalogue through the signed-in user's own GET pages
// (the 03a "Receive stock for {SKU}" link on /admin/inventory?q=…), never from a database call; nothing submits.
// Write states (seeded rows, forms submitted, dialogs opened, previews built) live in the @writes specs themselves,
// which call the ADMIN_WRITE_HELPERS of e2e/helpers/admin-catalogue.ts directly (so tests/unit/ci/smoke-tags.test.ts
// sees every write).
import { expect, type Locator, type Page } from '@playwright/test';
import { H1, TITLES } from '../../tests/fixtures/admin-stock-copy';
import { TURMERIC } from '../../tests/fixtures/catalogue';
import { paths, variantIdFromInventory } from './admin-catalogue';

/** The hosted fixture variant for 03b variant pages: seed receive + seed reserve, actor null (Part C §3). */
export const TUR = TURMERIC.sku;

export type StockScreen = {
  id: string;
  path: string;
  /** Exact document.title (Part B §11 / 03a AC-41); absent for the 01/03a pages 03b only extends. */
  title?: string;
  h1?: string;
  /** SA only (bulk prices is store_admin only; IO gets the 403 page there). */
  saOnly?: boolean;
};

/**
 * Hosted-safe 03b screens and read-only states (Part C §2 A11Y-1 row): low-stock list (both / out only / low only),
 * history list and filtered no-results, adjust form untouched, receive with the variant stock nav, inventory with
 * the sub-nav and row links, admin home card, bulk prices step 1 only (bare and with a search, never a rule).
 */
export function stockScreens(turId: string): StockScreen[] {
  return [
    { id: 'admin-home-card', path: '/admin' },
    { id: 'inventory-subnav', path: paths.inventory, h1: 'Inventory' },
    { id: 'low-stock', path: paths.lowStock, title: TITLES.lowStock, h1: H1.lowStock },
    { id: 'low-stock-out', path: `${paths.lowStock}?show=out`, title: TITLES.lowStock, h1: H1.lowStock },
    { id: 'low-stock-low', path: `${paths.lowStock}?show=low`, title: TITLES.lowStock, h1: H1.lowStock },
    { id: 'history', path: paths.stockHistory(turId), title: TITLES.history(TUR), h1: H1.history },
    { id: 'history-no-results', path: `${paths.stockHistory(turId)}?type=adjust`, title: TITLES.history(TUR), h1: H1.history },
    { id: 'adjust-untouched', path: paths.adjust(turId), title: TITLES.adjust(TUR), h1: H1.adjust },
    { id: 'receive-stock-nav', path: paths.receive(turId), title: 'Receive stock · Admin · Sannidhi', h1: 'Receive stock' },
    { id: 'prices-step-1', path: paths.prices, title: TITLES.prices, h1: H1.prices, saOnly: true },
    { id: 'prices-step-1-search', path: `${paths.prices}?q=SAM-GHEE`, title: TITLES.prices, h1: H1.prices, saOnly: true },
  ];
}

/** GET-only: the TUR variant id, read once per worker from /admin/inventory?q=SAM-TUR-100G as the signed-in user. */
let turIdCache: string | undefined;
export async function turVariantId(page: Page): Promise<string> {
  turIdCache ??= await variantIdFromInventory(page, TUR);
  return turIdCache;
}

export const isNarrowViewport = (page: Page) => (page.viewportSize()?.width ?? 1280) < 640;
export const belowDesktop = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024;

/** A11Y-2 / A11Y-17: a nav landmark fits the viewport (no own horizontal scroll, right edge inside). */
export async function expectNavFits(page: Page, nav: Locator, label: string) {
  await expect(nav, `${label} is rendered`).toBeVisible();
  const m = await nav.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, right: el.getBoundingClientRect().right }));
  expect(m.sw, `${label}: scrollWidth ≤ clientWidth`).toBeLessThanOrEqual(m.cw + 1);
  expect(m.right, `${label}: right edge inside the viewport`).toBeLessThanOrEqual((page.viewportSize()?.width ?? 360) + 0.5);
}

/** A11Y-18: every text node holding Tamil script sits inside an element with lang="ta". Returns how many there were. */
export async function tamilValuesTagged(scope: Locator): Promise<{ count: number; untagged: string[] }> {
  return scope.evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const untagged: string[] = [];
    let count = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent ?? '';
      if (!/[\u0B80-\u0BFF]/.test(text)) continue;
      count++;
      const host = n.parentElement;
      if (!host?.closest('[lang="ta"]')) untagged.push(text.trim().slice(0, 40));
    }
    return { count, untagged };
  });
}

/**
 * A11Y-16: starts counting announcements — text changes of every polite live region (aria-live="polite" or
 * role="status") in the document, one per region per change of its text. Returns a reader of the changes so far.
 */
export async function startAnnouncementLog(page: Page): Promise<() => Promise<{ region: number; text: string }[]>> {
  await page.evaluate(() => {
    const w = window as unknown as { __a11yLog?: { region: number; text: string }[]; __a11yObs?: MutationObserver };
    w.__a11yObs?.disconnect();
    const log: { region: number; text: string }[] = [];
    w.__a11yLog = log;
    const regions = () => Array.from(document.querySelectorAll('[aria-live="polite"], [role="status"]'));
    const last = new Map<Element, string>();
    for (const r of regions()) last.set(r, (r.textContent ?? '').replace(/\s+/g, ' ').trim());
    const obs = new MutationObserver(() => {
      regions().forEach((r, i) => {
        const text = (r.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (last.get(r) !== text) {
          last.set(r, text);
          if (text) log.push({ region: i, text });
        }
      });
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true });
    w.__a11yObs = obs;
  });
  return () => page.evaluate(() => [...((window as unknown as { __a11yLog?: { region: number; text: string }[] }).__a11yLog ?? [])]);
}

/** A11Y-3 / A11Y-4: counts trusted pointer events in the page (installed before any navigation). */
export async function installPointerSpy(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __pointerEvents?: number };
    w.__pointerEvents = 0;
    for (const type of ['pointerdown', 'mousedown', 'touchstart']) {
      window.addEventListener(type, (e) => {
        if (e.isTrusted) w.__pointerEvents = (w.__pointerEvents ?? 0) + 1;
      }, true);
    }
  });
}
export async function pointerEvents(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __pointerEvents?: number }).__pointerEvents ?? 0);
}

export type TargetBox = { name: string; x: number; y: number; width: number; height: number };

/**
 * A11Y-14: interactive targets in `scope` (default main) as Part B §2 measures them: buttons, links, selects,
 * summaries; a radio or checkbox WITH a label is measured by its label (the 48 px row / "checkbox with its label" is
 * the click target, Part B §2 RadioGroup), a radio or checkbox without one by itself. Not rendered or visually
 * hidden (≤ 1 px) elements and links inside running text (`p`, WCAG 2.5.8 inline exemption) are skipped, as are
 * elements inside [hidden], [inert] or a closed dialog. (03a's interactiveTargets measures a visible native input
 * by itself; 03b's RadioGroup shows native radios inside 48 px label rows, hence this variant.)
 */
export async function stockTargets(page: Page, scope?: Locator): Promise<TargetBox[]> {
  const root = scope ?? page.getByRole('main');
  return root.evaluate((el) => {
    const out: { name: string; x: number; y: number; width: number; height: number }[] = [];
    const seen = new Set<Element>();
    const label = (e: Element) => (e.getAttribute('aria-label') ?? (e.textContent ?? '').trim()).slice(0, 60);
    const add = (target: Element) => {
      if (seen.has(target)) return;
      seen.add(target);
      const r = target.getBoundingClientRect();
      const cs = getComputedStyle(target);
      if (cs.visibility === 'hidden' || cs.display === 'none' || r.width <= 1 || r.height <= 1) return;
      out.push({ name: label(target), x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height });
    };
    for (const e of Array.from(el.querySelectorAll('button, a[href], select, summary, input[type=checkbox], input[type=radio]'))) {
      if (e.closest('[hidden], [inert], dialog:not([open])')) continue;
      if (e.tagName === 'A' && e.closest('p')) continue;
      const input = e as HTMLInputElement;
      if (e.tagName === 'INPUT' && input.labels && input.labels.length > 0) {
        add(input.labels[0]);
        continue;
      }
      add(e);
    }
    return out;
  });
}

/** A11Y-14: every target ≥ 44 × 44 px and no two targets overlap (03b measurement, see stockTargets). */
export async function expectStockTargets(page: Page, label: string, scope?: Locator) {
  const boxes = await stockTargets(page, scope);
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
