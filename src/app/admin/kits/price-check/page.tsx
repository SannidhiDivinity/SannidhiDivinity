// Price check /admin/kits/price-check (04a spec Part A AC-13, AC-15, AC-27, FR-2; Part B §11, §16; A11Y-12; plan
// step 20). requireRole('kits') first. URL state (`show`, `page`) is parsed leniently. ONE rows read with the valid
// keys; when a filter or a later page is shown, ONE more unfiltered read gives the attention count (sub-nav, limit
// form, empty state); ONE discount-limit read. Rows are listed in the server's order with the server's figures and
// status (AC-15); a failed read renders its message, never a throw.
import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { DiscountLimitForm } from '@/components/admin/kits/discount-limit-form';
import { percentText } from '@/components/admin/kits/format';
import { KitsSubnav } from '@/components/admin/kits/kits-subnav';
import { PriceCheckStatus } from '@/components/admin/kits/price-check-status';
import { Badge } from '@/components/ui/badge';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { AlertIcon, CheckCircleIcon } from '@/components/ui/icons';
import { Select } from '@/components/ui/select';
import { parseLenient, toListHref } from '@/lib/catalogue/admin-search-params';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { PRICE_CHECK_PAGE_SIZE, PriceCheckQuery } from '@/lib/validation/admin-kits';
import { getKitDiscountLimit, listPriceCheck, type PriceCheckRow } from '@/server/services/admin-kits';
import { kitsTitle, requireKits, type AdminSearchParams } from '../_lib/page';

const pc = messages.adminKits.priceCheck;
const h1 = messages.adminKits.h1;
const PATH = '/admin/kits/price-check';
const KEYS = ['show', 'page'] as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await kitsTitle(h1.priceCheck) };
}

const money = (paise: number | null) => (paise === null ? '' : formatPaise(paise));
const cell = 'px-3 py-3 align-top max-lg:p-0';

function Row({ row }: { row: PriceCheckRow }) {
  return (
    <tr className="border-b border-line-soft max-lg:flex max-lg:flex-col max-lg:gap-2 max-lg:rounded-card max-lg:border max-lg:bg-white max-lg:p-4">
      <td className={cn(cell, '[overflow-wrap:anywhere]')}>
        <h3 className="font-serif text-h3 font-bold text-maroon-700">{pc.rowTitle(row.kitName, row.tierName)}</h3>
        {row.kitIsActive && row.tierIsActive ? null : (
          <div className="mt-1 flex flex-wrap gap-2">
            {row.kitIsActive ? null : <Badge>{pc.kitInactive}</Badge>}
            {row.tierIsActive ? null : <Badge>{pc.tierInactive}</Badge>}
          </div>
        )}
      </td>
      <td className={cell}>
        <PriceCheckStatus status={row.priceCheck} limitBp={row.limitBp} />
      </td>
      <td className={cn(cell, 'text-ink-900')}>
        <p>{pc.figures(money(row.pricePaise), money(row.itemsTotalPaise), money(row.mrpTotalPaise))}</p>
        <p className="text-small text-ink-600">
          {row.pricingMode === 'fixed' || row.discountBp === null ? pc.modeFixed : pc.modeCalc(percentText(Math.max(0, row.discountBp)))}
        </p>
      </td>
      <td className={cell}>
        <Link
          href={`/admin/kits/${row.kitId}/tiers/${row.tierId}`}
          aria-label={pc.fixName(row.kitName, row.tierName)}
          className={cn(buttonBase, buttonVariants.secondary, 'whitespace-nowrap max-sm:w-full')}
        >
          {pc.fix}
        </Link>
      </td>
    </tr>
  );
}

function LoadError() {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-control border-l-4 border-error bg-error-bg p-3 text-body text-ink-900">
      <AlertIcon width={20} height={20} className="mt-0.5 shrink-0 text-error" />
      <span>{pc.loadError}</span>
    </p>
  );
}

type List = { items: PriceCheckRow[]; total: number };

async function settle<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch {
    return null;
  }
}

