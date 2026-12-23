// 03b stock ops / bulk price fixtures (spec Part C §3, Part B §12 "Fixtures needed"; plan step 17). Tester-owned;
// builder never edits. Expectation literals live in tests/fixtures/admin-stock-copy.ts (01 rule).
//
// Zero-growth rule 1: seeding writes through the local owner connection only (DB_URL must point at
// 127.0.0.1/localhost; hosted URLs are refused before any connection is opened). Every e2e test that calls a seed
// here (directly or through e2e/helpers/admin-catalogue.ts) carries @writes (tests/unit/ci/smoke-tags.test.ts).
// All rows are invented: SKUs E2E3B-<RUN>-…, slugs e2e3b-<run>-…, names "E2E3B <run> …", notes "E2E …"; no customer
// data. Prices are round paise values ≤ ₹5,000 (02 PRICE_BOUNDS hold even if a row ever became visible).
//
// What one seedStockScenario(runId) holds (every category INACTIVE, so the storefront never changes; products ACTIVE
// unless noted, so the low-stock list — which ignores category visibility, AC-12 — shows them):
//   category `e2e3b-<run>` → product MAIN (Tamil name) with variants
//     GRL   on hand 12, reserved 0, alert 5, Tamil label            (A11Y-3 keyboard adjust: remove 5 → 7)
//     RES   on hand 10, reserved 8 (reserve_stock as service_role), alert 5 → available 2 (A11Y-7, A11Y-20)
//     OUT   0 / 0, alert 5                                           (out of stock, listed first)
//     T0    0 / 0, alert 0                                           (threshold 0, available 0: listed, AC-13)
//     ATT   on hand 5, alert 5                                       (available = threshold: listed)
//     OFFV  INACTIVE variant, on hand 1, alert 5                     (excluded from low stock)
//     HIST  30 ledger rows of all 4 types over 3 IST dates (2 pages; AC-8, AC-9, AC-10, A11Y-19)
//     L…    a 40-character SKU with one adjust carrying a 200-character note (A11Y-2)
//   product INACTIVE-PRODUCT (inactive) → variant IPV, on hand 1, alert 5 (excluded from low stock)
//   category `e2e3b-<run>-bulk` (+ sub-category `…-bulk-sub`) → 12 variants for bulk prices (AC-17–AC-24, A11Y-4):
//     one whose +10 % breaks MRP (PRICE_ABOVE_MRP), one at ₹1 / MRP ₹2 that +10 % rounds back to ₹1 ("No change"),
//     one inactive, 2 of the 12 in the sub-category. +10 % changes exactly 10 of them.
//     Each bulk variant holds 10 on hand (above the alert), so none of them is on the low-stock list.
// seedBulkTooMany(runId): an inactive category with one INACTIVE product of 501 active variants (BULK_TOO_MANY; the
//   product is inactive so the 501 zero-stock variants never reach the low-stock list), created once per spec file.
//
// Category tree hygiene (CI e2e on 2860e02): every scenario used to add 2 TOP-LEVEL categories, so the shared ephemeral
// stack ended a run with hundreds of top-level rows and the approved 03a AC-1 tree test (which walks every top-level
// row) ran out of time on the desktop project. So:
//   * the stock category `e2e3b-<run>` and the many category `e2e3b-<run>-many` are SUB-categories of one shared
//     inactive top-level category `e2e3b-root` ("E2E3B Test Data", created once, race-safe `on conflict do nothing`);
//   * the bulk category stays top-level (it needs its own sub-category: AC-17 "includes sub-categories"), and specs
//     that never touch bulk rows seed with `{ bulk: false }` (no bulk categories, products or variants; reading
//     `bulk`, `bulkCategory`, `bulkSubCategory` or products alpha / beta / gamma then throws, so misuse is loud).
//
// HIST ledger (inserted directly as postgres with explicit created_at, then inventory_levels set to the ledger sums in
// the same transaction under the stock write switch, so stock_ledger_drift() stays empty), i = 1..30, quantity 1–3:
//   i % 4 = 1 receive +3 (actor: the fixture SA; i = 5 an id with no profile → "Former staff member")
//   i % 4 = 2 reserve +1 (actor: the fixture customer → "Order"; i = 2 null → "System")
//   i % 4 = 3 release −1 (actor: the fixture customer → "Order"; i = 3 null → "System")
//   i % 4 = 0 adjust −1 count_correction, note "E2E count check {i}" (actor: the fixture SA; i = 8 null → "System")
//   created_at = HIST_DATES[floor((i − 1) / 10)] 10:00 IST + (i − 1) minutes
//   → 8 receive, 8 reserve, 7 release, 7 adjust; final on hand 17, reserved 1.
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { assertLocalDbUrl } from './local-db';

