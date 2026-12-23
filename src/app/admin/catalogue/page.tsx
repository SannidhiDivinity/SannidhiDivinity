// Products list /admin/catalogue (03a spec Part A AC-5, C6, C18; Part B §3; D3). requireRole('catalogue') first;
// store_admin sees "Add product", inventory_operator the view-only note. GET form: the URL holds q, category,
// status, stock and page (invalid values are dropped). A failed list read renders the error state, never a throw.
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { BusyRegion, FilterFormSync } from '@/components/admin/catalogue/busy-region';
import { CatalogueSubnav } from '@/components/admin/catalogue/catalogue-subnav';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { ViewOnlyBanner } from '@/components/admin/catalogue/view-only-banner';
import { VisibilityLine } from '@/components/admin/catalogue/visibility-line';
import { StockBadge } from '@/components/catalogue/stock-badge';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { LotusIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { parseProductListParams, toProductListHref, type AdminSearchParams } from '@/lib/catalogue/admin-search-params';
import { toBulkPriceHref } from '@/lib/catalogue/bulk-price-params';
import { catalogueImageUrl } from '@/lib/catalogue/image-url';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import { supabaseUrl } from '@/lib/supabase/env';
import type { ProductListQuery } from '@/lib/validation/admin-catalogue';
import { cn } from '@/lib/cn';
import { adminPageTitle } from '@/server/auth/session';
import {
  ADMIN_PRODUCTS_PAGE_SIZE,
  listCategoryTreeAdmin,
  listProductsAdmin,
  type AdminCategoryNode,
  type AdminProductRow,
  type ProductVisibility,
} from '@/server/services/admin-catalogue';
import type { Db } from '@/server/supabase/server';
import { requireCatalogue } from './_lib/page';

const t = messages.adminCatalogue;
const l = t.list;

// AC-41 / C4: the section keeps "{Section} · Sannidhi"; a refused viewer gets the 403 title.
export async function generateMetadata(): Promise<Metadata> {
  return { title: await adminPageTitle('catalogue', messages.admin.sections.catalogue) };
}

type ListResult = { items: AdminProductRow[]; total: number; page: number };

/** Part B §1: a page beyond the last renders the last page (one extra read only in that case). */
async function loadList(db: Db, state: ProductListQuery): Promise<ListResult> {
  const page = state.page ?? 1;
  const first = await listProductsAdmin(db, state);
  if (first.items.length > 0 || page === 1) return { ...first, page };
  const probe = await listProductsAdmin(db, { ...state, page: 1 });
  const last = Math.max(1, Math.ceil(probe.total / ADMIN_PRODUCTS_PAGE_SIZE));
  if (last === 1) return { ...probe, page: 1 };
  return { ...(await listProductsAdmin(db, { ...state, page: last })), page: last };
}

function visibilityOf(row: AdminProductRow): ProductVisibility {
  if (!row.isActive) return 'product_inactive';
  if (row.activeVariantCount === 0) return 'no_active_variant';
  if (!row.categoryVisible) return 'category_inactive';
  return 'live';
}

function priceText(row: AdminProductRow): string | null {
  if (row.minPricePaise === null || row.maxPricePaise === null) return null;
  const min = formatPaise(row.minPricePaise);
  return row.minPricePaise === row.maxPricePaise ? min : l.priceRange(min, formatPaise(row.maxPricePaise));
}

function CategoryOptions({ tree }: { tree: AdminCategoryNode[] }) {
  return (
    <>
      {tree.map((c) => [
        <option key={c.id} value={c.id}>
          {c.name}
        </option>,
        ...c.children.map((child) => (
          <option key={child.id} value={child.id}>
            {`\u00a0\u00a0\u00a0${child.name}`}
          </option>
        )),
      ])}
    </>
  );
}

const cell = 'px-3 py-3 align-top max-lg:p-0';

function ProductRow({ row }: { row: AdminProductRow }) {
  const price = priceText(row);
  const base = supabaseUrl() ?? '';
  return (
    <tr className="border-b border-line-soft max-lg:flex max-lg:flex-col max-lg:gap-2 max-lg:rounded-card max-lg:border-0 max-lg:bg-ivory-100 max-lg:p-4">
      <td className={cn(cell, 'w-16')}>
        {row.imagePath ? (
          <Image
            src={catalogueImageUrl(row.imagePath, base)}
            alt=""
            width={48}
            height={48}
            unoptimized
            className="size-12 rounded-control bg-white object-contain"
          />
        ) : (
          <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-control bg-white text-gold-500">
            <LotusIcon width={28} height={28} />
          </span>
        )}
      </td>
      <td className={cn(cell, '[overflow-wrap:anywhere]')}>
        <Link href={`/admin/catalogue/products/${row.productId}`} className="inline-flex min-h-11 items-center font-semibold text-maroon-700 underline underline-offset-2">
          {row.name}
        </Link>
        {row.nameTa ? (
          <span lang="ta" className="block text-small text-ink-600">
            {row.nameTa}
          </span>
        ) : null}
      </td>
      <td className={cn(cell, 'text-ink-900 [overflow-wrap:anywhere]')}>{row.categoryName}</td>
      <td className={cn(cell, 'text-ink-900')}>{row.variantCount === 0 ? l.noVariants : l.variantsCount(row.variantCount, row.activeVariantCount)}</td>
      <td className={cn(cell, 'whitespace-nowrap text-ink-900')}>{price ?? ''}</td>
      <td className={cell}>
        <span className="flex flex-col gap-1">
          {row.stockStatus ? <StockBadge status={row.stockStatus} /> : null}
          {row.outOfStockVariantCount > 0 && row.stockStatus !== 'out_of_stock' ? (
            <span className="text-small text-ink-600">{l.outOfStockVariants(row.outOfStockVariantCount)}</span>
          ) : null}
        </span>
      </td>
      <td className={cell}>
        <span className="flex flex-col items-start gap-1">
          <StatusBadge active={row.isActive} />
          <VisibilityLine visibility={visibilityOf(row)} className="text-small" />
        </span>
      </td>
    </tr>
  );
}

// `props` is typed loosely so the 01 page-matrix test can call every section page the same way.
export default async function AdminCataloguePage(props?: unknown) {
  const { supabase, canEdit } = await requireCatalogue();
  const { searchParams } = (props ?? {}) as { searchParams?: Promise<AdminSearchParams> };
  const state = parseProductListParams((await searchParams) ?? {});

  let list: ListResult | null = null;
  let tree: AdminCategoryNode[] = [];
  const [listRes, treeRes] = await Promise.allSettled([loadList(supabase, state), listCategoryTreeAdmin(supabase)]);
  if (listRes.status === 'fulfilled') list = listRes.value;
  if (treeRes.status === 'fulfilled') tree = treeRes.value;

  const filtered = Boolean(state.q || state.category || state.status || state.stock);
  const totalPages = list ? Math.max(1, Math.ceil(list.total / ADMIN_PRODUCTS_PAGE_SIZE)) : 1;
  const from = list && list.total > 0 ? (list.page - 1) * ADMIN_PRODUCTS_PAGE_SIZE + 1 : 0;
  const to = list ? from + list.items.length - 1 : 0;
  const addProduct = (
    <Link href="/admin/catalogue/products/new" className={cn(buttonBase, buttonVariants.primary)}>
      {t.nav.addProduct}
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={messages.admin.sections.catalogue} action={canEdit ? addProduct : undefined} />
      <CatalogueSubnav current="products" showBulkPrices={canEdit} />
      {canEdit ? null : <ViewOnlyBanner />}

      <form id="product-filters" method="get" action="/admin/catalogue" role="search" aria-label={l.searchLabel} className="flex flex-col gap-4 lg:grid lg:grid-cols-[2fr_1fr_1fr_1fr_auto] lg:items-end">
        <Input type="search" name="q" label={l.searchLabel} helper={l.searchHelper} defaultValue={state.q ?? ''} enterKeyHint="search" maxLength={100} />
        <Select name="category" label={l.category} defaultValue={state.category ?? ''}>
          <option value="">{l.allCategories}</option>
          <CategoryOptions tree={tree} />
        </Select>
        <Select name="status" label={l.status} defaultValue={state.status ?? ''}>
          <option value="">{l.all}</option>
          <option value="active">{t.status.active}</option>
          <option value="inactive">{t.status.inactive}</option>
        </Select>
        <Select name="stock" label={l.stock} defaultValue={state.stock ?? ''}>
          <option value="">{l.all}</option>
          <option value="in_stock">{l.stockOptions.in_stock}</option>
          <option value="low_stock">{l.stockOptions.low_stock}</option>
          <option value="out_of_stock">{l.stockOptions.out_of_stock}</option>
        </Select>
        <button type="submit" className={cn(buttonBase, buttonVariants.secondary, 'max-lg:w-full')}>
          {l.search}
        </button>
      </form>
      <FilterFormSync formId="product-filters" values={{ q: state.q ?? '', category: state.category ?? '', status: state.status ?? '', stock: state.stock ?? '' }} />

      {list === null ? (
        <EmptyState
          title={l.errorTitle}
          text={l.errorText}
          action={
            <Link href={toProductListHref(state)} className={cn(buttonBase, buttonVariants.secondary)}>
              {l.tryAgain}
            </Link>
          }
        />
      ) : list.total === 0 ? (
        filtered ? (
          <EmptyState
            title={l.noMatchTitle}
            text={l.noMatchText}
            action={
              <Link href="/admin/catalogue" className={cn(buttonBase, buttonVariants.secondary)}>
                {l.clearFilters}
              </Link>
            }
          />
        ) : (
          <EmptyState
            title={l.emptyTitle}
            text={!canEdit ? l.emptyTextViewOnly : tree.length === 0 ? l.emptyNoCategory : l.emptyText}
            action={
              canEdit ? (
                tree.length === 0 ? (
                  <Link href="/admin/catalogue/categories/new" className={cn(buttonBase, buttonVariants.primary)}>
                    {t.nav.addCategory}
                  </Link>
                ) : (
                  addProduct
                )
              ) : undefined
            }
          />
        )
      ) : (
        <BusyRegion label={l.caption} formId="product-filters" className="flex flex-col gap-4">
          <p role="status" className="text-ink-600">
            {l.showing(from, to, list.total)}
          </p>
          {canEdit ? (
            <Link
              href={toBulkPriceHref({ q: state.q, category: state.category })}
              className={cn(buttonBase, buttonVariants.ghost, 'self-start max-sm:w-full')}
            >
              {t.bulkPrice.fromProductsLink}
            </Link>
          ) : null}
          <table className="w-full border-collapse text-left max-lg:contents">
            <caption className="sr-only">{l.caption}</caption>
            <thead className="max-lg:sr-only">
              <tr className="border-b border-line-strong">
                {Object.values(l.columns).map((label) => (
                  <th key={label} scope="col" className="px-3 py-2 font-semibold">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-lg:flex max-lg:flex-col max-lg:gap-3">
              {list.items.map((row) => (
                <ProductRow key={row.productId} row={row} />
              ))}
            </tbody>
          </table>
          <AdminPagination page={list.page} totalPages={totalPages} hrefFor={(n) => toProductListHref(state, { page: n })} />
        </BusyRegion>
      )}
    </div>
  );
}
