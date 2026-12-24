import Link from 'next/link';
import { ChevronLeftIcon, ChevronRightIcon } from '@/components/ui/icons';
import { toShopHref } from '@/lib/catalogue/search-params';
import { messages } from '@/lib/i18n/messages/en';
import type { ListProductsQuery } from '@/lib/validation/catalogue';
import { cn } from '@/lib/cn';

const pg = messages.catalogue.pagination;

type PaginationProps = {
  state: Partial<ListProductsQuery>;
  totalPages: number;
  /** Link for page n on lists other than /shop (04a kits and poojas); defaults to the shop URL. */
  pageHref?: (page: number) => string;
};

/** 1 … p-1 p p+1 … N (numbers shown ≥ 1024 px; "Page n of N" below). */
function pageItems(page: number, totalPages: number): Array<number | 'gap'> {
  const wanted = new Set([1, totalPages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= totalPages));
  const sorted = [...wanted].sort((a, b) => a - b);
  const out: Array<number | 'gap'> = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push('gap');
    out.push(n);
  });
  return out;
}

const item = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-control px-3 font-semibold';

/** <nav aria-label="Pagination"> (Part B §2, A11Y-12). Links keep every other URL param (toShopHref). */
export function Pagination({ state, totalPages, pageHref }: PaginationProps) {
  const page = state.page ?? 1;
  if (totalPages <= 1) return null;
  const href = (n: number) => (pageHref ? pageHref(n) : toShopHref(state, { page: n }));

  return (
    <nav aria-label={pg.label} className="flex justify-center">
      <ul className="flex flex-wrap items-center justify-center gap-1">
        <li>
          {page > 1 ? (
            <Link href={href(page - 1)} className={cn(item, 'text-maroon-700 hover:bg-maroon-50')}>
              <ChevronLeftIcon width={18} height={18} />
              <span>{pg.previous}</span>
            </Link>
          ) : (
            <span aria-disabled="true" className={cn(item, 'text-ink-600')}>
              <ChevronLeftIcon width={18} height={18} />
              <span>{pg.previous}</span>
            </span>
          )}
        </li>
        {pageItems(page, totalPages).map((n, i) =>
          n === 'gap' ? (
            <li key={`gap-${i}`} aria-hidden="true" className="hidden px-1 text-ink-600 lg:block">
              …
            </li>
          ) : (
            <li key={n} className="hidden lg:block">
              {n === page ? (
                <span aria-current="page" className={cn(item, 'bg-maroon-700 text-white')}>
                  {n}
                </span>
              ) : (
                <Link href={href(n)} className={cn(item, 'text-maroon-700 hover:bg-maroon-50')}>
                  {n}
                </Link>
              )}
            </li>
          ),
        )}
        <li className="px-2 text-small text-ink-600 lg:hidden">{pg.pageOf(page, totalPages)}</li>
        <li>
          {page < totalPages ? (
            <Link href={href(page + 1)} className={cn(item, 'text-maroon-700 hover:bg-maroon-50')}>
              <span>{pg.next}</span>
              <ChevronRightIcon width={18} height={18} />
            </Link>
          ) : (
            <span aria-disabled="true" className={cn(item, 'text-ink-600')}>
              <span>{pg.next}</span>
              <ChevronRightIcon width={18} height={18} />
            </span>
          )}
        </li>
      </ul>
    </nav>
  );
}
