// 04a steps 27a / 27b — shared helpers for the kit accessibility sweep (spec Part B §1, §7–§13, §16, §17 A11Y-1, 2,
// 15–19, 21; Part C §2.2; plan steps 27a, 27b, P11, P12). Tester-owned.
// Screen lists are GET-only and hosted-safe: every id is a fixed fixture UUID of the supabase/seed.sql kit section
// (tests/fixtures/kits.ts, asserted by pgTAP 45) or the 02 fixture catalogue; nothing here submits.
// The one WRITE helper (seedLongItems) is marked as such: every caller also calls seedKitScenario and carries @writes
// (tests/unit/ci/smoke-tags-kits.test.ts sees seedKitScenario in the same test).
import { expect, type Locator, type Page } from '@playwright/test';
import { H1, KIT, TIER, TITLES } from '../../tests/fixtures/admin-kits-copy';
import { KIT_A, KIT_B, KIT_C, POOJAS } from '../../tests/fixtures/kits';
import { K } from '../../tests/fixtures/kits-copy';
import { kitPaths, kitSql, saveTierViaSql, type KitScenario, type SqlTierLine } from './admin-kits';

// ------------------------------------------------------------------------------------------------ storefront

export type StoreScreen = {
  id: string;
  path: string;
  /** Exact document.title (Part B §16); absent for home (unchanged by 04a). */
  title?: string;
  h1?: string;
  /** h2 texts that must appear in this order (other h2s may sit between them). */
  h2Order?: string[];
};

const A = KIT_A;
const B = KIT_B;
const G = POOJAS.ganapathy;
const V = POOJAS.varalakshmi;
const GP = POOJAS.griha;

/**
 * Hosted-safe storefront states on the fixture kits (Part B §3–§7; A11Y-1 storefront list): home with the rail, pooja
 * list (all / filtered), pooja pages (with kits, kits coming soon, type inactive), kit list, kit A on its default
 * tier (extras), on Basic (no extras, no saving) and on the out-of-stock Complete tier, kit B (one tier, low stock,
 * a hidden-category item shown by name only).
 */
export const STORE_SCREENS: readonly StoreScreen[] = [
  { id: 'home', path: '/' },
  { id: 'poojas', path: '/poojas', title: K.titles.poojas, h1: K.poojasTitle },
  { id: 'poojas-homam', path: '/poojas?type=homam', title: K.titles.typePoojas('Homam'), h1: K.poojasTitle },
  { id: 'pooja-with-kit', path: `/poojas/${G.slug}`, title: K.titles.pooja(G.name), h1: G.name, h2Order: [K.kitsFor(G.name)] },
  { id: 'pooja-kits-coming-soon', path: `/poojas/${V.slug}`, title: K.titles.pooja(V.name), h1: V.name, h2Order: [K.kitsFor(V.name)] },
  { id: 'pooja-inactive-type', path: `/poojas/${GP.slug}`, title: K.titles.pooja(GP.name), h1: GP.name, h2Order: [K.kitsFor(GP.name)] },
  { id: 'kits', path: '/kits', title: K.titles.kits, h1: K.kitsTitle },
  { id: 'kit-a-default', path: `/kits/${A.slug}`, title: K.titles.kit(A.name), h1: A.name, h2Order: [K.whatsInTheKit, K.optionalExtras] },
  { id: 'kit-a-basic', path: `/kits/${A.slug}?tier=basic`, title: K.titles.kit(A.name), h1: A.name, h2Order: [K.whatsInTheKit] },
  { id: 'kit-a-out-of-stock-tier', path: `/kits/${A.slug}?tier=complete`, title: K.titles.kit(A.name), h1: A.name, h2Order: [K.whatsInTheKit] },
  { id: 'kit-b-single-tier', path: `/kits/${B.slug}`, title: K.titles.kit(B.name), h1: B.name, h2Order: [K.whatsInTheKit] },
];

// ------------------------------------------------------------------------------------------------ admin

