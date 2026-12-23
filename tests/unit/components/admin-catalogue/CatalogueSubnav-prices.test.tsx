// 03b step 15 — CatalogueSubnav renders through SubNav and gains an optional "Bulk prices" link (spec Part A AC-16,
// FR-10, C14; Part B §1 "Catalogue sub-nav"; A11Y-13 IO sees two links; A11Y-17).
// Contract ('@/components/admin/catalogue/catalogue-subnav', builder, plan step 15):
//   export function CatalogueSubnav(props: { current: 'products' | 'categories' | 'prices'; showBulkPrices?: boolean })
//   showBulkPrices defaults to false: the 03a markup is unchanged byte for byte (the 03a CatalogueSubnav.test.tsx,
//   which passes no other prop and expects exactly 2 links, stays as it is). With showBulkPrices the third link
//   "Bulk prices" → /admin/catalogue/prices follows "Products · Categories", the grid has 3 columns below 640 px.
//   The page decides showBulkPrices from the viewer's roles (store_admin only); the server page check is the control.
import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { SUBNAV } from '../../../fixtures/admin-catalogue-copy';
import { BULK } from '../../../fixtures/admin-stock-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { current: 'products' | 'categories' | 'prices'; showBulkPrices?: boolean };
let CatalogueSubnav: ComponentType<Props>;
beforeAll(async () => {
  CatalogueSubnav = await loadExport<ComponentType<Props>>('@/components/admin/catalogue/catalogue-subnav', 'CatalogueSubnav');
});

/** The 03a markup for current="products" (rendered from the shipped 03a component, 2026-12-22). */
const MARKUP_03A_PRODUCTS =
  '<nav aria-label="Catalogue sections"><ul class="grid grid-cols-2 gap-1 border-b border-line-soft sm:flex">' +
  '<li><a aria-current="page" class="flex min-h-12 items-center justify-center border-b-2 px-4 text-center font-semibold border-maroon-700 bg-maroon-50 text-maroon-700" href="/admin/catalogue">Products</a></li>' +
  '<li><a class="flex min-h-12 items-center justify-center border-b-2 px-4 text-center font-semibold border-transparent text-ink-900 hover:bg-maroon-50 hover:text-maroon-700" href="/admin/catalogue/categories">Categories</a></li>' +
  '</ul></nav>';

function nodeOf(html: string): Node {
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content.firstChild!;
}

describe('C14 CatalogueSubnav with and without "Bulk prices"', () => {
  it('AC-16 default (no showBulkPrices): exactly the two 03a links', () => {
    render(<CatalogueSubnav current="products" />);
    const nav = screen.getByRole('navigation', { name: SUBNAV.catalogueLabel });
    expect(within(nav).getAllByRole('link').map((l) => l.textContent?.trim())).toEqual([SUBNAV.products, SUBNAV.categories]);
    expect(within(nav).queryByRole('link', { name: BULK.navLabel })).toBeNull();
  });

  it('AC-16 showBulkPrices={false}: still exactly the two 03a links', () => {
    render(<CatalogueSubnav current="categories" showBulkPrices={false} />);
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('AC-33 default markup is the shipped 03a markup, node for node (SubNav refactor changes nothing)', () => {
    const { container } = render(<CatalogueSubnav current="products" />);
    expect(container.firstChild).not.toBeNull();
    expect(container.firstChild!.isEqualNode(nodeOf(MARKUP_03A_PRODUCTS))).toBe(true);
  });

  it('AC-16 showBulkPrices: three links in order, "Bulk prices" → /admin/catalogue/prices', () => {
    render(<CatalogueSubnav current="products" showBulkPrices />);
    const nav = screen.getByRole('navigation', { name: SUBNAV.catalogueLabel });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent?.trim())).toEqual([SUBNAV.products, SUBNAV.categories, BULK.navLabel]);
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/admin/catalogue', '/admin/catalogue/categories', '/admin/catalogue/prices']);
    expect(nav.querySelector('ul')!.className).toContain('grid-cols-3');
  });

  it.each([
    ['products', SUBNAV.products],
    ['categories', SUBNAV.categories],
    ['prices', BULK.navLabel],
  ] as const)('A11Y-17 showBulkPrices, current=%s → only "%s" has aria-current="page"', (current, name) => {
    render(<CatalogueSubnav current={current} showBulkPrices />);
    const current_ = screen.getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page');
    expect(current_.map((l) => l.textContent?.trim())).toEqual([name]);
  });
});
