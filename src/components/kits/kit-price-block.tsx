import Link from 'next/link';
import { StockBadge } from '@/components/catalogue/stock-badge';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import type { KitTierDto } from '@/lib/validation/kits';
import { isShownKitPrice } from './kit-price';
import { SavingLine } from './saving-line';

/**
 * Price and stock of the selected tier (04a spec Part B §2, §7.3): price, the tax-inclusive note, the saving line,
 * the stock text and, when this tier is out of stock, what to do next. All values are the server's. A price under ₹1
 * (an out-of-stock tier whose price drifted) shows no price, tax note or saving line.
 */
export function KitPriceBlock({ tier, anotherTierInStock }: { tier: KitTierDto; anotherTierInStock: boolean }) {
  const oos = tier.stockStatus === 'out_of_stock';
  return (
    <div className="flex flex-col items-start gap-2">
      {isShownKitPrice(tier.pricePaise) ? (
        <>
          <div className="flex flex-col gap-1">
            <p className="text-h2 font-semibold text-ink-900 lg:text-h2-lg">{formatPaise(tier.pricePaise)}</p>
            <p className="text-small text-ink-600">{messages.catalogue.price.taxInclusive}</p>
          </div>
          <SavingLine savingPaise={tier.savingPaise} itemsTotalPaise={tier.itemsTotalPaise} />
        </>
      ) : null}
      <StockBadge status={tier.stockStatus} />
      {oos ? (
        anotherTierInStock ? (
          <p className="text-small text-ink-600">{messages.kits.kit.tierOutOfStock}</p>
        ) : (
          <>
            <p className="text-small text-ink-600">{messages.kits.kit.allOutOfStock}</p>
            <Link href="/kits" className="inline-flex min-h-11 items-center font-semibold text-maroon-700 underline underline-offset-4">
              {messages.kits.kit.seeOtherKits}
            </Link>
          </>
        )
      ) : null}
    </div>
  );
}
