// 04a step 18 — PricingFields, the tier editor's "Price" section (spec Part A AC-6, AC-7, FR-6; Part B §10.3, §10.5
// validation copy; A11Y-15 labels and groups; plan step 18). The browser never computes a kit price (Part B §0): this
// section only collects the mode, the fixed price in whole rupees and the discount; the server prices it (PriceCheckPanel,
// save_kit_tier).
// Contract ('@/components/admin/kits/pricing-fields', 'use client'):
//   export type PricingDraft = { mode: '' | 'fixed' | 'calculated'; fixedPrice: string;
//     discountType: '' | 'none' | 'percent' | 'amount'; discountValue: string };
//   export type PricingErrors = Partial<Record<'pricingMode' | 'fixedPrice' | 'discountType' | 'discountValue', string>>;
//   export function pricingDraftFromTier(tier: AdminTier | null): PricingDraft
//     null → { mode: '', fixedPrice: '', discountType: '', discountValue: '' } (a new tier: the admin must choose);
//     fixed → { mode: 'fixed', fixedPrice: whole rupees of fixedPricePaise ("1499"), discountType: '', discountValue: '' };
//     calculated → { mode: 'calculated', fixedPrice: '', discountType: tier.discountType, discountValue: percent →
//       basis points as percent text (1250 → "12.5", 1000 → "10"), amount → whole rupees of the paise (10000 → "100"),
//       none → '' }.
//   export function PricingFields(props: { value: PricingDraft; onChange(next: PricingDraft): void; errors?: PricingErrors })
//     Controlled; renders, inside <section aria-labelledby> with <h2>"Price"</h2>:
//     * <fieldset> legend "Pricing": radios name="pricingMode" value "fixed" label "Fixed price" (accessible description
//       "You type the price. It doesn't change when item prices change.") and value "calculated" label "Calculated from
//       the items" (description "Items total, less an optional discount. It follows item price changes.").
//     * mode 'fixed' only: Input "Kit price (₹)" name="fixedPrice" inputmode="numeric", description includes
//       "Inclusive of all taxes."
//     * mode 'calculated' only: <fieldset> legend "Discount" with radios name="discountType" values none / percent /
//       amount labelled "No discount" / "Percentage off" / "Rupees off"; then, for percent, Input "Discount (%)"
//       name="discountValue" inputmode="decimal"; for amount, MoneyInput "Discount (₹)" name="discountValue"
//       inputmode="numeric"; and the note "Calculated prices are rounded to the nearest whole rupee (₹1,516.50 becomes
//       ₹1,517)." Never both discount inputs at once; neither for "No discount".
//     * Every change calls onChange with the whole next draft: choosing a mode keeps the other typed values; choosing a
//       different discount type clears discountValue.
//     * errors.<field> → that control (for pricingMode / discountType: the radios of that group) aria-invalid="true"
//       with the message as (part of) its accessible description.
//     No price, total or percentage is computed or shown here.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ComponentType } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { AdminTier } from '@/server/services/admin-kits';
import { TIER } from '../../../fixtures/admin-kits-copy';
import { adminTier } from '../../../fixtures/admin-kits-editor';
import { loadExport } from '../../../fixtures/load-component';

type PricingDraft = { mode: '' | 'fixed' | 'calculated'; fixedPrice: string; discountType: '' | 'none' | 'percent' | 'amount'; discountValue: string };
type PricingErrors = Partial<Record<'pricingMode' | 'fixedPrice' | 'discountType' | 'discountValue', string>>;
type Props = { value: PricingDraft; onChange(next: PricingDraft): void; errors?: PricingErrors };

let PricingFields: ComponentType<Props>;
let fromTier: (t: AdminTier | null) => PricingDraft;
beforeAll(async () => {
  PricingFields = await loadExport<ComponentType<Props>>('@/components/admin/kits/pricing-fields', 'PricingFields');
  fromTier = await loadExport<(t: AdminTier | null) => PricingDraft>('@/components/admin/kits/pricing-fields', 'pricingDraftFromTier');
});

const EMPTY: PricingDraft = { mode: '', fixedPrice: '', discountType: '', discountValue: '' };

