// Stock-history page /admin/inventory/variants/<variantId>/history (03b spec Part A AC-8–AC-11, AC-27; Part B §5).
// Shell (plan step 17): guard, variant header, figures and the variant stock nav; the list lands in step 20.
// requireRole('inventory') first (store_admin, inventory_operator); a malformed or unknown id → admin 404.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { VariantStockFigures } from '@/components/admin/catalogue/variant-stock-figures';
import { VariantStockNav } from '@/components/admin/inventory/variant-stock-nav';
import { VariantSummary } from '@/components/admin/inventory/variant-summary';
import { messages } from '@/lib/i18n/messages/en';
import { requireRole } from '@/server/auth/session';
import { isUuid } from '../../../../catalogue/_lib/page';
import { backLink, loadStockVariant, parseFrom, stockPageTitle } from '../_lib/stock-page';

const t = messages.adminInventory;

type Props = {
  params: Promise<{ variantId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { variantId } = await params;
  return { title: await stockPageTitle(t.history.title, variantId) };
}

export default async function StockHistoryPage({ params, searchParams }: Props) {
  const { supabase } = await requireRole('inventory');
  const { variantId } = await params;
  if (!isUuid(variantId)) notFound();
  const v = await loadStockVariant(supabase, variantId);
  if (!v) notFound();
  const from = parseFrom((await searchParams)?.from);
  const back = backLink(from, v);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={t.history.title} backHref={back.href} backLabel={back.label}>
        <VariantSummary variant={v} />
        <VariantStockFigures onHand={v.onHand} reserved={v.reserved} lowStockThreshold={v.lowStockThreshold} />
      </AdminPageHeader>
      <VariantStockNav variantId={v.variantId} sku={v.sku} current="history" from={from} />
    </div>
  );
}
