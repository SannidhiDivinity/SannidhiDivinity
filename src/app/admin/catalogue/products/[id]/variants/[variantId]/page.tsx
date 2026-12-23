// Edit variant /admin/catalogue/products/<id>/variants/<variantId> (03a spec Part A AC-11, AC-12, AC-35; Part B §5;
// D3, D9). store_admin: the form (SKU locked as text after the first stock movement); inventory_operator: a <dl>.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { ProductSubnav } from '@/components/admin/catalogue/product-subnav';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { VariantForm } from '@/components/admin/catalogue/variant-form';
import { VariantStockFigures } from '@/components/admin/catalogue/variant-stock-figures';
import { ViewOnlyBanner } from '@/components/admin/catalogue/view-only-banner';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { formatPaise } from '@/lib/catalogue/money';
import { paiseToRupeesInput } from '@/lib/catalogue/rupees';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { readKitUsage } from '../../../../_lib/kit-usage';
import { isUuid, loadProduct, productBase, requireCatalogue } from '../../../../_lib/page';
import { staffViewer } from '@/server/auth/session';

const t = messages.adminCatalogue;

type Props = { params: Promise<{ id: string; variantId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id, variantId } = await params;
  const viewer = await staffViewer('catalogue');
  if (!viewer) return { title: messages.accessDenied.metaTitle };
  try {
    const detail = await loadProduct(viewer.supabase, id);
    const v = detail?.variants.find((x) => x.id === variantId);
    return { title: v && detail ? t.productPageTitle(detail.product.name, t.variant.editTitle(v.sku)) : messages.notFound.metaTitle };
  } catch {
    return { title: t.pageTitle(t.nav.variants) };
  }
}

const dt = 'font-semibold text-ink-900';

export default async function EditVariantPage({ params }: Props) {
  const { supabase, canEdit } = await requireCatalogue();
  const { id, variantId } = await params;
  if (!isUuid(id) || !isUuid(variantId)) notFound();
  const detail = await loadProduct(supabase, id);
  const v = detail?.variants.find((x) => x.id === variantId);
  if (!detail || !v) notFound();
  const listPath = `${productBase(id)}/variants`;
  // 04a AC-16: store_admin only, one read for this variant (advisory note under the price).
  const usage = canEdit ? await readKitUsage(supabase, [v.id]) : null;

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={t.variant.editTitle(v.sku)}
        backHref={listPath}
        backLabel={detail.product.name}
        status={<StatusBadge active={v.isActive} />}
      />
      {/* Part B §1: the product sub-nav shows on every /admin/catalogue/products/<id>* page (A11Y-15). */}
      <ProductSubnav
        productId={id}
        current="variants"
        variantCount={detail.variants.length}
        imageCount={detail.images.filter((i) => i.isActive).length}
        showHistory={canEdit}
      />
      {canEdit ? (
        <VariantForm
          mode="edit"
          productId={id}
          id={v.id}
          updatedAt={v.updatedAt}
          skuLocked={v.hasStockHistory}
          kitUsage={usage?.state}
          values={{
            sku: v.sku,
            label: v.label,
            labelTa: v.labelTa,
            price: paiseToRupeesInput(v.pricePaise),
            mrp: paiseToRupeesInput(v.mrpPaise),
            weightGrams: v.weightGrams,
            lowStockThreshold: v.lowStockThreshold,
            sortOrder: v.sortOrder,
          }}
        />
      ) : (
        <>
          <ViewOnlyBanner />
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[auto_1fr]">
            <dt className={dt}>{t.variant.skuLabel}</dt>
            <dd className="font-mono">{v.sku}</dd>
            <dt className={dt}>{t.variant.labelLabel}</dt>
            <dd>{v.label}</dd>
            <dt className={dt}>{t.variant.labelTaLabel}</dt>
            <dd lang={v.labelTa ? 'ta' : undefined}>{v.labelTa ?? t.product.none}</dd>
            <dt className={dt}>{t.variant.priceLabel}</dt>
            <dd>{formatPaise(v.pricePaise)}</dd>
            <dt className={dt}>{t.variant.mrpLabel}</dt>
            <dd>{formatPaise(v.mrpPaise)}</dd>
            <dt className={dt}>{t.variant.weightLabel}</dt>
            <dd>{v.weightGrams ?? t.product.none}</dd>
            <dt className={dt}>{t.variant.lowStockLabel}</dt>
            <dd>{v.lowStockThreshold}</dd>
          </dl>
          <VariantStockFigures onHand={v.onHand} reserved={v.reserved} lowStockThreshold={v.lowStockThreshold} />
          <Link
            href={`/admin/inventory/variants/${v.id}/receive?from=product`}
            aria-label={t.variant.receiveName(v.sku)}
            className={cn(buttonBase, buttonVariants.secondary, 'self-start max-sm:w-full')}
          >
            {t.variant.receive}
          </Link>
        </>
      )}
    </div>
  );
}
