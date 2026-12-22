// 02-catalogue-inventory review fix 1 — a page past the last reports the real total (spec Part A C5, AC-6, §5.2 ListMeta).
// Spec: C5 "Page past the last → empty state with a link to page 1 (no silent redirect)"; AC-6 "page beyond the last
// page renders 200 with the empty state". So the service neither clamps nor errors: items [] and meta.page = the
// requested page — but meta.total / meta.totalPages must describe the whole result set, not the empty page.
// (Part B §URL-state line "page beyond the last page → render last page" conflicts with C5/AC-6; C5 is the recorded
// decision, so these tests follow C5 and the existing "C5 … no clamp" test.)
// Contract ('@/server/services/catalogue' listProducts):
//   When catalogue_products returns no rows for page > 1, total comes from the same filtered result set (e.g. a
//   second catalogue_products call with the same p_category_slug / p_q / p_min_price_paise / p_max_price_paise /
//   p_in_stock_only and p_offset 0, or any other read-function call that yields total_count). Never from the empty
//   page (that gives 0). The three NFR-P2 reads are still started together; the extra call is allowed only on an
//   empty page past page 1. Reads stay rpc()-only (FR-1).
// The fake below is a consistent dataset: catalogue_products answers any offset/limit with the slice and total_count,
// so any correct strategy passes.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeCatalogueDb, type FakeCatalogueDb, type ProductRow } from '../../fixtures/fake-catalogue-db';

vi.mock('server-only', () => ({}));

const svc = await import('@/server/services/catalogue');

const FILTER_KEYS = ['p_category_slug', 'p_q', 'p_min_price_paise', 'p_max_price_paise', 'p_in_stock_only'];

function row(n: number, total: number): ProductRow {
  return {
    product_id: `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    slug: `fx-product-${n}`,
    name: `Product ${n}`,
    name_ta: null,
    category_slug: 'pooja-samagri',
    category_name: 'Pooja Samagri',
    price_paise: 4900,
    mrp_paise: 6000,
    variant_count: 1,
    stock_status: 'in_stock',
    image_path: null,
    image_alt: null,
    image_width: null,
    image_height: null,
    total_count: total,
  };
}

let db: FakeCatalogueDb;

/** A result set of `total` products; catalogue_products returns the requested slice, total_count on every row. */
function dataset(total: number) {
  const all = Array.from({ length: total }, (_, i) => row(i + 1, total));
  db.respond('catalogue_products', (a) => {
    const offset = Number(a?.p_offset ?? 0);
    const limit = Number(a?.p_limit ?? 24);
    return { data: all.slice(offset, offset + limit), error: null };
  });
  db.respond('catalogue_category_counts', { data: [], error: null });
  db.respond('catalogue_price_range', { data: [{ min_price_paise: total ? 4900 : null, max_price_paise: total ? 4900 : null }], error: null });
}

function filtersOf(a: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of FILTER_KEYS) {
    const v = a?.[k];
    if (v === undefined || v === null || (k === 'p_in_stock_only' && v === false)) continue;
    out[k] = v;
  }
  return out;
}

beforeEach(() => {
  db = createFakeCatalogueDb();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
});

describe('listProducts past the last page (C5, AC-6)', () => {
  it('C5 page 9 of 26 results (24 per page) → items [], page 9, real total 26 and totalPages 2', async () => {
    dataset(26);
    const { items, meta } = await svc.listProducts(db.client as never, { page: 9, pageSize: 24 });
    expect(items).toEqual([]);
    expect(meta.page).toBe(9);
    expect(meta.pageSize).toBe(24);
    expect(meta.total).toBe(26);
    expect(meta.totalPages).toBe(2);
  });

  it('C5 the page just after the last (page 4; 26 results at 12 per page end on page 3) → total 26, totalPages 3', async () => {
    dataset(26);
    const { items, meta } = await svc.listProducts(db.client as never, { page: 4, pageSize: 12 });
    expect(items).toEqual([]);
    expect(meta).toMatchObject({ page: 4, pageSize: 12, total: 26, totalPages: 3 });
  });

  it('C5 the real total is counted over the same filters as the page (category, q, price, in stock)', async () => {
    dataset(26);
    const q = { category: 'pooja-samagri', q: 'lamp', minPricePaise: 1000, maxPricePaise: 90000, inStock: true, page: 7, pageSize: 24 };
    const { meta } = await svc.listProducts(db.client as never, q);
    expect(meta.total).toBe(26);
    const productCalls = db.rpcCalls.filter((c) => c.fn === 'catalogue_products');
    const expected = filtersOf(productCalls[0].args);
    expect(expected).toEqual({
      p_category_slug: 'pooja-samagri',
      p_q: 'lamp',
      p_min_price_paise: 1000,
      p_max_price_paise: 90000,
      p_in_stock_only: true,
    });
    for (const c of productCalls) expect(filtersOf(c.args), 'every catalogue_products call uses the same filters').toEqual(expected);
  });

  it('C5 no matches at all, asked for page 3 → total 0, totalPages 0 (still no error)', async () => {
    dataset(0);
    const { items, meta } = await svc.listProducts(db.client as never, { q: 'zzzz', page: 3, pageSize: 24 });
    expect(items).toEqual([]);
    expect(meta).toMatchObject({ page: 3, total: 0, totalPages: 0 });
  });

  it('NFR-P2 a normal (non-empty) page still makes exactly the three reads', async () => {
    dataset(26);
    const { meta } = await svc.listProducts(db.client as never, { page: 2, pageSize: 24 });
    expect(meta).toMatchObject({ total: 26, totalPages: 2 });
    expect(db.rpcCalls.map((c) => c.fn).sort()).toEqual(['catalogue_category_counts', 'catalogue_price_range', 'catalogue_products']);
  });
});