// `props` is typed loosely so the page-matrix tests can call every admin page the same way.
export default async function PriceCheckPage(props?: unknown) {
  const { supabase } = await requireKits();
  const { searchParams } = (props ?? {}) as { searchParams?: Promise<AdminSearchParams> };
  const state = parseLenient<PriceCheckQuery>((await searchParams) ?? {}, PriceCheckQuery.shape, KEYS);
  const page = state.page ?? 1;
  const needsAll = Boolean(state.show) || page > 1;

  const [rows, all, limit] = await Promise.all([
    settle<List>(listPriceCheck(supabase, state)),
    needsAll ? settle<List>(listPriceCheck(supabase, {})) : Promise.resolve(null),
    settle(getKitDiscountLimit(supabase)),
  ]);
  const unfiltered = needsAll ? all : rows;
  const attention = unfiltered ? unfiltered.total : null;
  const totalPages = rows ? Math.max(1, Math.ceil(rows.total / PRICE_CHECK_PAGE_SIZE)) : 1;
  const loadFailed = rows === null || limit === null;

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={h1.priceCheck} />
      <KitsSubnav current="price-check" attentionCount={attention} />
      <p className="text-ink-900">{pc.intro}</p>
      <p className="flex items-start gap-2 text-ink-600">
        <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" aria-hidden="true" focusable="false" className="mt-1 shrink-0 text-info">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" />
        </svg>
        <span>{messages.adminKits.profitNote}</span>
      </p>
      {loadFailed ? <LoadError /> : null}
      {limit ? <DiscountLimitForm limitBp={limit.limitBp} updatedAt={limit.updatedAt} attentionCount={attention ?? 0} /> : null}

      <form method="get" action={PATH} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Select name="show" label={pc.show} defaultValue={state.show ?? ''} className="sm:min-w-64">
          <option value="">{pc.allProblems}</option>
          <option value="above_mrp_total">{pc.showAboveMrp}</option>
          <option value="above_items_total">{pc.showAboveItems}</option>
          <option value="discount_over_limit">{pc.showOverLimit}</option>
        </Select>
        <button type="submit" className={cn(buttonBase, buttonVariants.secondary, 'max-sm:w-full')}>
          {pc.apply}
        </button>
      </form>

      {rows === null ? null : rows.total === 0 ? (
        state.show && (attention ?? 0) > 0 ? (
          <EmptyState
            title={pc.noProblem}
            action={
              <Link href={PATH} className={cn(buttonBase, buttonVariants.secondary)}>
                {pc.showAll}
              </Link>
            }
          />
        ) : (
          <EmptyState icon={<CheckCircleIcon width={32} height={32} className="text-success" />} title={pc.emptyTitle} text={pc.emptyText} />
        )
      ) : (
        <section aria-label={pc.caption} className="flex flex-col gap-4">
          <p role="status" className="font-semibold text-ink-900">
            {pc.needAttention(rows.total)}
          </p>
          {/* Rows sit under this heading, not under the discount-limit form h2 (as the kits list). */}
          <h2 className="sr-only">{pc.caption}</h2>
          <table className="w-full border-collapse text-left max-lg:contents">
            <caption className="sr-only">{pc.caption}</caption>
            <thead className="max-lg:sr-only">
              <tr className="border-b border-line-strong">
                <th scope="col" className="px-3 py-2 font-semibold">
                  {messages.adminKits.subnav.kits}
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  {messages.adminKits.list.columns[5]}
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  {messages.adminKits.tier.price}
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  <span className="sr-only">{pc.fix}</span>
                </th>
              </tr>
            </thead>
            <tbody className="max-lg:flex max-lg:flex-col max-lg:gap-3">
              {rows.items.map((row) => (
                <Row key={row.tierId} row={row} />
              ))}
            </tbody>
          </table>
          <AdminPagination page={page} totalPages={totalPages} hrefFor={(p) => toListHref<PriceCheckQuery>(PATH, KEYS, state, { page: p })} />
        </section>
      )}
    </div>
  );
}
