// Category tree /admin/catalogue/categories (03a spec Part A AC-1; Part B §12; D3). Two levels in display order,
// inactive included; store_admin sees the add-category link, inventory_operator a read-only tree.
import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { CatalogueSubnav } from '@/components/admin/catalogue/catalogue-subnav';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { ViewOnlyBanner } from '@/components/admin/catalogue/view-only-banner';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { listCategoryTreeAdmin, type AdminCategoryNode } from '@/server/services/admin-catalogue';
import { catalogueTitle, requireCatalogue } from '../_lib/page';

const t = messages.adminCatalogue;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await catalogueTitle(t.nav.categories) };
}

function Row({ node }: { node: AdminCategoryNode }) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:grid sm:grid-cols-[1fr_auto_auto] sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-col">
        <Link href={`/admin/catalogue/categories/${node.id}`} className="inline-flex min-h-11 items-center font-semibold text-maroon-700 underline underline-offset-2 [overflow-wrap:anywhere]">
          {node.name}
        </Link>
        {node.nameTa ? (
          <span lang="ta" className="text-small text-ink-600">
            {node.nameTa}
          </span>
        ) : null}
      </div>
      <span className="text-small text-ink-600">{t.category.productsCount(node.productCount)}</span>
      <span className="flex flex-wrap items-center gap-2">
        <StatusBadge active={node.isActive} />
        {node.hiddenByParent ? <span className="text-small font-medium text-ink-900">{t.visibility.parentInactive}</span> : null}
      </span>
    </div>
  );
}

export default async function AdminCategoriesPage() {
  const { supabase, canEdit } = await requireCatalogue();
  let tree: AdminCategoryNode[] | null = null;
  try {
    tree = await listCategoryTreeAdmin(supabase);
  } catch {
    tree = null;
  }
  const addCategory = (
    <Link href="/admin/catalogue/categories/new" className={cn(buttonBase, buttonVariants.primary)}>
      {t.nav.addCategory}
    </Link>
  );
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={messages.admin.sections.catalogue} action={canEdit ? addCategory : undefined} />
      <CatalogueSubnav current="categories" showBulkPrices={canEdit} />
      {canEdit ? null : <ViewOnlyBanner />}
      {tree === null ? (
        <EmptyState title={t.list.errorTitle} text={t.list.errorText} />
      ) : tree.length === 0 ? (
        <EmptyState title={t.category.emptyTitle} text={t.category.emptyText} action={canEdit ? addCategory : undefined} />
      ) : (
        <ul aria-label={t.category.treeLabel} className="flex flex-col divide-y divide-line-soft rounded-card bg-white px-4">
          {tree.map((node) => (
            <li key={node.id}>
              <Row node={node} />
              {node.children.length > 0 ? (
                <ul className="mb-3 ml-4 flex flex-col divide-y divide-line-soft border-l-2 border-line-strong pl-4">
                  {node.children.map((child) => (
                    <li key={child.id}>
                      <Row node={child} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
