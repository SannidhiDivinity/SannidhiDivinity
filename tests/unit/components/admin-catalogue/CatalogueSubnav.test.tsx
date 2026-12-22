// 03a step 15 — CatalogueSubnav (spec Part B §1 "Catalogue sub-nav", A11Y-15 unique nav labels + aria-current).
// Contract ('@/components/admin/catalogue/catalogue-subnav'):
//   export function CatalogueSubnav({ current }: { current: 'products' | 'categories' })
//   <nav aria-label="Catalogue sections"> with two links: "Products" → /admin/catalogue, "Categories" →
//   /admin/catalogue/categories; the current one has aria-current="page", the other none. Links, not tabs.
import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { SUBNAV } from '../../../fixtures/admin-catalogue-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { current: 'products' | 'categories' };
let CatalogueSubnav: ComponentType<Props>;
beforeAll(async () => {
  CatalogueSubnav = await loadExport<ComponentType<Props>>('@/components/admin/catalogue/catalogue-subnav', 'CatalogueSubnav');
});

describe('Part B §1 CatalogueSubnav', () => {
  it.each([
    ['products', SUBNAV.products, SUBNAV.categories],
    ['categories', SUBNAV.categories, SUBNAV.products],
  ] as const)('A11Y-15 current=%s marks "%s" with aria-current="page"', (current, on, off) => {
    render(<CatalogueSubnav current={current} />);
    const nav = screen.getByRole('navigation', { name: SUBNAV.catalogueLabel });
    expect(within(nav).getAllByRole('link')).toHaveLength(2);
    expect(within(nav).getByRole('link', { name: on })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: off })).not.toHaveAttribute('aria-current');
    expect(within(nav).queryByRole('tab')).toBeNull();
  });

  it('Part B §1 hrefs', () => {
    render(<CatalogueSubnav current="products" />);
    expect(screen.getByRole('link', { name: SUBNAV.products })).toHaveAttribute('href', '/admin/catalogue');
    expect(screen.getByRole('link', { name: SUBNAV.categories })).toHaveAttribute('href', '/admin/catalogue/categories');
  });
});