export const SA_EMAIL = 'e2e-store-admin@sannidhi.test';
export const CUSTOMER_EMAIL = 'e2e-customer@sannidhi.test';
const RUN_ID = /^[a-z0-9-]{1,24}$/;

export const STOCK_SCENARIO = {
  lowThreshold: 5,
  pageSize: 25,
  grl: { onHand: 12, reserved: 0, removeQty: 5 },
  res: { onHand: 10, reserved: 8 },
  atT: { onHand: 5 },
  hist: { rows: 30, receive: 8, reserve: 8, release: 7, adjust: 7, finalOnHand: 17, finalReserved: 1 },
  long: { skuLength: 40, noteLength: 200 },
} as const;

/** Calendar dates (Asia/Kolkata) the HIST rows fall on, 10 rows each. */
export const HIST_DATES = ['2026-12-20', '2026-12-21', '2026-12-22'] as const;

/** One HIST ledger row as seeded (i = 1..30). Pure: the unit test checks the sequence stays valid. */
export type HistRow = {
  i: number;
  type: 'receive' | 'reserve' | 'release' | 'adjust';
  quantity: number;
  onHandDelta: number;
  reservedDelta: number;
  onHandAfter: number;
  reservedAfter: number;
  actor: 'sa' | 'customer' | 'former' | null;
  reasonCode: 'count_correction' | null;
  note: string | null;
  reference: string | null;
  createdAt: string;
};

export function histPlan(run: string): HistRow[] {
  const rows: HistRow[] = [];
  let onHand = 0;
  let reserved = 0;
  for (let i = 1; i <= STOCK_SCENARIO.hist.rows; i++) {
    const kind = i % 4;
    const type = kind === 1 ? 'receive' : kind === 2 ? 'reserve' : kind === 3 ? 'release' : 'adjust';
    const quantity = type === 'receive' ? 3 : 1;
    const onHandDelta = type === 'receive' ? 3 : type === 'adjust' ? -1 : 0;
    const reservedDelta = type === 'reserve' ? 1 : type === 'release' ? -1 : 0;
    onHand += onHandDelta;
    reserved += reservedDelta;
    const staffType = type === 'receive' || type === 'adjust';
    const actor: HistRow['actor'] =
      i === 5 ? 'former' : i === 2 || i === 3 || i === 8 ? null : staffType ? 'sa' : 'customer';
    const day = HIST_DATES[Math.floor((i - 1) / 10)];
    // 10:00 IST = 04:30 UTC, plus (i − 1) minutes
    const createdAt = new Date(Date.parse(`${day}T04:30:00Z`) + (i - 1) * 60_000).toISOString();
    rows.push({
      i,
      type,
      quantity,
      onHandDelta,
      reservedDelta,
      onHandAfter: onHand,
      reservedAfter: reserved,
      actor,
      reasonCode: type === 'adjust' ? 'count_correction' : null,
      note: type === 'adjust' ? `E2E count check ${i}` : type === 'receive' ? `E2E delivery ${i}` : null,
      reference:
        type === 'receive' ? `receipt:INV-E2E3B-${i}` : type === 'reserve' || type === 'release' ? `order:E2E3B-${run.toUpperCase()}-${i}` : null,
      createdAt,
    });
  }
  return rows;
}

