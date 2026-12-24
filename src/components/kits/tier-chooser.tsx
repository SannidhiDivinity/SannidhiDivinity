'use client';

import { BanIcon } from '@/components/ui/icons';
import { Badge } from '@/components/ui/badge';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import type { KitTierDto } from '@/lib/validation/kits';
import { cn } from '@/lib/cn';
import { isShownKitPrice } from './kit-price';

type TierChooserProps = { tiers: KitTierDto[]; selectedSlug: string; onSelect(slug: string): void };

/**
 * Tier chooser (04a spec Part B §2, §7.2): a GET form with one native radio card per tier (arrow keys are the
 * browser's own). Out-of-stock tiers stay selectable and say so. With JavaScript the parent updates the page in place;
 * without it, the noscript submit button reloads the page with ?tier=.
 */
export function TierChooser({ tiers, selectedSlug, onSelect }: TierChooserProps) {
  return (
    <form method="get">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold text-ink-900">{messages.kits.chooseYourKit}</legend>
        <div className="grid gap-2 lg:grid-cols-3">
          {tiers.map((t) => {
            const checked = t.slug === selectedSlug;
            const oos = t.stockStatus === 'out_of_stock';
            return (
              <label
                key={t.slug}
                className={cn(
                  'relative flex min-h-11 cursor-pointer flex-col gap-1 rounded-card border-[1.5px] px-4 py-3',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-maroon-700',
                  checked ? 'border-maroon-700 bg-maroon-50' : 'border-line-strong bg-white hover:border-maroon-700',
                )}
              >
                <input
                  type="radio"
                  name="tier"
                  value={t.slug}
                  checked={checked}
                  onChange={() => onSelect(t.slug)}
                  className="absolute inset-0 z-10 m-0 size-full cursor-pointer appearance-none rounded-card opacity-0"
                />
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className={cn('font-semibold', checked ? 'text-maroon-700' : 'text-ink-900')}>{t.name}</span>
                  {t.isPopular ? <Badge>{messages.kits.popular}</Badge> : null}
                </span>
                {t.description ? <span className="text-small text-ink-600">{t.description}</span> : null}
                {isShownKitPrice(t.pricePaise) ? <span className="font-semibold text-ink-900">{formatPaise(t.pricePaise)}</span> : null}
                {oos ? (
                  <span className="inline-flex items-center gap-1 text-small font-semibold text-ink-600">
                    <BanIcon width={16} height={16} aria-hidden="true" className="shrink-0" />
                    <span>{messages.catalogue.stock.out_of_stock}</span>
                  </span>
                ) : null}
              </label>
            );
          })}
        </div>
      </fieldset>
      <noscript>
        <button
          type="submit"
          className="mt-3 inline-flex min-h-12 items-center justify-center rounded-control bg-maroon-700 px-6 font-semibold text-white hover:bg-maroon-800"
        >
          {messages.kits.showThisKit}
        </button>
      </noscript>
    </form>
  );
}
