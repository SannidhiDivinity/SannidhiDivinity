import { discountPercent, formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

const m = messages.catalogue.price;

type PriceTagProps = {
  pricePaise: number;
  mrpPaise: number;
  /** "From " prefix (C7): the product has more than one active variant. */
  from?: boolean;
  size?: 'sm' | 'lg';
};

/**
 * Price, struck MRP and "(n% off)" (spec Part B §2, A11Y-9). MRP and discount render only when the floored
 * discount is at least 1 %; the struck MRP carries a visually hidden "MRP" prefix.
 */
export function PriceTag({ pricePaise, mrpPaise, from = false, size = 'sm' }: PriceTagProps) {
  const pct = discountPercent(pricePaise, mrpPaise);
  const lg = size === 'lg';
  return (
    <div className={cn('flex flex-wrap items-baseline gap-x-2', lg ? 'gap-y-1' : 'gap-y-0.5')}>
      <span className={cn('font-semibold text-ink-900', lg ? 'text-h2 lg:text-h2-lg' : 'text-body')}>
        {from ? `${m.from} ` : null}
        {formatPaise(pricePaise)}
      </span>
      {pct ? (
        <>
          <s className={cn('text-ink-600', lg ? 'text-body' : 'text-small')}>
            <span className="sr-only">{m.mrp}</span> {formatPaise(mrpPaise)}
          </s>
          <span className={cn('font-semibold text-success', lg ? 'text-body' : 'text-small')}>{m.percentOff(pct)}</span>
        </>
      ) : null}
    </div>
  );
}
