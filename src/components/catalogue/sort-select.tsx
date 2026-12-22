'use client';

import { useId, useState } from 'react';
import { defaultSort, toShopHref } from '@/lib/catalogue/search-params';
import { messages } from '@/lib/i18n/messages/en';
import type { CatalogueSort, ListProductsQuery } from '@/lib/validation/catalogue';
import { useListingNavigate } from './listing-busy';

const s = messages.catalogue.sort;
const BASE_SORTS: CatalogueSort[] = ['popular', 'price_asc', 'price_desc', 'newest'];

/**
 * Native "Sort by" select (Part B §2, AC-5, C2). Changing it navigates on the client (page reset, filters kept);
 * without JavaScript the <noscript> "Sort" button submits the surrounding GET form.
 */
export function SortSelect({ state }: { state: Partial<ListProductsQuery> }) {
  const navigate = useListingNavigate();
  const id = useId();
  const sorts: CatalogueSort[] = state.q ? ['relevance', ...BASE_SORTS] : BASE_SORTS;
  const value = state.sort ?? defaultSort(state.q);
  const action = state.category ? `/shop/${state.category}` : '/shop';
  // Show the choice at once; the server's sort replaces it when the URL changes (Back, links).
  const [shown, setShown] = useState(value);
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setShown(value);
  }

  return (
    <form action={action} method="get" className="flex items-center gap-2">
      {state.q ? <input type="hidden" name="q" value={state.q} /> : null}
      {state.minPricePaise !== undefined ? <input type="hidden" name="min" value={Math.floor(state.minPricePaise / 100)} /> : null}
      {state.maxPricePaise !== undefined ? <input type="hidden" name="max" value={Math.floor(state.maxPricePaise / 100)} /> : null}
      {state.inStock ? <input type="hidden" name="in_stock" value="1" /> : null}
      <label htmlFor={id} className="inline-flex min-h-11 shrink-0 items-center text-small font-semibold text-ink-900">
        {s.label}
      </label>
      <select
        id={id}
        name="sort"
        value={shown}
        onChange={(e) => {
          const sort = e.target.value as CatalogueSort;
          e.currentTarget.focus(); // A11Y-6: focus stays on the control that changed
          setShown(sort);
          navigate(toShopHref(state, { sort }), { scroll: false });
        }}
        className="min-h-12 w-full min-w-0 rounded-control border border-line-strong bg-white px-3 text-body text-ink-900 lg:min-h-11 lg:w-auto"
      >
        {sorts.map((key) => (
          <option key={key} value={key}>
            {s.options[key]}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="min-h-11 rounded-control border border-line-strong bg-white px-3 font-semibold text-maroon-700">
          {s.submit}
        </button>
      </noscript>
    </form>
  );
}
