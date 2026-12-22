// 02 step 12 — ProductCard (spec Part B §2, A11Y-11, A11Y-8, A11Y-13, A11Y-17, AC-2, C7).
// Contract: '@/components/catalogue/product-card' exports `ProductCard(props)`:
//   { product: ProductCardDto; showNameTa?: boolean }
// - One <article>; exactly ONE link, to `/products/<slug>`, whose accessible name includes the product name.
//   The image sits inside that link with alt="" (no double announcement). No buttons, inputs or nested
//   interactive elements (A11Y-11, A11Y-17: no Add to cart / wishlist / quantity / rating).
// - PriceTag with the card price (lowest active variant, from the DTO); "From " when product.variantCount > 1
//   (C7: the card DTO carries no "prices differ" flag, so more than one active variant is the rule here).
// - StockBadge for product.stockStatus; out of stock shows the visible text "Out of stock".
// - No image → no <img> (decorative lotus fallback only, aria-hidden).
// - `showNameTa` (search results matched on the Tamil name, A11Y-13) renders nameTa in an element with lang="ta";
//   otherwise the Tamil name is not rendered (spec Part B §2: Tamil shown nowhere else in 02).
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProductCard } from '@/components/catalogue/product-card';
import { messages } from '@/lib/i18n/messages/en';
import { card, OUT_OF_SCOPE } from '../../../fixtures/catalogue-dtos';

const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('ProductCard', () => {
  it('A11Y-11 is an <article> with exactly one link to /products/<slug>, named with the product name', () => {
    const { container } = render(<ProductCard product={card()} />);
    expect(container.querySelector('article')).not.toBeNull();
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/products/brass-kuthu-vilakku');
    expect(links[0]).toHaveAccessibleName(expect.stringContaining('Brass Kuthu Vilakku'));
  });

  it('A11Y-11 the image is inside the link with alt="" and there are no nested interactive elements', () => {
    const { container } = render(<ProductCard product={card()} />);
    const link = screen.getByRole('link');
    const imgs = container.querySelectorAll('img');
    expect(imgs.length).toBeGreaterThan(0);
    for (const img of Array.from(imgs)) {
      expect(link.contains(img)).toBe(true);
      expect(img.getAttribute('alt')).toBe('');
    }
    expect(link.querySelectorAll('a, button, input, select, textarea, [tabindex]')).toHaveLength(0);
    expect(container.querySelectorAll('button, input, select, textarea')).toHaveLength(0);
  });

  it('A11Y-17 no Add to cart, wishlist, cart, quantity or rating on the card', () => {
    const { container } = render(<ProductCard product={card()} />);
    for (const name of OUT_OF_SCOPE.names) {
      expect(screen.queryAllByRole('button', { name })).toHaveLength(0);
      expect(screen.queryAllByRole('link', { name })).toHaveLength(0);
    }
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0);
    for (const t of OUT_OF_SCOPE.text) expect(text(container)).not.toMatch(t);
  });

  it('AC-2 shows the price, the struck MRP and "% off" when MRP > price', () => {
    const { container } = render(<ProductCard product={card({ pricePaise: 179900, mrpPaise: 219900, discountPercent: 18, variantCount: 1 })} />);
    expect(text(container)).toContain('₹1,799');
    expect(text(container)).toMatch(/MRP\s?₹2,199/);
    expect(text(container)).toContain(messages.catalogue.price.percentOff(18));
  });

  it('AC-2 no MRP and no % off when MRP = price', () => {
    const { container } = render(<ProductCard product={card({ pricePaise: 2000, mrpPaise: 2000, discountPercent: null, variantCount: 1 })} />);
    expect(text(container)).toContain('₹20');
    expect(text(container)).not.toMatch(/MRP|% off/);
  });

  it('C7 "From ₹…" when the product has more than one active variant; plain price for one', () => {
    const { container, rerender } = render(<ProductCard product={card({ variantCount: 3 })} />);
    expect(text(container)).toMatch(/From ₹899/);
    rerender(<ProductCard product={card({ variantCount: 1 })} />);
    expect(text(container)).not.toMatch(/From/);
  });

  for (const status of ['in_stock', 'low_stock', 'out_of_stock'] as const) {
    it(`A11Y-8 ${status}: the stock text "${messages.catalogue.stock[status]}" is shown`, () => {
      render(<ProductCard product={card({ stockStatus: status })} />);
      expect(screen.getAllByText(messages.catalogue.stock[status]).length).toBeGreaterThan(0);
    });
  }

  it('A11Y-8 / AC-13 the card holds no digits other than the prices and % off', () => {
    const { container } = render(<ProductCard product={card({ name: 'Brass Diya', pricePaise: 50000, mrpPaise: 50000, discountPercent: null, variantCount: 1 })} />);
    expect(text(container).replace(/₹[\d,.]+/g, '')).not.toMatch(/\d/);
  });

  it('missing image: no <img>, link still named by the product', () => {
    const { container } = render(<ProductCard product={card({ image: null, name: 'Chandanam Paste' })} />);
    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(screen.getByRole('link')).toHaveAccessibleName(expect.stringContaining('Chandanam Paste'));
    for (const svg of Array.from(container.querySelectorAll('svg'))) {
      expect(svg.closest('[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it('A11Y-13 showNameTa renders the Tamil name in an element with lang="ta"', () => {
    const { container } = render(<ProductCard product={card({ nameTa: 'குங்குமம்', name: 'Kumkum (100 g)' })} showNameTa />);
    const ta = container.querySelector('[lang="ta"]');
    expect(ta).not.toBeNull();
    expect(text(ta as Element)).toBe('குங்குமம்');
  });

  it('Part B §2 the Tamil name is not rendered without showNameTa', () => {
    const { container } = render(<ProductCard product={card({ nameTa: 'குங்குமம்', name: 'Kumkum (100 g)' })} />);
    expect(text(container)).not.toContain('குங்குமம்');
  });

  it('A11Y-11 the product name is visible text inside the link', () => {
    render(<ProductCard product={card({ name: 'Kumkum (100 g)' })} />);
    expect(within(screen.getByRole('link')).getByText('Kumkum (100 g)')).toBeInTheDocument();
  });
});
