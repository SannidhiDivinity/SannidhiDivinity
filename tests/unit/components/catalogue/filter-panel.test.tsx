// 02 step 12 — FilterPanel (spec Part B §2/§4, AC-4, A11Y-5, C3, C4, R2).
// Contract: '@/components/catalogue/filter-panel' exports `FilterPanel(props)` (client component):
//   { state: ListProductsQuery; facets: ListMeta['facets'] }
// - Three <fieldset>s with <legend> "Category", "Price", "Availability" (A11Y-5).
// - Category (C4: one category = the URL path): each facet entry is a LINK named "<Name> (<count>)"
//   (messages.catalogue.filters.facetLabel), href = toShopHref(state, { category: slug }) — so it goes to
//   /shop/<slug>, keeps q, min, max, in_stock and sort, and drops page. No category checkboxes.
// - Price + Availability are one GET <form> (works without JS) whose action is the current listing path
//   (`/shop` or `/shop/<category>`): number inputs labelled "Min price (₹)" (name "min") and "Max price (₹)"
//   (name "max"), inputmode="numeric", prefilled in whole rupees; checkbox "In stock only" (name "in_stock",
//   value "1", checked when state.inStock); hidden inputs carry q and sort when set; an "Apply" submit button.
// - R2 fixed presets as links: "Under ₹100" (max 99 or 100, no min), "₹100–₹500" (min=100&max=500),
//   "₹500–₹2,000" (min=500&max=2000), "Over ₹2,000" (min 2000 or 2001, no max); each keeps q/in_stock/category.
// - Client check on submit: min > max → the form is not submitted (preventDefault), the inline error
//   "Enter a minimum price lower than the maximum." appears and the max (or min) input gets aria-invalid="true"
//   with aria-describedby pointing at the error. Non-whole-rupee text → "Enter a price in whole rupees, like 500.".
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toShopHref } from '@/lib/catalogue/search-params';
import { messages } from '@/lib/i18n/messages/en';
import type { ListProductsQuery } from '@/lib/validation/catalogue';
import { facets } from '../../../fixtures/catalogue-dtos';

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => nav,
  usePathname: () => '/shop',
  useSearchParams: () => new URLSearchParams(),
}));

import { FilterPanel } from '@/components/catalogue/filter-panel';

const f = messages.catalogue.filters;
const BASE: ListProductsQuery = { page: 3, pageSize: 24, q: 'diya', inStock: true, sort: 'price_asc', minPricePaise: 10000 };

beforeEach(() => {
  nav.push.mockReset();
  nav.replace.mockReset();
});

function group(name: string) {
  return screen.getByRole('group', { name });
}
function params(href: string | null) {
  return new URL(href ?? '', 'http://placeholder.test');
}

