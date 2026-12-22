// 03b step 16 — InventorySubnav (spec Part B §1 "Inventory sub-nav"; §3, §6; Part A FR-2, FR-10, AC-14 count;
// A11Y-17 unique nav label + aria-current; A11Y-20 the sub-nav count equals the list total).
// Contract ('@/components/admin/inventory/inventory-subnav'):
//   export function InventorySubnav(props: { current: 'all' | 'low-stock'; lowCount: number | null })
//   Renders through SubNav: <nav aria-label="Inventory sections"> with "All variants" → /admin/inventory and
//   "Low stock ({n})" → /admin/inventory/low-stock; lowCount null (the count could not be loaded) → "Low stock" with no
//   number; 0 → "Low stock (0)". 2 columns below 640 px. aria-current="page" on the current link only.
import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { INVENTORY_SUBNAV } from '../../../fixtures/admin-stock-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { current: 'all' | 'low-stock'; lowCount: number | null };
let InventorySubnav: ComponentType<Props>;
beforeAll(async () => {
  InventorySubnav = await loadExport<ComponentType<Props>>('@/components/admin/inventory/inventory-subnav', 'InventorySubnav');
});

describe('Part B §1 InventorySubnav', () => {
  it('A11Y-17 nav "Inventory sections" with two links and their hrefs', () => {
    render(<InventorySubnav current="all" lowCount={12} />);
    const nav = screen.getByRole('navigation', { name: INVENTORY_SUBNAV.label });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent?.trim())).toEqual([INVENTORY_SUBNAV.all, INVENTORY_SUBNAV.lowStock(12)]);
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/admin/inventory', '/admin/inventory/low-stock']);
    expect(nav.querySelector('ul')?.className).toMatch(/\bgrid-cols-2\b/);
  });

  it.each([
    [12, INVENTORY_SUBNAV.lowStock(12)],
    [1, INVENTORY_SUBNAV.lowStock(1)],
    [0, INVENTORY_SUBNAV.lowStock(0)],
  ])('AC-14 lowCount %i → "%s"', (n, text) => {
    render(<InventorySubnav current="all" lowCount={n} />);
    expect(screen.getByRole('link', { name: text })).toHaveAttribute('href', '/admin/inventory/low-stock');
  });

  it('FR-2 lowCount null (count not loaded) → "Low stock" with no number', () => {
    render(<InventorySubnav current="all" lowCount={null} />);
    const link = screen.getByRole('link', { name: INVENTORY_SUBNAV.lowStockNoCount });
    expect(link.textContent?.trim()).toBe(INVENTORY_SUBNAV.lowStockNoCount);
    expect(link.textContent).not.toMatch(/\d|\(/);
  });

  it.each([
    ['all', INVENTORY_SUBNAV.all],
    ['low-stock', INVENTORY_SUBNAV.lowStock(3)],
  ] as const)('A11Y-17 current=%s → only "%s" has aria-current="page"', (current, name) => {
    render(<InventorySubnav current={current} lowCount={3} />);
    const cur = screen.getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page');
    expect(cur.map((l) => l.textContent?.trim())).toEqual([name]);
  });
});