/** The 12 bulk price variants (code, product, price, MRP, active). +10 % rounds to whole rupees, halves up (D5). */
export const BULK_VARIANTS = [
  { code: 'BA1', product: 'alpha', pricePaise: 10000, mrpPaise: 10500, isActive: true, role: 'mrpBreak' },
  { code: 'BA2', product: 'alpha', pricePaise: 100, mrpPaise: 200, isActive: true, role: 'noChange' },
  { code: 'BA3', product: 'alpha', pricePaise: 20000, mrpPaise: 30000, isActive: true, role: 'plain' },
  { code: 'BA4', product: 'alpha', pricePaise: 45000, mrpPaise: 50000, isActive: true, role: 'plain' },
  { code: 'BA5', product: 'alpha', pricePaise: 4500, mrpPaise: 6000, isActive: true, role: 'plain' },
  { code: 'BB1', product: 'beta', pricePaise: 12000, mrpPaise: 15000, isActive: true, role: 'plain' },
  { code: 'BB2', product: 'beta', pricePaise: 50000, mrpPaise: 60000, isActive: true, role: 'plain' },
  { code: 'BB3', product: 'beta', pricePaise: 99900, mrpPaise: 120000, isActive: true, role: 'plain' },
  { code: 'BB4', product: 'beta', pricePaise: 25000, mrpPaise: 30000, isActive: true, role: 'plain' },
  { code: 'BB5', product: 'beta', pricePaise: 30000, mrpPaise: 40000, isActive: false, role: 'inactive' },
  { code: 'BS1', product: 'gamma', pricePaise: 8000, mrpPaise: 9900, isActive: true, role: 'sub' },
  { code: 'BS2', product: 'gamma', pricePaise: 15000, mrpPaise: 20000, isActive: true, role: 'sub' },
] as const;

/** Stock on each bulk variant: above the alert (5), so bulk rows never appear on the low-stock list. */
export const BULK_ON_HAND = 10;

/** +p % on paise, rounded to whole rupees, halves up (spec AC-18; integer arithmetic only). */
export function plusPercentRounded(paise: number, percent: number): number {
  const raw = paise * (100 + percent); // paise × 100
  return Math.floor((raw + 5000) / 10000) * 100;
}

/** Exactly 200 characters of invented text with spaces (A11Y-2 history row; the 02 reason CHECK allows 3–200). */
export function longNoteText(): string {
  let s = 'E2E long note for the layout check at 360 px wide.';
  while (s.length < STOCK_SCENARIO.long.noteLength) s += ' More invented words for wrapping.';
  return `${s.slice(0, STOCK_SCENARIO.long.noteLength - 1).trimEnd().padEnd(STOCK_SCENARIO.long.noteLength - 1, '.')}.`;
}

export type StockVariant = {
  id: string;
  productId: string;
  sku: string;
  label: string;
  labelTa: string | null;
  isActive: boolean;
  onHand: number;
  reserved: number;
  lowStockThreshold: number;
  pricePaise: number;
  mrpPaise: number;
};
export type StockProduct = { id: string; slug: string; name: string; nameTa: string | null; categoryId: string; isActive: boolean };
export type StockCategory = { id: string; slug: string; name: string; parentId: string | null };

export type StockScenario = {
  runId: string;
  saId: string;
  customerId: string;
  category: StockCategory;
  bulkCategory: StockCategory;
  bulkSubCategory: StockCategory;
  products: { main: StockProduct; inactiveProduct: StockProduct; alpha: StockProduct; beta: StockProduct; gamma: StockProduct };
  variants: {
    grl: StockVariant;
    res: StockVariant;
    out: StockVariant;
    t0: StockVariant;
    atT: StockVariant;
    inactiveVariant: StockVariant;
    inactiveProductVariant: StockVariant;
    hist: StockVariant;
    long: StockVariant;
  };
  bulk: { all: StockVariant[]; mrpBreak: StockVariant; noChange: StockVariant; inactive: StockVariant; sub: StockVariant[] };
  hist: HistRow[];
  longNote: string;
  /** SKU prefix of every row of this scenario ("E2E3B-<RUN>-"). */
  skuPrefix: string;
  /** Search term matching every product name of this scenario. */
  q: string;
};

export type BulkTooMany = { runId: string; category: StockCategory; productId: string; count: number; skuPrefix: string };

async function withOwner<T>(fn: (db: pg.Client) => Promise<T>, name: string): Promise<T> {
  // Guard first: throws NonLocalDatabaseError for unset / non-postgres / non-127.0.0.1|localhost URLs.
  const url = assertLocalDbUrl(process.env.DB_URL);
  const client = new pg.Client({ connectionString: url, application_name: `sannidhi-e2e-${name}` });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    try {
      await client.query("select set_config('request.jwt.claims', '', false)");
    } catch {
      /* connection already broken; end() below */
    }
    await client.end();
  }
}

function checkRun(fnName: string, runId: string) {
  if (!RUN_ID.test(runId)) throw new Error(`${fnName}: runId must be [a-z0-9-]{1,24}`);
}