export type AdminKitScreen = {
  id: string;
  path: string;
  title: string;
  h1: string;
  /** The "Kit sections" link that carries aria-current="page" (section roots only). */
  current?: 'kits' | 'poojas' | 'types' | 'priceCheck';
  /** h2 texts in this DOM order (other h2s may sit between them). */
  h2Order?: string[];
  /** a tier editor page (recipe lines, pricing and the price check panel) */
  tierEditor?: boolean;
};

const tierOf = <T extends { slug: string }>(kit: { tiers: readonly T[] }, slug: string): T => {
  const t = kit.tiers.find((x) => x.slug === slug);
  if (!t) throw new Error(`no fixture tier ${slug}`);
  return t;
};
export const A_BASIC = tierOf(A, 'basic');
export const A_STANDARD = tierOf(A, 'standard');
export const A_COMPLETE = tierOf(A, 'complete');
export const B_STANDARD = tierOf(B, 'standard');
export const C_DRAFT = tierOf(KIT_C, 'draft');
export const C_OVER = tierOf(KIT_C, 'over-mrp');

const KIT_H2 = [KIT.shopStatus, KIT.tiersHeading, KIT.detailsHeading, KIT.imageHeading];
const TIER_H2 = [TIER.tierDetails, TIER.contents, TIER.price, TIER.priceCheck];
const tierScreen = (id: string, kit: { id: string; name: string }, t: { id: string; name: string }): AdminKitScreen => ({
  id,
  path: kitPaths.tier(kit.id, t.id),
  title: TITLES.tier(t.name, kit.name),
  h1: H1.tier(t.name, kit.name),
  h2Order: TIER_H2,
  tierEditor: true,
});

/**
 * Hosted-safe admin screens (Part C §2.2 A11Y-1 "lists, kit page, tier editor, price check read-only"): every page is
 * opened as the fixture store_admin and never submitted. The four fixture tiers cover every price-check status of
 * the tier editor panel (ok, above the items total, over the discount limit, above the MRP total) plus "not priced".
 */
export const ADMIN_SCREENS: readonly AdminKitScreen[] = [
  { id: 'kits', path: kitPaths.kits, title: TITLES.kits, h1: H1.kits, current: 'kits' },
  { id: 'kits-search', path: `${kitPaths.kits}?q=${encodeURIComponent(A.name)}`, title: TITLES.kits, h1: H1.kits, current: 'kits' },
  { id: 'kits-no-match', path: `${kitPaths.kits}?q=zzqxvw`, title: TITLES.kits, h1: H1.kits, current: 'kits' },
  { id: 'kits-inactive', path: `${kitPaths.kits}?status=inactive&q=${encodeURIComponent(KIT_C.name)}`, title: TITLES.kits, h1: H1.kits, current: 'kits' },
  { id: 'kit-new', path: kitPaths.kitNew, title: TITLES.kitNew, h1: H1.kitNew },
  { id: 'kit-a', path: kitPaths.kit(A.id), title: TITLES.kit(A.name), h1: H1.kit(A.name), h2Order: KIT_H2 },
  { id: 'kit-b', path: kitPaths.kit(B.id), title: TITLES.kit(B.name), h1: H1.kit(B.name), h2Order: KIT_H2 },
  { id: 'kit-c-inactive', path: kitPaths.kit(KIT_C.id), title: TITLES.kit(KIT_C.name), h1: H1.kit(KIT_C.name), h2Order: KIT_H2 },
  { id: 'tier-new', path: kitPaths.tierNew(A.id), title: TITLES.tierNew(A.name), h1: H1.tierNew, h2Order: TIER_H2, tierEditor: true },
  { id: 'tier-new-copy', path: kitPaths.tierNew(A.id, A_BASIC.id), title: TITLES.tierNew(A.name), h1: H1.tierNew, h2Order: TIER_H2, tierEditor: true },
  tierScreen('tier-ok', A, A_BASIC),
  tierScreen('tier-ok-extras', A, A_STANDARD),
  tierScreen('tier-over-limit', A, A_COMPLETE),
  tierScreen('tier-above-items', B, B_STANDARD),
  tierScreen('tier-above-mrp', KIT_C, C_OVER),
  tierScreen('tier-not-priced', KIT_C, C_DRAFT),
  { id: 'price-check', path: kitPaths.priceCheck, title: TITLES.priceCheck, h1: H1.priceCheck, current: 'priceCheck' },
  { id: 'price-check-above-mrp', path: `${kitPaths.priceCheck}?show=above_mrp_total`, title: TITLES.priceCheck, h1: H1.priceCheck, current: 'priceCheck' },
  { id: 'poojas', path: kitPaths.poojas, title: TITLES.poojas, h1: H1.poojas, current: 'poojas' },
  { id: 'pooja-new', path: kitPaths.poojaNew, title: TITLES.poojaNew, h1: H1.poojaNew },
  { id: 'pooja-ganapathy', path: kitPaths.pooja(G.id), title: TITLES.pooja(G.name), h1: H1.pooja(G.name) },
  { id: 'types', path: kitPaths.types, title: TITLES.types, h1: H1.types, current: 'types' },
];

