// Admin home stock card (03b spec Part B §7; AC-14; A11Y-15). Server-safe and data-free: the dashboard
// reads the counts (store_admin / inventory_operator only) and passes them; `null` means they could not be read.
// Page content, not an event: no live region.
import Link from 'next/link';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BanIcon, CheckCircleIcon, ClockIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

export function LowStockCard({ counts }: { counts: { out: number; low: number } | null }) {
  const t = messages.adminInventory.card;
  const link = (href: string, label: string, variant: 'secondary' | 'ghost') => (
    <Link href={href} className={cn(buttonBase, buttonVariants[variant], 'min-h-12 self-start max-sm:w-full')}>
      {label}
    </Link>
  );

  let body;
  if (counts === null) {
    body = (
      <>
        <p className="text-ink-900">{t.error}</p>
        {link('/admin/inventory', t.goToInventory, 'ghost')}
      </>
    );
  } else if (counts.out === 0 && counts.low === 0) {
    body = (
      <>
        <p className="flex items-center gap-2 text-ink-900">
          <CheckCircleIcon width={20} height={20} className="shrink-0 text-success" />
          <span>{t.none}</span>
        </p>
        {link('/admin/inventory', t.goToInventory, 'ghost')}
      </>
    );
  } else if (counts.out === 0) {
    body = (
      <>
        <p className="flex items-center gap-2 font-semibold text-ink-900">
          <ClockIcon width={20} height={20} className="shrink-0 text-warning" />
          <span>{t.onlyLow(counts.low)}</span>
        </p>
        {link('/admin/inventory/low-stock', t.seeLowStock, 'secondary')}
      </>
    );
  } else {
    body = (
      <>
        <p className="font-serif text-h2 font-bold text-ink-900">{t.total(counts.out + counts.low)}</p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-900">
          <span className="inline-flex items-center gap-1">
            <BanIcon width={18} height={18} className="shrink-0 text-ink-600" />
            <span>{t.outOfStock(counts.out)}</span>
          </span>
          {' '}
          <span>{t.separator}</span>{' '}
          <span className="inline-flex items-center gap-1">
            <ClockIcon width={18} height={18} className="shrink-0 text-warning" />
            <span>{t.lowOnStock(counts.low)}</span>
          </span>
        </p>
        {link('/admin/inventory/low-stock', t.seeLowStock, 'secondary')}
      </>
    );
  }

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-serif text-h2 font-bold text-maroon-700">{t.title}</h2>
      {body}
    </Card>
  );
}
