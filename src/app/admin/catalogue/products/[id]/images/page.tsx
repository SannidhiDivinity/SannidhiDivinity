// Image manager /admin/catalogue/products/<id>/images (03a spec Part A AC-15–AC-20, AC-38; Part B §6; D3, C21).
// store_admin: uploader (one Idempotency-Key per page load; the uploader keeps it across refreshes) and the
// ordered list with controls; inventory_operator: the list as information only.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { randomUUID } from 'node:crypto';
import { ImageList } from '@/components/admin/catalogue/image-list';
import { ImageUploader } from '@/components/admin/catalogue/image-uploader';
import { ProductPageHeader } from '@/components/admin/catalogue/product-page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { messages } from '@/lib/i18n/messages/en';
import { isUuid, loadProduct, productTitle, requireCatalogue } from '../../../_lib/page';

const t = messages.adminCatalogue;

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: await productTitle(id, t.nav.images) };
}

export default async function ProductImagesPage({ params }: Props) {
  const { supabase, canEdit } = await requireCatalogue();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const detail = await loadProduct(supabase, id);
  if (!detail) notFound();
  const activeCount = detail.images.filter((i) => i.isActive).length;
  const images = canEdit ? detail.images : detail.images.filter((i) => i.isActive);

  return (
    <div className="flex flex-col gap-6">
      <ProductPageHeader detail={detail} current="images" canEdit={canEdit} />
      <p className="font-semibold text-ink-900">{t.imageManager.counter(activeCount)}</p>
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start">
        {canEdit ? (
          <div className="rounded-card border border-line-soft bg-white p-4">
            <ImageUploader target={{ kind: 'product', productId: id, activeCount }} idempotencyKey={randomUUID()} />
          </div>
        ) : null}
        <section aria-labelledby="images-on-shop" className="flex flex-col gap-4 lg:col-start-2">
          <h2 id="images-on-shop" tabIndex={-1} className="font-serif text-h2 font-bold text-maroon-700 focus:outline-none lg:text-h2-lg">
            {t.images.onShop}
          </h2>
          {activeCount === 0 ? <EmptyState title={t.imageManager.emptyTitle} headingLevel={3} text={t.imageManager.emptyText} /> : null}
          {images.length > 0 ? <ImageList productId={id} images={images} canEdit={canEdit} /> : null}
        </section>
      </div>
    </div>
  );
}
