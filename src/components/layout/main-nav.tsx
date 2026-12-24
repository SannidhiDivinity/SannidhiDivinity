import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { NavItem } from './nav-items';

type MainNavProps = { layout: 'inline' | 'stacked'; currentPath?: string; items: NavItem[] };

/** <nav aria-label="Main">: inline row ≥ 1024 px, stacked list inside the Menu drawer below. */
export function MainNav({ layout, currentPath, items }: MainNavProps) {
  const inline = layout === 'inline';
  return (
    <nav aria-label={messages.header.mainNavLabel}>
      <ul className={cn(inline ? 'flex flex-wrap items-center justify-center gap-x-2 gap-y-1' : 'flex flex-col')}>
        {items.map((item) => {
          const current = item.href !== undefined && item.href === currentPath;
          const itemClass = cn(
            'flex min-h-11 items-center font-semibold',
            inline ? 'gap-1 px-1 text-small' : 'gap-2 border-b border-line-soft px-4 py-2',
          );
          return (
            <li key={item.label}>
              {item.href ? (
                <Link
                  href={item.href}
                  aria-current={current ? 'page' : undefined}
                  className={cn(
                    itemClass,
                    current
                      ? 'text-maroon-700 underline decoration-2 underline-offset-8'
                      : 'text-ink-900 hover:text-maroon-700',
                  )}
                >
                  {item.label}
                </Link>
              ) : (
                <span className={cn(itemClass, 'text-ink-600')}>
                  {item.label}
                  <Badge className={inline ? 'px-1.5' : undefined}>{messages.common.comingSoon}</Badge>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
