// Low-stock list /admin/inventory/low-stock (03b spec Part A AC-11–AC-13, FR-2; Part B §6). requireRole('inventory')
// first (store_admin, inventory_operator). GET form: `show` and `page` live in the URL; invalid values are dropped.
// The summary and the sub-nav count cover the whole list whatever `show` is (out_count / low_count). A failed read
// renders the error state, never a throw. Only store_admin sees the alert-level edit link (threshold is SA-only).
import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { BusyRegion, FilterFormSync } from '@/components/admin/catalogue/busy-region';
import { InventorySubnav } from '@/components/admin/inventory/inventory-subnav';
import { LowStockEmpty } from '@/components/admin/inventory/low-stock-empty';
import { StockRowLinks } from '@/components/admin/inventory/stock-row-links';
import { StockBadge } from '@/components/catalogue/stock-badge';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Select } from '@/components/ui/select';
import type { AdminSearchParams } from '@/lib/catalogue/admin-search-params';
import { parseLowStockParams, toLowStockHref } from '@/lib/catalogue/low-stock-params';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { requireRole } from '@/server/auth/session';
import { listLowStock, lowStockCounts, STOCK_PAGE_SIZE, type LowStockRow } from '@/server/services/stock';
import { catalogueTitle } from '../../catalogue/_lib/page';

const t = messages.adminInventory.lowStock;
const c = messages.adminCatalogue;
const FORM_ID = 'low-stock-filters';

export async function generateMetadata(): Promise<Metadata> {
  return { title: await catalogueTitle(t.h1, { section: 'inventory' }) };
}

const cell = 'px-3 py-3 align-top max-lg:p-0';
const COLUMNS = [
  t.columns.product,
  t.columns.variant,
  t.columns.sku,
  t.columns.available,
  t.columns.reserved,
  t.columns.alertAt,
  t.columns.stock,
  t.columns.actions,
];

function LowStockRowView({ row, canEditAlert }: { row: LowStockRow; canEditAlert: boolean }) {
  const l = messages.adminInventory.links;
  return (
    <tr className="border-b border-line-soft max-lg:flex max-lg:flex-col max-lg:gap-3 max-lg:rounded-card max-lg:border max-lg:bg-white max-lg:p-4">
      <td className={cn(cell, '[overflow-wrap:anywhere]')}>
        {/* A11Y-17: below 1024 px each card is headed by an h3 naming the product (like the history cards); in the
            desktop table the same h3 is styled as the bold product cell, so the outline stays one h3 per row. */}
        <h3 className="block font-sans font-semibold text-ink-900 max-lg:font-serif max-lg:text-h3">{row.productName}</h3>
        {row.productNameTa ? (
          <span lang="ta" className="block text-small text-ink-600">
            {row.productNameTa}
          </span>
        ) : null}
      </td>
      <td className={cn(cell, 'text-ink-900 [overflow-wrap:anywhere]')}>
        <span className="block">{row.label}</span>
        {row.labelTa ? (
          <span lang="ta" className="block text-small text-ink-600">
            {row.labelTa}
          </span>
        ) : null}
      </td>
      <td className={cn(cell, 'font-mono text-small text-ink-900 [overflow-wrap:anywhere]')}>
        <span className="lg:hidden">{c.variant.skuLine(row.sku)}</span>
        <span className="max-lg:hidden">{row.sku}</span>
      </td>
      {/* Card figures below 1024 px; the desktop table uses the separate number cells instead. */}
      <td className={cn(cell, 'lg:hidden')}>
        <span className="flex flex-col items-start gap-1 text-ink-900">
          <StockBadge status={row.stockStatus} />
          <span>{t.available(row.available, row.lowStockThreshold)}</span>
          {row.reserved > 0 ? <span className="text-ink-600">{t.reservedForOrders(row.reserved)}</span> : null}
        </span>
      </td>
      <td className={cn(cell, 'text-ink-900 max-lg:hidden')}>{row.available}</td>
      <td className={cn(cell, 'text-ink-900 max-lg:hidden')}>{row.reserved}</td>
      <td className={cn(cell, 'text-ink-900 max-lg:hidden')}>{row.lowStockThreshold}</td>
      <td className={cn(cell, 'max-lg:hidden')}>
        <StockBadge status={row.stockStatus} />
      </td>
      <td className={cell}>
        <StockRowLinks variantId={row.variantId} sku={row.sku} from="low-stock">
          {canEditAlert ? (
            <Link
              href={`/admin/catalogue/products/${row.productId}/variants/${row.variantId}`}
              aria-label={l.changeAlertName(row.sku)}
              className={cn(buttonBase, buttonVariants.ghost, 'min-h-12 whitespace-nowrap max-sm:w-full')}
            >
              {l.changeAlert}
            </Link>
          ) : null}
        </StockRowLinks>
      </td>
    </tr>
  );
}

