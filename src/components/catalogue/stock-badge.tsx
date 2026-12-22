import { BanIcon, CheckCircleIcon, ClockIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import type { StockStatus } from '@/lib/validation/catalogue';
import { cn } from '@/lib/cn';

const LOOK: Record<StockStatus, { Icon: typeof CheckCircleIcon; className: string }> = {
  in_stock: { Icon: CheckCircleIcon, className: 'text-success' },
  low_stock: { Icon: ClockIcon, className: 'text-warning' },
  out_of_stock: { Icon: BanIcon, className: 'rounded-full bg-ivory-100 px-2 text-ink-600' },
};

/** The stock status as text with a decorative icon (A11Y-8). The server supplies the status; never a number. */
export function StockBadge({ status, className }: { status: StockStatus; className?: string }) {
  const { Icon, className: look } = LOOK[status];
  return (
    <span className={cn('inline-flex items-center gap-1 py-0.5 text-small font-semibold', look, className)}>
      <Icon width={16} height={16} className="shrink-0" />
      <span>{messages.catalogue.stock[status]}</span>
    </span>
  );
}