describe('FilterPanel', () => {
  it('A11Y-5 the groups are fieldsets with legends Category, Price, Availability', () => {
    render(<FilterPanel state={BASE} facets={facets()} />);
    for (const name of [f.category, f.price, f.availability]) {
      const g = group(name);
      expect(g.tagName).toBe('FIELDSET');
      expect(g.querySelector('legend')?.textContent).toContain(name);
    }
  });

  it('C4 / A11Y-5 category facets are links named "<Category> (<n>)", not checkboxes', () => {
    render(<FilterPanel state={BASE} facets={facets()} />);
    const g = group(f.category);
    expect(within(g).queryAllByRole('checkbox')).toHaveLength(0);
    expect(within(g).getByRole('link', { name: f.facetLabel('Lamps & Diyas', 5) })).toBeInTheDocument();
    expect(within(g).getByRole('link', { name: f.facetLabel('Brass Lamps', 2) })).toBeInTheDocument();
    expect(within(g).getByRole('link', { name: f.facetLabel('Pooja Samagri', 26) })).toBeInTheDocument();
  });

  it('C4 / AC-4 a facet link goes to /shop/<slug>, keeps the other filters and drops page', () => {
    render(<FilterPanel state={BASE} facets={facets()} />);
    const link = within(group(f.category)).getByRole('link', { name: f.facetLabel('Pooja Samagri', 26) });
    expect(link).toHaveAttribute('href', toShopHref(BASE, { category: 'pooja-samagri' }));
    const u = params(link.getAttribute('href'));
    expect(u.pathname).toBe('/shop/pooja-samagri');
    expect(u.searchParams.get('q')).toBe('diya');
    expect(u.searchParams.get('in_stock')).toBe('1');
    expect(u.searchParams.get('min')).toBe('100');
    expect(u.searchParams.get('sort')).toBe('price_asc');
    expect(u.searchParams.has('page')).toBe(false);
  });

  it('A11Y-5 price inputs and the in-stock checkbox are labelled and named for the URL (C3)', () => {
    render(<FilterPanel state={BASE} facets={facets()} />);
    const min = screen.getByLabelText(f.minPrice) as HTMLInputElement;
    const max = screen.getByLabelText(f.maxPrice) as HTMLInputElement;
    const stock = screen.getByLabelText(f.inStockOnly) as HTMLInputElement;
    expect(min.name).toBe('min');
    expect(max.name).toBe('max');
    expect(min.getAttribute('inputmode')).toBe('numeric');
    expect(max.getAttribute('inputmode')).toBe('numeric');
    expect(min.value).toBe('100');
    expect(max.value).toBe('');
    expect(stock.type).toBe('checkbox');
    expect(stock.name).toBe('in_stock');
    expect(stock.value).toBe('1');
    expect(stock.checked).toBe(true);
    expect(group(f.availability).contains(stock)).toBe(true);
    expect(group(f.price).contains(min)).toBe(true);
  });

  it('A11Y-18 price and availability are a GET form to the listing path that carries q and sort', () => {
    render(<FilterPanel state={{ ...BASE, category: 'lamps-diyas' }} facets={facets()} />);
    const form = (screen.getByLabelText(f.minPrice) as HTMLInputElement).form!;
    expect(form).not.toBeNull();
    expect((form.getAttribute('method') ?? 'get').toLowerCase()).toBe('get');
    expect(form.getAttribute('action')).toBe('/shop/lamps-diyas');
    expect(form.contains(screen.getByLabelText(f.inStockOnly))).toBe(true);
    const hidden = Object.fromEntries(
      Array.from(form.querySelectorAll('input[type="hidden"]')).map((i) => [(i as HTMLInputElement).name, (i as HTMLInputElement).value]),
    );
    expect(hidden.q).toBe('diya');
    expect(hidden.sort).toBe('price_asc');
    expect(hidden.page).toBeUndefined();
    expect(within(form).getByRole('button', { name: f.apply })).toHaveAttribute('type', 'submit');
  });

  it('R2 the four price presets are links with the agreed ranges, keeping the other filters', () => {
    render(<FilterPanel state={{ ...BASE, minPricePaise: undefined }} facets={facets()} />);
    const g = group(f.price);
    const href = (name: string) => params(within(g).getByRole('link', { name }).getAttribute('href'));
    const under = href(f.presets.under100);
    expect(under.searchParams.has('min')).toBe(false);
    expect(['99', '100']).toContain(under.searchParams.get('max'));
    const a = href(f.presets.from100To500);
    expect([a.searchParams.get('min'), a.searchParams.get('max')]).toEqual(['100', '500']);
    const b = href(f.presets.from500To2000);
    expect([b.searchParams.get('min'), b.searchParams.get('max')]).toEqual(['500', '2000']);
    const over = href(f.presets.over2000);
    expect(['2000', '2001']).toContain(over.searchParams.get('min'));
    expect(over.searchParams.has('max')).toBe(false);
    for (const u of [under, a, b, over]) {
      expect(u.pathname).toBe('/shop');
      expect(u.searchParams.get('q')).toBe('diya');
      expect(u.searchParams.get('in_stock')).toBe('1');
      expect(u.searchParams.has('page')).toBe(false);
    }
  });

  it('Part B §4 min above max: not submitted, inline error, field marked invalid and described', () => {
    render(<FilterPanel state={{ ...BASE, minPricePaise: undefined }} facets={facets()} />);
    const min = screen.getByLabelText(f.minPrice) as HTMLInputElement;
    const max = screen.getByLabelText(f.maxPrice) as HTMLInputElement;
    fireEvent.change(min, { target: { value: '900' } });
    fireEvent.change(max, { target: { value: '100' } });
    const submitted = fireEvent.submit(min.form!);
    expect(submitted, 'submit default prevented').toBe(false);
    const error = screen.getByText(f.errors.minAboveMax);
    const invalid = [min, max].filter((i) => i.getAttribute('aria-invalid') === 'true');
    expect(invalid.length).toBeGreaterThan(0);
    for (const i of invalid) expect(i.getAttribute('aria-describedby') ?? '').toContain(error.id || error.closest('[id]')!.id);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('Part B §4 a price that is not whole rupees shows "Enter a price in whole rupees, like 500."', () => {
    render(<FilterPanel state={{ ...BASE, minPricePaise: undefined }} facets={facets()} />);
    const min = screen.getByLabelText(f.minPrice) as HTMLInputElement;
    fireEvent.change(min, { target: { value: '12.5' } });
    expect(fireEvent.submit(min.form!)).toBe(false);
    expect(screen.getByText(f.errors.wholeRupees)).toBeInTheDocument();
    expect(min).toHaveAttribute('aria-invalid', 'true');
  });

  it('AC-4 valid prices are not blocked and show no error', () => {
    render(<FilterPanel state={{ ...BASE, minPricePaise: undefined }} facets={facets()} />);
    const min = screen.getByLabelText(f.minPrice) as HTMLInputElement;
    const max = screen.getByLabelText(f.maxPrice) as HTMLInputElement;
    fireEvent.change(min, { target: { value: '100' } });
    fireEvent.change(max, { target: { value: '2000' } });
    fireEvent.submit(min.form!);
    expect(screen.queryByText(f.errors.minAboveMax)).toBeNull();
    expect(screen.queryByText(f.errors.wholeRupees)).toBeNull();
    expect(min.getAttribute('aria-invalid') ?? 'false').toBe('false');
  });
});
