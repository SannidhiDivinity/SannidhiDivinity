// 04a step 17 — PriceCheckStatus (spec Part B §2 "Status as icon + text, never colour alone"; Part A AC-13 statuses
// and "not priced yet"; A11Y-17 colour never alone; used on the kit page tiers list (§9), the kits list summary (§8)
// and the price-check rows (§11); plan step 17).
// Contract ('@/components/admin/kits/price-check-status'; server-safe, no hooks):
//   export function PriceCheckStatus(props: {
//     status: 'ok' | 'above_mrp_total' | 'above_items_total' | 'discount_over_limit' | null;   // admin read value
//     limitBp: number;                // store_settings.kit_discount_warn_bp, basis points (1500 → "15", 1250 → "12.5")
//     className?: string;
//   })
//   Renders ONE element (span) holding an icon <svg aria-hidden="true"> followed by the text:
//     ok                  "Price check OK"             tone success (CheckCircleIcon)
//     above_mrp_total     "Above MRP total"            tone error   (AlertIcon)
//     above_items_total   "Costs more than the items"  tone warning (AlertIcon)
//     discount_over_limit "Discount over {limit}%"     tone warning (AlertIcon); limit = limitBp / 100 written with
//                         at most one decimal and no trailing ".0" (1500 → 15, 1250 → 12.5, 10 → 0.1, 9000 → 90),
//                         computed with integer maths (Math.trunc(bp / 100) and bp % 100 / 10), never a float format
//     null                "Not priced yet"             tone neutral (an info / dash icon)
//   The text is the element's whole text content (no extra words); the root element carries data-status="<status>"
//   (or data-status="none" for null) so lists can be read without parsing copy. No role="status" / aria-live (it is
//   static text, read in place).
import { render } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { PRICE_CHECK_STATUS } from '../../../fixtures/admin-kits-copy';
import { loadExport } from '../../../fixtures/load-component';

type Status = 'ok' | 'above_mrp_total' | 'above_items_total' | 'discount_over_limit' | null;
type Props = { status: Status; limitBp: number; className?: string };
let PriceCheckStatus: ComponentType<Props>;
beforeAll(async () => {
  PriceCheckStatus = await loadExport<ComponentType<Props>>('@/components/admin/kits/price-check-status', 'PriceCheckStatus');
});

const root = (c: HTMLElement) => c.firstElementChild as HTMLElement;

describe('Part B §2 PriceCheckStatus: icon + text for every status', () => {
  it.each([
    ['ok', PRICE_CHECK_STATUS.ok],
    ['above_mrp_total', PRICE_CHECK_STATUS.above_mrp_total],
    ['above_items_total', PRICE_CHECK_STATUS.above_items_total],
    ['discount_over_limit', PRICE_CHECK_STATUS.discount_over_limit('15')],
  ] as const)('AC-13 %s → "%s" with an aria-hidden icon', (status, text) => {
    const { container } = render(<PriceCheckStatus status={status} limitBp={1500} />);
    const el = root(container);
    expect(el.textContent?.trim()).toBe(text);
    expect(el.getAttribute('data-status')).toBe(status);
    expect(el.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('AC-13 null (no included item) → "Not priced yet", data-status="none", still with an icon', () => {
    const { container } = render(<PriceCheckStatus status={null} limitBp={1500} />);
    const el = root(container);
    expect(el.textContent?.trim()).toBe(PRICE_CHECK_STATUS.notPriced);
    expect(el.getAttribute('data-status')).toBe('none');
    expect(el.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it.each([
    [1500, '15'],
    [1250, '12.5'],
    [10, '0.1'],
    [9000, '90'],
    [990, '9.9'],
  ])('AC-13 the limit %i bp reads "%s%"', (bp, pct) => {
    const { container } = render(<PriceCheckStatus status="discount_over_limit" limitBp={bp} />);
    expect(root(container).textContent?.trim()).toBe(PRICE_CHECK_STATUS.discount_over_limit(pct));
  });

  it('A11Y-17 colour never alone: the four statuses have four different texts, and no live region', () => {
    const texts = (['ok', 'above_mrp_total', 'above_items_total', 'discount_over_limit'] as const).map((s) => {
      const { container, unmount } = render(<PriceCheckStatus status={s} limitBp={1500} />);
      const el = root(container);
      expect(el.getAttribute('role')).toBeNull();
      expect(el.getAttribute('aria-live')).toBeNull();
      const t = el.textContent?.trim();
      unmount();
      return t;
    });
    expect(new Set(texts).size).toBe(4);
  });

  it('A11Y-17 the ok icon differs from the warning icon (success vs alert shape)', () => {
    const icon = (s: Status) => {
      const { container, unmount } = render(<PriceCheckStatus status={s} limitBp={1500} />);
      const html = root(container).querySelector('svg')?.innerHTML ?? '';
      unmount();
      return html;
    };
    expect(icon('ok')).not.toBe(icon('above_items_total'));
    expect(icon('above_items_total')).toBe(icon('discount_over_limit'));
  });

  it('Part B §2 className is passed to the root element', () => {
    const { container } = render(<PriceCheckStatus status="ok" limitBp={1500} className="test-cls" />);
    expect(root(container).className).toMatch(/\btest-cls\b/);
  });
});
