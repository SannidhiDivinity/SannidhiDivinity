// 04a step 24 — storefront pooja list `/poojas` and pooja page `/poojas/[slug]` (spec Part A AC-21, AC-22, NFR-S5; Part B
// §4, §5, §16 titles; A11Y-7, A11Y-18 "Pooja types" nav landmark; Part C row AC-21/AC-22 "E poojas.spec.ts: chips,
// ?type= unknown ignored, 'Kits coming soon', 404"; plan step 24, P12).
// Read-only GETs on the fixture poojas (tests/fixtures/kits.ts): hosted-safe, untagged, both projects. Lists are
// checked by fixture slug and relative order: parallel @writes specs (and earlier local runs) add active types and
// poojas with sort_order ≥ 9000.
// Builder contract (pages; components are pinned by tests/unit/components/kits/*):
//   /poojas — src/app/(store)/poojas/page.tsx (+ error.tsx, h2 messages.kits.poojaList.errorTitle): per request;
//     <SiteHeader currentPath="/poojas" />; Breadcrumbs [Home → /, Poojas]; one h1 messages.kits.poojasTitle
//     ("Poojas") and, outside the h1, the count messages.kits.poojaCount(meta.total); intro
//     messages.kits.poojaList.intro; <TypeFilter types={listPoojaTypes()} current={type} />; a grid of PoojaCards in
//     listPoojas order; 02 Pagination when meta.totalPages > 1. Type rule: params = parsePoojaListParams(searchParams);
//     a type that is not the slug of one of listPoojaTypes() is IGNORED (treated as absent: all poojas, "All" current,
//     plain title), so the page reads listPoojaTypes() first and then listPoojas() (two catalogue reads; see the step
//     24 report). Empty (no visible pooja): EmptyState h2 messages.kits.poojaList.emptyTitle, text
//     messages.kits.emptyText, link "Shop products" → /shop, HTTP 200 (@local-only, kits-visibility.spec.ts).
//     document.title "Poojas · Sannidhi"; with a known type "{Type name} poojas · Sannidhi" (messages.kits.typePoojas).
//   /poojas/[slug] — src/app/(store)/poojas/[slug]/page.tsx (+ error.tsx, h2 messages.kits.pooja.errorTitle):
//     invalid Slug or getPoojaBySlug() null → notFound() (404). <SiteHeader currentPath="/poojas" />; Breadcrumbs
//     [Home → /, Poojas → /poojas, {pooja}]; round image alt="" (lotus fallback); one h1 = pooja name; the type name
//     as plain text when pooja.type is not null; the description (paragraphs kept) when present; a section with h2
//     messages.kits.kitsFor(name) holding KitCards, or, with no kit, messages.kits.pooja.kitsEmpty and the link
//     messages.kits.pooja.seeAllKits → /kits (only when offerings.hasKits). No booking link or button (06).
//     document.title "{Pooja} · Sannidhi".
import { expect, test, type Page } from '@playwright/test';
import { KIT_A, POOJAS, POOJA_TYPES, TYPE_CHIPS, VISIBLE_POOJAS } from '../../tests/fixtures/kits';
import { K } from '../../tests/fixtures/kits-copy';
import { expectOneH1, expectOutOfScopeAbsent } from '../helpers/catalogue';
import { expectNotCdnCacheable, kitCardSlugs, poojaCardSlugs } from '../helpers/kits-storefront';

const main = (page: Page) => page.getByRole('main');
const chipsNav = (page: Page) => page.getByRole('navigation', { name: K.poojaTypes });
const typeName = (slug: string) => POOJA_TYPES.find((t) => t.slug === slug)!.name;
const card = (page: Page, slug: string) => main(page).locator(`article:has(a[href="/poojas/${slug}"])`);

