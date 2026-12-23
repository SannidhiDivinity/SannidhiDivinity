// 03b step 15 — SubNav, the shared sub-nav (spec Part B §1 "Inventory sub-nav" / "Catalogue sub-nav" / "Variant stock
// nav", §2 SubNav; FR-10; A11Y-17 nav landmarks with unique labels and aria-current; A11Y-2 fits at 360 px).
// Contract ('@/components/admin/sub-nav'):
//   export function SubNav(props: {
//     label: string;                                   // <nav aria-label={label}>
//     items: { key: string; href: string; label: string; ariaLabel?: string }[];
//     current: string;                                 // the item key that gets aria-current="page"
//     columns: 2 | 3;                                  // grid columns below 640 px
//   })
//   Renders today's 03a CatalogueSubnav markup exactly (plan step 15): <nav aria-label><ul class="grid grid-cols-{columns}
//   gap-1 border-b border-line-soft sm:flex"> with one <li><a> per item, in order; each link's class is the 03a
//   `subnavLink(isCurrent)` from '@/components/admin/catalogue/catalogue-subnav'; aria-current="page" on the current
//   one only; `ariaLabel`, when given, is the link's aria-label (accessible name), the visible text stays `label`.
//   Links, never ARIA tabs. Unknown `current` → no link is current.
import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { subnavLink } from '@/components/admin/catalogue/catalogue-subnav';
import { loadExport } from '../../../fixtures/load-component';

type Item = { key: string; href: string; label: string; ariaLabel?: string };
type Props = { label: string; items: Item[]; current: string; columns: 2 | 3 };
let SubNav: ComponentType<Props>;
beforeAll(async () => {
  SubNav = await loadExport<ComponentType<Props>>('@/components/admin/sub-nav', 'SubNav');
});

const ITEMS: Item[] = [
  { key: 'receive', href: '/admin/inventory/variants/v/receive?from=low-stock', label: 'Receive' },
  { key: 'adjust', href: '/admin/inventory/variants/v/adjust?from=low-stock', label: 'Adjust' },
  { key: 'history', href: '/admin/inventory/variants/v/history?from=low-stock', label: 'History' },
];

describe('Part B §2 SubNav', () => {
  it('A11Y-17 a nav landmark named by `label`, one link per item in order, with hrefs and visible labels', () => {
    render(<SubNav label="Stock actions for SKU-1" items={ITEMS} current="adjust" columns={3} />);
    const nav = screen.getByRole('navigation', { name: 'Stock actions for SKU-1' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent?.trim())).toEqual(['Receive', 'Adjust', 'History']);
    expect(links.map((l) => l.getAttribute('href'))).toEqual(ITEMS.map((i) => i.href));
    expect(within(nav).queryByRole('tab')).toBeNull();
    expect(within(nav).queryByRole('tablist')).toBeNull();
  });

  it.each(['receive', 'adjust', 'history'])('A11Y-17 current=%s: only that link has aria-current="page"', (current) => {
    render(<SubNav label="Nav" items={ITEMS} current={current} columns={3} />);
    for (const link of screen.getAllByRole('link')) {
      const isCurrent = link.textContent?.trim().toLowerCase() === current;
      if (isCurrent) expect(link).toHaveAttribute('aria-current', 'page');
      else expect(link).not.toHaveAttribute('aria-current');
    }
  });

  it('A11Y-17 an unknown current key marks no link', () => {
    render(<SubNav label="Nav" items={ITEMS} current="nope" columns={3} />);
    expect(screen.getAllByRole('link').filter((l) => l.hasAttribute('aria-current'))).toHaveLength(0);
  });

  it('Part B §2 links use the 03a subnavLink style (current and not current)', () => {
    render(<SubNav label="Nav" items={ITEMS} current="adjust" columns={3} />);
    const [receive, adjust] = screen.getAllByRole('link');
    expect(adjust.className).toBe(subnavLink(true));
    expect(receive.className).toBe(subnavLink(false));
  });

  it.each([2, 3] as const)('A11Y-2 columns=%i → grid-cols-%i below 640 px, flex from sm', (columns) => {
    const { container } = render(<SubNav label="Nav" items={ITEMS.slice(0, columns)} current="receive" columns={columns} />);
    const ul = container.querySelector('nav > ul');
    expect(ul).not.toBeNull();
    expect(ul!.className).toBe(`grid grid-cols-${columns} gap-1 border-b border-line-soft sm:flex`);
    expect(ul!.querySelectorAll(':scope > li > a')).toHaveLength(columns);
  });

  it('A11Y-5 ariaLabel becomes the accessible name; the visible text stays short', () => {
    render(
      <SubNav
        label="Nav"
        items={[
          { key: 'a', href: '/a', label: 'Adjust', ariaLabel: 'Adjust stock for SKU-1' },
          { key: 'b', href: '/b', label: 'History' },
        ]}
        current="b"
        columns={2}
      />,
    );
    const link = screen.getByRole('link', { name: 'Adjust stock for SKU-1' });
    expect(link.textContent?.trim()).toBe('Adjust');
    expect(screen.getByRole('link', { name: 'History' })).not.toHaveAttribute('aria-label');
  });
});
