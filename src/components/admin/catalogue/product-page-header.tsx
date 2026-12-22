// Product page header + sub-nav (03a spec Part B §1, §4: back "‹ Products", h1 product name, StatusBadge,
// VisibilityLine, then the product sub-nav; History for store_admin only, C2). Shared by every
// /admin/catalogue/products/<id>* page.
import type { ReactNode } from 'react';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { messages } from '@/lib/i18n/messages/en';
import type { AdminProductDetail } from '@/server/services/admin-catalogue';
import { ProductSubnav, type ProductSubnavProps } from './product-subnav';
import { StatusBadge } from './status-badge';
import { ViewOnlyBanner } from './view-only-banner';
import { VisibilityLine } from './visibility-line';

export function ProductPageHeader({
  detail,
  current,
  canEdit,
  action,
}: {
  detail: AdminProductDetail;
  current: ProductSubnavProps['current'];
  canEdit: boolean;
  action?: ReactNode;
}) {
  const { product } = detail;
  return (
    <>
      <AdminPageHeader
        title={product.name}
        backHref="/admin/catalogue"
        backLabel={messages.adminCatalogue.nav.products}
        status={
          <>
            <StatusBadge active={product.isActive} />
            <VisibilityLine visibility={detail.visibility} />
          </>
        }
        action={action}
      >
        {product.nameTa ? (
          <p lang="ta" className="text-body text-ink-600">
            {product.nameTa}
          </p>
        ) : null}
      </AdminPageHeader>
      <ProductSubnav
        productId={product.id}
        current={current}
        variantCount={detail.variants.length}
        imageCount={detail.images.filter((i) => i.isActive).length}
        showHistory={canEdit}
      />
      {canEdit ? null : <ViewOnlyBanner />}
    </>
  );
}
