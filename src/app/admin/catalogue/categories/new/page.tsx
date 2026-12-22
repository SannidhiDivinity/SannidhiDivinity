// New category page /admin/catalogue/categories/new (03a spec Part A AC-2; Part B §12). store_admin only (D3).
import type { Metadata } from 'next';
import { randomUUID } from 'node:crypto';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { CategoryForm } from '@/components/admin/catalogue/category-form';
import { messages } from '@/lib/i18n/messages/en';
import { listCategoryTreeAdmin, type AdminCategoryNode } from '@/server/services/admin-catalogue';
import { catalogueTitle, requireCatalogue } from '../../_lib/page';

const t = messages.adminCatalogue;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await catalogueTitle(t.category.addTitle, { storeAdminOnly: true }) };
}

export default async function NewCategoryPage() {
  const { supabase } = await requireCatalogue({ storeAdminOnly: true });
  let tree: AdminCategoryNode[] = [];
  try {
    tree = await listCategoryTreeAdmin(supabase);
  } catch {
    tree = [];
  }
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={t.category.addTitle} backHref="/admin/catalogue/categories" backLabel={t.nav.categories} />
      <CategoryForm mode="create" idempotencyKey={randomUUID()} parents={tree.map((c) => ({ id: c.id, name: c.name }))} />
    </div>
  );
}
