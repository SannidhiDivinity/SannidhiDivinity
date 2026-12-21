// 02 step 12 — ActiveFilterChips (spec Part B §2/§4, A11Y-5, AC-4, C4).
// Contract: '@/components/catalogue/active-filter-chips' exports `ActiveFilterChips(props)`:
//   { state: Partial<ListProductsQuery>; categoryName?: string }
// - One chip per active filter: category (visible text = categoryName, when state.category is set),
//   price (min and/or max, text shows the rupee amounts, e.g. "₹100–₹2,000"), and "In stock only".
//   q and sort are not filters (no chip).
// - Each chip's remove control is a link (works without JS; a button is also accepted) named
//   "Remove filter: <chip text>" whose target drops only that filter and resets page:
//   category → `/shop` keeping the rest; price → no min/max; in stock → no in_stock.
// - "Clear all" link → the listing without category/min/max/in_stock (q kept).
// - No active filters → renders nothing (no "Clear all").
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ActiveFilterChips } from '@/components/catalogue/active-filter-chips';
import { messages } from '@/lib/i18n/messages/en';

const f = messages.catalogue.filters;
const STATE = { category: 'lamps-diyas', q: 'diya', minPricePaise: 10000, maxPricePaise: 200000, inStock: true, sort: 'newest' as const, page: 2 };

function remover(name: string | RegExp): HTMLElement {
  const all = [...screen.queryAllByRole('link', { name }), ...screen.queryAllByRole('button', { name })];
  expect(all, String(name)).toHaveLength(1);
  return all[0];
}
const url = (el: HTMLElement) => new URL(el.getAttribute('href') ?? '', 'http://placeholder.test');

describe('ActiveFilterChips', () => {
  it('A11Y-5 the category chip shows its name and the remove control is "Remove filter: Lamps & Diyas"', () => {
    render(<ActiveFilterChips state={STATE} categoryName="Lamps & Diyas" />);
    expect(screen.getAllByText('Lamps & Diyas').length).toBeGreaterThan(0);
    const r = remover(f.removeFilter('Lamps & Diyas'));
    if (r.tagName === 'A') {
      const u = url(r);
      expect(u.pathname).toBe('/shop');
      expect(u.searchParams.get('q')).toBe('diya');
      expect(u.searchParams.get('in_stock')).toBe('1');
      expect(u.searchParams.get('min')).toBe('100');
      expect(u.searchParams.has('page')).toBe(false);
    }
  });

  it('A11Y-5 "In stock only" chip removes only in_stock', () => {
    render(<ActiveFilterChips state={STATE} categoryName="Lamps & Diyas" />);
    const r = remover(f.removeFilter(f.inStockOnly));
    if (r.tagName === 'A') {
      const u = url(r);
      expect(u.pathname).toBe('/shop/lamps-diyas');
      expect(u.searchParams.has('in_stock')).toBe(false);
      expect(u.searchParams.get('max')).toBe('2000');
      expect(u.searchParams.has('page')).toBe(false);
    }
  });

  it('A11Y-5 the price chip shows the rupee amounts and removes min and max', () => {
    render(<ActiveFilterChips state={STATE} categoryName="Lamps & Diyas" />);
    const r = remover(/^Remove filter: .*₹100.*₹2,000/);
    if (r.tagName === 'A') {
      const u = url(r);
      expect(u.searchParams.has('min')).toBe(false);
      expect(u.searchParams.has('max')).toBe(false);
      expect(u.searchParams.get('in_stock')).toBe('1');
    }
  });

  it('A11Y-5 every remove control is named "Remove filter: …"; q and sort get no chip', () => {
    render(<ActiveFilterChips state={STATE} categoryName="Lamps & Diyas" />);
    const removers = [...screen.queryAllByRole('link', { name: /^Remove filter: / }), ...screen.queryAllByRole('button', { name: /^Remove filter: / })];
    expect(removers).toHaveLength(3);
    expect(screen.queryByRole('link', { name: /Remove filter: .*diya/ })).toBeNull();
  });

  it('AC-4 "Clear all" drops category, price and in-stock but keeps the search', () => {
    render(<ActiveFilterChips state={STATE} categoryName="Lamps & Diyas" />);
    const clear = screen.getByRole('link', { name: f.clearAll });
    const u = url(clear);
    expect(u.pathname).toBe('/shop');
    expect(u.searchParams.get('q')).toBe('diya');
    for (const k of ['min', 'max', 'in_stock', 'page']) expect(u.searchParams.has(k), k).toBe(false);
  });

  it('Part B §4 no active filters: nothing is rendered', () => {
    const { container } = render(<ActiveFilterChips state={{ q: 'diya', sort: 'newest', page: 1 }} />);
    expect(container.textContent?.trim()).toBe('');
    expect(screen.queryByRole('link', { name: f.clearAll })).toBeNull();
  });
});
