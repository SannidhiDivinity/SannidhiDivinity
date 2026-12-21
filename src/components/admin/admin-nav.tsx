'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { sectionPath, type AdminPageSection } from '@/lib/auth/permissions';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

function isCurrent(pathname: string, section: AdminPageSection): boolean {
  const href = sectionPath(section);
  return section === 'dashboard' ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * <nav aria-label="Admin"> (Part B §6). `sections` comes from visibleSections(roles) on the server;
 * hiding a link is never the control — every admin page checks the role itself.
 */
export function AdminNav({ sections }: { sections: readonly AdminPageSection[] }) {
  const pathname = usePathname() ?? '';
  return (
    <nav aria-label={messages.admin.navLabel}>
      <ul className="flex flex-col gap-1">
        {sections.map((section) => {
          const current = isCurrent(pathname, section);
          return (
            <li key={section}>
              <Link
                href={sectionPath(section)}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center border-l-4 px-3 text-body font-medium',
                  current
                    ? 'border-gold-400 bg-maroon-50 text-maroon-700'
                    : 'border-transparent text-ink-900 hover:bg-maroon-50 hover:text-maroon-700',
                )}
              >
                {messages.admin.sections[section]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Current section name for the mobile admin bar (not a heading: each page has its own h1). */
export function AdminSectionTitle({ sections }: { sections: readonly AdminPageSection[] }) {
  const pathname = usePathname() ?? '';
  const current = sections.find((s) => isCurrent(pathname, s));
  return <p className="min-w-0 flex-1 truncate font-serif text-h3 font-bold">{current ? messages.admin.sections[current] : messages.admin.navLabel}</p>;
}
