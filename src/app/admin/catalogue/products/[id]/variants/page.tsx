// Variants list /admin/catalogue/products/<id>/variants (03a spec Part A AC-10, AC-13, AC-37(b); Part B §5; D3).
// Cards in display order (one layout at every width; see plan Deviations). store_admin: edit, receive and
// the toggle; inventory_operator: figures as text and the receive link only.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ProductPageHeader } from '@/components/admin/catalogue/product-page-header';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { VariantStockFigures } from '@/components/admin/catalogue/variant-stock-figures';
import { VariantToggle } from '@/components/admin/catalogue/variant-toggle';
import { PriceTag } from '@/components/catalogue/price-tag';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { isUuid, loadProduct, productBase, productTitle, requireCatalogue } from '../../../_lib/page';

const t = messages.adminCatalogue;
const action = cn(buttonBase, buttonVariants.secondary, 'min-h-12 max-sm:w-full');

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: await productTitle(id, t.nav.variants) };
}

export default async function ProductVariantsPage({ params }: Props) {
  const { supabase, canEdit } = await requireCatalogue();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const detail = await loadProduct(supabase, id);
  if (!detail) notFound();
  const base = productBase(id);
  const variants = [...detail.variants].sort((a, b) => a.sortOrder - b.sortOrder || a.sku.localeCompare(b.sku));

  return (
    <div className="flex flex-col gap-6">
      <ProductPageHeader detail={detail} current="variants" canEdit={canEdit} />
      <section aria-labelledby="variants-heading" className="flex flex-col gap-4">
        <h2 id="variants-heading" className="font-serif text-h2 font-bold text-maroon-700 lg:text-h2-lg">
          {t.nav.variants}
        </h2>
        <p className="text-body text-ink-600">{t.variant.intro}</p>
        {variants.length === 0 ? (
          <EmptyState
            title={t.variant.emptyTitle}
            headingLevel={3}
            text={canEdit ? t.variant.emptyText : t.variant.emptyTitle}
            action={
              canEdit ? (
                <Link href={`${base}/variants/new`} className={cn(buttonBase, buttonVariants.primary)}>
                  {t.nav.addVariant}
                </Link>
              ) : undefined
            }
          />
        ) : (
          <>
            {canEdit ? (
              <Link href={`${base}/variants/new`} className={cn(buttonBase, buttonVariants.secondary, 'self-start max-sm:w-full')}>
                {t.nav.addVariant}
              </Link>
            ) : null}
            <ul aria-label={t.variant.caption(detail.product.name)} className="grid gap-4 lg:grid-cols-2">
              {variants.map((v) => (
                <li key={v.id} className="flex flex-col gap-3 rounded-card border border-line-soft bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-col">
                      <h3 className="font-serif text-h3 font-bold text-ink-900 [overflow-wrap:anywhere]">{v.label}</h3>
                      {v.labelTa ? (
                        <p lang="ta" className="text-small text-ink-600">
                          {v.labelTa}
                        </p>
                      ) : null}
                      <p className="font-mono text-small text-ink-600">{t.variant.skuLine(v.sku)}</p>
                    </div>
                    <StatusBadge active={v.isActive} />
                  </div>
                  <PriceTag pricePaise={v.pricePaise} mrpPaise={v.mrpPaise} size="sm" />
                  <VariantStockFigures onHand={v.onHand} reserved={v.reserved} lowStockThreshold={v.lowStockThreshold} />
                  <p className="text-small text-ink-600">{t.variant.lowStockLine(v.lowStockThreshold)}</p>
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                    {canEdit ? (
                      <Link href={`${base}/variants/${v.id}`} aria-label={t.variant.editName(v.sku)} data-variant-edit={v.id} className={action}>
                        {t.variant.edit}
                      </Link>
                    ) : null}
                    <Link href={`/admin/inventory/variants/${v.id}/receive?from=product`} aria-label={t.variant.receiveName(v.sku)} className={action}>
                      {t.variant.receive}
                    </Link>
                    {canEdit ? (
                      <VariantToggle
                        productId={id}
                        variantId={v.id}
                        sku={v.sku}
                        isActive={v.isActive}
                        updatedAt={v.updatedAt}
                        isLastActiveVariant={v.isLastActiveVariant}
                      />
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
