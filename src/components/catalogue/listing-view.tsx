import Link from 'next/link';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { AlertIcon, DeepamIcon } from '@/components/ui/icons';
import { toShopHref } from '@/lib/catalogue/search-params';
import { messages } from '@/lib/i18n/messages/en';
import type { CategoryDto, ListMeta, ListProductsQuery, ProductCardDto } from '@/lib/validation/catalogue';
import { cn } from '@/lib/cn';
import { ActiveFilterChips, activeFilterCount } from './active-filter-chips';
import { Breadcrumbs, type Crumb } from './breadcrumbs';
import { CategoryRail } from './category-rail';
import { FilterDrawer } from './filter-drawer';
import { FilterPanel } from './filter-panel';
import { ListingNavProvider, ListingResults } from './listing-busy';
import { Pagination } from './pagination';
import { ProductGrid } from './product-grid';
import { SectionTitle } from './section-title';
import { SortSelect } from './sort-select';

const c = messages.catalogue;

export type ListingViewProps = {
  state: ListProductsQuery;
  /** The category of /shop/<slug> (null on /shop) and its parent when it is a sub-category. */
  category: CategoryDto | null;
  parent: CategoryDto | null;
  items: ProductCardDto[];
  meta: ListMeta;
  /** Visible top-level categories, for the browse-by-category rails. */
  topCategories: CategoryDto[];
  /** A 1-character search was typed (AC-9 hint; the plain listing shows). */
  tooShort: boolean;
};

function BrowseByCategory({ categories }: { categories: CategoryDto[] }) {
  if (categories.length === 0) return null;
  return (
    <section aria-labelledby="browse-by-category" className="flex flex-col gap-4">
      <SectionTitle id="browse-by-category" align="left">
        {c.browseByCategory}
      </SectionTitle>
      <CategoryRail categories={categories} />
    </section>
  );
}

/**
 * Listing and search results for /shop and /shop/<category> (spec Part B §4/§6 read with C2–C5, C9, C10).
 * Server-rendered; filters and sort are links and GET forms, enhanced on the client.
 */
