// 02 step 12 — SortSelect (spec Part B §2/§6, A11Y-5, A11Y-6, AC-5, C2).
// Contract: '@/components/catalogue/sort-select' exports `SortSelect({ state }: { state: Partial<ListProductsQuery> })`
// (client component).
// - A native <select name="sort"> with the visible label "Sort by"; option values are the sort enum values and
//   option text comes from messages.catalogue.sort.options, in this order:
//   with q: relevance ("Best match"), popular, price_asc, price_desc, newest; without q: popular, price_asc,
//   price_desc, newest ("Best match" absent, C2).
// - Selected = state.sort, else the default (relevance with q, else popular).
// - Changing it navigates with `useRouter().push(toShopHref(state, { sort }))` (page reset, other params kept).
//   Without JS a <noscript> "Sort" submit button is used (A11Y-18, e2e only: React does not render noscript
//   children on the client).
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toShopHref } from '@/lib/catalogue/search-params';
import { messages } from '@/lib/i18n/messages/en';

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => nav,
  usePathname: () => '/shop',
  useSearchParams: () => new URLSearchParams(),
}));

import { SortSelect } from '@/components/catalogue/sort-select';

const s = messages.catalogue.sort;
const select = () => screen.getByLabelText(s.label) as HTMLSelectElement;
const options = () => Array.from(select().options).map((o) => [o.value, o.textContent?.trim()]);

beforeEach(() => nav.push.mockReset());

describe('SortSelect', () => {
  it('A11Y-5 a native select labelled "Sort by", named "sort"', () => {
    render(<SortSelect state={{ page: 1 }} />);
    expect(select().tagName).toBe('SELECT');
    expect(select().name).toBe('sort');
  });

  it('AC-5 / C2 without q: Popularity, Price low→high, Price high→low, Newest; no "Best match"; popular selected', () => {
    render(<SortSelect state={{ page: 1 }} />);
    expect(options()).toEqual([
      ['popular', s.options.popular],
      ['price_asc', s.options.price_asc],
      ['price_desc', s.options.price_desc],
      ['newest', s.options.newest],
    ]);
    expect(select().value).toBe('popular');
  });

  it('C2 with q: "Best match" comes first and is the default', () => {
    render(<SortSelect state={{ q: 'kumkum', page: 1 }} />);
    expect(options()[0]).toEqual(['relevance', s.options.relevance]);
    expect(options()).toHaveLength(5);
    expect(select().value).toBe('relevance');
  });

  it('AC-5 shows the current sort', () => {
    render(<SortSelect state={{ sort: 'price_desc', page: 1 }} />);
    expect(select().value).toBe('price_desc');
  });

  it('AC-4 / AC-5 changing the sort navigates to toShopHref(state, { sort }) (page reset, filters kept)', () => {
    const state = { category: 'pooja-samagri', inStock: true, minPricePaise: 10000, page: 2 };
    render(<SortSelect state={state} />);
    fireEvent.change(select(), { target: { value: 'price_asc' } });
    expect(nav.push).toHaveBeenCalledTimes(1);
    const href = String(nav.push.mock.calls[0][0]);
    expect(href).toBe(toShopHref(state, { sort: 'price_asc' }));
    expect(href).toBe('/shop/pooja-samagri?min=100&in_stock=1&sort=price_asc');
  });

  it('A11Y-6 focus stays on the select after a change', () => {
    render(<SortSelect state={{ page: 1 }} />);
    select().focus();
    fireEvent.change(select(), { target: { value: 'newest' } });
    expect(select()).toHaveFocus();
  });
});
