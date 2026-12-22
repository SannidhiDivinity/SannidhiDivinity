// Product sub-nav (03a spec Part B §1; C2 History for store_admin only; A11Y-13, A11Y-15). 2 × 2 grid below 640 px.
import Link from 'next/link';
import { messages } from '@/lib/i18n/messages/en';
import { subnavLink } from './catalogue-subnav';

export type ProductSubnavProps = {
  productId: string;
  current: 'details' | 'variants' | 'images' | 'history';
  variantCount: number;
  imageCount: number;
  showHistory: boolean;
};

export function ProductSubnav({ productId, current, variantCount, imageCount, showHistory }: ProductSubnavProps) {
  const t = messages.adminCatalogue;
  const base = `/admin/catalogue/products/${productId}`;
  const items = [
    { key: 'details', href: base, label: t.nav.details },
    { key: 'variants', href: `${base}/variants`, label: t.variantsCount(variantCount) },
    { key: 'images', href: `${base}/images`, label: t.imagesCount(imageCount) },
    ...(showHistory ? [{ key: 'history', href: `${base}/history`, label: t.nav.history }] : []),
  ];
  return (
    <nav aria-label={t.productSections}>
      <ul className="grid grid-cols-2 gap-1 border-b border-line-soft sm:flex">
        {items.map((item) => (
          <li key={item.key}>
            <Link href={item.href} aria-current={item.key === current ? 'page' : undefined} className={subnavLink(item.key === current)}>
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
