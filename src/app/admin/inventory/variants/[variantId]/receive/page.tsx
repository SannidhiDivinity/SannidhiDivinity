// Stock receipt page /admin/inventory/variants/<variantId>/receive (03a spec Part A AC-21–AC-23; Part B §11; C7, D3).
// requireRole('inventory') first (store_admin, inventory_operator). An inactive variant or product can be received.
// 03b (P6, Part B §9): back link per `from`, variant stock nav (Receive current); title and copy unchanged.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { randomUUID } from 'node:crypto';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { VariantStockFigures } from '@/components/admin/catalogue/variant-stock-figures';
import { ReceiveForm } from '@/components/admin/inventory/receive-form';
import { VariantStockNav, variantStockHref } from '@/components/admin/inventory/variant-stock-nav';
import { VariantSummary } from '@/components/admin/inventory/variant-summary';
import { messages } from '@/lib/i18n/messages/en';
import { requireRole } from '@/server/auth/session';
import { getVariantForReceive } from '@/server/services/stock';
import { catalogueTitle, isUuid } from '../../../../catalogue/_lib/page';
import { backLink, parseFrom } from '../_lib/stock-page';

const t = messages.adminInventory;

type Props = {
  params: Promise<{ variantId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata(): Promise<Metadata> {
  return { title: await catalogueTitle(t.receiveStock, { section: 'inventory' }) };
}

export default async function ReceiveStockPage({ params, searchParams }: Props) {
  const { supabase } = await requireRole('inventory');
  const { variantId } = await params;
  if (!isUuid(variantId)) notFound();
  const v = await getVariantForReceive(supabase, variantId);
  if (!v) notFound();
  const from = parseFrom((await searchParams)?.from);
  const back = backLink(from, v);
  const productHref = `/admin/catalogue/products/${v.productId}/variants`;
  const receiveHref = variantStockHref(v.variantId, 'receive', from);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={t.receiveStock}
        backHref={back.href}
        backLabel={back.label}
      >
        <VariantSummary variant={v} />
        <VariantStockFigures onHand={v.onHand} reserved={v.reserved} lowStockThreshold={v.lowStockThreshold} />
      </AdminPageHeader>
      <VariantStockNav variantId={v.variantId} sku={v.sku} current="receive" from={from} />
      <ReceiveForm
        variantId={v.variantId}
        sku={v.sku}
        label={v.label}
        productName={v.productName}
        onHand={v.onHand}
        idempotencyKey={randomUUID()}
        receiveHref={receiveHref}
        productHref={productHref}
      />
    </div>
  );
}
