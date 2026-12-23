// 04a step 24 — storefront kit list `/kits` and kit page `/kits/[slug]` (spec Part A AC-23, AC-24, AC-26, NFR-S5; Part B
// §6, §7, §16 titles; A11Y-7 absent mockup items; Part C rows AC-23 / AC-24 / AC-26 "E kits.spec.ts"; plan step 24, P12).
// Read-only GETs on the fixture kits (tests/fixtures/kits.ts): hosted-safe, untagged, both projects. Cards are found
// by slug, never by totals (parallel @writes kits exist, sort_order ≥ 9000). The API (step 22) is the oracle for
// product names and slugs, as the 02 storefront specs do.
// Builder contract (pages; components are pinned by tests/unit/components/kits/*):
//   /kits — src/app/(store)/kits/page.tsx (+ error.tsx as 02, h2 messages.kits.kitList.errorTitle via CatalogueError):
//     per-request (no s-maxage); <SiteHeader currentPath="/kits" />; Breadcrumbs [Home → /, Pooja Kits]; one h1
//     messages.kits.kitsTitle ("Pooja Kits") and, beside it but OUTSIDE the h1, the count messages.kits.kitCount(meta.total)
//     ("8 kits"); intro
//     messages.kits.kitList.intro; a grid of KitCards in listKits order (24 per page, parseKitListParams); 02
//     Pagination when meta.totalPages > 1; no filters, sort or search. Empty (no visible kit): EmptyState h2
//     messages.kits.kitList.emptyTitle, text messages.kits.emptyText, link "Shop products" → /shop, HTTP 200 (checked
//     @local-only in e2e/admin/kits-visibility.spec.ts). document.title "Pooja Kits · Sannidhi".
//   /kits/[slug] — src/app/(store)/kits/[slug]/page.tsx (+ error.tsx, h2 messages.kits.kit.errorTitle): slug not a
//     valid Slug, or getKitBySlug(createPublicClient(), slug, parseKitPageParams(searchParams).tier) null → notFound()
//     (HTTP 404). <SiteHeader currentPath="/kits" />; Breadcrumbs [Home → /, Pooja Kits → /kits, {kit}]; the kit image
//     in a 1:1 tile with alt="" (or the 02 "Image coming soon" fallback); <KitDetails kit={kit} />. Per request.
//     document.title "{Kit} · Sannidhi" (the tier is never in the title).
import { expect, test } from '@playwright/test';
import { KIT_A, KIT_B, KIT_C, POOJAS } from '../../tests/fixtures/kits';
import { K } from '../../tests/fixtures/kits-copy';
import { expectOneH1, expectOutOfScopeAbsent } from '../helpers/catalogue';
import { expectNotCdnCacheable, kitCard, kitCardSlugs } from '../helpers/kits-storefront';

type Line = { productName: string; productSlug: string | null; variantLabel: string; quantity: number; stockStatus: string };
type Tier = { slug: string; name: string; included: Line[]; optional: Line[] };
type Detail = { tiers: Tier[] };

const main = (page: import('@playwright/test').Page) => page.getByRole('main');
const breadcrumb = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: 'Breadcrumb' });

