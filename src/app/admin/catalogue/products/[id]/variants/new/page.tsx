// New variant page /admin/catalogue/products/<id>/variants/new (03a spec Part A AC-10; Part B §5). store_admin only (D3).
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { randomUUID } from 'node:crypto';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { ProductSubnav } from '@/components/admin/catalogue/product-subnav';
import { VariantForm } from '@/components/admin/catalogue/variant-form';
import { messages } from '@/lib/i18n/messages/en';
import { isUuid, loadProduct, productBase, productTitle, requireCatalogue } from '../../../../_lib/page';

const t = messages.adminCatalogue;

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: await productTitle(id, t.variant.addTitle, { storeAdminOnly: true }) };
}

export default async function NewVariantPage({ params }: Props) {
  const { supabase } = await requireCatalogue({ storeAdminOnly: true });
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const detail = await loadProduct(supabase, id);
  if (!detail) notFound();
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={t.variant.addTitle} backHref={`${productBase(id)}/variants`} backLabel={detail.product.name} />
      {/* Part B §1: the product sub-nav shows on every /admin/catalogue/products/<id>* page (A11Y-15); store_admin only here. */}
      <ProductSubnav
        productId={id}
        current="variants"
        variantCount={detail.variants.length}
        imageCount={detail.images.filter((i) => i.isActive).length}
        showHistory
      />
      <VariantForm mode="create" productId={id} idempotencyKey={randomUUID()} />
    </div>
  );
}