/** supabase/seed.sql: product "Camphor (Pachai Karpooram)" and its variant SAM-CAMPHOR-10G (used in kits A and B). */
export const CAMPHOR_PRODUCT_ID = '5eed0a00-0000-4000-8000-000000000016';
export const CAMPHOR_10G_ID = '5eed0b00-0000-4000-8000-000000000031';

/** The "Kit sections" sub-nav link names (Part B §1); "Price check" may carry its count. */
export const SUBNAV_LINK: Record<NonNullable<AdminKitScreen['current']>, RegExp> = {
  kits: /^Kits$/,
  poojas: /^Poojas$/,
  types: /^Pooja types$/,
  priceCheck: /^Price check( \(\d+\))?$/,
};

export const main = (page: Page) => page.getByRole('main');
export const at360 = (page: Page) => (page.viewportSize()?.width ?? 1280) <= 360;

/** h2 texts of the page in DOM order (trimmed). */
export async function h2Texts(page: Page): Promise<string[]> {
  return (await page.getByRole('heading', { level: 2 }).allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim());
}

/** A11Y-18: `expected` appear among the page's h2s, in that order. */
export async function expectH2Order(page: Page, expected: readonly string[], label: string) {
  const h2s = await h2Texts(page);
  const at = expected.map((h) => h2s.indexOf(h));
  expect(
    at.map((i, n) => (i < 0 ? `missing h2 "${expected[n]}"` : null)).filter(Boolean),
    `${label}: h2s ${JSON.stringify(h2s)}`,
  ).toEqual([]);
  expect(at, `${label}: h2 order ${JSON.stringify(h2s)}`).toEqual([...at].sort((x, y) => x - y));
}

/** A11Y-17: `el` shows text and a rendered <svg> icon (forced colors: asserts text and icon, never pixels). */
export async function expectTextAndIcon(el: Locator, label: string) {
  await expect(el, label).toBeVisible();
  expect(((await el.innerText()) ?? '').trim().length, `${label}: has text`).toBeGreaterThan(0);
  const icons = await el.locator('svg').evaluateAll(
    (svgs) =>
      svgs.filter((s) => {
        const r = s.getBoundingClientRect();
        const cs = getComputedStyle(s);
        return r.width >= 8 && r.height >= 8 && cs.display !== 'none' && cs.visibility !== 'hidden';
      }).length,
  );
  expect(icons, `${label}: a rendered icon`).toBeGreaterThan(0);
}

/** Plan P8: no busy or stale text is faded with opacity (axe contrast); returns elements under `root` with opacity < 1. */
export async function fadedText(root: Locator): Promise<string[]> {
  return root.evaluate((el) => {
    const out: string[] = [];
    for (const e of [el, ...Array.from(el.querySelectorAll('*'))]) {
      const own = Array.from(e.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
      if (!own) continue;
      for (let a: Element | null = e; a && a !== document.body; a = a.parentElement) {
        if (Number(getComputedStyle(a).opacity) < 1) {
          out.push(`${(e.textContent ?? '').trim().slice(0, 40)} (opacity ${getComputedStyle(a).opacity} on ${a.tagName.toLowerCase()})`);
          break;
        }
      }
    }
    return out;
  });
}

/** Text nodes in `scope` that hold Tamil script (U+0B80–U+0BFF). */
export async function tamilTexts(scope: Locator): Promise<string[]> {
  return scope.evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const out: string[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.textContent ?? '';
      if (/[\u0B80-\u0BFF]/.test(t)) out.push(t.trim().slice(0, 40));
    }
    return out;
  });
}