test.describe('/kits (AC-23)', () => {
  test('AC-23 h1 "Pooja Kits", intro, fixture cards A then B, inactive kit C absent; per request', async ({ page }) => {
    const res = await page.goto('/kits');
    expect(res?.status()).toBe(200);
    expectNotCdnCacheable(res);
    await expectOneH1(page, K.kitsTitle);
    await expect(page).toHaveTitle(K.titles.kits);
    await expect(main(page)).toContainText(K.kitListIntro);
    const slugs = await kitCardSlugs(main(page));
    expect(slugs).toContain(KIT_A.slug);
    expect(slugs).toContain(KIT_B.slug);
    expect(slugs.indexOf(KIT_A.slug)).toBeLessThan(slugs.indexOf(KIT_B.slug));
    expect(slugs).not.toContain(KIT_C.slug);
    // The total moves while parallel @writes specs add kits, so only the shape of the count is checked.
    await expect(main(page)).toContainText(/\b\d+ kits?\b/);
  });

  test('AC-23 kit A card: "From ₹244", "In stock", "For Ganapathy Homam"; kit B: "₹499", "Only a few left", no pooja line', async ({ page }) => {
    await page.goto('/kits');
    const a = kitCard(main(page), KIT_A.slug);
    await expect(a).toHaveCount(1);
    const at = (await a.innerText()).replace(/\s+/g, ' ');
    expect(at).toMatch(new RegExp(`${K.from}\\s+₹244`));
    expect(at).toContain(K.stock.in_stock);
    expect(at).toContain(K.forPooja(POOJAS.ganapathy.name));
    const bt = (await kitCard(main(page), KIT_B.slug).innerText()).replace(/\s+/g, ' ');
    expect(bt).toContain('₹499');
    expect(bt).not.toMatch(/From/);
    expect(bt).toContain(K.stock.low_stock);
    expect(bt).not.toMatch(/\bFor\s/);
  });

  test('Part B §6 breadcrumbs lead home; a card opens its kit page', async ({ page }) => {
    await page.goto('/kits');
    await expect(breadcrumb(page).getByRole('link', { name: /Home/ })).toHaveAttribute('href', '/');
    await kitCard(main(page), KIT_A.slug).getByRole('link').click();
    await expect(page).toHaveURL((u) => u.pathname === `/kits/${KIT_A.slug}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(KIT_A.name);
  });

  test('A11Y-7 no cart, wishlist, customise, review or festival on /kits; no spinbutton', async ({ page }) => {
    await page.goto('/kits');
    await expectOutOfScopeAbsent(page);
    const body = (await main(page).innerText()).replace(/\s+/g, ' ');
    expect(body).not.toMatch(/customi[sz]e|festival/i);
  });
});

test.describe('/kits/[slug] (AC-24)', () => {
  test('AC-24 kit A opens on its default tier Standard: ₹716, taxes line, saving, In stock, 12 included items, 2 extras', async ({ page }) => {
    const res = await page.goto(`/kits/${KIT_A.slug}`);
    expect(res?.status()).toBe(200);
    expectNotCdnCacheable(res);
    await expectOneH1(page, KIT_A.name);
    await expect(page).toHaveTitle(K.titles.kit(KIT_A.name));
    const group = page.getByRole('group', { name: K.chooseYourKit });
    await expect(group.getByRole('radio')).toHaveCount(3);
    await expect(group.getByRole('radio', { name: /^Standard/ })).toBeChecked();
    const t = (await main(page).innerText()).replace(/\s+/g, ' ');
    expect(t).toContain('₹716');
    expect(t).toContain(K.taxInclusive);
    expect(t).toContain(K.youSave('₹79', '₹795'));
    expect(t).toContain(K.stock.in_stock);
    expect(t).toContain(K.includedSummary(12));
    await expect(page.getByRole('heading', { level: 2, name: K.whatsInTheKit })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: K.optionalExtras })).toBeVisible();
    await expect(main(page)).toContainText(K.optionalExtrasIntro);
  });

  test('AC-24 the included list matches the API: "{product}, {label}", "Qty n", product links only for visible items', async ({ page, request }) => {
    const { data } = (await (await request.get(`/api/v1/kits/${KIT_A.slug}`)).json()) as { data: Detail };
    const standard = data.tiers.find((x) => x.slug === 'standard')!;
    await page.goto(`/kits/${KIT_A.slug}`);
    const items = page.getByRole('region', { name: K.whatsInTheKit }).getByRole('listitem');
    await expect(items).toHaveCount(standard.included.length);
    for (const [i, l] of standard.included.entries()) {
      const row = items.nth(i);
      await expect(row).toContainText(`${l.productName}, ${l.variantLabel}`);
      await expect(row).toContainText(K.qty(l.quantity));
      if (l.productSlug) await expect(row.getByRole('link')).toHaveAttribute('href', `/products/${l.productSlug}`);
      else await expect(row.getByRole('link')).toHaveCount(0);
    }
  });

  test('AC-24 "For Ganapathy Homam" links to the pooja page; breadcrumbs go back to Pooja Kits', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    await expect(main(page).getByRole('link', { name: K.forPooja(POOJAS.ganapathy.name) })).toHaveAttribute('href', `/poojas/${POOJAS.ganapathy.slug}`);
    await expect(breadcrumb(page).getByRole('link', { name: new RegExp(K.kitsTitle) })).toHaveAttribute('href', '/kits');
  });

  test('AC-24 ?tier=complete opens Complete: ₹1,195, out of stock with "Another kit is available above."', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}?tier=complete`);
    await expect(page.getByRole('radio', { name: /^Complete/ })).toBeChecked();
    const t = (await main(page).innerText()).replace(/\s+/g, ' ');
    expect(t).toContain('₹1,195');
    expect(t).toContain(K.tierOutOfStock);
    await expect(page).toHaveTitle(K.titles.kit(KIT_A.name));
  });

  test('AC-24 an unknown or malformed ?tier= is ignored: the default tier, no error', async ({ page }) => {
    for (const q of ['?tier=no-such-tier', '?tier=Bad_Tier', '?tier=']) {
      const res = await page.goto(`/kits/${KIT_A.slug}${q}`);
      expect(res?.status(), q).toBe(200);
      await expect(page.getByRole('radio', { name: /^Standard/ }), q).toBeChecked();
    }
  });

  test('AC-24 kit B: one tier (no chooser, no tier name), ₹499, Only a few left, no saving, no pooja link, hidden item name-only', async ({ page }) => {
    const res = await page.goto(`/kits/${KIT_B.slug}`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('group', { name: K.chooseYourKit })).toHaveCount(0);
    await expect(page.getByRole('radio')).toHaveCount(0);
    const t = (await main(page).innerText()).replace(/\s+/g, ' ');
    expect(t).toContain('₹499');
    expect(t).toContain(K.stock.low_stock);
    expect(t).not.toContain('You save');
    expect(t).not.toMatch(/\bFor\s/);
    expect(t).not.toContain('Standard');
    const hidden = page.getByRole('region', { name: K.whatsInTheKit }).getByRole('listitem').filter({ hasText: KIT_B.hiddenItem.productName });
    await expect(hidden).toHaveCount(1);
    await expect(hidden).toContainText(`${KIT_B.hiddenItem.productName}, ${KIT_B.hiddenItem.label}`);
    await expect(hidden.getByRole('link')).toHaveCount(0);
    const html = await page.content();
    expect(html).not.toContain(KIT_B.hiddenItem.sku);
  });

  test('AC-24 unknown, inactive and malformed kit slugs → 404', async ({ page }) => {
    for (const slug of ['no-such-kit', KIT_C.slug, 'Bad_Slug']) {
      const res = await page.goto(`/kits/${slug}`);
      expect(res?.status(), slug).toBe(404);
    }
  });

  test('A11Y-7 / Part B §0.1 no Add to cart, quantity stepper, wishlist, stars, customise or festival on the kit page', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    await expectOutOfScopeAbsent(page);
    const body = (await main(page).innerText()).replace(/\s+/g, ' ');
    expect(body).not.toMatch(/customi[sz]e|festival/i);
    await expect(main(page).getByRole('button', { name: /customi[sz]e/i })).toHaveCount(0);
  });

  test('Part B §0 English only on the storefront: no Tamil name of the kit, tier or pooja', async ({ page }) => {
    await page.goto(`/kits/${KIT_A.slug}`);
    const body = await main(page).innerText();
    expect(body).not.toMatch(/[\u0B80-\u0BFF]/);
  });
});

test.describe('AC-26 kits are not in product search', () => {
  test('AC-26 /shop?q=<fixture kit name> shows no kit card and no link to a kit page', async ({ page }) => {
    const res = await page.goto(`/shop?q=${encodeURIComponent('Ganapathy Homam Kit')}`);
    expect(res?.status()).toBe(200);
    await expect(main(page).locator('a[href^="/kits/"]')).toHaveCount(0);
    expect(await kitCardSlugs(main(page))).toEqual([]);
  });
});
