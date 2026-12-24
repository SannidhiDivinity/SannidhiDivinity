// PriceCheckStatus (04a spec Part B §2; Part A AC-13; A11Y-17 colour never alone): one span, an icon and the text.
// The status comes from the server's quote; the limit is the store setting in basis points (null: not readable).
import { AlertIcon, CheckCircleIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { PriceCheckStatus as Status } from '@/lib/validation/admin-kits';
import { percentText } from './format';

const t = messages.adminKits.priceCheckStatus;

function DashIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12h8" />
    </svg>
  );
}

export function PriceCheckStatus({ status, limitBp, className }: { status: Status | null; limitBp: number | null; className?: string }) {
  let text: string;
  let tone: string;
  let icon;
  switch (status) {
    case 'ok':
      text = t.ok;
      tone = 'text-success';
      icon = <CheckCircleIcon width={18} height={18} aria-hidden="true" className="shrink-0" />;
      break;
    case 'above_mrp_total':
      text = t.above_mrp_total;
      tone = 'text-error';
      icon = <AlertIcon width={18} height={18} aria-hidden="true" className="shrink-0" />;
      break;
    case 'above_items_total':
      text = t.above_items_total;
      tone = 'text-gold-700';
      icon = <AlertIcon width={18} height={18} aria-hidden="true" className="shrink-0" />;
      break;
    case 'discount_over_limit':
      text = limitBp === null ? messages.adminKits.priceCheck.showOverLimit : t.discount_over_limit(percentText(limitBp));
      tone = 'text-gold-700';
      icon = <AlertIcon width={18} height={18} aria-hidden="true" className="shrink-0" />;
      break;
    default:
      text = t.notPriced;
      tone = 'text-ink-600';
      icon = <DashIcon />;
  }
  return (
    <span data-status={status ?? 'none'} className={cn('inline-flex items-center gap-1.5 text-small font-semibold text-ink-900', className)}>
      <span className={cn('inline-flex shrink-0', tone)}>{icon}</span>
      {text}
    </span>
  );
}
