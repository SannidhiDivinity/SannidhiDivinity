import Image from 'next/image';
import Link from 'next/link';
import { LotusIcon } from '@/components/ui/icons';
import type { ProductCardDto } from '@/lib/validation/catalogue';
import { cn } from '@/lib/cn';
import { PriceTag } from './price-tag';
import { StockBadge } from './stock-badge';

type ProductCardProps = {
  product: ProductCardDto;
  /** Search matched the Tamil name: show it as a second line (A11Y-13). */
  showNameTa?: boolean;
  /** Load the image eagerly (first row above the fold). */
  priority?: boolean;
};

/**
 * Product card (spec Part B §2): one link to the product page, decorative image (alt=""), name, stock text and
 * price. No buttons inside (no cart, wishlist, quantity or rating in 02, A11Y-17).
 */
export function ProductCard({ product, showNameTa = false, priority = false }: ProductCardProps) {
  const oos = product.stockStatus === 'out_of_stock';
  return (
    <article className="h-full">
      <Link
        href={`/products/${product.slug}`}
        className="group flex h-full flex-col overflow-hidden rounded-card bg-white ring-1 ring-line-soft transition-shadow duration-150 ease-out hover:shadow-md motion-reduce:transition-none"
      >
        <span className="relative block aspect-square bg-white p-3">
          {product.image ? (
            <Image
              src={product.image.url}
              alt=""
              width={product.image.width || 800}
              height={product.image.height || 800}
              sizes="(min-width: 1024px) 220px, (min-width: 640px) 33vw, 50vw"
              unoptimized
              priority={priority}
              className={cn('size-full object-contain', oos && 'opacity-60')}
            />
          ) : (
            <span aria-hidden="true" className="flex size-full items-center justify-center rounded-control bg-ivory-50 text-gold-500">
              <LotusIcon width={48} height={48} />
            </span>
          )}
        </span>
        <span className="flex flex-1 flex-col gap-1 border-t border-line-soft px-3 pt-2 pb-3">
          <span className="line-clamp-2 font-semibold text-ink-900 group-hover:text-maroon-700">{product.name}</span>
          {showNameTa && product.nameTa ? (
            <span lang="ta" className="text-small text-ink-600">
              {product.nameTa}
            </span>
          ) : null}
          <StockBadge status={product.stockStatus} className="self-start" />
          <span className="mt-auto pt-1">
            <PriceTag pricePaise={product.pricePaise} mrpPaise={product.mrpPaise} from={product.variantCount > 1} />
          </span>
        </span>
      </Link>
    </article>
  );
}
