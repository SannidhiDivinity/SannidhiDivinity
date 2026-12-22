// 03a step 23 — AC-41 (titles, C4) and A11Y-15 (headings, nav landmarks, aria-current) on every 03a route.
// Spec Part A AC-41, Part B §1 (sub-navs), §14 A11Y-15; Part C §2 rows AC-41, A11Y-15.
// Split (Part C §2 AC-41 row): read-only routes are hosted-safe GET-only visits as the fixed fixture SA / IO users
// on the 02 fixture catalogue; the form routes (/new pages) and the scenario's own pages are in a @writes describe.
// Expected titles (literals, AC-41):
//   /admin/catalogue → "Catalogue · Sannidhi", /admin/inventory → "Inventory · Sannidhi" (01, C4);
//   every other page → "{Page} · Admin · Sannidhi" ("Categories", "Add category", "Add product", "Receive stock",
//   a category's own name); product sub-pages → "{Product name} · {Details|Variants|Images|History} · Admin ·
//   Sannidhi"; variant pages → "{Product name} · {…} · Admin · Sannidhi" (the middle part is the builder's page
//   name, e.g. "Add variant"); titles are unique across routes.
// Headings: exactly one h1 (Part B names it where asserted), no level skipped, h2s in visual order at 360 px.
// Navs: every nav landmark has a unique label; "Catalogue sections" and "Product sections" mark the current link
// with aria-current="page".
import { expect, test, type Page } from '@playwright/test';
import { COPY, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import {
  expectHeadingOutline,
  expectUniqueNavLabels,
  fixtureIds,
  pageTitle,
  productTitle,
  readOnlyScreens,
  SUFFIX,
  escapeRe,
  type AdminScreen,
  type FixtureIds,
} from '../helpers/admin-a11y';
import { paths, seedScenario } from '../helpers/admin-catalogue';

type Role = 'store_admin' | 'inventory_operator';
const W = { tag: ['@writes'] };
const ids: Partial<Record<Role, FixtureIds>> = {};
async function idsFor(page: Page, role: Role): Promise<FixtureIds> {
  ids[role] ??= await fixtureIds(page);
  return ids[role]!;
}
const EMPTY_IDS = { kuthu: '', kuthuVariant: '', brassLamps: '' };

/** The expected current link of a sub-nav for a screen id. */
function currentLink(screen: AdminScreen): { nav: string; link: RegExp } | null {
  if (screen.catalogueNav) {
    return { nav: COPY.catalogueSections, link: screen.id.startsWith('categor') ? /^Categories$/ : /^Products$/ };
  }
  if (screen.productNav) {
    const tab: Record<string, RegExp> = {
      'product-details': /^Details$/,
      'product-variants': /^Variants/,
      'variant-edit': /^Variants/,
      'variant-new': /^Variants/,
      'product-images': /^Images/,
      'product-history': /^History$/,
    };
    return { nav: COPY.productSections, link: tab[screen.id] };
  }
  return null;
}

async function checkScreen(page: Page, screen: AdminScreen) {
  const res = await page.goto(screen.path);
  expect(res?.status(), screen.path).toBe(200);
  if (typeof screen.title === 'string') await expect(page).toHaveTitle(screen.title);
  else await expect(page).toHaveTitle(screen.title);
  if (screen.h1) await expect(page.getByRole('heading', { level: 1 })).toHaveText(screen.h1);
  await expectHeadingOutline(page, screen.id);
  await expectUniqueNavLabels(page, screen.id);
  await expect(page.getByRole('main')).toHaveCount(1);
  const cur = currentLink(screen);
  if (cur) {
    const nav = page.getByRole('navigation', { name: cur.nav, exact: true });
    await expect(nav).toHaveCount(1);
    const current = nav.locator('[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveText(cur.link);
  }
}

for (const role of ['store_admin', 'inventory_operator'] as const) {
  test.describe(`read-only routes as ${role} (hosted-safe)`, () => {
    test.use({ storageState: storageStatePath(role) });

    for (const screen of readOnlyScreens(EMPTY_IDS, role)) {
      test(`AC-41 / A11Y-15 ${role} ${screen.id}: title, one h1, heading order, labelled navs, aria-current`, async ({ page }) => {
        const resolved = readOnlyScreens(await idsFor(page, role), role).find((x) => x.id === screen.id)!;
        await checkScreen(page, resolved);
      });
    }

    test(`AC-41 ${role} titles are unique across the read-only routes`, async ({ page }) => {
      const titles: string[] = [];
      for (const screen of readOnlyScreens(await idsFor(page, role), role)) {
        if (screen.id.endsWith('-search') || screen.id.endsWith('-no-match') || screen.id.endsWith('-page-2') || screen.id === 'inventory-out-of-stock') continue;
        await page.goto(screen.path);
        titles.push(await page.title());
      }
      expect(titles.filter((t, i) => titles.indexOf(t) !== i), 'duplicate titles').toEqual([]);
    });
  });
}

test.describe('form routes and scenario pages as store_admin @writes', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  let s: AdminScenario;
  test.beforeEach(async () => {
    s = await seedScenario();
  });

  test('AC-41 / A11Y-15 /new routes, a scenario category, product tabs and variant pages: titles and outline', W, async ({ page }) => {
    const p = s.products.threeVariant;
    const screens: AdminScreen[] = [
      { id: 'product-new', path: paths.productNew, title: pageTitle('Add product'), h1: 'Add product' },
      { id: 'category-new', path: paths.categoryNew, title: pageTitle('Add category') },
      { id: 'category-edit', path: paths.category(s.child.id), title: pageTitle(s.child.name) },
      { id: 'product-details', path: paths.product(p.id), title: productTitle(p.name, 'Details'), h1: p.name, productNav: true },
      { id: 'product-variants', path: paths.variants(p.id), title: productTitle(p.name, 'Variants'), h1: p.name, productNav: true },
      { id: 'product-images', path: paths.images(p.id), title: productTitle(p.name, 'Images'), h1: p.name, productNav: true },
      { id: 'product-history', path: paths.history(p.id), title: productTitle(p.name, 'History'), h1: p.name, productNav: true },
      {
        id: 'variant-new',
        path: paths.variantNew(p.id),
        title: new RegExp(`^${escapeRe(p.name)} · .+${escapeRe(SUFFIX)}$`),
        productNav: true,
      },
      {
        id: 'variant-edit',
        path: paths.variant(p.id, s.variants.out.id),
        title: new RegExp(`^${escapeRe(p.name)} · .+${escapeRe(SUFFIX)}$`),
        productNav: true,
      },
      { id: 'receive', path: paths.receive(s.variants.out.id), title: pageTitle('Receive stock'), h1: 'Receive stock' },
    ];
    const titles: string[] = [];
    for (const screen of screens) {
      await checkScreen(page, screen);
      titles.push(await page.title());
    }
    expect(titles.filter((t, i) => titles.indexOf(t) !== i), 'titles are unique per page').toEqual([]);
  });

  test('A11Y-15 the IO product sub-nav has no History link; the SA one has four links', W, async ({ page, browser }) => {
    const p = s.products.threeVariant;
    await page.goto(paths.product(p.id));
    await expect(page.getByRole('navigation', { name: COPY.productSections }).getByRole('link')).toHaveCount(4);
    const io = await browser.newContext({ storageState: storageStatePath('inventory_operator') });
    try {
      const iop = await io.newPage();
      await iop.goto(paths.product(p.id));
      const nav = iop.getByRole('navigation', { name: COPY.productSections });
      await expect(nav.getByRole('link')).toHaveCount(3);
      await expect(nav.getByRole('link', { name: 'History' })).toHaveCount(0);
    } finally {
      await io.close();
    }
  });
});
