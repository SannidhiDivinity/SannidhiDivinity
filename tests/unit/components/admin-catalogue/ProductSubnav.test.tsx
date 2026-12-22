// 03a step 17 — ProductSubnav (spec Part B §1 "Product sub-nav"; C2 History SA only; A11Y-13, A11Y-15).
// Contract ('@/components/admin/catalogue/product-subnav'):
//   export function ProductSubnav(props: { productId: string; current: 'details' | 'variants' | 'images' | 'history';
//     variantCount: number; imageCount: number; showHistory: boolean })
//   <nav aria-label="Product sections"> with links "Details" → /admin/catalogue/products/<id>, "Variants ({n})" →
//   …/variants, "Images ({n})" → …/images and, only when showHistory (store_admin), "History" → …/history.
//   The current link has aria-current="page"; no other link does.
import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { SUBNAV } from '../../../fixtures/admin-catalogue-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { productId: string; current: 'details' | 'variants' | 'images' | 'history'; variantCount: number; imageCount: number; showHistory: boolean };
let ProductSubnav: ComponentType<Props>;
beforeAll(async () => {
  ProductSubnav = await loadExport<ComponentType<Props>>('@/components/admin/catalogue/product-subnav', 'ProductSubnav');
});

const PID = '30000000-0000-4000-8000-000000000001';
const base = `/admin/catalogue/products/${PID}`;

describe('Part B §1 ProductSubnav', () => {
  it('Part B §1 four links with counts and hrefs for store_admin', () => {
    render(<ProductSubnav productId={PID} current="details" variantCount={3} imageCount={2} showHistory />);
    const nav = screen.getByRole('navigation', { name: SUBNAV.productLabel });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent?.trim())).toEqual([SUBNAV.details, SUBNAV.variants(3), SUBNAV.images(2), SUBNAV.history]);
    expect(links.map((l) => l.getAttribute('href'))).toEqual([base, `${base}/variants`, `${base}/images`, `${base}/history`]);
  });

  it('C2 / A11Y-13 no History link when showHistory is false (inventory_operator)', () => {
    render(<ProductSubnav productId={PID} current="variants" variantCount={1} imageCount={0} showHistory={false} />);
    const nav = screen.getByRole('navigation', { name: SUBNAV.productLabel });
    expect(within(nav).queryByRole('link', { name: SUBNAV.history })).toBeNull();
    expect(within(nav).getAllByRole('link')).toHaveLength(3);
  });

  it.each([
    ['details', SUBNAV.details],
    ['variants', SUBNAV.variants(3)],
    ['images', SUBNAV.images(2)],
    ['history', SUBNAV.history],
  ] as const)('A11Y-15 current=%s → only "%s" has aria-current="page"', (current, name) => {
    render(<ProductSubnav productId={PID} current={current} variantCount={3} imageCount={2} showHistory />);
    const nav = screen.getByRole('navigation', { name: SUBNAV.productLabel });
    const marked = within(nav).getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page');
    expect(marked.map((l) => l.textContent?.trim())).toEqual([name]);
  });
});
