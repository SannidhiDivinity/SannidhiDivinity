// Inventory list /admin/inventory (03a spec Part A AC-21, AC-39, C9, C18; Part B §10). requireRole('inventory')
// first (store_admin, inventory_operator). GET form: q, stock and page live in the URL; invalid values are dropped.
// A failed list read renders the error state, never a throw.
import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { VariantStockFigures } from '@/components/admin/catalogue/variant-stock-figures';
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
import { searchVariantsForStock, STOCK_PAGE_SIZE, type StockRow } from '@/server/services/stock';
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

function VariantCard({ row }: { row: StockRow }) {
  return (
    <li className="flex flex-col gap-3 rounded-card border border-line-soft bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <h2 className="font-serif text-h3 font-bold text-ink-900 [overflow-wrap:anywhere]">{row.productName}</h2>
          {row.productNameTa ? (
            <p lang="ta" className="text-small text-ink-600">
              {row.productNameTa}
            </p>
          ) : null}
          <p className="text-body text-ink-900">
            {row.label}
            {row.labelTa ? (
              <span lang="ta" className="ml-2 text-ink-600">
                {row.labelTa}
              </span>
            ) : null}
          </p>
          <p className="font-mono text-small text-ink-600">{c.variant.skuLine(row.sku)}</p>
        </div>
        <div className="flex flex-col items-start gap-1">
          {row.variantIsActive ? <StatusBadge active /> : <span className="text-small font-semibold text-ink-600">{c.status.variantInactive}</span>}
          {row.productIsActive ? null : <span className="text-small font-semibold text-ink-600">{t.productInactive}</span>}
        </div>
      </div>
      <VariantStockFigures onHand={row.onHand} reserved={row.reserved} lowStockThreshold={row.lowStockThreshold} />
      <Link
        href={`/admin/inventory/variants/${row.variantId}/receive`}
        aria-label={c.variant.receiveName(row.sku)}
        className={cn(buttonBase, buttonVariants.secondary, 'min-h-12 self-start max-sm:w-full')}
      >
        {c.variant.receive}
      </Link>
    </li>
  );
}

// `props` is typed loosely so the 01 page-matrix test can call every section page the same way.
export default async function AdminInventoryPage(props?: unknown) {
  const { supabase } = await requireRole('inventory');
  const { searchParams } = (props ?? {}) as { searchParams?: Promise<AdminSearchParams> };
  const state = parseStockListParams((await searchParams) ?? {});

  let list: ListResult | null = null;
  try {
    list = await loadList(supabase, state);
  } catch {
    list = null;
  }

  const totalPages = list ? Math.max(1, Math.ceil(list.total / STOCK_PAGE_SIZE)) : 1;
  const from = list && list.total > 0 ? (list.page - 1) * STOCK_PAGE_SIZE + 1 : 0;
  const to = list ? from + list.items.length - 1 : 0;

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={messages.admin.sections.inventory}>
        <p className="text-body text-ink-600">{t.intro}</p>
      </AdminPageHeader>

      <form method="get" action="/admin/inventory" role="search" aria-label={t.findVariant} className="flex flex-col gap-4 lg:grid lg:grid-cols-[2fr_1fr_auto] lg:items-end">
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
        <section aria-label={t.caption} className="flex flex-col gap-4">
          <p role="status" className="text-ink-600">
            {t.showing(from, to, list.total)}
          </p>
          <ul className="grid gap-4 lg:grid-cols-2">
            {list.items.map((row) => (
              <VariantCard key={row.variantId} row={row} />
            ))}
          </ul>
          <AdminPagination page={list.page} totalPages={totalPages} hrefFor={(n) => toStockListHref(state, { page: n })} />
        </section>
      )}
    </div>
  );
}
