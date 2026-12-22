// Catalogue sub-nav (03a spec Part B §1; A11Y-15): links, not tabs; the current one has aria-current="page".
import Link from 'next/link';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

export const subnavLink = (current: boolean) =>
  cn(
    'flex min-h-12 items-center justify-center border-b-2 px-4 text-center font-semibold',
    current ? 'border-maroon-700 bg-maroon-50 text-maroon-700' : 'border-transparent text-ink-900 hover:bg-maroon-50 hover:text-maroon-700',
  );

export function CatalogueSubnav({ current }: { current: 'products' | 'categories' }) {
  const t = messages.adminCatalogue;
  const items = [
    { key: 'products', href: '/admin/catalogue', label: t.nav.products },
    { key: 'categories', href: '/admin/catalogue/categories', label: t.nav.categories },
  ] as const;
  return (
    <nav aria-label={t.catalogueSections}>
      <ul className="grid grid-cols-2 gap-1 border-b border-line-soft sm:flex">
        {items.map((item) => (
          <li key={item.key}>
            <Link href={item.href} aria-current={item.key === current ? 'page' : undefined} className={subnavLink(item.key === current)}>
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
