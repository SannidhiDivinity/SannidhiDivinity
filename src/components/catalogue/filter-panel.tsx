'use client';

import Link from 'next/link';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { AlertIcon } from '@/components/ui/icons';
import { toShopHref } from '@/lib/catalogue/search-params';
import { messages } from '@/lib/i18n/messages/en';
import type { FacetCategory, ListMeta, ListProductsQuery } from '@/lib/validation/catalogue';
import { cn } from '@/lib/cn';
import { useListingNavigate } from './listing-busy';

const f = messages.catalogue.filters;

type FilterPanelProps = {
  state: ListProductsQuery;
  facets: ListMeta['facets'];
  /** Desktop side panel: the in-stock checkbox applies as soon as it changes. The drawer applies on "Show N products". */
  applyOnChange?: boolean;
};

type Errors = { message: string; min: boolean; max: boolean } | null;

/** R2 fixed presets (whole rupees). */
const PRESETS: Array<{ label: string; min?: number; max?: number }> = [
  { label: f.presets.under100, max: 99 },
  { label: f.presets.from100To500, min: 100, max: 500 },
  { label: f.presets.from500To2000, min: 500, max: 2000 },
  { label: f.presets.over2000, min: 2000 },
];

const rupees = (paise: number | undefined) => (paise === undefined ? '' : String(Math.floor(paise / 100)));
const WHOLE = /^\d+$/;

function validate(min: string, max: string): Errors {
  const badMin = min !== '' && !WHOLE.test(min);
  const badMax = max !== '' && !WHOLE.test(max);
  if (badMin || badMax) return { message: f.errors.wholeRupees, min: badMin, max: badMax };
  if (min !== '' && max !== '' && Number(min) > Number(max)) return { message: f.errors.minAboveMax, min: false, max: true };
  return null;
}

