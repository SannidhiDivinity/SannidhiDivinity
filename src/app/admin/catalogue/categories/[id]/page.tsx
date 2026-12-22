// Edit category /admin/catalogue/categories/<id> (03a spec Part A AC-3, AC-4, AC-14, AC-37(a), AC-40; Part B §12;
// C2, C15; D3). store_admin: form, image, shop status, recent-changes list; inventory_operator: values as text.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { randomUUID } from 'node:crypto';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { AuditList } from '@/components/admin/catalogue/audit-list';
import { CategoryForm } from '@/components/admin/catalogue/category-form';
import { CategoryImageSection } from '@/components/admin/catalogue/category-image-section';
import { CategoryStatusPanel } from '@/components/admin/catalogue/category-status-panel';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { ViewOnlyBanner } from '@/components/admin/catalogue/view-only-banner';
import { messages } from '@/lib/i18n/messages/en';
import {
  categoryHistory,
  categoryImpact,
  type HistoryEntry,
} from '@/server/services/admin-catalogue';
import { categoryTitle, findCategory, isUuid, loadCategoryTree, requireCatalogue } from '../../_lib/page';

const t = messages.adminCatalogue;

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: await categoryTitle(id) };
}

export default async function EditCategoryPage({ params }: Props) {
  const { supabase, canEdit } = await requireCatalogue();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const tree = await loadCategoryTree(supabase);
  const found = findCategory(tree, id);
  if (!found) notFound();
  const { node, parent } = found;

  let liveProducts: number | null = null;
  let history: HistoryEntry[] = [];
  let historyFailed = false;
  if (canEdit) {
    const [impact, recent] = await Promise.allSettled([categoryImpact(supabase, id), categoryHistory(supabase, id)]);
    liveProducts = impact.status === 'fulfilled' ? impact.value.liveProducts : null;
    if (recent.status === 'fulfilled') history = recent.value;
    else historyFailed = true;
  }

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={node.name} backHref="/admin/catalogue/categories" backLabel={t.nav.categories} status={<StatusBadge active={node.isActive} />} />
      {canEdit ? null : <ViewOnlyBanner />}
      <CategoryStatusPanel
        id={node.id}
        name={node.name}
        isActive={node.isActive}
        updatedAt={node.updatedAt}
        parent={parent ? { name: parent.name, isActive: parent.isActive } : null}
        liveProducts={liveProducts}
        canEdit={canEdit}
      />
      {canEdit ? (
        <CategoryForm
          mode="edit"
          id={node.id}
          updatedAt={node.updatedAt}
          values={{ name: node.name, nameTa: node.nameTa, slug: node.slug, parentId: node.parentId, sortOrder: node.sortOrder }}
          parents={tree.filter((c) => c.id !== node.id).map((c) => ({ id: c.id, name: c.name }))}
          hasChildren={node.children.length > 0}
        />
      ) : (
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[auto_1fr]">
          <dt className="font-semibold text-ink-900">{t.category.nameLabel}</dt>
          <dd className="[overflow-wrap:anywhere]">{node.name}</dd>
          <dt className="font-semibold text-ink-900">{t.category.nameTaLabel}</dt>
          <dd lang={node.nameTa ? 'ta' : undefined}>{node.nameTa ?? t.product.none}</dd>
          <dt className="font-semibold text-ink-900">{t.slugLabel}</dt>
          <dd className="[overflow-wrap:anywhere]">{t.slugHelper('/shop/', node.slug)}</dd>
          <dt className="font-semibold text-ink-900">{t.category.parentLabel}</dt>
          <dd>{parent ? parent.name : t.category.noParent}</dd>
          <dt className="font-semibold text-ink-900">{t.sortOrderLabel}</dt>
          <dd>{node.sortOrder}</dd>
          <dt className="font-semibold text-ink-900">{t.list.status}</dt>
          <dd className="flex flex-wrap items-center gap-2">
            <StatusBadge active={node.isActive} />
            <span>{t.category.productsCount(node.productCount)}</span>
          </dd>
        </dl>
      )}
      <CategoryImageSection categoryId={node.id} name={node.name} imagePath={node.imagePath} updatedAt={node.updatedAt} idempotencyKey={randomUUID()} canEdit={canEdit} />
      {canEdit ? (
        <section aria-labelledby="recent-changes-heading" className="flex flex-col gap-3">
          <h2 id="recent-changes-heading" className="font-serif text-h2 font-bold text-maroon-700 lg:text-h2-lg">
            {t.history.recentChanges}
          </h2>
          <AuditList entries={history} error={historyFailed} retryHref={`/admin/catalogue/categories/${node.id}`} />
        </section>
      ) : null}
    </div>
  );
}