export async function seedStockScenario(runId: string, opts: SeedStockOptions = {}): Promise<StockScenario> {
  assertLocalDbUrl(process.env.DB_URL);
  checkRun('seedStockScenario', runId);
  return withOwner((db) => seed(db, runId, opts), 'seed-03b');
}

export async function seedBulkTooMany(runId: string): Promise<BulkTooMany> {
  assertLocalDbUrl(process.env.DB_URL);
  checkRun('seedBulkTooMany', runId);
  return withOwner(async (db) => {
    const RUN = runId.toUpperCase();
    // a sub-category of the shared root, so the run adds no top-level category (header "Category tree hygiene")
    const category: StockCategory = { id: randomUUID(), slug: `e2e3b-${runId}-many`, name: `E2E3B ${runId} Many`, parentId: await rootCategoryId(db) };
    await db.query(`insert into public.categories (id, parent_id, slug, name, sort_order, is_active) values ($1, $2, $3, $4, 9000, false)`, [
      category.id,
      category.parentId,
      category.slug,
      category.name,
    ]);
    const productId = randomUUID();
    await db.query(
      `insert into public.products (id, category_id, slug, name, description, specifications, sort_order, is_active)
       values ($1, $2, $3, $4, 'Invented e2e product. Not for sale.', '[]'::jsonb, 0, false)`,
      [productId, category.id, `e2e3b-${runId}-many`, `E2E3B ${runId} Many Variants`],
    );
    const skuPrefix = `E2E3B-${RUN}-M`;
    await db.query(
      `insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise, low_stock_threshold, sort_order, is_active)
       select $1, $2 || lpad(g::text, 3, '0'), 'Pack ' || g, 10000, 12000, 5, g, true from generate_series(1, 501) g`,
      [productId, skuPrefix],
    );
    return { runId, category, productId, count: 501, skuPrefix };
  }, 'seed-03b-many');
}

/** The shared inactive top-level category every run's stock and many categories sit under (created once). */
export const E2E3B_ROOT = { slug: 'e2e3b-root', name: 'E2E3B Test Data' } as const;

async function rootCategoryId(db: pg.Client): Promise<string> {
  await db.query(
    `insert into public.categories (id, parent_id, slug, name, sort_order, is_active) values ($1, null, $2, $3, 9000, false)
     on conflict (slug) do nothing`,
    [randomUUID(), E2E3B_ROOT.slug, E2E3B_ROOT.name],
  );
  const r = await db.query('select id, parent_id from public.categories where slug = $1', [E2E3B_ROOT.slug]);
  const id = r.rows[0]?.id as string | undefined;
  if (!id || r.rows[0].parent_id !== null) throw new Error(`seed: ${E2E3B_ROOT.slug} must be a top-level category`);
  return id;
}

/** Throwing, non-enumerable stand-ins for the bulk part of a `{ bulk: false }` scenario. */
function withoutBulk(target: object, keys: string[]) {
  for (const key of keys) {
    Object.defineProperty(target, key, {
      enumerable: false,
      get() {
        throw new Error(`seedStockScenario: "${key}" is not seeded with { bulk: false }; seed with bulk to use it`);
      },
    });
  }
}

export type SeedStockOptions = {
  /** Seed the bulk price category, sub-category and 12 variants (default true). */
  bulk?: boolean;
};

