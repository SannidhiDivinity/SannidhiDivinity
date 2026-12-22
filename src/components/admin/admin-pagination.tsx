// Pagination for admin lists (03a spec Part B §3, §8, §10): the 02 look, with links built by the caller so every
// other URL param is kept. <nav aria-label="Pagination">.
import Link from 'next/link';
import { ChevronLeftIcon, ChevronRightIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

const pg = messages.catalogue.pagination;
const item = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-control px-3 font-semibold';

export function AdminPagination({ page, totalPages, hrefFor }: { page: number; totalPages: number; hrefFor: (page: number) => string }) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label={pg.label} className="flex justify-center">
      <ul className="flex flex-wrap items-center justify-center gap-1">
        <li>
          {page > 1 ? (
            <Link href={hrefFor(page - 1)} className={cn(item, 'text-maroon-700 hover:bg-maroon-50')}>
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
        <li className="px-2 text-small text-ink-600">{pg.pageOf(page, totalPages)}</li>
        <li>
          {page < totalPages ? (
            <Link href={hrefFor(page + 1)} className={cn(item, 'text-maroon-700 hover:bg-maroon-50')}>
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
