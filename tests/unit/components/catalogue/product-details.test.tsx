// 02 step 12 — ProductDetails (spec Part B §5, AC-10, AC-11, A11Y-6, A11Y-7, A11Y-8, A11Y-17, R1, C7).
// Contract: '@/components/catalogue/product-details' exports `ProductDetails(props)` (client component):
//   { product: ProductDetailDto }  — the details column of /products/<slug> (the Gallery is separate).
// Renders: one h1 = product name; the selected variant's label; PriceTag (size lg); "Inclusive of all taxes"
// (R1); StockBadge; the out-of-stock lines (Part B §5); VariantSelector only when > 1 variant; description;
// h2 "Specifications" + a <dl> in stored order (omitted with its heading when empty); "SKU: <sku>"; a polite
// status region (role="status") that, after a variant change, holds
//   messages.catalogue.product.variantSelected(label, formatPaise(price), stockLabel).
// Initial selection = product.defaultVariantId (the server already applied C7 and `?variant=`).
// Variant change updates price, MRP, % off, stock and SKU in place, and writes `?variant=<SKU>` with
// REPLACE semantics: `useRouter().replace(<pathname>?variant=<SKU>, { scroll: false })` from next/navigation
// (or window.history.replaceState); never push (AC-11: history length unchanged).
// No Add to cart, quantity, wishlist, rating/reviews or "Ships in" line (A11Y-17, spec Part B §0).
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import { detail, lampVariants, OUT_OF_SCOPE, variant } from '../../../fixtures/catalogue-dtos';

