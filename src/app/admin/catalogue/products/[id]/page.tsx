// Product details /admin/catalogue/products/<id> (03a spec Part A AC-7, AC-8, AC-9, AC-36; Part B §4, §7; D3).
// store_admin: ActivationPanel + edit form; inventory_operator: the same fields as a <dl>, checklist as information.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ActivationPanel } from '@/components/admin/catalogue/activation-panel';
import { ProductForm } from '@/components/admin/catalogue/product-form';
import { ProductPageHeader } from '@/components/admin/catalogue/product-page-header';
import { messages } from '@/lib/i18n/messages/en';
import type { AdminCategoryNode } from '@/server/services/admin-catalogue';
import { readKitUsage } from '../../_lib/kit-usage';
import { categoryChoices, isUuid, loadCategoryTree, loadProduct, productTitle, requireCatalogue } from '../../_lib/page';

const t = messages.adminCatalogue;

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: await productTitle(id, t.nav.details) };
}

const dt = 'font-semibold text-ink-900';

export default async function ProductDetailsPage({ params }: Props) {
  const { supabase, canEdit } = await requireCatalogue();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const detail = await loadProduct(supabase, id);
  if (!detail) notFound();
  const { product, category } = detail;

  let tree: AdminCategoryNode[] = [];
  if (canEdit) {
    try {
      tree = (await loadCategoryTree(supabase)) ?? [];
    } catch {
      tree = [];
    }
  }
  // 04a AC-16: store_admin only, one read for every variant of the product (advisory; a failed read says so).
  const usage = canEdit ? await readKitUsage(supabase, detail.variants.map((v) => v.id)) : null;
  const choices = categoryChoices(tree);
  if (canEdit && !choices.some((c) => c.id === product.categoryId)) {
    choices.push({ id: product.categoryId, label: category.name, hidden: !category.isActive || category.parent?.isActive === false });
  }

  const panel = (
    <ActivationPanel
      productId={product.id}
      productName={product.name}
      isActive={product.isActive}
      updatedAt={product.updatedAt}
      readiness={detail.readiness}
      visibility={detail.visibility}
      category={{ id: category.id, name: category.name, parent: category.parent ? { id: category.parent.id, name: category.parent.name } : null }}
      canEdit={canEdit}
      kitUsage={usage?.state}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <ProductPageHeader detail={detail} current="details" canEdit={canEdit} />
      {canEdit ? (
        <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
          <div className="lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1">{panel}</div>
          <div className="lg:col-start-1 lg:row-start-1">
            <ProductForm
              mode="edit"
              id={product.id}
              updatedAt={product.updatedAt}
              isActive={product.isActive}
              categories={choices}
              values={{
                categoryId: product.categoryId,
                name: product.name,
                nameTa: product.nameTa,
                slug: product.slug,
                description: product.description,
                specifications: product.specifications,
                sortOrder: product.sortOrder,
              }}
            />
          </div>
        </div>
      ) : (
        <>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[auto_1fr]">
            <dt className={dt}>{t.product.nameLabel}</dt>
            <dd className="[overflow-wrap:anywhere]">{product.name}</dd>
            <dt className={dt}>{t.product.nameTaLabel}</dt>
            <dd lang={product.nameTa ? 'ta' : undefined}>{product.nameTa ?? t.product.none}</dd>
            <dt className={dt}>{t.slugLabel}</dt>
            <dd className="[overflow-wrap:anywhere]">{t.slugHelper('/products/', product.slug)}</dd>
            <dt className={dt}>{t.product.categoryLabel}</dt>
            <dd>{category.isActive ? category.name : t.product.inactiveOption(category.name)}</dd>
            <dt className={dt}>{t.product.descriptionLabel}</dt>
            <dd className="whitespace-pre-line [overflow-wrap:anywhere]">{product.description ?? t.product.emptyDescription}</dd>
            <dt className={dt}>{t.product.specificationsLabel}</dt>
            <dd>
              {product.specifications.length === 0 ? (
                t.product.none
              ) : (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                  {product.specifications.map((s, i) => (
                    <div key={i} className="contents">
                      <dt className="text-ink-600">{s.label}</dt>
                      <dd>{s.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </dd>
            <dt className={dt}>{t.sortOrderLabel}</dt>
            <dd>{product.sortOrder}</dd>
          </dl>
          {panel}
        </>
      )}
    </div>
  );
}
