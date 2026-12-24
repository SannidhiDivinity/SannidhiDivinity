// 04a step 19 — PriceCheckPanel, the live price check of the tier editor (spec Part A AC-11 "live preview: server
// numbers only, debounced 500 ms", AC-13 statuses, FR-6; Part B §10.4, §15 "Price check settles"; A11Y-12 "result line
// text + icon, profit note, announced once after edits settle (5 quick changes → 1)", A11Y-21 static "Checking…";
// plan step 19, P8: timer cancelled on unmount, no opacity on text, state set after the await).
// Contract ('@/components/admin/kits/price-check-panel', 'use client'):
//   export function PriceCheckPanel(props: {
//     tierId: string | null;          // null for a new tier
//     pricing: PricingDraft;          // '@/components/admin/kits/pricing-fields'
//     lines: RecipeLine[];            // '@/components/admin/kits/recipe-editor'
//     limitBp: number;                // store-wide discount warning limit (getKitDiscountLimit)
//     initialQuote: TierQuote | null; // the saved tier's figures (AdminTier fields), null for a new tier
//     onQuote?(quote: TierQuote | null): void;  // every settled result (null on failure / not checkable)
//   })
//   * <section aria-labelledby> with <h2>"Price check"</h2>.
//   * Checkable = at least one included line; every line's quantity a whole number 1–999; and pricing complete:
//     fixed with fixedPrice whole rupees ≥ 1 ("1,499" allowed), or calculated with discountType none, percent with a
//     value 0.1–90 (one decimal), or amount with whole rupees ≥ 1. Not checkable → NO call, and the result line reads
//     "Add an included item and a price to see the price check."; figures are not shown.
//   * On mount NOTHING is called, whatever initialQuote is: initialQuote (when given) is shown; without it the result
//     line is empty (checkable) or the not-checkable text. Every later change of the request (compared by value)
//     schedules ONE previewTierAction(null, fd) 500 ms after the last change (each change restarts the wait). fd fields
//     exactly: tierId ('' when null), pricingMode, then fixedPrice (fixed) or discountType (calculated) and discountValue
//     (percent / amount only), and per line in display order (included lines, then optional) lineVariantId,
//     lineRole, lineQuantity, lineSeenPrice, lineSeenMrp (paise digits) — the same names as saveTierAction.
//   * From the change until the answer: the text "Checking…" is shown (static, never a spinner-only cue) OUTSIDE the
//     result line, and the figures <dl> has aria-busy="true"; no opacity class on text (P8).
//   * { ok: true, data: TierQuote } → figures from data ONLY (never computed from the lines):
//       <dl>: "Items total" → formatPaise(itemsTotalPaise) + "Included items at today's selling prices";
//             "MRP total" → formatPaise(mrpTotalPaise);
//             "Kit price" → formatPaise(pricePaise); for a calculated percent tier "{price}: items total less {pct}%,
//               rounded" with pct = the typed discount value (trimmed);
//             "Customers save" → "{saving} ({pct}% off the items total)" with pct = discountBp as percent text when
//               savingPaise > 0, else "Nothing" (over the limit: the rounded-up {p} below, second review 2026-12-24).
//               "Percent text" everywhere here = PriceCheckStatus's rule: integer
//               maths, truncated to one decimal, no trailing ".0" (1104 → "11", 993 → "9.9", 1697 → "16.9").
//     The result line — the ONLY role="status" element of the panel, an <svg aria-hidden="true"> + text, changed once
//     per settled change — by data.priceCheck:
//       ok                  "Looks right. … within your {limit}% limit."            (limit = limitBp as percent text)
//       above_items_total   "The kit costs {price − items total} more than buying the items separately. …"
//       above_mrp_total     "The kit price is {price − MRP total} above the MRP total. …"
//       discount_over_limit "The discount is {p}%, more than your {limit}% limit. …" plus a link
//                           "Change the limit" → /admin/kits/price-check. {p} (review 2026-12-24) = discountBp ROUNDED UP
//                           to one decimal, written like percent text (no trailing ".0"): 1508 → "15.1", 1697 → "17",
//                           2001 → "20.1", 1510 → "15.1", so {p} never reads as equal to or below the limit it exceeds.
//                           In this state "Customers save" shows the SAME rounded-up {p} (second review 2026-12-24:
//                           one panel never shows two percentages for one saving). Every other state keeps the
//                           truncated percent text on "Customers save".
//       null                the not-checkable text.
//     onQuote(data).
//   * { error }, a thrown action, or data null → result line "We couldn't check the price just now. It is checked again
//     when you save." (warning icon), figures not shown, onQuote(null). Never blocks Save.
//   * Only the latest request's answer is shown (an older answer arriving late is ignored).
//   * Always shown under the result: the profit note (adminKits.profitNote) and "Optional extras are not part of these
//     totals."
//   * Unmount cancels a pending wait: no call after unmount.
import { act, render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TierQuote } from '@/server/services/admin-kits';
import { PROFIT_NOTE, TIER } from '../../../fixtures/admin-kits-copy';
import { ITEMS, pctText, rupees, tierQuote, TIER_BASIC, V_CAM, V_WCK, type ItemCode } from '../../../fixtures/admin-kits-editor';
import { fields, formDataOf, kitsActionMocks } from '../../../fixtures/kits-actions-mock';
import { loadExport } from '../../../fixtures/load-component';