const nav = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  pathname: '/products/brass-kuthu-vilakku',
  search: '',
}));
vi.mock('next/navigation', () => ({
  useRouter: () => nav,
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));

import { ProductDetails } from '@/components/catalogue/product-details';

const c = messages.catalogue;
const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
const radio = (label: string) => screen.getByRole('radio', { name: new RegExp(`^${label}`) });

let replaceState: MockInstance<History['replaceState']>;
let pushState: MockInstance<History['pushState']>;
beforeEach(() => {
  for (const fn of [nav.push, nav.replace, nav.refresh, nav.prefetch]) fn.mockReset();
  replaceState = vi.spyOn(window.history, 'replaceState');
  pushState = vi.spyOn(window.history, 'pushState');
});
afterEach(() => {
  replaceState.mockRestore();
  pushState.mockRestore();
});

/** URL written with replace semantics (router.replace or history.replaceState). */
function replacedUrls(): string[] {
  return [...nav.replace.mock.calls.map((a) => String(a[0])), ...replaceState.mock.calls.map((a) => String(a[2] ?? ''))];
}

describe('ProductDetails', () => {
  it('AC-10 one h1 with the product name, the default variant price, MRP and % off, stock and SKU', () => {
    const { container } = render(<ProductDetails product={detail()} />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Brass Kuthu Vilakku');
    const t = text(container);
    expect(t).toContain('₹899');
    expect(t).toMatch(/MRP\s?₹999/);
    expect(t).toContain(c.price.percentOff(10));
    expect(t).toContain(c.stock.in_stock);
    expect(t).toContain(c.product.sku('LMP-KUTHU-6IN'));
  });

  it('R1 shows "Inclusive of all taxes"', () => {
    render(<ProductDetails product={detail()} />);
    expect(screen.getByText(c.price.taxInclusive)).toBeInTheDocument();
  });

  it('C7 starts on product.defaultVariantId', () => {
    const vs = lampVariants();
    render(<ProductDetails product={detail({ variants: vs, defaultVariantId: vs[2].id })} />);
    expect(radio('12 inch')).toBeChecked();
    expect(screen.getByText(c.product.sku('LMP-KUTHU-12IN'))).toBeInTheDocument();
  });

  it('AC-11 / A11Y-7 switching variant updates price, MRP, % off, stock and SKU in place', () => {
    const { container } = render(<ProductDetails product={detail()} />);
    fireEvent.click(radio('12 inch'));
    const t = text(container);
    expect(t).toMatch(/MRP\s?₹2,199/);
    expect(t).toContain(c.price.percentOff(18));
    expect(t).toContain(c.stock.low_stock);
    expect(t).toContain(c.product.sku('LMP-KUTHU-12IN'));
    expect(t).not.toContain(c.product.sku('LMP-KUTHU-6IN'));
  });

  it('AC-11 the URL gets ?variant=<SKU> by replace, never push', () => {
    render(<ProductDetails product={detail()} />);
    fireEvent.click(radio('12 inch'));
    const urls = replacedUrls();
    expect(urls.length).toBeGreaterThan(0);
    const last = new URL(urls[urls.length - 1], 'http://placeholder.test');
    expect(last.pathname).toBe('/products/brass-kuthu-vilakku');
    expect(last.searchParams.get('variant')).toBe('LMP-KUTHU-12IN');
    expect(nav.push).not.toHaveBeenCalled();
    expect(pushState).not.toHaveBeenCalled();
  });

  it('A11Y-6 a variant change is announced in a polite status region', async () => {
    render(<ProductDetails product={detail()} />);
    await act(async () => {
      fireEvent.click(radio('12 inch'));
    });
    const expected = c.product.variantSelected('12 inch', '₹1,799', c.stock.low_stock);
    const regions = screen.getAllByRole('status');
    expect(regions.some((r) => text(r) === expected)).toBe(true);
  });

  it('Part B §5 selected variant out of stock (others in stock): the option line and "Another option…" appear', () => {
    render(<ProductDetails product={detail()} />);
    fireEvent.click(radio('9 inch'));
    expect(screen.getAllByText(c.stock.out_of_stock).length).toBeGreaterThan(0);
    expect(screen.getByText(new RegExp(c.product.optionOutOfStock.replace(/[.]/g, '\\.')))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(c.product.anotherOptionAvailable.replace(/[.]/g, '\\.')))).toBeInTheDocument();
    expect(text(document.body)).toContain('₹1,299');
  });

  it('Part B §5 whole product out of stock: "Out of stock right now. Check back soon." and a link to the category', () => {
    const only = variant({ sku: 'UTN-PANCH-1', label: '', stockStatus: 'out_of_stock', pricePaise: 45000, mrpPaise: 45000, discountPercent: null });
    render(
      <ProductDetails
        product={detail({
          name: 'Brass Panchapatra',
          variants: [only],
          defaultVariantId: only.id,
          breadcrumb: [{ slug: 'pooja-utensils', name: 'Pooja Utensils' }],
        })}
      />,
    );
    expect(screen.getByText(c.product.productOutOfStock)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Pooja Utensils/ });
    expect(link).toHaveAttribute('href', '/shop/pooja-utensils');
  });

  it('Part B §5 single variant: no variant selector', () => {
    const only = variant({ sku: 'SAM-KUM-100G', label: '100 g', pricePaise: 6000, mrpPaise: 7500 });
    render(<ProductDetails product={detail({ variants: [only], defaultVariantId: only.id })} />);
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByText(c.product.sku('SAM-KUM-100G'))).toBeInTheDocument();
  });

  it('AC-10 specifications: h2 "Specifications" and a <dl> in stored order', () => {
    const { container } = render(<ProductDetails product={detail()} />);
    expect(screen.getByRole('heading', { level: 2, name: c.product.specifications })).toBeInTheDocument();
    const dl = container.querySelector('dl');
    expect(dl).not.toBeNull();
    expect(Array.from(dl!.querySelectorAll('dt')).map((d) => text(d))).toEqual(['Material', 'Height', 'Weight']);
    expect(Array.from(dl!.querySelectorAll('dd')).map((d) => text(d))).toEqual(['Brass', '12 inch', 'Approx. 1.2 kg']);
  });

  it('Part B §5 no specifications and no description: neither section nor its heading renders', () => {
    const { container } = render(<ProductDetails product={detail({ specifications: [], description: null })} />);
    expect(screen.queryByRole('heading', { name: c.product.specifications })).toBeNull();
    expect(container.querySelector('dl')).toBeNull();
  });

  it('AC-10 shows the description', () => {
    render(<ProductDetails product={detail()} />);
    expect(screen.getByText(/A traditional brass lamp/)).toBeInTheDocument();
  });

  it('A11Y-17 no Add to cart, quantity, wishlist, rating, reviews or delivery estimate', () => {
    const { container } = render(<ProductDetails product={detail()} />);
    for (const name of OUT_OF_SCOPE.names) {
      expect(screen.queryAllByRole('button', { name })).toHaveLength(0);
      expect(screen.queryAllByRole('link', { name })).toHaveLength(0);
    }
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0);
    for (const t of OUT_OF_SCOPE.text) expect(text(container)).not.toMatch(t);
  });

  it('A11Y-8 / AC-13 no stock quantity: digits only in prices, % off, SKU, specs and option labels', () => {
    const { container } = render(<ProductDetails product={detail()} />);
    const stripped = text(container)
      .replace(/₹[\d,.]+/g, '')
      .replace(/\(\d+% off\)/g, '')
      .replace(/LMP-KUTHU-\d+IN/g, '')
      .replace(/\d+ inch/g, '')
      .replace(/1\.2 kg/g, '');
    expect(stripped).not.toMatch(/\d/);
  });

  it('A11Y-7 the variant radios are inside the details region with one checked', () => {
    const { container } = render(<ProductDetails product={detail()} />);
    const radios = within(container).getAllByRole('radio') as HTMLInputElement[];
    expect(radios.filter((r) => r.checked)).toHaveLength(1);
  });
});