export function ListingView({ state, category, parent, items, meta, topCategories, tooShort }: ListingViewProps) {
  const q = state.q;
  const hasFilters = state.minPricePaise !== undefined || state.maxPricePaise !== undefined || state.inStock === true;
  const emptyCategory = category !== null && category.productCount === 0 && !q;
  const pastLast = items.length === 0 && state.page > 1;
  const noResults = !!q && items.length === 0 && !pastLast && !hasFilters;
  const noMatch = items.length === 0 && !pastLast && !noResults;

  const crumbs: Crumb[] = [{ label: c.breadcrumb.home, href: '/' }];
  if (category) {
    crumbs.push({ label: c.breadcrumb.shop, href: '/shop' });
    if (parent) crumbs.push({ label: parent.name, href: `/shop/${parent.slug}` });
    crumbs.push({ label: category.name });
  } else {
    crumbs.push({ label: c.breadcrumb.shop });
  }

  const title = q ? (noResults ? c.search.noResultsTitle(q) : c.search.resultsTitle(q)) : (category?.name ?? c.allProducts);
  const from = (state.page - 1) * state.pageSize + 1;
  const to = from + items.length - 1;

  if (category && emptyCategory) {
    return (
      <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-4 py-4 sm:px-6 lg:py-6">
        <Breadcrumbs items={crumbs} />
        <h1 className="font-serif text-h1 font-bold text-maroon-700 lg:text-h1-lg">{category.name}</h1>
        <Card className="py-10">
          <EmptyState
            icon={<DeepamIcon width={32} height={32} />}
            title={c.listing.emptyCategoryTitle(category.name)}
            text={c.listing.emptyCategoryText}
            action={
              <Link href="/shop" className={cn(buttonBase, buttonVariants.primary)}>
                {c.listing.browseAll}
              </Link>
            }
          />
        </Card>
        <BrowseByCategory categories={topCategories.filter((t) => t.slug !== category.slug)} />
      </div>
    );
  }

  if (noResults) {
    return (
      <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-4 py-4 sm:px-6 lg:py-6">
        <Breadcrumbs items={crumbs} />
        <div className="flex flex-col gap-2">
          <h1 className="font-serif text-h1 font-bold text-maroon-700 lg:text-h1-lg">{title}</h1>
          <p className="max-w-prose text-ink-600">{c.search.noResultsText}</p>
        </div>
        <BrowseByCategory categories={topCategories} />
        <div>
          <Link href="/shop" className={cn(buttonBase, buttonVariants.primary)}>
            {c.listing.browseAll}
          </Link>
        </div>
      </div>
    );
  }

  const children = category?.children ?? [];
  const panelFacets = meta.facets;

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-4 px-4 py-4 sm:px-6 lg:py-6">
      <Breadcrumbs items={crumbs} />
      <ListingNavProvider>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="font-serif text-h1 font-bold text-maroon-700 lg:text-h1-lg">{title}</h1>
            {pastLast ? null : (
              <p role="status" className="text-small text-ink-600">
                {c.productCount(meta.total)}
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 items-center gap-3 lg:flex">
            <div className="lg:hidden">
              <FilterDrawer activeCount={activeFilterCount(state)} total={meta.total}>
                <FilterPanel state={state} facets={panelFacets} />
              </FilterDrawer>
            </div>
            <SortSelect state={state} />
          </div>
        </div>

        {/* A11Y-18: without JavaScript the drawer cannot open, so phones get the same GET filter form inline. */}
        <noscript>
          <Card className="flex flex-col gap-4 bg-white ring-1 ring-line-soft sm:p-4 lg:hidden">
            <h2 className="font-serif text-h3 font-bold text-maroon-700">{c.filters.title}</h2>
            <FilterPanel state={state} facets={panelFacets} />
          </Card>
        </noscript>

        {tooShort ? (
          <p className="flex items-center gap-2 text-small text-ink-900">
            <AlertIcon width={18} height={18} className="shrink-0 text-warning" />
            <span>{c.search.tooShort}</span>
          </p>
        ) : null}

        {children.length > 0 ? (
          <ul aria-label={c.listing.subcategories} className="flex flex-wrap gap-2">
            {children.map((child) => (
              <li key={child.slug}>
                <Link
                  href={toShopHref(state, { category: child.slug })}
                  className="inline-flex min-h-11 items-center rounded-full border border-line-strong bg-white px-4 text-small font-semibold text-ink-900 hover:border-maroon-700 hover:text-maroon-700"
                >
                  {child.name}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[16.5rem_minmax(0,1fr)]">
          <div className="hidden lg:block">
            <Card className="sticky top-4 flex flex-col gap-4 bg-white ring-1 ring-line-soft sm:p-4">
              <h2 className="font-serif text-h3 font-bold text-maroon-700">{c.filters.title}</h2>
              <FilterPanel state={state} facets={panelFacets} applyOnChange />
            </Card>
          </div>

          <ListingResults className="min-w-0">
            <ActiveFilterChips state={state} categoryName={category?.name} />

            {pastLast ? (
              <Card className="py-10">
                <EmptyState
                  icon={<DeepamIcon width={32} height={32} />}
                  title={c.listing.pastLastTitle}
                  action={
                    <Link href={toShopHref(state, { page: 1 })} className={cn(buttonBase, buttonVariants.primary)}>
                      {c.listing.firstPage}
                    </Link>
                  }
                />
              </Card>
            ) : noMatch ? (
              <Card className="py-10">
                <EmptyState
                  icon={<DeepamIcon width={32} height={32} />}
                  title={c.listing.noMatchTitle}
                  text={c.listing.noMatchText}
                  action={
                    <Link
                      href={toShopHref({ category: state.category, q: state.q, sort: state.sort }, { page: 1 })}
                      className={cn(buttonBase, buttonVariants.primary)}
                    >
                      {c.filters.clearAllFilters}
                    </Link>
                  }
                />
              </Card>
            ) : (
              <>
                <p className="text-small text-ink-600">{c.pagination.showing(from, to, meta.total)}</p>
                <ProductGrid products={items} query={q} />
                <Pagination state={state} totalPages={meta.totalPages} />
              </>
            )}
          </ListingResults>
        </div>
      </ListingNavProvider>
    </div>
  );
}