type List = Awaited<ReturnType<typeof listLowStock>>;

// `props` is typed loosely so the page-matrix tests can call every section page the same way.
export default async function LowStockPage(props?: unknown) {
  const { supabase, roles } = await requireRole('inventory');
  const { searchParams } = (props ?? {}) as { searchParams?: Promise<AdminSearchParams> };
  const state = parseLowStockParams((await searchParams) ?? {});
  const canEditAlert = roles.includes('store_admin');

  let list: List | null = null;
  try {
    list = await listLowStock(supabase, state);
  } catch {
    list = null;
  }

  // Whole-list counts: from the list rows when there are any; a filtered empty list needs the count read.
  let counts: { out: number; low: number } | null = null;
  if (list && list.items.length > 0) counts = { out: list.out, low: list.low };
  else if (list && !state.show) counts = { out: 0, low: 0 };
  else if (list) {
    try {
      counts = await lowStockCounts(supabase);
    } catch {
      counts = null;
    }
  }
  const lowCount = counts ? counts.out + counts.low : null;

  const totalPages = list ? Math.max(1, Math.ceil(list.total / STOCK_PAGE_SIZE)) : 1;

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={t.h1}>
        <InventorySubnav current="low-stock" lowCount={lowCount} />
        <p className="text-body text-ink-600">{t.intro}</p>
      </AdminPageHeader>

      <form id={FORM_ID} method="get" action="/admin/inventory/low-stock" aria-label={t.filterLabel} className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <Select name="show" label={t.show} defaultValue={state.show ?? ''} className="sm:min-w-72">
          <option value="">{t.showBoth}</option>
          <option value="out">{t.showOut}</option>
          <option value="low">{t.showLow}</option>
        </Select>
        <button type="submit" className={cn(buttonBase, buttonVariants.secondary, 'max-sm:w-full')}>
          {t.apply}
        </button>
      </form>
      <FilterFormSync formId={FORM_ID} values={{ show: state.show ?? '' }} />

      {list === null ? (
        <EmptyState
          title={t.errorTitle}
          text={t.errorText}
          action={
            <Link href={toLowStockHref(state)} className={cn(buttonBase, buttonVariants.secondary)}>
              {t.tryAgain}
            </Link>
          }
        />
      ) : list.items.length === 0 ? (
        <LowStockEmpty show={state.show ?? null} />
      ) : (
        <BusyRegion label={t.caption} formId={FORM_ID} className="flex flex-col gap-4">
          {counts ? (
            <p role="status" className="text-ink-600">
              {t.summary(counts.out + counts.low, counts.out, counts.low)}
            </p>
          ) : null}
          <table className="w-full border-collapse text-left max-lg:contents">
            <caption className="sr-only">{t.caption}</caption>
            <thead className="max-lg:sr-only">
              <tr className="border-b border-line-strong">
                {COLUMNS.map((label) => (
                  <th key={label} scope="col" className="px-3 py-2 font-semibold">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-lg:grid max-lg:gap-4 sm:max-lg:grid-cols-2">
              {list.items.map((row) => (
                <LowStockRowView key={row.variantId} row={row} canEditAlert={canEditAlert} />
              ))}
            </tbody>
          </table>
          <AdminPagination page={list.page} totalPages={totalPages} hrefFor={(n) => toLowStockHref(state, { page: n })} />
        </BusyRegion>
      )}
    </div>
  );
}