async function seed(db: pg.Client, run: string, opts: SeedStockOptions = {}): Promise<StockScenario> {
  const RUN = run.toUpperCase();
  const q = (text: string, params: unknown[] = []) => db.query(text, params);

  const profileId = async (email: string): Promise<string> => {
    const r = await q('select id from public.profiles where lower(email) = lower($1)', [email]);
    const id = r.rows[0]?.id as string | undefined;
    if (!id) throw new Error(`seedStockScenario: fixture user ${email} has no profile (run e2e global setup first)`);
    return id;
  };
  const saId = await profileId(SA_EMAIL);
  const customerId = await profileId(CUSTOMER_EMAIL);

  const category = async (slug: string, name: string, parentId: string | null): Promise<StockCategory> => {
    const id = randomUUID();
    await q(`insert into public.categories (id, parent_id, slug, name, sort_order, is_active) values ($1, $2, $3, $4, 9000, false)`, [
      id,
      parentId,
      slug,
      name,
    ]);
    return { id, slug, name, parentId };
  };
  const product = async (key: string, name: string, categoryId: string, isActive: boolean, nameTa: string | null = null): Promise<StockProduct> => {
    const id = randomUUID();
    const slug = `e2e3b-${run}-${key}`;
    await q(
      `insert into public.products (id, category_id, slug, name, name_ta, description, specifications, sort_order, is_active)
       values ($1, $2, $3, $4, $5, 'Invented e2e product. Not for sale.', '[]'::jsonb, 0, $6)`,
      [id, categoryId, slug, name, nameTa, isActive],
    );
    return { id, slug, name, nameTa, categoryId, isActive };
  };
  const variant = async (
    p: StockProduct,
    sku: string,
    label: string,
    opts: { threshold?: number; isActive?: boolean; receive?: number; price?: number; mrp?: number; sortOrder?: number; labelTa?: string | null } = {},
  ): Promise<StockVariant> => {
    if (sku.length > 40) throw new Error(`seedStockScenario: SKU ${sku} longer than 40`);
    const id = randomUUID();
    const threshold = opts.threshold ?? STOCK_SCENARIO.lowThreshold;
    const price = opts.price ?? 9900;
    const mrp = opts.mrp ?? 9900;
    const isActive = opts.isActive ?? true;
    await q(
      `insert into public.product_variants (id, product_id, sku, label, label_ta, price_paise, mrp_paise, low_stock_threshold, sort_order, is_active)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, p.id, sku, label, opts.labelTa ?? null, price, mrp, threshold, opts.sortOrder ?? 10, isActive],
    );
    const receive = opts.receive ?? 0;
    if (receive > 0) {
      await q(`select * from private.receive_stock_core($1, $2, 'E2E seed receipt', 'seed:e2e3b', $3)`, [id, receive, `e2e3b-${run}-${sku.toLowerCase()}`]);
    }
    return {
      id,
      productId: p.id,
      sku,
      label,
      labelTa: opts.labelTa ?? null,
      isActive,
      onHand: receive,
      reserved: 0,
      lowStockThreshold: threshold,
      pricePaise: price,
      mrpPaise: mrp,
    };
  };
  const sku = (code: string) => `E2E3B-${RUN}-${code}`;

  // ---- stock scenario
  const cat = await category(`e2e3b-${run}`, `E2E3B ${run} Stock`, await rootCategoryId(db));
  const main = await product('main', `E2E3B ${run} Stock Garland`, cat.id, true, 'மல்லிகை மாலை');
  const grl = await variant(main, sku('GRL'), '1 m', { receive: STOCK_SCENARIO.grl.onHand, sortOrder: 10, labelTa: 'ஒரு மீட்டர்' });
  const res = await variant(main, sku('RES'), '2 m', { receive: STOCK_SCENARIO.res.onHand, sortOrder: 20 });
  await q('begin');
  try {
    await q(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
    await q('set local role service_role');
    await q(`select * from public.reserve_stock($1::jsonb, $2, $3)`, [
      JSON.stringify([{ variant_id: res.id, quantity: STOCK_SCENARIO.res.reserved }]),
      `seed:e2e3b-${run}-res`,
      `e2e3b-${run}-res-reserve`,
    ]);
    await q('commit');
  } catch (e) {
    await q('rollback');
    throw e;
  }
  res.reserved = STOCK_SCENARIO.res.reserved;
  const out = await variant(main, sku('OUT'), '3 m', { sortOrder: 30 });
  const t0 = await variant(main, sku('T0'), '4 m', { threshold: 0, sortOrder: 40 });
  const atT = await variant(main, sku('ATT'), '5 m', { receive: STOCK_SCENARIO.atT.onHand, sortOrder: 50 });
  const inactiveVariant = await variant(main, sku('OFFV'), '6 m', { receive: 1, isActive: false, sortOrder: 60 });
  const hist = await variant(main, sku('HIST'), 'History', { sortOrder: 70 });
  const longSku = `${sku('L')}${'X'.repeat(Math.max(0, STOCK_SCENARIO.long.skuLength - sku('L').length))}`;
  const long = await variant(main, longSku, 'Long SKU', { sortOrder: 80 });

  const inactiveProduct = await product('inactive', `E2E3B ${run} Inactive Product`, cat.id, false);
  const inactiveProductVariant = await variant(inactiveProduct, sku('IPV'), '1 piece', { receive: 1 });

  // ---- HIST ledger and the long-note adjust: direct inserts with fixed created_at, levels set to the sums.
  const plan = histPlan(run);
  const formerId = randomUUID();
  const actorId = (a: HistRow['actor']) => (a === 'sa' ? saId : a === 'customer' ? customerId : a === 'former' ? formerId : null);
  const longNote = longNoteText();
  await q('begin');
  try {
    await q(`select set_config('sannidhi.stock_write', 'on', true)`);
    for (const r of plan) {
      await q(
        `insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta, on_hand_after,
                                             reserved_after, reason, reason_code, reference, actor_id, created_at)
         values ($1, $2::public.stock_movement_type, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [hist.id, r.type, r.quantity, r.onHandDelta, r.reservedDelta, r.onHandAfter, r.reservedAfter, r.note, r.reasonCode, r.reference, actorId(r.actor), r.createdAt],
      );
    }
    const last = plan[plan.length - 1];
    await q('update public.inventory_levels set on_hand = $2, reserved = $3 where variant_id = $1', [hist.id, last.onHandAfter, last.reservedAfter]);
    await q(
      `insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta, on_hand_after, reserved_after,
                                           reason, reference, actor_id)
       values ($1, 'receive', 5, 5, 0, 5, 0, 'E2E long SKU receipt', null, $2)`,
      [long.id, saId],
    );
    await q(
      `insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta, on_hand_after, reserved_after,
                                           reason, reason_code, actor_id, created_at)
       values ($1, 'adjust', 1, -1, 0, 4, 0, $2, 'other', $3, clock_timestamp() + interval '1 second')`,
      [long.id, longNote, saId],
    );
    await q('update public.inventory_levels set on_hand = 4, reserved = 0 where variant_id = $1', [long.id]);
    await q('commit');
  } catch (e) {
    await q('rollback');
    throw e;
  }
  hist.onHand = STOCK_SCENARIO.hist.finalOnHand;
  hist.reserved = STOCK_SCENARIO.hist.finalReserved;
  long.onHand = 4;

  const base = {
    runId: run,
    saId,
    customerId,
    category: cat,
    variants: { grl, res, out, t0, atT, inactiveVariant, inactiveProductVariant, hist, long },
    hist: plan,
    longNote,
    skuPrefix: `E2E3B-${RUN}-`,
    q: run,
  };
  if (opts.bulk === false) {
    const products = { main, inactiveProduct };
    withoutBulk(products, ['alpha', 'beta', 'gamma']);
    const scenario = { ...base, products };
    withoutBulk(scenario, ['bulkCategory', 'bulkSubCategory', 'bulk']);
    return scenario as unknown as StockScenario;
  }

  // ---- bulk price category (12 variants, 2 in the sub-category; top-level: it needs its own sub-category)
  const bulkCategory = await category(`e2e3b-${run}-bulk`, `E2E3B ${run} Bulk`, null);
  const bulkSubCategory = await category(`e2e3b-${run}-bulk-sub`, `E2E3B ${run} Bulk Sub`, bulkCategory.id);
  const alpha = await product('alpha', `E2E3B ${run} Bulk Alpha`, bulkCategory.id, true);
  const beta = await product('beta', `E2E3B ${run} Bulk Beta`, bulkCategory.id, true);
  const gamma = await product('gamma', `E2E3B ${run} Bulk Gamma`, bulkSubCategory.id, true);
  const byProduct = { alpha, beta, gamma } as const;
  const all: StockVariant[] = [];
  let order = 0;
  for (const b of BULK_VARIANTS) {
    order += 10;
    all.push(
      await variant(byProduct[b.product], sku(b.code), `Pack ${b.code}`, {
        price: b.pricePaise,
        mrp: b.mrpPaise,
        isActive: b.isActive,
        sortOrder: order,
        // stocked above the alert, so the 12 active-product rows never crowd the low-stock list
        receive: BULK_ON_HAND,
      }),
    );
  }
  const byRole = (role: string) => all.filter((_, i) => BULK_VARIANTS[i].role === role);

  return {
    ...base,
    bulkCategory,
    bulkSubCategory,
    products: { main, inactiveProduct, alpha, beta, gamma },
    bulk: { all, mrpBreak: byRole('mrpBreak')[0], noChange: byRole('noChange')[0], inactive: byRole('inactive')[0], sub: byRole('sub') },
  };
}
