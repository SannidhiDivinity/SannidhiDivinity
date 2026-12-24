import type { Metadata } from 'next';
import Link from 'next/link';
import { Breadcrumbs } from '@/components/catalogue/breadcrumbs';
import { Pagination } from '@/components/catalogue/pagination';
import { KitCard } from '@/components/kits/kit-card';
import { Footer } from '@/components/layout/footer';
import { SiteHeader } from '@/components/layout/site-header';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { KitIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { parseKitListParams, type PageParams } from '@/lib/validation/kits';
import { loadKitList } from './load';

type Props = { searchParams: Promise<PageParams> };

const k = messages.kits;

export const metadata: Metadata = { title: k.kitsTitle };

const pageHref = (n: number) => (n > 1 ? `/kits?page=${n}` : '/kits');

/** /kits (04a spec Part B §6; AC-23): every visible kit, admin order, out of stock last; 24 per page. */
export default async function KitsPage({ searchParams }: Props) {
  const q = parseKitListParams(await searchParams);
  const { items, meta } = await loadKitList(q);
  return (
    <>
      <SiteHeader currentPath="/kits" />
      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        <div className="mx-auto flex w-full max-w-content flex-col gap-4 px-4 py-4 sm:px-6 lg:py-6">
          <Breadcrumbs items={[{ label: messages.catalogue.breadcrumb.home, href: '/' }, { label: k.kitsTitle }]} />
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="font-serif text-h1 font-bold text-maroon-700 lg:text-h1-lg">{k.kitsTitle}</h1>
            {/* spaces around the count, so the page text never runs words together */}{' '}
            {meta.total > 0 ? <p className="text-ink-600">{k.kitCount(meta.total)}</p> : null}
          </div>{' '}
          {items.length > 0 ? (
            <>
              <p className="max-w-prose text-ink-900">{k.kitList.intro}</p>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
                {items.map((kit, i) => (
                  <li key={kit.slug}>
                    <KitCard kit={kit} priority={i < 2} />
                  </li>
                ))}
              </ul>
              <Pagination state={{ page: meta.page }} totalPages={meta.totalPages} pageHref={pageHref} />
            </>
          ) : (
            <EmptyState
              className="py-10"
              icon={<KitIcon width={32} height={32} />}
              title={k.kitList.emptyTitle}
              text={k.emptyText}
              action={
                <Link href="/shop" className={cn(buttonBase, buttonVariants.primary)}>
                  {messages.catalogue.shopProducts}
                </Link>
              }
            />
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
