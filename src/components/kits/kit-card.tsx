import Image from 'next/image';
import Link from 'next/link';
import { PriceTag } from '@/components/catalogue/price-tag';
import { StockBadge } from '@/components/catalogue/stock-badge';
import { LotusIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import type { KitCardDto } from '@/lib/validation/kits';
import { cn } from '@/lib/cn';
import { isShownKitPrice } from './kit-price';

type KitCardProps = {
  kit: KitCardDto;
  /** Load the image eagerly (first row above the fold). */
  priority?: boolean;
};

/**
 * Kit card (04a spec Part B §2, ProductCard twin): one link to the kit page, decorative image (alt=""), name, the
 * pooja it is for, the best tier's stock text and the shown price ("From" only when a dearer tier exists). No MRP,
 * saving or tier count, and nothing interactive inside the link. Every figure is the server's. A price under ₹1 is
 * never shown (the card then shows only its stock text).
 */
export function KitCard({ kit, priority = false }: KitCardProps) {
  const oos = kit.stockStatus === 'out_of_stock';
  return (
    <article className="h-full">
      <Link
        href={`/kits/${kit.slug}`}
        className="group flex h-full flex-col overflow-hidden rounded-card bg-white ring-1 ring-line-soft transition-shadow duration-150 ease-out hover:shadow-md motion-reduce:transition-none"
      >
        <span className="relative block aspect-square bg-white p-3">
          {kit.image ? (
            <Image
              src={kit.image.url}
              alt=""
              width={kit.image.width || 800}
              height={kit.image.height || 800}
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
          <span className="line-clamp-2 font-semibold text-ink-900 group-hover:text-maroon-700">{kit.name}</span>
          {kit.pooja ? <span className="line-clamp-2 text-small text-ink-600">{messages.kits.forPooja(kit.pooja.name)}</span> : null}
          <StockBadge status={kit.stockStatus} className="self-start" />
          {isShownKitPrice(kit.pricePaise) ? (
            <span className="mt-auto pt-1">
              <PriceTag pricePaise={kit.pricePaise} mrpPaise={kit.pricePaise} from={kit.priceVaries} />
            </span>
          ) : null}
        </span>
      </Link>
    </article>
  );
}
