'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import type { ProductDetailDto } from '@/lib/validation/catalogue';
import { PriceTag } from './price-tag';
import { StockBadge } from './stock-badge';
import { VariantSelector } from './variant-selector';

const c = messages.catalogue;

/**
 * Details column of /products/<slug> (spec Part B §5; AC-10, AC-11, R1). The selected variant drives price,
 * MRP, % off, stock and SKU in place; the URL gets ?variant=<SKU> by history.replaceState (no history entry,
 * no server round trip). No cart, quantity, wishlist, rating or delivery estimate (A11Y-17).
 */
export function ProductDetails({ product }: { product: ProductDetailDto }) {
  const pathname = usePathname();
  const [selectedId, setSelectedId] = useState(product.defaultVariantId);
  const [announcement, setAnnouncement] = useState('');
  const variants = product.variants;
  const selected = variants.find((v) => v.id === selectedId) ?? variants[0];
  const allOut = variants.every((v) => v.stockStatus === 'out_of_stock');
  const othersAvailable = variants.some((v) => v.id !== selected?.id && v.stockStatus !== 'out_of_stock');
  const category = product.breadcrumb[product.breadcrumb.length - 1];

  function select(id: string) {
    const v = variants.find((x) => x.id === id);
    if (!v) return;
    setSelectedId(id);
    setAnnouncement(c.product.variantSelected(v.label, formatPaise(v.pricePaise), c.stock[v.stockStatus]));
    const path = pathname ?? window.location.pathname;
    window.history.replaceState(null, '', `${path}?${new URLSearchParams({ variant: v.sku }).toString()}`);
  }

  if (!selected) return null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-h1 font-bold text-maroon-700 lg:text-h1-lg">{product.name}</h1>
        {selected.label ? <p className="font-semibold text-maroon-700">{selected.label}</p> : null}
      </div>

      <div className="flex flex-col gap-1">
        <PriceTag pricePaise={selected.pricePaise} mrpPaise={selected.mrpPaise} size="lg" />
        <p className="text-small text-ink-600">{c.price.taxInclusive}</p>
      </div>

      <div className="flex flex-col items-start gap-1">
        <StockBadge status={selected.stockStatus} />
        {allOut ? (
          <>
            <p className="text-small text-ink-600">{c.product.productOutOfStock}</p>
            {category ? (
              <Link href={`/shop/${category.slug}`} className="inline-flex min-h-11 items-center font-semibold text-maroon-700 underline underline-offset-4">
                {c.product.seeMoreIn(category.name)}
              </Link>
            ) : null}
          </>
        ) : selected.stockStatus === 'out_of_stock' ? (
          <p className="text-small text-ink-600">
            {c.product.optionOutOfStock}
            {othersAvailable ? ` ${c.product.anotherOptionAvailable}` : null}
          </p>
        ) : null}
      </div>

      {variants.length > 1 ? <VariantSelector variants={variants} selectedId={selected.id} onSelect={select} /> : null}

      <p className="text-small text-ink-600">{c.product.sku(selected.sku)}</p>

      {product.description ? <p className="max-w-prose whitespace-pre-line text-ink-900">{product.description}</p> : null}

      {product.specifications.length > 0 ? (
        <section aria-labelledby="product-specs" className="flex flex-col gap-3">
          <h2 id="product-specs" className="font-serif text-h2 font-bold text-maroon-700">
            {c.product.specifications}
          </h2>
          <dl className="grid grid-cols-1 overflow-hidden rounded-card border border-line-soft bg-white sm:grid-cols-[max-content_1fr]">
            {product.specifications.map((s, i) => (
              <div key={`${s.label}-${i}`} className="contents">
                <dt className="border-line-soft bg-ivory-100 px-4 pt-2 text-small font-semibold text-ink-900 sm:border-b sm:py-2">{s.label}</dt>
                <dd className="border-b border-line-soft px-4 pb-2 text-ink-900 sm:py-2">{s.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
