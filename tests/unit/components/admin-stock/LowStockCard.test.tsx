// 03b step 18 — LowStockCard, the admin home "Stock to check" card (spec Part B §7 four states; Part A AC-14; A11Y-15
// counts carry text and an icon, never colour alone; A11Y-17 h2 inside the dashboard's single h1).
// Contract ('@/components/admin/low-stock-card', server-safe, no data fetching of its own):
//   export function LowStockCard(props: { counts: { out: number; low: number } | null })
//   null = the count could not be read (error state). The dashboard page reads the counts (lowStockCounts) and
//   renders this card for store_admin / inventory_operator only (tests/unit/admin/stock-ops-pages-require-role.test.ts).
//   h2 "Stock to check", then one of (Part B §7):
//     some low or out (out > 0):  "{out+low} variants", "{out} out of stock · {low} low on stock" (each count with its
//                                 StockBadge-style icon, aria-hidden), link "See low stock" → /admin/inventory/low-stock
//     only low (out = 0, low > 0): "{low} variants low on stock" + link "See low stock"
//     none (0, 0):                 success icon (aria-hidden) + "Nothing is low on stock." + link "Go to inventory" →
//                                  /admin/inventory
//     error (null):                "We couldn't check stock levels." + link "Go to inventory"
//   No live region (page content, not an event: no role="status" / aria-live).
import { render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { CARD } from '../../../fixtures/admin-stock-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { counts: { out: number; low: number } | null };
let LowStockCard: ComponentType<Props>;
beforeAll(async () => {
  LowStockCard = await loadExport<ComponentType<Props>>('@/components/admin/low-stock-card', 'LowStockCard');
});

const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('Part B §7 LowStockCard', () => {
  it('AC-14 some low and some out: total, split, "See low stock" link', () => {
    const { container } = render(<LowStockCard counts={{ out: 3, low: 9 }} />);
    expect(screen.getByRole('heading', { level: 2, name: CARD.title })).toBeInTheDocument();
    expect(text(container)).toContain(CARD.total(12));
    expect(text(container)).toContain(CARD.split(3, 9).replace(/\s+/g, ' '));
    expect(screen.getByRole('link', { name: CARD.seeLowStock })).toHaveAttribute('href', '/admin/inventory/low-stock');
    expect(screen.queryByRole('link', { name: CARD.goToInventory })).toBeNull();
  });

  it('A11Y-15 the out and low counts each carry an aria-hidden icon (text + icon, never colour alone)', () => {
    const { container } = render(<LowStockCard counts={{ out: 3, low: 9 }} />);
    expect(container.querySelectorAll('svg[aria-hidden="true"]').length).toBeGreaterThanOrEqual(2);
    for (const svg of container.querySelectorAll('svg')) expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  it('AC-14 only out of stock: the total and the link', () => {
    const { container } = render(<LowStockCard counts={{ out: 4, low: 0 }} />);
    expect(text(container)).toContain(CARD.total(4));
    expect(text(container)).toContain('4 out of stock');
    expect(screen.getByRole('link', { name: CARD.seeLowStock })).toHaveAttribute('href', '/admin/inventory/low-stock');
  });

  it('AC-14 only low: "{n} variants low on stock" and the link', () => {
    const { container } = render(<LowStockCard counts={{ out: 0, low: 9 }} />);
    expect(text(container)).toContain(CARD.onlyLow(9));
    expect(text(container)).not.toContain('out of stock');
    expect(screen.getByRole('link', { name: CARD.seeLowStock })).toHaveAttribute('href', '/admin/inventory/low-stock');
  });

  it('AC-14 none: "Nothing is low on stock." with a success icon and "Go to inventory"', () => {
    const { container } = render(<LowStockCard counts={{ out: 0, low: 0 }} />);
    expect(screen.getByRole('heading', { level: 2, name: CARD.title })).toBeInTheDocument();
    expect(screen.getByText(CARD.none)).toBeInTheDocument();
    expect(container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByRole('link', { name: CARD.goToInventory })).toHaveAttribute('href', '/admin/inventory');
    expect(screen.queryByRole('link', { name: CARD.seeLowStock })).toBeNull();
  });

  it('AC-14 error (counts null): "We couldn\'t check stock levels." and "Go to inventory"; no number', () => {
    const { container } = render(<LowStockCard counts={null} />);
    expect(screen.getByRole('heading', { level: 2, name: CARD.title })).toBeInTheDocument();
    expect(screen.getByText(CARD.error)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: CARD.goToInventory })).toHaveAttribute('href', '/admin/inventory');
    expect(text(container)).not.toMatch(/\d/);
  });

  it.each([{ out: 3, low: 9 }, { out: 0, low: 0 }, null])('Part B §7 no live region (counts %j are page content)', (counts) => {
    const { container } = render(<LowStockCard counts={counts} />);
    expect(container.querySelector('[role="status"], [role="alert"], [aria-live]')).toBeNull();
  });
});
