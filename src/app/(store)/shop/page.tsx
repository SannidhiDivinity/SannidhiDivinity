import type { Metadata } from 'next';
import { ListingView } from '@/components/catalogue/listing-view';
import { Footer } from '@/components/layout/footer';
import { SiteHeader } from '@/components/layout/site-header';
import type { ShopSearchParams } from '@/lib/catalogue/search-params';
import { messages } from '@/lib/i18n/messages/en';
import { loadListing, rawQuery, shownQuery } from './load';

type Props = { searchParams: Promise<ShopSearchParams> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = shownQuery(await searchParams);
  return { title: q ? messages.catalogue.search.documentTitle(q) : messages.catalogue.allProducts };
}

/** /shop: every visible product, or search results with ?q= (C2). */
export default async function ShopPage({ searchParams }: Props) {
  const sp = await searchParams;
  const view = await loadListing(sp, null);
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
