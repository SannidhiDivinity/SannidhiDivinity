// Inventory list /admin/inventory (03a spec Part A AC-21, AC-39, C9, C18; Part B §10). requireRole('inventory')
// first (store_admin, inventory_operator). GET form: q, stock and page live in the URL; invalid values are dropped.
// A failed list read renders the error state, never a throw. 03b: inventory sub-nav with the low-stock count, and
// per-row Adjust / History links (Part B §3).
import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { BusyRegion, FilterFormSync } from '@/components/admin/catalogue/busy-region';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { InventorySubnav } from '@/components/admin/inventory/inventory-subnav';
import { StockRowLinks } from '@/components/admin/inventory/stock-row-links';
import { stockStatusOf, VariantStockFigures } from '@/components/admin/catalogue/variant-stock-figures';
import { StockBadge } from '@/components/catalogue/stock-badge';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type { AdminSearchParams } from '@/lib/catalogue/admin-search-params';
import { parseStockListParams, toStockListHref } from '@/lib/catalogue/inventory-search-params';
import { messages } from '@/lib/i18n/messages/en';
import type { StockListQuery } from '@/lib/validation/admin-catalogue';
import { cn } from '@/lib/cn';
import { adminPageTitle, requireRole } from '@/server/auth/session';
import { lowStockCounts, searchVariantsForStock, STOCK_PAGE_SIZE, type StockRow } from '@/server/services/stock';
import type { Db } from '@/server/supabase/server';

const t = messages.adminInventory;
const c = messages.adminCatalogue;

// The section's name is the title only for viewers who may open it (a 403 page names nothing).
export async function generateMetadata(): Promise<Metadata> {
  return { title: await adminPageTitle('inventory', messages.admin.sections.inventory) };
}

type ListResult = { items: StockRow[]; total: number; page: number };

/** Part B §1: a page beyond the last renders the last page. */
async function loadList(db: Db, state: StockListQuery): Promise<ListResult> {
  const page = state.page ?? 1;
  const first = await searchVariantsForStock(db, state);
  if (first.items.length > 0 || page === 1) return { ...first, page };
  const probe = await searchVariantsForStock(db, { ...state, page: 1 });
  const last = Math.max(1, Math.ceil(probe.total / STOCK_PAGE_SIZE));
  if (last === 1) return { ...probe, page: 1 };
  return { ...(await searchVariantsForStock(db, { ...state, page: last })), page: last };
}

const cell = 'px-3 py-3 align-top max-lg:p-0';
// Part B §10 desktop columns (≥ 1024 px); below that each row is a card (A11Y-2; the table box is display: contents).
const COLUMNS = [
  t.columns.product,
  t.columns.variant,
  t.columns.sku,
  t.columns.onHand,
  t.columns.reserved,
  t.columns.available,
  t.columns.stock,
  t.columns.status,
  t.columns.action,
];

function VariantRow({ row }: { row: StockRow }) {
  const available = row.onHand - row.reserved;
  return (
    <tr className="border-b border-line-soft max-lg:flex max-lg:flex-col max-lg:gap-3 max-lg:rounded-card max-lg:border max-lg:bg-white max-lg:p-4">
      <td className={cn(cell, '[overflow-wrap:anywhere]')}>
        <span className="block font-semibold text-ink-900 max-lg:font-serif max-lg:text-h3">{row.productName}</span>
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
      <td className={cn(cell, 'font-mono text-small text-ink-900')}>
        <span className="lg:hidden">{c.variant.skuLine(row.sku)}</span>
        <span className="max-lg:hidden">{row.sku}</span>
      </td>
      <td className={cell}>
        <div className="lg:hidden">
          <VariantStockFigures onHand={row.onHand} reserved={row.reserved} lowStockThreshold={row.lowStockThreshold} />
        </div>
        <span className="text-ink-900 max-lg:hidden">{row.onHand}</span>
      </td>
      <td className={cn(cell, 'text-ink-900 max-lg:hidden')}>{row.reserved}</td>
      <td className={cn(cell, 'text-ink-900 max-lg:hidden')}>{available}</td>
      <td className={cn(cell, 'max-lg:hidden')}>
        <StockBadge status={stockStatusOf(available, row.lowStockThreshold)} />
      </td>
      <td className={cell}>
        <span className="flex flex-col items-start gap-1">
          {row.variantIsActive ? <StatusBadge active /> : <span className="text-small font-semibold text-ink-600">{c.status.variantInactive}</span>}
          {row.productIsActive ? null : <span className="text-small font-semibold text-ink-600">{t.productInactive}</span>}
        </span>
      </td>
      <td className={cell}>
        <StockRowLinks variantId={row.variantId} sku={row.sku} from="inventory" />
      </td>
    </tr>
  );
}

