// BeforeAfter (03b spec Part B §2; A11Y-9): "₹1,000 → ₹1,100" / "12 → 7". The arrow is aria-hidden and followed by a
// visually hidden "changes to", so the meaning never rests on the arrow. Optional difference "(+₹100)" / "(−₹50)"
// (true minus U+2212); `unchanged` prints the single value with the visible word "(unchanged)".
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';

const MINUS = '\u2212';

export type BeforeAfterProps = { before: number; after: number; format: 'rupees' | 'count'; showDiff?: boolean; unchanged?: boolean };

export function BeforeAfter({ before, after, format, showDiff = false, unchanged = false }: BeforeAfterProps) {
  const t = messages.adminInventory.beforeAfter;
  const show = (n: number) => (format === 'rupees' ? formatPaise(n) : String(n));
  if (unchanged) {
    return (
      <span>
        {show(before)} {t.unchanged}
      </span>
    );
  }
  const diff = after - before;
  return (
    <span>
      {show(before)} <span aria-hidden="true">→</span>
      <span className="sr-only">{t.changesTo}</span> {show(after)}
      {showDiff ? ` (${diff < 0 ? MINUS : '+'}${show(Math.abs(diff))})` : null}
    </span>
  );
}