async function chipHrefs(page: Page): Promise<{ name: string; href: string; current: boolean }[]> {
  return chipsNav(page)
    .getByRole('link')
    .evaluateAll((as) =>
      as.map((a) => ({ name: (a.textContent ?? '').trim(), href: a.getAttribute('href') ?? '', current: a.getAttribute('aria-current') === 'page' })),
    );
}

test.describe('/poojas (AC-21)', () => {
  test('AC-21 h1 "Poojas", intro, the visible fixture poojas in display order, the inactive one absent; per request', async ({ page }) => {
    const res = await page.goto('/poojas');
    expect(res?.status()).toBe(200);
    expectNotCdnCacheable(res);
    await expectOneH1(page, K.poojasTitle);
    await expect(page).toHaveTitle(K.titles.poojas);
    await expect(main(page)).toContainText(K.poojaListIntro);
    await expect(main(page)).toContainText(/\b\d+ poojas?\b/);
    const slugs = await poojaCardSlugs(main(page));
    const at = VISIBLE_POOJAS.map((s) => slugs.indexOf(s));
    expect(at.every((i) => i >= 0), JSON.stringify(slugs)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(slugs).not.toContain(POOJAS.inactive.slug);
  });

  test('AC-21 kit counts: Ganapathy Homam "1 kit"; Varalakshmi Vratam (its kit is inactive) "Kits coming soon"', async ({ page }) => {
    await page.goto('/poojas');
    await expect(card(page, POOJAS.ganapathy.slug)).toContainText(K.kitCount(1));
    await expect(card(page, POOJAS.varalakshmi.slug)).toContainText(K.kitsComingSoon);
    await expect(card(page, POOJAS.griha.slug)).toContainText(K.kitsComingSoon);
  });

  test('A11Y-18 a "Pooja types" nav: "All" (current) first, then Homam and Vratam in order; the inactive type has no chip', async ({ page }) => {
    await page.goto('/poojas');
    const chips = await chipHrefs(page);
    expect(chips[0]).toEqual({ name: K.all, href: '/poojas', current: true });
    const names = chips.map((c) => c.name);
    const fixtureChips = TYPE_CHIPS.map((s) => typeName(s));
    const at = fixtureChips.map((n) => names.indexOf(n));
    expect(at.every((i) => i > 0), JSON.stringify(names)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    for (const s of TYPE_CHIPS) expect(chips.find((c) => c.name === typeName(s))?.href).toBe(`/poojas?type=${s}`);
    expect(names).not.toContain(typeName('house-pooja'));
    expect(chips.filter((c) => c.current)).toHaveLength(1);
  });

  test('AC-21 ?type=vratam: the Vratam chip is current, only Vratam poojas are listed, title "Vratam poojas · Sannidhi"', async ({ page }) => {
    const res = await page.goto('/poojas?type=vratam');
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle(K.titles.typePoojas('Vratam'));
    const chips = await chipHrefs(page);
    expect(chips.filter((c) => c.current).map((c) => c.name)).toEqual(['Vratam']);
    const slugs = await poojaCardSlugs(main(page));
    expect(slugs).toContain(POOJAS.varalakshmi.slug);
    expect(slugs).not.toContain(POOJAS.ganapathy.slug);
    expect(slugs).not.toContain(POOJAS.griha.slug);
    await expectOneH1(page, K.poojasTitle);
  });

  test('Part B §4 an unknown, inactive or malformed ?type= is ignored: all poojas, "All" current, plain title', async ({ page }) => {
    for (const q of ['?type=no-such-type', '?type=house-pooja', '?type=Bad_Type']) {
      const res = await page.goto(`/poojas${q}`);
      expect(res?.status(), q).toBe(200);
      await expect(page, q).toHaveTitle(K.titles.poojas);
      const chips = await chipHrefs(page);
      expect(chips.filter((c) => c.current).map((c) => c.name), q).toEqual([K.all]);
      const slugs = await poojaCardSlugs(main(page));
      for (const s of VISIBLE_POOJAS) expect(slugs, `${q} ${s}`).toContain(s);
    }
  });

  test('AC-21 Griha Pravesam (inactive type) is listed under All only', async ({ page }) => {
    await page.goto('/poojas?type=homam');
    expect(await poojaCardSlugs(main(page))).not.toContain(POOJAS.griha.slug);
    await page.goto('/poojas');
    expect(await poojaCardSlugs(main(page))).toContain(POOJAS.griha.slug);
  });

  test('A11Y-7 no cart, booking, customise or festival on /poojas', async ({ page }) => {
    await page.goto('/poojas');
    await expectOutOfScopeAbsent(page);
    const body = (await main(page).innerText()).replace(/\s+/g, ' ');
    expect(body).not.toMatch(/customi[sz]e|festival|book a prohithar|search pooja/i);
  });
});

test.describe('/poojas/[slug] (AC-22)', () => {
  test('AC-22 Ganapathy Homam: h1, type "Homam", h2 "Kits for Ganapathy Homam" with kit A; breadcrumbs back to Poojas', async ({ page }) => {
    const res = await page.goto(`/poojas/${POOJAS.ganapathy.slug}`);
    expect(res?.status()).toBe(200);
    expectNotCdnCacheable(res);
    await expectOneH1(page, POOJAS.ganapathy.name);
    await expect(page).toHaveTitle(K.titles.pooja(POOJAS.ganapathy.name));
    await expect(main(page).getByText('Homam', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: K.kitsFor(POOJAS.ganapathy.name) })).toBeVisible();
    expect(await kitCardSlugs(main(page))).toEqual([KIT_A.slug]);
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: new RegExp(K.poojasTitle) })).toHaveAttribute('href', '/poojas');
    for (const img of await main(page).locator('img').all()) expect(await img.getAttribute('alt')).toBe('');
  });

  test('Part B §5 Varalakshmi Vratam (no visible kit): "Kits for this pooja are coming soon." and "See all pooja kits" → /kits', async ({ page }) => {
    const res = await page.goto(`/poojas/${POOJAS.varalakshmi.slug}`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 2, name: K.kitsFor(POOJAS.varalakshmi.name) })).toBeVisible();
    await expect(main(page)).toContainText(K.poojaKitsEmpty);
    await expect(main(page).getByRole('link', { name: K.seeAllKits })).toHaveAttribute('href', '/kits');
    expect(await kitCardSlugs(main(page))).toEqual([]);
  });

  test('AC-21 Griha Pravesam: its inactive type is not shown', async ({ page }) => {
    await page.goto(`/poojas/${POOJAS.griha.slug}`);
    await expectOneH1(page, POOJAS.griha.name);
    await expect(main(page)).not.toContainText(typeName('house-pooja'));
  });

  test('AC-22 unknown, inactive and malformed pooja slugs → 404', async ({ page }) => {
    for (const slug of ['no-such-pooja', POOJAS.inactive.slug, 'Bad_Slug']) {
      const res = await page.goto(`/poojas/${slug}`);
      expect(res?.status(), slug).toBe(404);
    }
  });

  test('Part B §5 no priest booking link or button on a pooja page (06); nothing out of scope', async ({ page }) => {
    await page.goto(`/poojas/${POOJAS.ganapathy.slug}`);
    await expect(main(page).getByRole('link', { name: /prohithar|book/i })).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: /prohithar|book/i })).toHaveCount(0);
    await expectOutOfScopeAbsent(page);
    expect((await main(page).innerText()).replace(/\s+/g, ' ')).not.toMatch(/customi[sz]e|festival|search pooja/i);
  });

  test('Part B §0 English only: the Tamil pooja name is not shown', async ({ page }) => {
    await page.goto(`/poojas/${POOJAS.ganapathy.slug}`);
    expect(await main(page).innerText()).not.toContain(POOJAS.ganapathy.nameTa);
  });
});
