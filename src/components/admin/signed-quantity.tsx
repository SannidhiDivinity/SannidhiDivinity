// SignedQuantity (03b spec Part B §2; A11Y-15, A11Y-19): a stock change as sign plus word plus icon, never colour
// alone. "+10" / "−5" (true minus U+2212) with a visually hidden "added" / "removed" before the number. Colour is a
// secondary cue (success for an addition, ink for a removal; a removal is not a mistake, so never the error colour).
import { ArrowDownIcon, ArrowUpIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

const MINUS = '\u2212';

export function SignedQuantity({ value, label, kind }: { value: number; label?: string; kind: 'onHand' | 'reserved' }) {
  const t = messages.adminInventory.signed;
  const up = value > 0;
  const Icon = up ? ArrowUpIcon : ArrowDownIcon;
  return (
    <span data-kind={kind} className={cn('inline-flex items-center gap-1 whitespace-nowrap', up ? 'text-success' : 'text-ink-900')}>
      {label ? <span className="text-ink-900">{label}</span> : null}
      <span className="sr-only">{up ? t.added : t.removed}</span>
      <Icon width={16} height={16} className="shrink-0" />
      <span className="font-semibold">{up ? `+${value}` : `${MINUS}${Math.abs(value)}`}</span>
    </span>
  );
}
