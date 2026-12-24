import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';

/**
 * Saving against buying the items separately (04a spec Part B §2, §7.3). Both figures come from Postgres as they are;
 * nothing renders when there is no saving (never negative, never a percentage or an MRP).
 */
export function SavingLine({ savingPaise, itemsTotalPaise }: { savingPaise: number; itemsTotalPaise: number }) {
  if (!(savingPaise > 0)) return null;
  return <p className="font-semibold text-success">{messages.kits.youSave(formatPaise(savingPaise), formatPaise(itemsTotalPaise))}</p>;
}
