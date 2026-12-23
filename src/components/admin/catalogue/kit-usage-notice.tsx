// "Used in kits" on the 03a screens (04a spec Part A AC-16; Part B §14; A11Y-20; plan step 21). Advisory only: it never
// blocks a dialog or a save. The rows are admin_kit_usage's, in its order (kit name, then tier display order); a
// failed read says so instead.
import Link from 'next/link';
import { messages } from '@/lib/i18n/messages/en';
import type { KitUsage } from '@/server/services/admin-kits';

const u = messages.adminKits.usage;
const MAX_KITS_NAMED = 5;

export type KitUsageState = { status: 'ok'; uses: KitUsage[] } | { status: 'error' };

type KitGroup = { kitId: string; kitName: string; tiers: string[] };

function groupByKit(uses: KitUsage[]): KitGroup[] {
  const out: KitGroup[] = [];
  for (const use of uses) {
    let group = out.find((g) => g.kitId === use.kitId);
    if (!group) {
      group = { kitId: use.kitId, kitName: use.kitName, tiers: [] };
      out.push(group);
    }
    if (!group.tiers.includes(use.tierName)) group.tiers.push(use.tierName);
  }
  return out;
}

/** "{Kit} ({Tier}, {Tier}), …" with at most 5 kits, then "and {n} more". */
function kitList(groups: KitGroup[]): string {
  const named = groups.slice(0, MAX_KITS_NAMED).map((g) => `${g.kitName} (${g.tiers.join(', ')})`);
  if (groups.length > MAX_KITS_NAMED) named.push(u.andMore(groups.length - MAX_KITS_NAMED));
  return named.join(', ');
}

/** Distinct kits over all rows (the variants list's "In {n} kits"). */
export function kitUsageKitCount(uses: KitUsage[]): number {
  return new Set(uses.map((x) => x.kitId)).size;
}

/** Inside the 03a deactivate dialogs: live tiers that will go out of stock, and live kits offering it as an extra. */
export function KitUsageWarning({ usage }: { usage: KitUsageState }) {
  if (usage.status === 'error') return <p className="text-ink-900">{u.failed}</p>;
  const live = usage.uses.filter((x) => x.kitIsActive && x.tierIsActive);
  const included = groupByKit(live.filter((x) => x.role === 'included'));
  const extras = kitUsageKitCount(live.filter((x) => x.role === 'optional'));
  if (included.length === 0 && extras === 0) return null;
  return (
    <>
      {included.length > 0 ? <p className="font-bold text-ink-900">{u.productIncluded(included.length, kitList(included))}</p> : null}
      {extras > 0 ? <p className="text-ink-900">{u.extraIn(extras)}</p> : null}
    </>
  );
}

function InfoIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" aria-hidden="true" focusable="false" className="mt-0.5 shrink-0 text-info">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  );
}

/** Under the variant edit form's price: every kit that uses the variant, and a link to the price check. */
export function KitUsageNotice({ usage }: { usage: KitUsageState }) {
  if (usage.status === 'ok' && usage.uses.length === 0) return null;
  const groups = usage.status === 'ok' ? groupByKit(usage.uses) : [];
  return (
    <p role="note" className="flex items-start gap-2 rounded-control border-l-4 border-info bg-white p-3 text-body text-ink-900">
      <InfoIcon />
      <span>
        {usage.status === 'error' ? (
          u.failed
        ) : (
          <>
            {u.usedIn(groups.length, kitList(groups))}{' '}
            <Link href="/admin/kits/price-check" className="font-semibold text-maroon-700 underline underline-offset-2">
              {messages.adminKits.kit.seePriceCheck}
            </Link>
          </>
        )}
      </span>
    </p>
  );
}
