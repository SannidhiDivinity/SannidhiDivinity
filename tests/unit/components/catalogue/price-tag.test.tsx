// 02 step 12 — PriceTag (spec Part B §2, A11Y-9, AC-2/AC-10, C7, FR-10).
// Contract: '@/components/catalogue/price-tag' exports `PriceTag(props)`:
//   { pricePaise: number; mrpPaise: number; from?: boolean; size?: 'sm' | 'lg' }
// - Price via formatPaise (en-IN, ₹, no paise when whole; "₹49.50" otherwise). `from` prefixes "From " (C7).
// - Only when MRP > price AND the floored discount is ≥ 1 %: the MRP is struck through (<s> or <del>) with a
//   visually-hidden "MRP" prefix, so the accessible text reads "MRP ₹2,199", and "(18% off)" is plain text.
// - Otherwise neither "MRP" nor "% off" is rendered at all (not hidden, absent).
// - No stock wording, no buttons (A11Y-17).
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PriceTag } from '@/components/catalogue/price-tag';
import { messages } from '@/lib/i18n/messages/en';

const c = messages.catalogue.price;
const text = (el: HTMLElement) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('PriceTag', () => {
  it('A11Y-9 shows the price with ₹ and en-IN grouping', () => {
    const { container } = render(<PriceTag pricePaise={179900} mrpPaise={179900} />);
    expect(text(container)).toContain('₹1,799');
  });

  it('A11Y-9 uses Indian lakh grouping and shows paise only when not whole', () => {
    const { container, rerender } = render(<PriceTag pricePaise={10000000} mrpPaise={10000000} />);
    expect(text(container)).toContain('₹1,00,000');
    rerender(<PriceTag pricePaise={4950} mrpPaise={4950} />);
    expect(text(container)).toContain('₹49.50');
  });

  it('A11Y-9 discounted: MRP struck through, read with a hidden "MRP" prefix, and "(18% off)" as text', () => {
    const { container } = render(<PriceTag pricePaise={179900} mrpPaise={219900} />);
    const struck = container.querySelector('s, del');
    expect(struck, 'struck-through MRP').not.toBeNull();
    expect(text(struck as HTMLElement)).toContain('₹2,199');
    expect(text(container)).toMatch(/MRP\s?₹2,199/);
    expect(text(container)).toContain(c.percentOff(18));
    expect(text(container).indexOf('₹1,799')).toBeLessThan(text(container).indexOf('₹2,199'));
  });

  it('A11Y-9 the "MRP" prefix is visually hidden, not visible text', () => {
    const { container } = render(<PriceTag pricePaise={179900} mrpPaise={219900} />);
    const prefix = Array.from(container.querySelectorAll('*')).find((el) => el.children.length === 0 && text(el as HTMLElement) === c.mrp);
    expect(prefix, 'element holding "MRP"').toBeDefined();
    expect((prefix as HTMLElement).className).toMatch(/\bsr-only\b/);
  });

  it('AC-10 floors the discount: ₹49 on MRP ₹60 is 18% off', () => {
    const { container } = render(<PriceTag pricePaise={4900} mrpPaise={6000} />);
    expect(text(container)).toContain(c.percentOff(18));
  });

  it('AC-2 / AC-10 no discount (MRP = price): neither MRP nor % off is rendered', () => {
    const { container } = render(<PriceTag pricePaise={2000} mrpPaise={2000} />);
    expect(container.querySelector('s, del')).toBeNull();
    expect(text(container)).not.toMatch(/MRP/);
    expect(text(container)).not.toMatch(/% off/);
    expect(text(container)).toContain('₹20');
  });

  it('AC-10 a discount that floors to 0 % shows no MRP and no % off', () => {
    const { container } = render(<PriceTag pricePaise={99950} mrpPaise={100000} />);
    expect(container.querySelector('s, del')).toBeNull();
    expect(text(container)).not.toMatch(/MRP|% off/);
  });

  it('C7 `from` prefixes "From " before the price; without it there is no "From"', () => {
    const { container, rerender } = render(<PriceTag pricePaise={89900} mrpPaise={99900} from />);
    expect(text(container)).toMatch(new RegExp(`^${c.from} ₹899`));
    rerender(<PriceTag pricePaise={89900} mrpPaise={99900} />);
    expect(text(container)).not.toMatch(/From/);
  });

  it('A11Y-17 renders no buttons or links', () => {
    const { container } = render(<PriceTag pricePaise={179900} mrpPaise={219900} size="lg" />);
    expect(container.querySelectorAll('button, a, input')).toHaveLength(0);
  });
});
