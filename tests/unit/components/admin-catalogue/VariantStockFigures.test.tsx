// 03a step 18 — VariantStockFigures (spec Part B §2, §5, §10, §11; AC-21, AC-39 status rule; A11Y-10 text + icon).
// Contract ('@/components/admin/catalogue/variant-stock-figures'):
//   export function VariantStockFigures(props: { onHand: number; reserved: number; lowStockThreshold: number })
//   A <dl> with terms "On hand", "Reserved", "Available" (= onHand − reserved) and their numbers, plus the 02
//   StockBadge for the status: available ≤ 0 → out of stock; ≤ lowStockThreshold → low stock; else in stock
//   (same rule as admin_stock_variants, AC-39). Staff-only screens, so numbers are allowed here (NFR-S6).
import { render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { STOCK_FIGURES } from '../../../fixtures/admin-catalogue-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { onHand: number; reserved: number; lowStockThreshold: number };
let VariantStockFigures: ComponentType<Props>;
beforeAll(async () => {
  VariantStockFigures = await loadExport<ComponentType<Props>>('@/components/admin/catalogue/variant-stock-figures', 'VariantStockFigures');
});

function figures(container: HTMLElement): Record<string, string> {
  const dl = container.querySelector('dl');
  expect(dl).not.toBeNull();
  const out: Record<string, string> = {};
  dl!.querySelectorAll('dt').forEach((dt) => {
    const dd = dt.nextElementSibling;
    out[dt.textContent?.trim() ?? ''] = dd?.textContent?.trim() ?? '';
  });
  return out;
}

describe('Part B §2 VariantStockFigures', () => {
  it.each([
    [34, 0, 5, '34', 'in_stock'],
    [6, 0, 5, '6', 'in_stock'],
    [5, 0, 5, '5', 'low_stock'],
    [6, 1, 5, '5', 'low_stock'],
    [3, 3, 5, '0', 'out_of_stock'],
    [0, 0, 5, '0', 'out_of_stock'],
    [1, 0, 0, '1', 'in_stock'],
  ] as const)('AC-39 on hand %i, reserved %i, threshold %i → available %s, %s', (onHand, reserved, thr, available, status) => {
    const { container } = render(<VariantStockFigures onHand={onHand} reserved={reserved} lowStockThreshold={thr} />);
    expect(figures(container)).toEqual({
      [STOCK_FIGURES.onHand]: String(onHand),
      [STOCK_FIGURES.reserved]: String(reserved),
      [STOCK_FIGURES.available]: available,
    });
    expect(screen.getByText(STOCK_FIGURES[status])).toBeInTheDocument();
    for (const other of (['in_stock', 'low_stock', 'out_of_stock'] as const).filter((s) => s !== status)) {
      expect(screen.queryByText(STOCK_FIGURES[other])).toBeNull();
    }
  });
});
