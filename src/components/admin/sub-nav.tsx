// Shared sub-nav (03b spec Part B §1, §2 SubNav; A11Y-17): a nav landmark of links (never ARIA tabs), the current one
// with aria-current="page". It renders the 03a CatalogueSubnav markup exactly; CatalogueSubnav, the inventory sub-nav
// and the variant stock nav all go through it.
import Link from 'next/link';
import { cn } from '@/lib/cn';

/** The 03a sub-nav link style (also exported from catalogue-subnav for 03a callers). */
export const subnavLink = (current: boolean) =>
  cn(
    'flex min-h-12 items-center justify-center border-b-2 px-4 text-center font-semibold',
    current ? 'border-maroon-700 bg-maroon-50 text-maroon-700' : 'border-transparent text-ink-900 hover:bg-maroon-50 hover:text-maroon-700',
  );

export type SubNavItem = { key: string; href: string; label: string; ariaLabel?: string };

const GRID: Record<2 | 3, string> = {
  2: 'grid grid-cols-2 gap-1 border-b border-line-soft sm:flex',
  3: 'grid grid-cols-3 gap-1 border-b border-line-soft sm:flex',
};

export function SubNav({ label, items, current, columns }: { label: string; items: SubNavItem[]; current: string; columns: 2 | 3 }) {
  return (
    <nav aria-label={label}>
      <ul className={GRID[columns]}>
        {items.map((item) => (
          <li key={item.key}>
            <Link
              href={item.href}
              aria-label={item.ariaLabel}
              aria-current={item.key === current ? 'page' : undefined}
              className={subnavLink(item.key === current)}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