/** A stateful host, as TierEditor uses it; `seen` records every onChange. */
function mount(initial: PricingDraft, errors?: PricingErrors) {
  const seen: PricingDraft[] = [];
  function Host() {
    const [v, setV] = useState(initial);
    return (
      <PricingFields
        value={v}
        errors={errors}
        onChange={(next) => {
          seen.push(next);
          setV(next);
        }}
      />
    );
  }
  render(<Host />);
  return seen;
}
const group = (name: string) => screen.getByRole('group', { name });

describe('Part B §10.3 pricingDraftFromTier', () => {
  it('AC-6 a new tier has no mode: the admin must choose', () => {
    expect(fromTier(null)).toEqual(EMPTY);
  });
  it('AC-6 fixed ₹1,499 → "1499" whole rupees, no discount fields', () => {
    expect(fromTier(adminTier({ pricingMode: 'fixed', fixedPricePaise: 149900 }))).toEqual({ mode: 'fixed', fixedPrice: '1499', discountType: '', discountValue: '' });
  });
  it.each([
    ['percent', 1250, '12.5'],
    ['percent', 1000, '10'],
    ['percent', 10, '0.1'],
    ['amount', 10000, '100'],
    ['none', 0, ''],
  ] as const)('AC-6 calculated %s %i → %j', (type, value, text) => {
    expect(fromTier(adminTier({ pricingMode: 'calculated', fixedPricePaise: null, discountType: type, discountValue: value }))).toEqual({
      mode: 'calculated',
      fixedPrice: '',
      discountType: type,
      discountValue: text,
    });
  });
});

