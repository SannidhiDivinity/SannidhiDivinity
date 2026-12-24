import type { Metadata } from 'next';
import Link from 'next/link';
import { Breadcrumbs } from '@/components/catalogue/breadcrumbs';
import { Pagination } from '@/components/catalogue/pagination';
import { PoojaCard } from '@/components/kits/pooja-card';
import { PoojaListNav, PoojaListResults } from '@/components/kits/pooja-list-busy';
import { TypeFilter } from '@/components/kits/type-filter';
import { Footer } from '@/components/layout/footer';
import { SiteHeader } from '@/components/layout/site-header';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { DeepamIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { PageParams } from '@/lib/validation/kits';
import { loadPoojaList, poojaListState } from './load';

type Props = { searchParams: Promise<PageParams> };

const k = messages.kits;

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { type } = await poojaListState(await searchParams);
  return { title: type ? k.typePoojas(type.name) : k.poojasTitle };
}

function href(type: string | undefined, page: number): string {
  const params = new URLSearchParams();
  if (type) params.set('type', type);
  if (page > 1) params.set('page', String(page));
  const qs = params.toString();
  return qs ? `/poojas?${qs}` : '/poojas';
}

/** /poojas (04a spec Part B §4; AC-21): visible poojas in display order, filtered by type chips; 24 per page. */
export default async function PoojasPage({ searchParams }: Props) {
  const { q, types, type } = await poojaListState(await searchParams);
  const { items, meta } = await loadPoojaList(q);
  const anyPooja = items.length > 0 || types.length > 0 || type !== null;
  return (
    <>
      <SiteHeader currentPath="/poojas" />
      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        <div className="mx-auto flex w-full max-w-content flex-col gap-4 px-4 py-4 sm:px-6 lg:py-6">
          <Breadcrumbs items={[{ label: messages.catalogue.breadcrumb.home, href: '/' }, { label: k.poojasTitle }]} />
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="font-serif text-h1 font-bold text-maroon-700 lg:text-h1-lg">{k.poojasTitle}</h1>
            {/* spaces around the count, so the page text never runs words together */}{' '}
            {meta.total > 0 ? <p className="text-ink-600">{k.poojaCount(meta.total)}</p> : null}
          </div>{' '}
          {anyPooja ? (
            <PoojaListNav>
              <p className="max-w-prose text-ink-900">{k.poojaList.intro}</p>
              <TypeFilter types={types} current={type?.slug} />
              <PoojaListResults>
                {items.length > 0 ? (
                  <>
                    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
                      {items.map((p) => (
                        <li key={p.slug}>
                          <PoojaCard pooja={p} />
                        </li>
                      ))}
                    </ul>
                    <Pagination state={{ page: meta.page }} totalPages={meta.totalPages} pageHref={(n) => href(type?.slug, n)} />
                  </>
                ) : (
                  <EmptyState
                    className="py-10"
                    icon={<DeepamIcon width={32} height={32} />}
                    title={k.poojaList.noTypeResultsTitle}
                    action={
                      <Link href="/poojas" className={cn(buttonBase, buttonVariants.secondary)}>
                        {k.poojaList.showAllPoojas}
                      </Link>
                    }
                  />
                )}
              </PoojaListResults>
            </PoojaListNav>
          ) : (
            <EmptyState
              className="py-10"
              icon={<DeepamIcon width={32} height={32} />}
              title={k.poojaList.emptyTitle}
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
