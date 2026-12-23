import Link from 'next/link';
import { messages } from '@/lib/i18n/messages/en';
import type { PoojaTypeDto } from '@/lib/validation/kits';
import { cn } from '@/lib/cn';

const chip = 'inline-flex min-h-11 items-center rounded-full border-[1.5px] px-4 text-small font-semibold';

/**
 * Pooja type chips (04a spec Part B §2, §4): a "Pooja types" nav of plain GET links, "All" first. Shown only when two
 * or more types have a visible pooja. An unknown current type leaves "All" current. Chips wrap, never scroll sideways.
 */
export function TypeFilter({ types, current }: { types: PoojaTypeDto[]; current?: string }) {
  if (types.length < 2) return null;
  const known = current !== undefined && types.some((t) => t.slug === current);
  const items = [
    { key: '', label: messages.kits.all, href: '/poojas', isCurrent: !known },
    ...types.map((t) => ({ key: t.slug, label: t.name, href: `/poojas?${new URLSearchParams({ type: t.slug }).toString()}`, isCurrent: known && t.slug === current })),
  ];
  return (
    <nav aria-label={messages.kits.poojaTypes}>
      <ul className="flex flex-wrap gap-2">
        {items.map((it) => (
          <li key={it.key}>
            <Link
              href={it.href}
              aria-current={it.isCurrent ? 'page' : undefined}
              className={cn(chip, it.isCurrent ? 'border-maroon-700 bg-maroon-700 text-white' : 'border-line-strong bg-white text-ink-900 hover:border-maroon-700')}
            >
              {it.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