function FacetList({ items, state }: { items: FacetCategory[]; state: ListProductsQuery }) {
  const tops = items.filter((i) => i.parentSlug === null && i.count > 0);
  const childrenOf = (slug: string) => items.filter((i) => i.parentSlug === slug && i.count > 0);
  const link = (item: FacetCategory, child: boolean) => {
    const current = state.category === item.slug;
    return (
      <Link
        href={toShopHref(state, { category: item.slug })}
        aria-current={current ? 'true' : undefined}
        className={cn(
          'flex min-h-11 items-center rounded-control px-2 text-small hover:bg-maroon-50 hover:text-maroon-700',
          child && 'pl-6',
          current ? 'font-semibold text-maroon-700' : 'text-ink-900',
        )}
      >
        {f.facetLabel(item.name, item.count)}
      </Link>
    );
  };
  return (
    <ul className="flex flex-col">
      {tops.map((top) => {
        const kids = childrenOf(top.slug);
        return (
          <li key={top.slug}>
            {link(top, false)}
            {kids.length > 0 ? (
              <ul>
                {kids.map((k) => (
                  <li key={k.slug}>{link(k, true)}</li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

const legendClass = 'mb-1 font-semibold text-ink-900';
const inputClass =
  'min-h-11 w-full min-w-0 rounded-control border border-line-strong bg-white px-3 text-body text-ink-900 aria-invalid:border-error';

/**
 * Listing filters (Part B §2/§4; C3, C4, R2). Category facets are links (one category = the URL path).
 * Price + availability are one GET form to the listing path, so they work without JavaScript; with JavaScript the
 * form is checked first (whole rupees, min ≤ max) and then navigates on the client.
 */
export function FilterPanel({ state, facets, applyOnChange = false }: FilterPanelProps) {
  const navigate = useListingNavigate();
  const ids = useId();
  const errorId = `${ids}-price-error`;
  const sig = `${state.category ?? ''}|${state.minPricePaise ?? ''}|${state.maxPricePaise ?? ''}|${state.inStock ? 1 : 0}`;
  const [seen, setSeen] = useState(sig);
  const [min, setMin] = useState(rupees(state.minPricePaise));
  const [max, setMax] = useState(rupees(state.maxPricePaise));
  const [inStock, setInStock] = useState(state.inStock === true);
  const [errors, setErrors] = useState<Errors>(null);
  if (seen !== sig) {
    // The URL changed (chip removed, Back, preset): show the new state.
    setSeen(sig);
    setMin(rupees(state.minPricePaise));
    setMax(rupees(state.maxPricePaise));
    setInStock(state.inStock === true);
    setErrors(null);
  }

  const action = state.category ? `/shop/${state.category}` : '/shop';
  const base = { category: state.category, q: state.q, sort: state.sort };

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const minText = min.trim();
    const maxText = max.trim();
    const found = validate(minText, maxText);
    form.dataset.valid = found ? 'false' : 'true';
    setErrors(found);
    if (found) {
      const first = form.querySelector<HTMLInputElement>(found.min ? 'input[name="min"]' : 'input[name="max"]');
      first?.focus();
      return;
    }
    navigate(
      toShopHref(base, {
        minPricePaise: minText === '' ? undefined : Number(minText) * 100,
        maxPricePaise: maxText === '' ? undefined : Number(maxText) * 100,
        inStock: inStock || undefined,
      }),
      { scroll: false },
    );
  }

  function onStockChange(checked: boolean) {
    setInStock(checked);
    if (applyOnChange) navigate(toShopHref(state, { inStock: checked || undefined }), { scroll: false });
  }

  return (
    <div className="flex flex-col gap-5">
      <fieldset>
        <legend className={legendClass}>{f.category}</legend>
        <FacetList items={facets.categories} state={state} />
      </fieldset>

      <form action={action} method="get" noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        {state.q ? <input type="hidden" name="q" value={state.q} /> : null}
        {state.sort ? <input type="hidden" name="sort" value={state.sort} /> : null}

        <fieldset className="flex flex-col gap-3">
          <legend className={legendClass}>{f.price}</legend>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${ids}-min`} className="text-small text-ink-900">
                {f.minPrice}
              </label>
              <input
                id={`${ids}-min`}
                name="min"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={min}
                onChange={(e) => setMin(e.target.value)}
                aria-invalid={errors?.min ? true : undefined}
                aria-describedby={errors?.min ? errorId : undefined}
                className={inputClass}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${ids}-max`} className="text-small text-ink-900">
                {f.maxPrice}
              </label>
              <input
                id={`${ids}-max`}
                name="max"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={max}
                onChange={(e) => setMax(e.target.value)}
                aria-invalid={errors?.max ? true : undefined}
                aria-describedby={errors?.max ? errorId : undefined}
                className={inputClass}
              />
            </div>
          </div>
          {errors ? (
            <p className="flex items-start gap-1 text-small text-error">
              <AlertIcon width={18} height={18} className="mt-0.5 shrink-0" />
              <span id={errorId}>{errors.message}</span>
            </p>
          ) : null}
          <ul className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <li key={p.label}>
                <Link
                  href={toShopHref(state, {
                    minPricePaise: p.min === undefined ? undefined : p.min * 100,
                    maxPricePaise: p.max === undefined ? undefined : p.max * 100,
                  })}
                  className="inline-flex min-h-11 items-center rounded-full border border-line-strong bg-white px-3 text-small text-ink-900 hover:border-maroon-700 hover:text-maroon-700"
                >
                  {p.label}
                </Link>
              </li>
            ))}
          </ul>
          <Button type="submit" variant="secondary" className="self-start">
            {f.apply}
          </Button>
        </fieldset>

        <fieldset>
          <legend className={legendClass}>{f.availability}</legend>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-ink-900">
            <input
              type="checkbox"
              name="in_stock"
              value="1"
              checked={inStock}
              onChange={(e) => onStockChange(e.target.checked)}
              className="size-5 shrink-0 accent-maroon-700"
            />
            {f.inStockOnly}
          </label>
        </fieldset>
      </form>
    </div>
  );
}