// `props` is typed loosely so the 01 page-matrix test can call every section page the same way.
export default async function AdminInventoryPage(props?: unknown) {
  const { supabase } = await requireRole('inventory');
  const { searchParams } = (props ?? {}) as { searchParams?: Promise<AdminSearchParams> };
  const state = parseStockListParams((await searchParams) ?? {});

  // The list and the sub-nav count (03b FR-2) are read together; either failing leaves the other in place.
  const [listRes, countRes] = await Promise.allSettled([loadList(supabase, state), lowStockCounts(supabase)]);
  const list: ListResult | null = listRes.status === 'fulfilled' ? listRes.value : null;
  const lowCount = countRes.status === 'fulfilled' ? countRes.value.out + countRes.value.low : null;

  const totalPages = list ? Math.max(1, Math.ceil(list.total / STOCK_PAGE_SIZE)) : 1;
  const from = list && list.total > 0 ? (list.page - 1) * STOCK_PAGE_SIZE + 1 : 0;
  const to = list ? from + list.items.length - 1 : 0;

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={messages.admin.sections.inventory}>
        <InventorySubnav current="all" lowCount={lowCount} />
        <p className="text-body text-ink-600">{t.intro}</p>
      </AdminPageHeader>

      <form id="stock-filters" method="get" action="/admin/inventory" role="search" aria-label={t.findVariant} className="flex flex-col gap-4 lg:grid lg:grid-cols-[2fr_1fr_auto] lg:items-end">
        <Input type="search" name="q" label={t.findVariant} helper={t.findHelper} defaultValue={state.q ?? ''} enterKeyHint="search" maxLength={100} />
        <Select name="stock" label={t.stock} defaultValue={state.stock ?? ''}>
          <option value="">{c.list.all}</option>
          <option value="in_stock">{c.list.stockOptions.in_stock}</option>
          <option value="low_stock">{c.list.stockOptions.low_stock}</option>
          <option value="out_of_stock">{c.list.stockOptions.out_of_stock}</option>
        </Select>
        <button type="submit" className={cn(buttonBase, buttonVariants.secondary, 'max-lg:w-full')}>
          {t.search}
        </button>
      </form>
      <FilterFormSync formId="stock-filters" values={{ q: state.q ?? '', stock: state.stock ?? '' }} />

      {list === null ? (
        <EmptyState
          title={t.errorTitle}
          text={c.list.errorText}
          action={
            <Link href={toStockListHref(state)} className={cn(buttonBase, buttonVariants.secondary)}>
              {c.list.tryAgain}
            </Link>
          }
        />
      ) : list.total === 0 ? (
        <EmptyState
          title={state.q ? t.noMatch(state.q) : state.stock ? t.noMatchFilters : t.empty}
          action={
            state.q || state.stock ? (
              <Link href="/admin/inventory" className={cn(buttonBase, buttonVariants.secondary)}>
                {c.list.clearFilters}
              </Link>
            ) : undefined
          }
        />
      ) : (
        <BusyRegion label={t.caption} formId="stock-filters" className="flex flex-col gap-4">
          <p role="status" className="text-ink-600">
            {t.showing(from, to, list.total)}
          </p>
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
                <VariantRow key={row.variantId} row={row} />
              ))}
            </tbody>
          </table>
          <AdminPagination page={list.page} totalPages={totalPages} hrefFor={(n) => toStockListHref(state, { page: n })} />
        </BusyRegion>
      )}
    </div>
  );
}
