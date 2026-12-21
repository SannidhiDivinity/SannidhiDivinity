// 02 step 12 — StockBadge (spec Part B §2, A11Y-8, AC-13).
// Contract: '@/components/catalogue/stock-badge' exports `StockBadge({ status }: { status: StockStatus })`.
// Shows exactly the label from messages.catalogue.stock[status] ("In stock" / "Only a few left" / "Out of stock");
// any icon is aria-hidden; never a number; the component never computes the status itself.
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StockBadge } from '@/components/catalogue/stock-badge';
import { messages } from '@/lib/i18n/messages/en';
import type { StockStatus } from '@/lib/validation/catalogue';

const STATUSES: StockStatus[] = ['in_stock', 'low_stock', 'out_of_stock'];

describe('StockBadge', () => {
  for (const status of STATUSES) {
    it(`A11Y-8 ${status}: shows the text "${messages.catalogue.stock[status]}" (never colour alone)`, () => {
      const { container } = render(<StockBadge status={status} />);
      expect(screen.getByText(messages.catalogue.stock[status])).toBeVisible();
      expect((container.textContent ?? '').trim()).toBe(messages.catalogue.stock[status]);
    });

    it(`A11Y-8 / AC-13 ${status}: no digits anywhere (no stock quantity)`, () => {
      const { container } = render(<StockBadge status={status} />);
      expect(container.textContent).not.toMatch(/\d/);
      for (const el of Array.from(container.querySelectorAll('*'))) {
        for (const attr of Array.from(el.attributes)) {
          if (/^(aria-label|title|data-)/.test(attr.name)) expect(attr.value, attr.name).not.toMatch(/\d/);
        }
      }
    });

    it(`A11Y-8 ${status}: icons are decorative (aria-hidden)`, () => {
      const { container } = render(<StockBadge status={status} />);
      for (const svg of Array.from(container.querySelectorAll('svg'))) {
        expect(svg.closest('[aria-hidden="true"]')).not.toBeNull();
      }
    });
  }

  it('A11Y-8 each status renders a different label', () => {
    const labels = STATUSES.map((s) => {
      const { container, unmount } = render(<StockBadge status={s} />);
      const t = container.textContent;
      unmount();
      return t;
    });
    expect(new Set(labels).size).toBe(3);
  });
});
