// Stock-history page /admin/inventory/variants/<variantId>/history (03b spec Part A AC-8–AC-11, AC-27; Part B §5).
// requireRole('inventory') first (store_admin, inventory_operator); a malformed or unknown id → admin 404. GET filter
// form (`type`, `from_date`, `to_date`; invalid values dropped, an inverted range drops both dates), 25 rows a page,
// a page past the last renders the last page, `from` kept on every link. A failed read (variant or history) renders
// the error state.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { BusyRegion, FilterFormSync } from '@/components/admin/catalogue/busy-region';
import { VariantStockFigures } from '@/components/admin/catalogue/variant-stock-figures';
import { HistoryFilters } from '@/components/admin/inventory/history-filters';
import { HistorySummary } from '@/components/admin/inventory/history-summary';
import { MovementList } from '@/components/admin/inventory/movement-list';
import { VariantStockNav, variantStockHref, type StockFrom } from '@/components/admin/inventory/variant-stock-nav';
import { VariantSummary } from '@/components/admin/inventory/variant-summary';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { parseStockHistoryParams, stockHistoryPath, toStockHistoryHref } from '@/lib/catalogue/stock-history-params';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { requireRole } from '@/server/auth/session';
import { STOCK_PAGE_SIZE, stockHistory } from '@/server/services/stock';
import { isUuid } from '../../../../catalogue/_lib/page';
import { backLink, fallbackBackLink, parseFrom, stockPageTitle, tryLoadStockVariant } from '../_lib/stock-page';

const t = messages.adminInventory;
const h = t.history;
const FORM_ID = 'stock-history-filters';

type Props = {
  params: Promise<{ variantId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { variantId } = await params;
  return { title: await stockPageTitle(h.title, variantId) };
}

/** Adds the back-link origin to a history URL (the filter state helper does not know about `from`). */
function withFrom(href: string, from: StockFrom): string {
  if (from === 'inventory') return href;
  return `${href}${href.includes('?') ? '&' : '?'}from=${from}`;
}

export default async function StockHistoryPage({ params, searchParams }: Props) {
  const { supabase } = await requireRole('inventory');
  const { variantId } = await params;
  if (!isUuid(variantId)) notFound();
  const v = await tryLoadStockVariant(supabase, variantId);
  if (v === null) notFound();
  const sp = (await searchParams) ?? {};
  const from = parseFrom(sp.from);
  if (v === 'error') {
    // Plan step 17: a failed variant read renders the history error state, never a throw.
    const back = fallbackBackLink(from);
    return (
      <div className="flex flex-col gap-6">
        <AdminPageHeader title={h.title} backHref={back.href} backLabel={back.label} />
        <EmptyState
          title={h.errorTitle}
          text={h.errorText}
          action={
            <Link href={withFrom(toStockHistoryHref(variantId, parseStockHistoryParams(sp)), from)} className={cn(buttonBase, buttonVariants.secondary)}>
              {h.tryAgain}
            </Link>
          }
        />
      </div>
    );
  }
  const back = backLink(from, v);
  const state = parseStockHistoryParams(sp);
  const filtered = state.type !== undefined || state.from_date !== undefined || state.to_date !== undefined;
  const clearHref = withFrom(stockHistoryPath(v.variantId), from);

  let list: Awaited<ReturnType<typeof stockHistory>> | null = null;
  try {
    list = await stockHistory(supabase, v.variantId, state);
  } catch {
    list = null;
  }
  const totalPages = list ? Math.max(1, Math.ceil(list.total / STOCK_PAGE_SIZE)) : 1;
  const first = list ? (list.page - 1) * STOCK_PAGE_SIZE + 1 : 0;
  const last = list ? first + list.items.length - 1 : 0;

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={h.title} backHref={back.href} backLabel={back.label}>
        <VariantSummary variant={v} />
        <VariantStockFigures onHand={v.onHand} reserved={v.reserved} lowStockThreshold={v.lowStockThreshold} />
      </AdminPageHeader>
      <VariantStockNav variantId={v.variantId} sku={v.sku} current="history" from={from} />

      <HistoryFilters
        formId={FORM_ID}
        action={stockHistoryPath(v.variantId)}
        from={from === 'inventory' ? '' : from}
        type={state.type ?? ''}
        fromDate={state.from_date ?? ''}
        toDate={state.to_date ?? ''}
        clearHref={filtered ? clearHref : null}
      />
      <FilterFormSync
        formId={FORM_ID}
        values={{
          type: state.type ?? '',
          from_date: state.from_date ?? '',
          to_date: state.to_date ?? '',
        }}
      />

      {list === null ? (
        <EmptyState
          title={h.errorTitle}
          text={h.errorText}
          action={
            <Link href={withFrom(toStockHistoryHref(v.variantId, state), from)} className={cn(buttonBase, buttonVariants.secondary)}>
              {h.tryAgain}
            </Link>
          }
        />
      ) : list.items.length === 0 ? (
        filtered ? (
          <EmptyState
            title={h.noResultsTitle}
            text={h.noResultsText}
            action={
              <Link href={clearHref} className={cn(buttonBase, buttonVariants.secondary)}>
                {h.clearFilters}
              </Link>
            }
          />
        ) : (
          <EmptyState
            title={h.emptyTitle}
            text={h.emptyText(v.sku)}
            action={
              <Link href={variantStockHref(v.variantId, 'receive', from)} className={cn(buttonBase, buttonVariants.secondary)}>
                {h.receiveStock}
              </Link>
            }
          />
        )
      ) : (
        <BusyRegion label={h.caption(v.sku)} formId={FORM_ID} className="flex flex-col gap-4">
          <HistorySummary listKey={`${v.variantId}|${state.type ?? ''}|${state.from_date ?? ''}|${state.to_date ?? ''}`} page={list.page}>
            {h.showing(first, last, list.total)}
          </HistorySummary>
          <MovementList sku={v.sku} rows={list.items} />
          <AdminPagination
            page={list.page}
            totalPages={totalPages}
            hrefFor={(n) => withFrom(toStockHistoryHref(v.variantId, state, { page: n }), from)}
          />
        </BusyRegion>
      )}
    </div>
  );
}