describe('Part B §10.3 PricingFields', () => {
  it('A11Y-15 / A11Y-18 h2 "Price", group "Pricing" with two described radios; nothing else until a mode is chosen', () => {
    mount(EMPTY);
    expect(screen.getByRole('heading', { level: 2, name: TIER.price })).toBeInTheDocument();
    const pricing = group(TIER.pricing);
    expect(within(pricing).getByRole('radio', { name: TIER.fixedPrice })).toHaveAccessibleDescription(expect.stringContaining(TIER.fixedHint));
    expect(within(pricing).getByRole('radio', { name: TIER.calculated })).toHaveAccessibleDescription(expect.stringContaining(TIER.calculatedHint));
    expect(screen.queryByLabelText(TIER.kitPrice)).toBeNull();
    expect(screen.queryByRole('group', { name: TIER.discount })).toBeNull();
    expect(screen.queryByLabelText(TIER.discountPercent)).toBeNull();
    expect(screen.queryByLabelText(TIER.discountRupees)).toBeNull();
  });

  it('AC-6 fixed: "Kit price (₹)" (numeric, "Inclusive of all taxes."), no discount group; typing reports the whole draft', () => {
    const seen = mount(EMPTY);
    fireEvent.click(screen.getByRole('radio', { name: TIER.fixedPrice }));
    const price = screen.getByLabelText(TIER.kitPrice);
    expect(price).toHaveAttribute('name', 'fixedPrice');
    expect(price).toHaveAttribute('inputmode', 'numeric');
    expect(price).toHaveAccessibleDescription(expect.stringContaining(TIER.inclusive));
    expect(screen.queryByRole('group', { name: TIER.discount })).toBeNull();
    fireEvent.change(price, { target: { value: '1499' } });
    expect(seen.at(-1)).toEqual({ mode: 'fixed', fixedPrice: '1499', discountType: '', discountValue: '' });
    expect(screen.getByRole('radio', { name: TIER.fixedPrice })).toHaveAttribute('name', 'pricingMode');
    expect(screen.getByRole('radio', { name: TIER.fixedPrice })).toHaveAttribute('value', 'fixed');
  });

  it('AC-6 calculated: group "Discount" (none / percent / amount), the rounding note, no kit price field', () => {
    mount(EMPTY);
    fireEvent.click(screen.getByRole('radio', { name: TIER.calculated }));
    expect(screen.getByRole('radio', { name: TIER.calculated })).toHaveAttribute('value', 'calculated');
    const discount = group(TIER.discount);
    const radios = within(discount).getAllByRole('radio');
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(['none', 'percent', 'amount']);
    for (const r of radios) expect(r).toHaveAttribute('name', 'discountType');
    expect(within(discount).getByRole('radio', { name: TIER.noDiscount })).toBeInTheDocument();
    expect(within(discount).getByRole('radio', { name: TIER.percentOff })).toBeInTheDocument();
    expect(within(discount).getByRole('radio', { name: TIER.rupeesOff })).toBeInTheDocument();
    expect(screen.getByText(TIER.roundingNote)).toBeInTheDocument();
    expect(screen.queryByLabelText(TIER.kitPrice)).toBeNull();
  });

  it('AC-6 percent → "Discount (%)" (decimal); amount → "Discount (₹)" (numeric); never both; none → neither', () => {
    const seen = mount({ mode: 'calculated', fixedPrice: '', discountType: '', discountValue: '' });
    fireEvent.click(screen.getByRole('radio', { name: TIER.percentOff }));
    const pct = screen.getByLabelText(TIER.discountPercent);
    expect(pct).toHaveAttribute('name', 'discountValue');
    expect(pct).toHaveAttribute('inputmode', 'decimal');
    expect(screen.queryByLabelText(TIER.discountRupees)).toBeNull();
    fireEvent.change(pct, { target: { value: '12.5' } });
    expect(seen.at(-1)).toEqual({ mode: 'calculated', fixedPrice: '', discountType: 'percent', discountValue: '12.5' });

    fireEvent.click(screen.getByRole('radio', { name: TIER.rupeesOff }));
    expect(seen.at(-1)).toEqual({ mode: 'calculated', fixedPrice: '', discountType: 'amount', discountValue: '' });
    const amt = screen.getByLabelText(TIER.discountRupees);
    expect(amt).toHaveAttribute('name', 'discountValue');
    expect(amt).toHaveAttribute('inputmode', 'numeric');
    expect(screen.queryByLabelText(TIER.discountPercent)).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: TIER.noDiscount }));
    expect(screen.queryByLabelText(TIER.discountPercent)).toBeNull();
    expect(screen.queryByLabelText(TIER.discountRupees)).toBeNull();
  });

  it('Part B §10.3 switching the mode keeps the typed values (only what is shown changes)', () => {
    const seen = mount({ mode: 'fixed', fixedPrice: '1499', discountType: 'percent', discountValue: '10' });
    fireEvent.click(screen.getByRole('radio', { name: TIER.calculated }));
    expect(seen.at(-1)).toEqual({ mode: 'calculated', fixedPrice: '1499', discountType: 'percent', discountValue: '10' });
    expect(screen.getByLabelText(TIER.discountPercent)).toHaveValue('10');
    fireEvent.click(screen.getByRole('radio', { name: TIER.fixedPrice }));
    expect(screen.getByLabelText(TIER.kitPrice)).toHaveValue('1499');
  });

  it('Part B §10.5 errors: each field aria-invalid with its message; group errors on their radios', () => {
    mount(
      { mode: 'calculated', fixedPrice: '', discountType: 'percent', discountValue: '95' },
      { discountValue: TIER.percentRange, pricingMode: TIER.choosePricing, discountType: TIER.chooseDiscount },
    );
    const pct = screen.getByLabelText(TIER.discountPercent);
    expect(pct).toHaveAttribute('aria-invalid', 'true');
    expect(pct).toHaveAccessibleDescription(expect.stringContaining(TIER.percentRange));
    for (const r of within(group(TIER.pricing)).getAllByRole('radio')) expect(r).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(TIER.choosePricing)).toBeInTheDocument();
    for (const r of within(group(TIER.discount)).getAllByRole('radio')) expect(r).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(TIER.chooseDiscount)).toBeInTheDocument();
  });

  it('AC-7 fixed price error names the MRP total on "Kit price (₹)"', () => {
    const msg = "The kit price can't be more than the MRP total of its included items (₹1,920). Lower the price or change the items.";
    mount({ mode: 'fixed', fixedPrice: '1999', discountType: '', discountValue: '' }, { fixedPrice: msg });
    const price = screen.getByLabelText(TIER.kitPrice);
    expect(price).toHaveAttribute('aria-invalid', 'true');
    expect(price).toHaveAccessibleDescription(expect.stringContaining(msg));
  });

  it('Part B §0 no price maths: a typed value never produces a ₹ total or a percentage in the section', () => {
    const onChange = vi.fn();
    const { container } = render(<PricingFields value={{ mode: 'calculated', fixedPrice: '', discountType: 'percent', discountValue: '10' }} onChange={onChange} />);
    const text = (container.textContent ?? '').replace(TIER.roundingNote, '');
    expect(text).not.toMatch(/₹\s?\d/);
  });
});
