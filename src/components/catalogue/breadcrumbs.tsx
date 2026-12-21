import Link from 'next/link';
import { ChevronLeftIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

export type Crumb = { label: string; href?: string };

/**
 * <nav aria-label="Breadcrumb"> (Part B §2, A11Y-12, C9). Full trail from 1024 px; below, only the parent crumb
 * shows, as a "‹ <parent>" back link, to save width. The last crumb is the current page (aria-current, no link).
 */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  let parentIndex = -1;
  for (let i = items.length - 2; i >= 0; i--) {
    if (items[i].href) {
      parentIndex = i;
      break;
    }
  }
  return (
    <nav aria-label={messages.catalogue.breadcrumb.label} className="text-small">
      <ol className="flex flex-wrap items-center gap-x-2">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          const isParent = i === parentIndex;
          return (
            <li key={`${item.label}-${i}`} className={cn('items-center gap-2', isParent ? 'flex' : 'hidden lg:flex')}>
              {i > 0 ? (
                <span aria-hidden="true" className="hidden text-ink-600 lg:inline">
                  ›
                </span>
              ) : null}
              {last || !item.href ? (
                <span aria-current={last ? 'page' : undefined} className="text-ink-900">
                  {item.label}
                </span>
              ) : (
                <Link
                  href={item.href}
                  className={cn(
                    'inline-flex min-h-11 items-center gap-1 hover:text-maroon-700 hover:underline',
                    isParent ? 'font-semibold text-maroon-700 lg:font-normal lg:text-ink-600' : 'text-ink-600',
                  )}
                >
                  {isParent ? <ChevronLeftIcon width={16} height={16} className="lg:hidden" /> : null}
                  {item.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
