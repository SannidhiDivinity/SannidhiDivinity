import Link from 'next/link';
import { BanIcon, CheckCircleIcon } from '@/components/ui/icons';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import type { KitLineDto, KitTierDto } from '@/lib/validation/kits';

const k = messages.kits;

/** "{product}, {label}": a link to the product page only when the product is visible on the shop (AC-24). */
function ItemName({ line }: { line: KitLineDto }) {
  const label = `${line.productName}, ${line.variantLabel}`;
  if (line.productSlug === null) return <span className="text-ink-900">{label}</span>;
  return (
    <Link href={`/products/${line.productSlug}`} className="font-semibold text-maroon-700 underline-offset-4 hover:underline">
      {label}
    </Link>
  );
}

function OutOfStock() {
  return (
    <span className="inline-flex items-center gap-1 text-small font-semibold text-ink-600">
      <BanIcon width={16} height={16} aria-hidden="true" className="shrink-0" />
      <span>{messages.catalogue.stock.out_of_stock}</span>
    </span>
  );
}

/**
 * The selected tier's contents (04a spec Part B §2, §7.4): the included items (no prices) and, when
 * the tier has any, the optional extras (each with its own price, sold separately). Rows are text; the only interactive
 * element in a row is the product link. Only the out-of-stock status is ever told per item (K5); low stock is not.
 */
export function KitContents({ tier }: { tier: KitTierDto }) {
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="kit-included-title" className="flex flex-col gap-2">
        <h2 id="kit-included-title" className="font-serif text-h2 font-bold text-maroon-700">
          {k.whatsInTheKit}
        </h2>
        <p className="text-small text-ink-600">{k.includedSummary(tier.included.length)}</p>
        <ul className="divide-y divide-line-soft rounded-card bg-white ring-1 ring-line-soft">
          {tier.included.map((line, i) => (
            <li key={`${line.productName}-${line.variantLabel}-${i}`} className="flex items-start gap-3 px-4 py-3">
              <span aria-hidden="true" className="mt-0.5 shrink-0 text-success">
                <CheckCircleIcon width={20} height={20} />
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
                <ItemName line={line} />
                <span className="text-small text-ink-600">{k.qty(line.quantity)}</span>
                {line.stockStatus === 'out_of_stock' ? <OutOfStock /> : null}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {tier.optional.length > 0 ? (
        <section aria-labelledby="kit-extras-title" className="flex flex-col gap-2">
          <h2 id="kit-extras-title" className="font-serif text-h2 font-bold text-maroon-700">
            {k.optionalExtras}
          </h2>
          <p className="text-small text-ink-600">{k.optionalExtrasIntro}</p>
          <ul className="divide-y divide-line-soft rounded-card border-[1.5px] border-dashed border-line-strong bg-ivory-100">
            {tier.optional.map((line, i) => (
              <li key={`${line.productName}-${line.variantLabel}-${i}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3">
                <ItemName line={line} />
                <span className="text-small text-ink-600">{k.qty(line.quantity)}</span>
                {line.pricePaise !== null ? <span className="font-semibold text-ink-900">{formatPaise(line.pricePaise * line.quantity)}</span> : null}
                {line.stockStatus === 'out_of_stock' ? <OutOfStock /> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
