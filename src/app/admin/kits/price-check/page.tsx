// Price check /admin/kits/price-check (04a spec Part A AC-13, AC-15, AC-27; Part B §11, §16). Plan step 15 shell:
// requireRole('kits') first, then ONE unfiltered first-page price-check read, which also gives the sub-nav count.
// Rows are listed as the server orders and computes them (Part A AC-15). The limit form and the "Show" filter
// arrive with plan step 20.
import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { KitsSubnav } from '@/components/admin/kits/kits-subnav';
import { percentText } from '@/components/admin/kits/format';
import { PriceCheckStatus } from '@/components/admin/kits/price-check-status';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { CheckCircleIcon } from '@/components/ui/icons';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import { listPriceCheck, type PriceCheckRow } from '@/server/services/admin-kits';
import { kitsTitle, requireKits } from '../_lib/page';

const pc = messages.adminKits.priceCheck;
const h1 = messages.adminKits.h1;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await kitsTitle(h1.priceCheck) };
}

const money = (paise: number | null) => (paise === null ? '' : formatPaise(paise));

function Row({ row }: { row: PriceCheckRow }) {
  return (
    <li className="flex flex-col gap-2 rounded-card border border-line-soft bg-white p-4">
      <h3 className="font-serif text-h3 font-bold text-maroon-700 [overflow-wrap:anywhere]">{pc.rowTitle(row.kitName, row.tierName)}</h3>
      <PriceCheckStatus status={row.priceCheck} limitBp={row.limitBp} />
      <p className="text-ink-900">{pc.figures(money(row.pricePaise), money(row.itemsTotalPaise), money(row.mrpTotalPaise))}</p>
      <p className="text-small text-ink-600">{row.pricingMode === 'fixed' || row.discountBp === null ? pc.modeFixed : pc.modeCalc(percentText(row.discountBp))}</p>
      <div className="flex flex-wrap gap-2">
        {row.kitIsActive ? null : <Badge>{pc.kitInactive}</Badge>}
        {row.tierIsActive ? null : <Badge>{pc.tierInactive}</Badge>}
      </div>
      <Link
        href={`/admin/kits/${row.kitId}/tiers/${row.tierId}`}
        aria-label={pc.fixName(row.kitName, row.tierName)}
        className="inline-flex min-h-11 items-center self-start font-semibold text-maroon-700 underline underline-offset-2"
      >
        {pc.fix}
      </Link>
    </li>
  );
}

export default async function PriceCheckPage() {
  const { supabase } = await requireKits();
  let list: { items: PriceCheckRow[]; total: number } | null = null;
  try {
    list = await listPriceCheck(supabase, {});
  } catch {
    list = null;
  }
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={h1.priceCheck} />
      <KitsSubnav current="price-check" attentionCount={list ? list.total : null} />
      <p className="text-ink-900">{pc.intro}</p>
      <p className="text-ink-600">{messages.adminKits.profitNote}</p>
      {list === null ? (
        <EmptyState title={pc.loadError} text={messages.adminCatalogue.list.errorText} />
      ) : list.total === 0 ? (
        <EmptyState icon={<CheckCircleIcon width={32} height={32} />} title={pc.emptyTitle} text={pc.emptyText} />
      ) : (
        <section aria-labelledby="price-check-rows" className="flex flex-col gap-3">
          <h2 id="price-check-rows" className="font-serif text-h2 font-bold text-maroon-700 lg:text-h2-lg">
            {pc.needAttention(list.total)}
          </h2>
          <ul className="flex flex-col gap-3">
            {list.items.map((row) => (
              <Row key={row.tierId} row={row} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
