// New product page /admin/catalogue/products/new (03a spec Part A AC-6; Part B §4). store_admin only (D3).
import type { Metadata } from 'next';
import { randomUUID } from 'node:crypto';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { ProductForm } from '@/components/admin/catalogue/product-form';
import { messages } from '@/lib/i18n/messages/en';
import type { AdminCategoryNode } from '@/server/services/admin-catalogue';
import { catalogueTitle, categoryChoices, loadCategoryTree, requireCatalogue } from '../../_lib/page';

const t = messages.adminCatalogue;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await catalogueTitle(t.product.addTitle, { storeAdminOnly: true }) };
}

export default async function NewProductPage() {
  const { supabase } = await requireCatalogue({ storeAdminOnly: true });
  let tree: AdminCategoryNode[] = [];
  try {
    tree = (await loadCategoryTree(supabase)) ?? [];
  } catch {
    tree = [];
  }
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={t.product.addTitle} backHref="/admin/catalogue" backLabel={t.nav.products} />
      <ProductForm mode="create" idempotencyKey={randomUUID()} categories={categoryChoices(tree)} />
    </div>
  );
}