/**
 * Keyboard only: Tab (at most `max` times) until a radio of the fieldset `group` has focus, then Space / arrow keys
 * until the radio named `option` is checked. Native radio groups move the selection with the arrows.
 */
export async function chooseRadioByKeyboard(page: Page, group: Locator, option: string, max = 120) {
  const target = group.getByRole('radio', { name: option, exact: true });
  const radios = group.getByRole('radio');
  const inGroup = () => radios.evaluateAll((els) => els.some((e) => e === document.activeElement));
  let i = 0;
  while (!(await inGroup())) {
    if (i++ > max) throw new Error(`chooseRadioByKeyboard: no radio of the group received focus after ${max} Tabs`);
    await page.keyboard.press('Tab');
  }
  if (await target.evaluate((el) => el === document.activeElement)) {
    await page.keyboard.press('Space');
  } else {
    const n = await radios.count();
    for (let k = 0; k < n && !(await target.isChecked()); k++) await page.keyboard.press('ArrowDown');
  }
  await expect(target).toBeChecked();
  await expect(target).toBeFocused();
}

// ------------------------------------------------------------------------------------------------ WRITE (@writes only)

export type LongItem = { id: string; sku: string; productName: string; label: string };

/**
 * WRITE (local owner connection; callers carry @writes and seed a scenario first). Adds `n` active products with one
 * in-stock variant each under the scenario's own inactive category (SKUs `E2E4A-<RUN>-L01…`, invented names exactly
 * `nameLength` characters long, ₹10 each, MRP ₹12), then saves `tierId` of `kitId` with all of them as included lines
 * (quantity = line number when `qtyByLine`, else 1) through public.save_kit_tier as the fixture store admin, with a
 * fixed price of ₹10 × n (never above the MRP total) and the given tier name / slug.
 */
export async function seedLongItems(
  s: KitScenario,
  opts: { kitId: string; tierId: string; tierName: string; tierSlug: string; n: number; nameLength: number; qtyByLine?: boolean },
): Promise<LongItem[]> {
  const items: LongItem[] = [];
  for (let i = 1; i <= opts.n; i++) {
    const code = String(i).padStart(2, '0');
    const base = `E2E4A ${s.runId} Long item ${code} `;
    const productName = (base + 'invented pooja article with a long name '.repeat(3)).slice(0, opts.nameLength).trimEnd().padEnd(opts.nameLength, 'x');
    const sku = `${s.skuPrefix}L${code}`;
    const rows = await kitSql<{ id: string }>(
      `with p as (
         insert into public.products (id, category_id, slug, name, description, specifications, sort_order, is_active)
         values (gen_random_uuid(), $1, $2, $3, 'Invented e2e product. Not for sale.', '[]'::jsonb, $4, true) returning id)
       insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, low_stock_threshold, sort_order, is_active)
       select gen_random_uuid(), p.id, $5, '1 piece', 1000, 1200, 5, 10, true from p
       returning id::text`,
      [s.categoryId, `e2e4a-${s.runId}-long-${code}`, productName, i, sku],
    );
    const id = rows[0].id;
    await kitSql(`select * from private.receive_stock_core($1, 50, 'E2E seed receipt', 'seed:e2e4a', $2)`, [id, `e2e4a-${s.runId}-long-${code}`]);
    items.push({ id, sku, productName, label: '1 piece' });
  }
  const token = (await kitSql<{ u: string }>('select updated_at::text as u from public.kit_tiers where id = $1', [opts.tierId]))[0].u;
  const lines: SqlTierLine[] = items.map((it, n) => ({ variantId: it.id, role: 'included', quantity: opts.qtyByLine ? n + 1 : 1 }));
  await saveTierViaSql({
    tierId: opts.tierId,
    kitId: opts.kitId,
    expectedUpdatedAt: token,
    slug: opts.tierSlug,
    name: opts.tierName,
    pricing: { mode: 'fixed', pricePaise: 1000 * opts.n },
    lines,
  });
  return items;
}
