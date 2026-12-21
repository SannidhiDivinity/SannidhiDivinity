import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ListingView } from '@/components/catalogue/listing-view';
import { Footer } from '@/components/layout/footer';
import { SiteHeader } from '@/components/layout/site-header';
import type { ShopSearchParams } from '@/lib/catalogue/search-params';
import { messages } from '@/lib/i18n/messages/en';
import { findCategory, loadListing, rawQuery, shownQuery } from '../load';

type Props = { params: Promise<{ category: string }>; searchParams: Promise<ShopSearchParams> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const match = await findCategory((await params).category);
  if (!match) return {};
  const q = shownQuery(await searchParams);
  return { title: q ? messages.catalogue.search.documentTitle(q) : match.category.name };
}

/** /shop/<category>: the category and its sub-categories (AC-3); unknown, inactive or malformed → 404 (AC-7). */
export default async function CategoryPage({ params, searchParams }: Props) {
  const match = await findCategory((await params).category);
  if (!match) notFound();
  const sp = await searchParams;
  const view = await loadListing(sp, match);
  return (
    <>
      <SiteHeader currentPath="/shop" searchQuery={rawQuery(sp)} />
      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        <ListingView {...view} />
      </main>
      <Footer />
    </>
  );
}
