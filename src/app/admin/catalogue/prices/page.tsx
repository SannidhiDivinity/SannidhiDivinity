// Bulk-price page /admin/catalogue/prices (03b spec Part A AC-16–AC-27; Part B §8). store_admin only:
// requirePageAction('catalogue', 'write.catalogue') runs FIRST, so an inventory_operator gets the 403 page before any
// read (AC-16). Shell (plan step 17): header and the catalogue sub-nav; the three steps land in steps 21–22.
import type { Metadata } from 'next';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { CatalogueSubnav } from '@/components/admin/catalogue/catalogue-subnav';
import { messages } from '@/lib/i18n/messages/en';
import { requirePageAction } from '@/server/auth/session';
import { catalogueTitle } from '../_lib/page';

const t = messages.adminCatalogue.bulkPrice;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await catalogueTitle(t.title, { storeAdminOnly: true }) };
}

export default async function BulkPricesPage() {
  await requirePageAction('catalogue', 'write.catalogue');
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={t.title} />
      <CatalogueSubnav current="prices" showBulkPrices />
    </div>
  );
}
