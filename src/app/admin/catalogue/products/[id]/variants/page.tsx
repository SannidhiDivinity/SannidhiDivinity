// Variants list /admin/catalogue/products/<id>/variants (03a spec Part A AC-10, AC-13, AC-37(b); Part B §5; D3).
// One table in display order: Part B §5 columns from 1024 px, a card per row below (A11Y-2; the table box uses
// display: contents there). store_admin: edit, receive and the toggle; inventory_operator: figures and receive.
// 03b Part B §9: SA's Edit and toggle sit above the stock links (receive · adjust · history, `from=product`, §3 layout).
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ProductPageHeader } from '@/components/admin/catalogue/product-page-header';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { stockStatusOf, VariantStockFigures } from '@/components/admin/catalogue/variant-stock-figures';
import { VariantToggle } from '@/components/admin/catalogue/variant-toggle';
import { StockRowLinks } from '@/components/admin/inventory/stock-row-links';
import { PriceTag } from '@/components/catalogue/price-tag';
import { StockBadge } from '@/components/catalogue/stock-badge';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { kitUsageKitCount } from '@/components/admin/catalogue/kit-usage-notice';
import { readKitUsage } from '../../../_lib/kit-usage';
import { isUuid, loadProduct, productBase, productTitle, requireCatalogue } from '../../../_lib/page';

const t = messages.adminCatalogue;
const action = cn(buttonBase, buttonVariants.secondary, 'min-h-12 max-sm:w-full');
const cell = 'px-3 py-3 align-top max-lg:p-0';
// Part B §5 desktop columns (≥ 1024 px); below that each row is a card (A11Y-2).
const f = t.figures;
const VARIANT_COLUMNS = [
  t.variant.columns.sku,
  t.variant.columns.label,
  t.variant.columns.price,
  t.variant.columns.mrp,
  f.onHand,
  f.available,
  t.variant.columns.stockStatus,
  t.variant.columns.lowStockAt,
  t.variant.columns.status,
  t.variant.columns.actions,
];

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
  // 04a AC-16: store_admin only, one read for every variant; each toggle gets its own rows.
  const usage = canEdit ? await readKitUsage(supabase, variants.map((v) => v.id)) : null;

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
            <table className="w-full border-collapse text-left max-lg:contents">
              <caption className="sr-only">{t.variant.caption(detail.product.name)}</caption>
              <thead className="max-lg:sr-only">
                <tr className="border-b border-line-strong">
                  {VARIANT_COLUMNS.map((label) => (
                    <th key={label} scope="col" className="px-3 py-2 font-semibold">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="max-lg:grid max-lg:gap-4 sm:max-lg:grid-cols-2">
                {variants.map((v) => {
                  const available = v.onHand - v.reserved;
                  const kitUse = usage?.byVariant(v.id);
                  const inKits = kitUse?.status === 'ok' ? kitUsageKitCount(kitUse.uses) : 0;
                  return (
                    <tr
                      key={v.id}
                      className="border-b border-line-soft max-lg:flex max-lg:flex-col max-lg:gap-3 max-lg:rounded-card max-lg:border max-lg:bg-white max-lg:p-4"
                    >
                      <td className={cn(cell, 'font-mono text-small text-ink-900')}>
                        <span className="lg:hidden">{t.variant.skuLine(v.sku)}</span>
                        <span className="max-lg:hidden">{v.sku}</span>
                      </td>
                      <td className={cn(cell, '[overflow-wrap:anywhere]')}>
                        <span className="block font-semibold text-ink-900">{v.label}</span>
                        {v.labelTa ? (
                          <span lang="ta" className="block text-small text-ink-600">
                            {v.labelTa}
                          </span>
                        ) : null}
                        {inKits > 0 ? <span className="block text-small font-semibold text-ink-900">{messages.adminKits.usage.inKits(inKits)}</span> : null}
                      </td>
                      <td className={cn(cell, 'whitespace-nowrap')}>
                        <div className="lg:hidden">
                          <PriceTag pricePaise={v.pricePaise} mrpPaise={v.mrpPaise} size="sm" />
                        </div>
                        <span className="font-semibold text-ink-900 max-lg:hidden">{formatPaise(v.pricePaise)}</span>
                      </td>
                      <td className={cn(cell, 'whitespace-nowrap text-ink-900 max-lg:hidden')}>{formatPaise(v.mrpPaise)}</td>
                      <td className={cell}>
                        <div className="lg:hidden">
                          <VariantStockFigures onHand={v.onHand} reserved={v.reserved} lowStockThreshold={v.lowStockThreshold} />
                        </div>
                        <span className="text-ink-900 max-lg:hidden">{v.onHand}</span>
                      </td>
                      <td className={cn(cell, 'text-ink-900 max-lg:hidden')}>{available}</td>
                      <td className={cn(cell, 'max-lg:hidden')}>
                        <StockBadge status={stockStatusOf(available, v.lowStockThreshold)} />
                      </td>
                      <td className={cn(cell, 'text-small text-ink-600 lg:text-body lg:text-ink-900')}>
                        <span className="lg:hidden">{t.variant.lowStockLine(v.lowStockThreshold)}</span>
                        <span className="max-lg:hidden">{v.lowStockThreshold}</span>
                      </td>
                      <td className={cell}>
                        <StatusBadge active={v.isActive} />
                      </td>
                      <td className={cell}>
                        <div className="flex flex-col gap-2 lg:items-start">
                          {canEdit ? (
                            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap lg:flex-col lg:items-start">
                              <Link href={`${base}/variants/${v.id}`} aria-label={t.variant.editName(v.sku)} data-variant-edit={v.id} className={action}>
                                {t.variant.edit}
                              </Link>
                              <VariantToggle
                                productId={id}
                                variantId={v.id}
                                sku={v.sku}
                                isActive={v.isActive}
                                updatedAt={v.updatedAt}
                                isLastActiveVariant={v.isLastActiveVariant}
                                kitUsage={kitUse}
                              />
                            </div>
                          ) : null}
                          <StockRowLinks variantId={v.id} sku={v.sku} from="product" />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </section>
    </div>
  );
}
