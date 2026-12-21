// 02 step 18 — the storefront screens and states swept by the accessibility specs (spec Part B §8 A11Y-1/2/15).
// Fixture-dependent (tests/fixtures/catalogue.ts): never import this from e2e/smoke/** (prod has no fixture catalogue).
import { expect, type Page } from '@playwright/test';
import {
  EMPTY_CATEGORY,
  KUMKUM,
  KUTHU_VILAKKU,
  NO_IMAGE_PRODUCT,
  OUT_OF_STOCK_PRODUCT,
  PAGINATED_CATEGORY,
  PRICE_BOUNDS,
  SUB_CATEGORIES,
  TOP_LEVEL_CATEGORIES,
} from '../../tests/fixtures/catalogue';
import { c, isMobile } from './catalogue';

export type Screen = {
  id: string;
  path: string;
  /** Expected h1 (exact text) and document.title (A11Y-15). Omitted where the h1 comes from data loaded at run time. */
  h1?: string;
  title?: string;
  prepare?: (page: Page) => Promise<void>;
};

const samagri = TOP_LEVEL_CATEGORIES.find((x) => x.slug === PAGINATED_CATEGORY.slug)!;
const gifts = TOP_LEVEL_CATEGORIES.find((x) => x.slug === EMPTY_CATEGORY)!;
const sub = SUB_CATEGORIES[0];
const t = (s: string) => `${s} · Sannidhi`;
/** One rupee above the most expensive fixture variant: a valid filter that matches nothing. */
export const NO_MATCH_MIN = PRICE_BOUNDS.maxPaise / 100 + 1;
export const NO_RESULTS_Q = 'zzqxvw';

export const CATALOGUE_SCREENS: Screen[] = [
  { id: 'home', path: '/' },
  { id: 'shop', path: '/shop', h1: c.allProducts, title: t(c.allProducts) },
  { id: 'shop-page-2', path: '/shop?page=2', h1: c.allProducts, title: t(c.allProducts) },
  { id: 'category', path: `/shop/${samagri.slug}`, h1: samagri.name, title: t(samagri.name) },
  {
    id: 'category-filtered',
    path: `/shop/${samagri.slug}?min=20&max=300&in_stock=1&sort=price_asc`,
    h1: samagri.name,
    title: t(samagri.name),
  },
  { id: 'sub-category', path: `/shop/${sub.slug}`, h1: sub.name, title: t(sub.name) },
  { id: 'empty-category', path: `/shop/${gifts.slug}`, h1: gifts.name, title: t(gifts.name) },
  { id: 'no-match', path: `/shop?min=${NO_MATCH_MIN}`, h1: c.allProducts, title: t(c.allProducts) },
  { id: 'past-last-page', path: '/shop?page=9', h1: c.allProducts, title: t(c.allProducts) },
  { id: 'search-results', path: '/shop?q=kumkum', h1: c.search.resultsTitle('kumkum'), title: t(c.search.documentTitle('kumkum')) },
  { id: 'search-typo', path: '/shop?q=kuthu+vilaku', h1: c.search.resultsTitle('kuthu vilaku'), title: t(c.search.documentTitle('kuthu vilaku')) },
  {
    id: 'search-no-results',
    path: `/shop?q=${NO_RESULTS_Q}`,
    h1: c.search.noResultsTitle(NO_RESULTS_Q),
    title: t(c.search.documentTitle(NO_RESULTS_Q)),
  },
  { id: 'search-too-short', path: '/shop?q=a' },
  { id: 'product-single-variant', path: `/products/${KUMKUM.slug}`, h1: KUMKUM.name, title: t(KUMKUM.name) },
  { id: 'product-multi-variant', path: `/products/${KUTHU_VILAKKU.slug}`, h1: KUTHU_VILAKKU.name, title: t(KUTHU_VILAKKU.name) },
  {
    id: 'product-variant-out-of-stock',
    path: `/products/${KUTHU_VILAKKU.slug}?variant=${KUTHU_VILAKKU.variants[1].sku}`,
    h1: KUTHU_VILAKKU.name,
    title: t(KUTHU_VILAKKU.name),
  },
  { id: 'product-out-of-stock', path: `/products/${OUT_OF_STOCK_PRODUCT}` },
  { id: 'product-no-images', path: `/products/${NO_IMAGE_PRODUCT}` },
  {
    id: 'filter-drawer-open',
    path: `/shop/${samagri.slug}`,
    prepare: async (page) => {
      if (!isMobile(page)) return; // ≥ 1024 px the panel is part of the page already (C10)
      await page.getByRole('button', { name: /^Filters( \(\d+\))?$/ }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
    },
  },
];
