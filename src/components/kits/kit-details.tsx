'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import type { KitDetailDto } from '@/lib/validation/kits';
import { KitContents } from './kit-contents';
import { isShownKitPrice } from './kit-price';
import { KitPriceBlock } from './kit-price-block';
import { TierChooser } from './tier-chooser';

/**
 * Text column of /kits/<slug> (04a spec Part B §7): h1, pooja link, description, tier chooser, price and stock, and
 * contents of the selected tier. Every tier is in the props, so a tier change is instant: the URL gets ?tier=<slug>
 * by history.replaceState (no new history entry) and one polite announcement is made. No cart, quantity or rating.
 */
export function KitDetails({ kit }: { kit: KitDetailDto }) {
  const pathname = usePathname();
  const [selectedSlug, setSelectedSlug] = useState(kit.selectedTierSlug);
  const [announcement, setAnnouncement] = useState('');
  const tiers = kit.tiers;
  const selected = tiers.find((t) => t.slug === selectedSlug) ?? tiers[0];
  if (!selected) return null;
  const anotherTierInStock = tiers.some((t) => t.slug !== selected.slug && t.stockStatus !== 'out_of_stock');

  function select(slug: string) {
    const t = tiers.find((x) => x.slug === slug);
    if (!t) return;
    setSelectedSlug(slug);
    const stock = messages.catalogue.stock[t.stockStatus];
    // A price under ₹1 is never announced (review 2026-12-24): such a tier is out of stock and reads as that only.
    setAnnouncement(
      isShownKitPrice(t.pricePaise)
        ? messages.kits.kit.tierSelected(t.name, formatPaise(t.pricePaise), stock)
        : messages.kits.kit.tierSelectedNoPrice(t.name, messages.catalogue.stock.out_of_stock),
    );
    const path = pathname ?? window.location.pathname;
    window.history.replaceState(window.history.state, '', `${path}?${new URLSearchParams({ tier: slug }).toString()}`);
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-h1 font-bold text-maroon-700 lg:text-h1-lg">{kit.name}</h1>
        {kit.pooja ? (
          <Link href={`/poojas/${kit.pooja.slug}`} className="inline-flex min-h-11 items-center self-start font-semibold text-maroon-700 underline underline-offset-4">
            {messages.kits.forPooja(kit.pooja.name)}
          </Link>
        ) : null}
        {kit.description ? <p className="max-w-prose whitespace-pre-line text-ink-900">{kit.description}</p> : null}
      </div>

      {tiers.length > 1 ? <TierChooser tiers={tiers} selectedSlug={selected.slug} onSelect={select} /> : null}

      <KitPriceBlock tier={selected} anotherTierInStock={anotherTierInStock} />

      <KitContents tier={selected} />

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
