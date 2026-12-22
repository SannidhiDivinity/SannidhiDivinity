import Link from 'next/link';
import { CloseIcon } from '@/components/ui/icons';
import { formatPaise } from '@/lib/catalogue/money';
import { toShopHref } from '@/lib/catalogue/search-params';
import { messages } from '@/lib/i18n/messages/en';
import type { ListProductsQuery } from '@/lib/validation/catalogue';

const f = messages.catalogue.filters;

type Chip = { label: string; href: string };

/**
 * Filters set inside the drawer (price, in stock) for "Filters (n)". The category is the page itself (C4), and
 * q and sort are not filters.
 */
export function activeFilterCount(state: Partial<ListProductsQuery>): number {
  return (state.minPricePaise !== undefined || state.maxPricePaise !== undefined ? 1 : 0) + (state.inStock ? 1 : 0);
}

function priceLabel(min: number | undefined, max: number | undefined): string {
  if (min !== undefined && max !== undefined) return f.priceRange(formatPaise(min), formatPaise(max));
  if (min !== undefined) return f.priceFrom(formatPaise(min));
  return f.priceUpTo(formatPaise(max ?? 0));
}

/**
 * Removable chips for the active filters (Part B §2/§4). Each chip is a link that drops only that filter
 * (works without JavaScript), named "Remove filter: <chip>"; "Clear all" keeps the search.
 */
export function ActiveFilterChips({ state, categoryName }: { state: Partial<ListProductsQuery>; categoryName?: string }) {
  const chips: Chip[] = [];
  if (state.category && categoryName) chips.push({ label: categoryName, href: toShopHref(state, { category: undefined }) });
  if (state.minPricePaise !== undefined || state.maxPricePaise !== undefined) {
    chips.push({
      label: priceLabel(state.minPricePaise, state.maxPricePaise),
      href: toShopHref(state, { minPricePaise: undefined, maxPricePaise: undefined }),
    });
  }
  if (state.inStock) chips.push({ label: f.inStockOnly, href: toShopHref(state, { inStock: undefined }) });
  if (chips.length === 0) return null;

  return (
    <ul className="flex flex-wrap items-center gap-2">
      {chips.map((chip) => (
        <li key={chip.label}>
          <Link
            href={chip.href}
            scroll={false}
            aria-label={f.removeFilter(chip.label)}
            className="inline-flex min-h-11 items-center gap-1 rounded-full border border-line-strong bg-white py-1 pr-2 pl-3 text-small font-semibold text-ink-900 hover:border-maroon-700 hover:text-maroon-700"
          >
            <span>{chip.label}</span>
            <CloseIcon width={16} height={16} />
          </Link>
        </li>
      ))}
      <li>
        <Link
          href={toShopHref({ q: state.q, sort: state.sort }, { page: 1 })}
          scroll={false}
          className="inline-flex min-h-11 items-center px-2 text-small font-semibold text-maroon-700 underline underline-offset-4"
        >
          {f.clearAll}
        </Link>
      </li>
    </ul>
  );
}