vi.mock('@/app/admin/kits/actions', async () => (await import('../../../fixtures/kits-actions-mock')).kitsActionMocks);

type PricingDraft = { mode: '' | 'fixed' | 'calculated'; fixedPrice: string; discountType: '' | 'none' | 'percent' | 'amount'; discountValue: string };
type RecipeLine = {
  variantId: string;
  sku: string;
  productName: string;
  productNameTa: string | null;
  label: string;
  role: 'included' | 'optional';
  quantity: string;
  pricePaise: number;
  mrpPaise: number;
  isActive: boolean;
  stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
};
type Props = {
  tierId: string | null;
  pricing: PricingDraft;
  lines: RecipeLine[];
  limitBp: number;
  initialQuote: TierQuote | null;
  onQuote?(q: TierQuote | null): void;
};
let Panel: ComponentType<Props>;
beforeAll(async () => {
  Panel = await loadExport<ComponentType<Props>>('@/components/admin/kits/price-check-panel', 'PriceCheckPanel');
});

const preview = vi.mocked(kitsActionMocks.previewTierAction);
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  preview.mockImplementation(async () => ({ ok: true, data: tierQuote() }));
});
afterEach(() => {
  vi.useRealTimers();
});

const line = (code: ItemCode, over: Partial<RecipeLine> = {}): RecipeLine => ({
  variantId: ITEMS[code].variantId,
  sku: ITEMS[code].sku,
  productName: ITEMS[code].product,
  productNameTa: null,
  label: ITEMS[code].label,
  role: 'included',
  quantity: '1',
  pricePaise: ITEMS[code].pricePaise,
  mrpPaise: ITEMS[code].mrpPaise,
  isActive: true,
  stockStatus: 'in_stock',
  ...over,
});
const FIXED: PricingDraft = { mode: 'fixed', fixedPrice: '1499', discountType: '', discountValue: '' };
const PCT10: PricingDraft = { mode: 'calculated', fixedPrice: '', discountType: 'percent', discountValue: '10' };
const LINES = [line('CAM', { quantity: '2' }), line('WCK', { role: 'optional' })];
const base: Props = { tierId: TIER_BASIC, pricing: FIXED, lines: LINES, limitBp: 1500, initialQuote: null };

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
const panel = () => screen.getByRole('region', { name: TIER.priceCheck });
const result = () => within(panel()).getByRole('status');
const dd = (term: string) => {
  const dt = within(panel()).getByText(term, { selector: 'dt' });
  return dt.nextElementSibling as HTMLElement;
};

