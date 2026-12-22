// Stock receipt page /admin/inventory/variants/<variantId>/receive (03a spec Part A AC-21–AC-23; Part B §11; C7, D3).
// requireRole('inventory') first (store_admin, inventory_operator). An inactive variant or product can be received.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { randomUUID } from 'node:crypto';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { VariantStockFigures } from '@/components/admin/catalogue/variant-stock-figures';
import { ReceiveForm } from '@/components/admin/inventory/receive-form';
import { VariantSummary } from '@/components/admin/inventory/variant-summary';
import { messages } from '@/lib/i18n/messages/en';
import { requireRole } from '@/server/auth/session';
import { getVariantForReceive } from '@/server/services/stock';
import { catalogueTitle, isUuid } from '../../../../catalogue/_lib/page';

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
  const fromProduct = (await searchParams)?.from === 'product';
  const productHref = `/admin/catalogue/products/${v.productId}/variants`;
  const receiveHref = `/admin/inventory/variants/${v.variantId}/receive${fromProduct ? '?from=product' : ''}`;

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={t.receiveStock}
        backHref={fromProduct ? productHref : '/admin/inventory'}
        backLabel={fromProduct ? v.productName : messages.admin.sections.inventory}
      >
        <VariantSummary variant={v} />
        <VariantStockFigures onHand={v.onHand} reserved={v.reserved} lowStockThreshold={v.lowStockThreshold} />
      </AdminPageHeader>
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
