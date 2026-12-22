// The stock action links of one list row (03b spec Part B §3, §6; A11Y-5, A11Y-14): the receive link full width on its
// own line below 640 px, then adjust and history side by side (half width, 48 px), in a row on desktop. Accessible
// names carry the SKU; only the receive link uses the 03a receive name (03a e2e counts those, AC-37).
import Link from 'next/link';
import type { ReactNode } from 'react';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { variantStockHref, type StockFrom } from './variant-stock-nav';

const half = cn(buttonBase, buttonVariants.secondary, 'min-h-12 whitespace-nowrap px-3');

export function StockRowLinks({ variantId, sku, from, children }: { variantId: string; sku: string; from: StockFrom; children?: ReactNode }) {
  const c = messages.adminCatalogue.variant;
  const l = messages.adminInventory.links;
  return (
    <span className="flex flex-col items-start gap-2 lg:flex-row lg:flex-wrap lg:items-center">
      <Link
        href={variantStockHref(variantId, 'receive', from)}
        aria-label={c.receiveName(sku)}
        className={cn(buttonBase, buttonVariants.secondary, 'min-h-12 whitespace-nowrap max-sm:w-full')}
      >
        {c.receive}
      </Link>
      <span className="grid grid-cols-2 gap-2 max-sm:w-full lg:flex">
        <Link href={variantStockHref(variantId, 'adjust', from)} aria-label={l.adjustName(sku)} className={half}>
          {l.adjust}
        </Link>
        <Link href={variantStockHref(variantId, 'history', from)} aria-label={l.historyName(sku)} className={half}>
          {l.history}
        </Link>
      </span>
      {children}
    </span>
  );
}