describe('Part B §10.4 PriceCheckPanel', () => {
  it('A11Y-18 a region "Price check" with h2; the profit note and the extras note are always there', () => {
    render(<Panel {...base} initialQuote={tierQuote()} />);
    expect(within(panel()).getByRole('heading', { level: 2, name: TIER.priceCheck })).toBeInTheDocument();
    expect(within(panel()).getByText(PROFIT_NOTE)).toBeInTheDocument();
    expect(within(panel()).getByText(TIER.extrasNote)).toBeInTheDocument();
    expect(within(panel()).getAllByRole('status')).toHaveLength(1);
  });

  it('AC-11 on mount the saved figures show and nothing is called', async () => {
    render(<Panel {...base} initialQuote={tierQuote()} />);
    await wait(2000);
    expect(preview).not.toHaveBeenCalled();
    expect(dd(TIER.itemsTotal)).toHaveTextContent(rupees(168500));
    expect(dd(TIER.itemsTotal)).toHaveTextContent(TIER.itemsTotalSub);
    expect(dd(TIER.mrpTotal)).toHaveTextContent(rupees(192000));
    expect(dd(TIER.kitPriceLabel)).toHaveTextContent(rupees(149900));
    expect(dd(TIER.customersSave)).toHaveTextContent(TIER.saveLine(rupees(18600), '11'));
    expect(result()).toHaveTextContent(TIER.resultOk('15'));
    expect(result().querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('AC-11 / A11Y-12 five quick changes → ONE call 500 ms after the last; the result line changes once', async () => {
    const { rerender } = render(<Panel {...base} initialQuote={tierQuote()} />);
    const seen: string[] = [];
    const obs = new MutationObserver(() => {
      const t = result().textContent ?? '';
      if (seen.at(-1) !== t) seen.push(t);
    });
    obs.observe(result(), { subtree: true, childList: true, characterData: true });
    preview.mockImplementation(async () => ({ ok: true, data: tierQuote({ priceCheck: 'above_items_total', pricePaise: 170000, itemsTotalPaise: 168500, savingPaise: 0, discountBp: -89 }) }));
    for (let q = 3; q <= 7; q += 1) {
      rerender(<Panel {...base} lines={[line('CAM', { quantity: String(q) }), line('WCK', { role: 'optional' })]} initialQuote={tierQuote()} />);
      await wait(200);
    }
    expect(preview).not.toHaveBeenCalled();
    await wait(300);
    expect(preview).toHaveBeenCalledTimes(1);
    await wait(0);
    obs.disconnect();
    expect(seen).toEqual([TIER.resultAboveItems(rupees(1500))]);
    expect(fields(formDataOf(preview.mock.calls[0]))).toEqual({
      tierId: [TIER_BASIC],
      pricingMode: ['fixed'],
      fixedPrice: ['1499'],
      lineVariantId: [V_CAM, V_WCK],
      lineRole: ['included', 'optional'],
      lineQuantity: ['7', '1'],
      lineSeenPrice: [String(ITEMS.CAM.pricePaise), String(ITEMS.WCK.pricePaise)],
      lineSeenMrp: [String(ITEMS.CAM.mrpPaise), String(ITEMS.WCK.mrpPaise)],
    });
  });

  it('AC-11 a re-render with the same values is not a change (no call)', async () => {
    const { rerender } = render(<Panel {...base} initialQuote={tierQuote()} />);
    rerender(<Panel {...base} pricing={{ ...FIXED }} lines={LINES.map((l) => ({ ...l }))} initialQuote={tierQuote()} />);
    await wait(1000);
    expect(preview).not.toHaveBeenCalled();
  });

  it('AC-11 calculated percent: fd carries discountType and discountValue; new tier → tierId ""; extras after included', async () => {
    const { rerender } = render(<Panel {...base} tierId={null} initialQuote={null} />);
    rerender(<Panel {...base} tierId={null} pricing={PCT10} lines={[line('WCK', { role: 'optional' }), line('CAM')]} initialQuote={null} />);
    await wait(500);
    expect(fields(formDataOf(preview.mock.calls.at(-1)))).toEqual({
      tierId: [''],
      pricingMode: ['calculated'],
      discountType: ['percent'],
      discountValue: ['10'],
      lineVariantId: [V_CAM, V_WCK],
      lineRole: ['included', 'optional'],
      lineQuantity: ['1', '1'],
      lineSeenPrice: [String(ITEMS.CAM.pricePaise), String(ITEMS.WCK.pricePaise)],
      lineSeenMrp: [String(ITEMS.CAM.mrpPaise), String(ITEMS.WCK.mrpPaise)],
    });
  });

  it('A11Y-21 / P8 while waiting: static "Checking…" outside the result line, figures aria-busy, no opacity', async () => {
    let release: (v: unknown) => void = () => {};
    preview.mockImplementation(() => new Promise((res) => (release = res)));
    const { rerender, container } = render(<Panel {...base} initialQuote={tierQuote()} />);
    rerender(<Panel {...base} pricing={{ ...FIXED, fixedPrice: '1399' }} initialQuote={tierQuote()} />);
    await wait(0);
    const checking = within(panel()).getByText(TIER.checking);
    expect(result().contains(checking)).toBe(false);
    expect(container.querySelector('dl')).toHaveAttribute('aria-busy', 'true');
    expect(container.innerHTML).not.toMatch(/opacity-/);
    await wait(500);
    expect(within(panel()).getByText(TIER.checking)).toBeInTheDocument();
    await act(async () => {
      release({ ok: true, data: tierQuote({ pricePaise: 139900, savingPaise: 28600, discountBp: 1697, priceCheck: 'discount_over_limit' }) });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(within(panel()).queryByText(TIER.checking)).toBeNull();
    expect(container.querySelector('dl')).not.toHaveAttribute('aria-busy', 'true');
    expect(result()).toHaveTextContent(TIER.resultOverLimit('17', '15'));
    expect(within(panel()).getByRole('link', { name: TIER.changeLimit })).toHaveAttribute('href', '/admin/kits/price-check');
  });

  it.each([
    ['ok', tierQuote(), TIER.resultOk('12.5')],
    ['above_items_total', tierQuote({ priceCheck: 'above_items_total', pricePaise: 49900, itemsTotalPaise: 44800, savingPaise: 0, discountBp: -1138 }), TIER.resultAboveItems(rupees(5100))],
    ['above_mrp_total', tierQuote({ priceCheck: 'above_mrp_total', pricePaise: 30000, itemsTotalPaise: 21900, mrpTotalPaise: 24900, savingPaise: 0, discountBp: -3698 }), TIER.resultAboveMrp(rupees(5100))],
    ['discount_over_limit', tierQuote({ priceCheck: 'discount_over_limit', pricePaise: 119500, itemsTotalPaise: 149400, savingPaise: 29900, discountBp: 2001 }), TIER.resultOverLimit('20.1', '12.5')],
    ['null (no included item)', tierQuote({ priceCheck: null, includedCount: 0, itemsTotalPaise: null, mrpTotalPaise: null, pricePaise: null, savingPaise: null, discountBp: null }), TIER.notCheckable],
  ] as const)('AC-13 / A11Y-12 %s → its Part B §10.4 result line with an icon', async (_s, quote, text) => {
    preview.mockImplementation(async () => ({ ok: true, data: quote }));
    const { rerender } = render(<Panel {...base} limitBp={1250} initialQuote={null} />);
    rerender(<Panel {...base} limitBp={1250} pricing={{ ...FIXED, fixedPrice: '1500' }} initialQuote={null} />);
    await wait(500);
    expect(result()).toHaveTextContent(text);
    expect(result().querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    if (quote.priceCheck !== 'discount_over_limit') expect(within(panel()).queryByRole('link', { name: TIER.changeLimit })).toBeNull();
  });

  it.each([
    // [label, discountBp, limitBp, shown percent, saving-line percent (the same rounded-up figure, second review 2026-12-24)]
    ['items ₹1,000.99, price ₹850: 1,508 bp over a 15% limit', 1508, 1500, '15.1', '15.1'],
    ['1,501 bp over a 15% limit', 1501, 1500, '15.1', '15.1'],
    ['1,510 bp (exactly one decimal) over a 15% limit', 1510, 1500, '15.1', '15.1'],
    ['1,697 bp over a 15% limit', 1697, 1500, '17', '17'],
    ['1,260 bp over a 12.5% limit', 1260, 1250, '12.6', '12.6'],
  ] as const)('AC-13 over-limit message rounds UP to one decimal, never reading as at or below the limit, and "Customers save" shows the same figure: %s', (_l, bp, limitBp, shown, saving) => {
    const quote = tierQuote({ priceCheck: 'discount_over_limit', itemsTotalPaise: 100099, mrpTotalPaise: 110000, pricePaise: 85000, savingPaise: 15099, discountBp: bp });
    render(<Panel {...base} limitBp={limitBp} initialQuote={quote} />);
    const limit = pctText(limitBp);
    expect(result()).toHaveTextContent(TIER.resultOverLimit(shown, limit));
    expect(result().textContent).not.toContain(`The discount is ${limit}%`);
    expect(dd(TIER.customersSave)).toHaveTextContent(TIER.saveLine(rupees(15099), saving));
  });

  it.each([
    // [label, discountBp, limitBp, truncated saving-line percent]: not over the limit → never rounded up
    ['ok, 1,508 bp within a 20% limit', 1508, 2000, '15'],
    ['ok, 1,697 bp within a 20% limit', 1697, 2000, '16.9'],
    ['ok, 993 bp within a 12.5% limit', 993, 1250, '9.9'],
  ] as const)('AC-13 outside the over-limit state "Customers save" keeps the truncated figure: %s', (_l, bp, limitBp, saving) => {
    const quote = tierQuote({ priceCheck: 'ok', itemsTotalPaise: 100099, mrpTotalPaise: 110000, pricePaise: 85000, savingPaise: 15099, discountBp: bp });
    render(<Panel {...base} limitBp={limitBp} initialQuote={quote} />);
    expect(result()).toHaveTextContent(TIER.resultOk(pctText(limitBp)));
    expect(dd(TIER.customersSave)).toHaveTextContent(TIER.saveLine(rupees(15099), saving));
  });

  it('AC-11 server numbers only: the figures are the quote\'s, not sums of the lines', async () => {
    preview.mockImplementation(async () => ({ ok: true, data: tierQuote({ itemsTotalPaise: 777700, mrpTotalPaise: 888800, pricePaise: 700000, savingPaise: 77700, discountBp: 999 }) }));
    const { rerender } = render(<Panel {...base} initialQuote={null} />);
    rerender(<Panel {...base} pricing={PCT10} initialQuote={null} />);
    await wait(500);
    expect(dd(TIER.itemsTotal)).toHaveTextContent(rupees(777700));
    expect(dd(TIER.mrpTotal)).toHaveTextContent(rupees(888800));
    expect(dd(TIER.kitPriceLabel)).toHaveTextContent(TIER.calcLine(rupees(700000), '10'));
    expect(dd(TIER.customersSave)).toHaveTextContent(TIER.saveLine(rupees(77700), pctText(999)));
    expect(panel().textContent).not.toContain(rupees(ITEMS.CAM.pricePaise * 2));
  });

  it('Part B §10.4 no saving → "Nothing"', async () => {
    render(<Panel {...base} initialQuote={tierQuote({ savingPaise: 0, discountBp: 0, pricePaise: 168500 })} />);
    expect(dd(TIER.customersSave)).toHaveTextContent(TIER.nothing2);
  });

  it.each([
    ['no included line', { lines: [line('WCK', { role: 'optional' })] }],
    ['a blank quantity', { lines: [line('CAM', { quantity: '' })] }],
    ['no pricing mode', { pricing: { mode: '', fixedPrice: '', discountType: '', discountValue: '' } as PricingDraft }],
    ['fixed with no price', { pricing: { ...FIXED, fixedPrice: '' } }],
    ['fixed with paise', { pricing: { ...FIXED, fixedPrice: '49.50' } }],
    ['calculated with no discount type', { pricing: { ...PCT10, discountType: '' } as PricingDraft }],
    ['percent out of range', { pricing: { ...PCT10, discountValue: '95' } }],
  ] as const)('Part B §10.4 not checkable (%s): no call, the "Add an included item and a price" line, no figures', async (_l, patch) => {
    const { rerender } = render(<Panel {...base} initialQuote={null} />);
    rerender(<Panel {...base} {...(patch as Partial<Props>)} initialQuote={null} />);
    await wait(1000);
    expect(preview).not.toHaveBeenCalled();
    expect(result()).toHaveTextContent(TIER.notCheckable);
    expect(within(panel()).queryByText(TIER.itemsTotal, { selector: 'dt' })).toBeNull();
  });

  it.each([
    ['{ error }', async () => ({ error: { code: 'INTERNAL', message: 'x' } })],
    ['a thrown action', async () => Promise.reject(new Error('network'))],
    ['data null', async () => ({ ok: true, data: null })],
  ] as const)('Part B §10.4 read fails (%s): the warning line, onQuote(null), no figures', async (_l, impl) => {
    preview.mockImplementation(impl as () => Promise<unknown>);
    const onQuote = vi.fn();
    const { rerender } = render(<Panel {...base} initialQuote={tierQuote()} onQuote={onQuote} />);
    rerender(<Panel {...base} pricing={{ ...FIXED, fixedPrice: '1399' }} initialQuote={tierQuote()} onQuote={onQuote} />);
    await wait(500);
    await wait(0);
    expect(result()).toHaveTextContent(TIER.checkFailed);
    expect(onQuote).toHaveBeenLastCalledWith(null);
    expect(within(panel()).queryByText(TIER.itemsTotal, { selector: 'dt' })).toBeNull();
  });

  it('AC-11 onQuote receives each settled quote', async () => {
    const q = tierQuote({ pricePaise: 139900 });
    preview.mockImplementation(async () => ({ ok: true, data: q }));
    const onQuote = vi.fn();
    const { rerender } = render(<Panel {...base} initialQuote={null} onQuote={onQuote} />);
    rerender(<Panel {...base} pricing={{ ...FIXED, fixedPrice: '1399' }} initialQuote={null} onQuote={onQuote} />);
    await wait(500);
    expect(onQuote).toHaveBeenLastCalledWith(q);
  });

  it('P8 an older answer arriving after a newer one is ignored', async () => {
    const releases: ((v: unknown) => void)[] = [];
    preview.mockImplementation(() => new Promise((res) => releases.push(res)));
    const { rerender } = render(<Panel {...base} initialQuote={null} />);
    rerender(<Panel {...base} pricing={{ ...FIXED, fixedPrice: '1300' }} initialQuote={null} />);
    await wait(500);
    rerender(<Panel {...base} pricing={{ ...FIXED, fixedPrice: '1700' }} initialQuote={null} />);
    await wait(500);
    expect(preview).toHaveBeenCalledTimes(2);
    await act(async () => {
      releases[1]?.({ ok: true, data: tierQuote({ priceCheck: 'above_items_total', pricePaise: 170000, itemsTotalPaise: 168500, savingPaise: 0, discountBp: -89 }) });
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      releases[0]?.({ ok: true, data: tierQuote({ pricePaise: 130000 }) });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result()).toHaveTextContent(TIER.resultAboveItems(rupees(1500)));
    expect(dd(TIER.kitPriceLabel)).toHaveTextContent(rupees(170000));
  });

  it('P8 unmount cancels the pending wait: no call afterwards', async () => {
    const { rerender, unmount } = render(<Panel {...base} initialQuote={tierQuote()} />);
    rerender(<Panel {...base} pricing={{ ...FIXED, fixedPrice: '1399' }} initialQuote={tierQuote()} />);
    await wait(200);
    unmount();
    await wait(2000);
    expect(preview).not.toHaveBeenCalled();
  });
});
