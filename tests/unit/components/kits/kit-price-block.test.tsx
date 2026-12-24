// 04a step 23 — KitPriceBlock (spec Part B §2, §7.3, §7.5; Part A AC-24, AC-19; A11Y-5 out-of-stock copy; A11Y-18 the
// kit page's h2s are only "What's in the kit" and "Optional extras", so the price is not a heading).
// Contract: '@/components/kits/kit-price-block' exports `KitPriceBlock(props)` (server-safe, no hooks):
//   { tier: KitTierDto; anotherTierInStock: boolean }   // anotherTierInStock: some OTHER tier of the kit is not
//                                                       // out_of_stock (the parent computes it from public statuses)
// Renders, in this order:
//   1. the tier price, formatPaise(tier.pricePaise) (e.g. "₹716"), large type but NOT a heading element; no MRP, no
//      "% off", no "From";
//   2. "Inclusive of all taxes" (catalogue.price.taxInclusive);
//   3. SavingLine(savingPaise, itemsTotalPaise) (nothing when saving ≤ 0);
//   4. StockBadge for tier.stockStatus ("In stock" / "Only a few left" / "Out of stock"; never a number);
//   5. only when tier.stockStatus is out_of_stock: anotherTierInStock → messages.kits.kit.tierOutOfStock
//      ("This kit is out of stock right now. Another kit is available above."); otherwise
//      messages.kits.kit.allOutOfStock ("Out of stock right now. Check back soon.") followed by the link
//      messages.kits.kit.seeOtherKits ("See other pooja kits") → /kits.
// No "Add to cart", quantity or ordering line (Part B §7.3: the page is complete as information).
// Price under ₹1 (tier.pricePaise < 100; only an out-of-stock tier whose price has drifted, review 2026-12-24): items 1–3
// are not rendered (no "₹" amount, no "Inclusive of all taxes", no saving line); items 4–5 are rendered as for any
// out-of-stock tier ("Out of stock" and the next-step line).
import { render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import type { KitTierDto } from '@/lib/validation/kits';
import { K } from '../../../fixtures/kits-copy';
import { KIT_OUT_OF_SCOPE, kitDetail, kitTier } from '../../../fixtures/kit-dtos';
import { loadExport } from '../../../fixtures/load-component';

type Props = { tier: KitTierDto; anotherTierInStock: boolean };
let KitPriceBlock: ComponentType<Props>;
beforeAll(async () => {
  KitPriceBlock = await loadExport<ComponentType<Props>>('@/components/kits/kit-price-block', 'KitPriceBlock');
});

const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
const complete = () => kitDetail().tiers[2];
const basic = () => kitDetail().tiers[0];

describe('KitPriceBlock', () => {
  it('AC-24 price, "Inclusive of all taxes", saving line and stock text, in that order', () => {
    const { container } = render(<KitPriceBlock tier={kitTier()} anotherTierInStock />);
    const t = text(container);
    const order = ['₹716', K.taxInclusive, K.youSave('₹79', '₹795'), K.stock.in_stock].map((s) => t.indexOf(s));
    expect(order.every((i) => i >= 0), t).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('A11Y-18 the price is not a heading; no MRP, "% off" or "From"', () => {
    const { container } = render(<KitPriceBlock tier={kitTier()} anotherTierInStock />);
    expect(screen.queryAllByRole('heading')).toHaveLength(0);
    expect(container.querySelector('s, del')).toBeNull();
    expect(text(container)).not.toMatch(/MRP|% off|From/);
  });

  it('§7.5 no saving (price ≥ items total): no saving line, nothing negative', () => {
    const { container } = render(<KitPriceBlock tier={basic()} anotherTierInStock />);
    expect(text(container)).toContain('₹244');
    expect(text(container)).not.toMatch(/You save|-₹|−₹/);
  });

  it('AC-17 low stock shows "Only a few left", never a number', () => {
    const { container } = render(<KitPriceBlock tier={kitTier({ stockStatus: 'low_stock' })} anotherTierInStock={false} />);
    expect(text(container)).toContain(K.stock.low_stock);
    expect(text(container).replace(/₹[\d,.]+/g, '')).not.toMatch(/\d/);
  });

  it('A11Y-5 out-of-stock tier with another tier in stock: "Out of stock" and "Another kit is available above."', () => {
    const { container } = render(<KitPriceBlock tier={complete()} anotherTierInStock />);
    expect(text(container)).toContain(K.stock.out_of_stock);
    expect(text(container)).toContain(K.tierOutOfStock);
    expect(text(container)).not.toContain(K.allOutOfStock);
    expect(screen.queryByRole('link', { name: K.seeOtherKits })).toBeNull();
  });

  it('Part B §7.3 every tier out of stock: "Out of stock right now. Check back soon." and "See other pooja kits" → /kits', () => {
    const { container } = render(<KitPriceBlock tier={complete()} anotherTierInStock={false} />);
    expect(text(container)).toContain(K.allOutOfStock);
    expect(text(container)).not.toContain(K.tierOutOfStock);
    expect(screen.getByRole('link', { name: K.seeOtherKits })).toHaveAttribute('href', '/kits');
  });

  it.each([0, 50, 99])('review 2026-12-24 a tier priced under ₹1 (%i paise, out of stock): "Out of stock" without a price, tax note or saving line', (paise) => {
    const tier = kitTier({ pricePaise: paise, itemsTotalPaise: 79500, savingPaise: 79500 - paise, stockStatus: 'out_of_stock' });
    const { container } = render(<KitPriceBlock tier={tier} anotherTierInStock />);
    expect(text(container)).toContain(K.stock.out_of_stock);
    expect(text(container)).toContain(K.tierOutOfStock);
    expect(text(container)).not.toMatch(/₹/);
    expect(text(container)).not.toContain(K.taxInclusive);
    expect(text(container)).not.toMatch(/You save/);
  });

  it('review 2026-12-24 a tier priced under ₹1 when every tier is out of stock: still the "See other pooja kits" link, no price', () => {
    const { container } = render(<KitPriceBlock tier={kitTier({ pricePaise: 0, savingPaise: 79500, stockStatus: 'out_of_stock' })} anotherTierInStock={false} />);
    expect(text(container)).toContain(K.allOutOfStock);
    expect(screen.getByRole('link', { name: K.seeOtherKits })).toHaveAttribute('href', '/kits');
    expect(text(container)).not.toMatch(/₹|You save/);
  });

  it('review 2026-12-24 control: exactly ₹1 (100 paise) is a price and is shown with the tax note', () => {
    const { container } = render(<KitPriceBlock tier={kitTier({ pricePaise: 100, savingPaise: 0, stockStatus: 'out_of_stock' })} anotherTierInStock />);
    expect(text(container)).toContain('₹1');
    expect(text(container)).toContain(K.taxInclusive);
  });

  it('Part B §7.3 an in-stock tier shows neither out-of-stock line', () => {
    const { container } = render(<KitPriceBlock tier={kitTier()} anotherTierInStock={false} />);
    expect(text(container)).not.toContain(K.tierOutOfStock);
    expect(text(container)).not.toContain(K.allOutOfStock);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('A11Y-7 no Add to cart, quantity or customise control', () => {
    const { container } = render(<KitPriceBlock tier={kitTier()} anotherTierInStock />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0);
    for (const t of KIT_OUT_OF_SCOPE.text) expect(text(container)).not.toMatch(t);
  });
});
