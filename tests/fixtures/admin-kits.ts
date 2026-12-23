// 04a admin kit fixtures for @writes e2e specs (spec Part C §3.2 "Test-owned rows", plan step 15, P8, P12).
// Tester-owned; builder never edits. Expectation copy lives in tests/fixtures/admin-kits-copy.ts (01 rule).
//
// Zero-growth rule 1: seeding writes through the local owner connection only (DB_URL must point at
// 127.0.0.1/localhost; hosted URLs are refused before any connection is opened). Every e2e test that calls
// seedKitScenario (directly or through e2e/helpers/admin-kits.ts) carries @writes (tests/unit/ci/smoke-tags-kits.test.ts).
// All rows are invented: SKUs E2E4A-<RUN>-…, slugs e2e4a-<run>-…, names "E2E4A <run> …"; no customer data.
//
// Isolation (P8, P12):
//   * the scenario's products sit in an INACTIVE category `e2e4a-<run>`, a sub-category of ONE shared inactive
//     top-level category `e2e4a-root` ("E2E4A Test Data", created once, race-safe), so the 03a category tree never
//     grows by a top-level row per run and no product reaches the storefront;
//   * products and variants are ACTIVE (kits are sellable: AC-17 ignores category visibility) except OFF;
//   * recipes use only this scenario's E2E4A- SKUs (never a 02 fixture variant: hosted-safe specs read those);
//   * every kit, pooja and type has sort_order ≥ 9000, so it is never among the first 4 kits of the home rail and the
//     fixture kits (sort 10, 20) keep their places on /kits;
//   * the two ACTIVE kits are linked to an ACTIVE pooja (both are visible on the storefront while the run lasts; the
//     storefront specs find fixture cards by slug, never by totals, Part C AC-23).
//
// Seed order (FR-12, the guards run): pooja types and poojas inserted with their final is_active (as postgres, the
// NEW_ROW_INACTIVE trigger allows the owner); kits and tiers inserted INACTIVE; recipe lines inserted; tiers activated
// with `update … set is_active = true`; kits.default_tier_id set; kits activated last.
//
// What one scenario holds (prices in paise; stock received through private.receive_stock_core; alert 5 everywhere):
//   variants  CAM "Camphor, 50 g"    ₹50 / MRP ₹60, on hand 20 (product has a Tamil name)
//             WCK "Wicks, 100 pcs"   ₹30 / MRP ₹40, on hand 10
//             LMP "Lamp, 1 piece"    ₹100 / MRP ₹120, on hand 0 (out of stock)
//             OFF "Thread, 1 roll"   ₹20 / MRP ₹25, on hand 5, INACTIVE variant
//   types     typeOn (active), typeOff (inactive)
//   poojas    poojaOn (active, typeOn; kits ready, live, live2 → "3 kits (2 active)")
//             poojaOff (inactive, typeOff, no kits)
//   kits      ready    INACTIVE, poojaOn, no image; default = basic
//                        basic    ACTIVE  fixed ₹100,  CAM×1 + WCK×2 (items ₹110, MRP ₹140), ok, can make 5 (WCK)
//                        standard inactive calc 10 %, CAM×2 + WCK×2 (items ₹160 → ₹144, MRP ₹200), ok   ← eligible
//                        draft    inactive, no lines (not eligible)
//             dormant  INACTIVE, no pooja, NO default
//                        one      inactive fixed ₹70, CAM×1 + WCK×1 (items ₹80, MRP ₹100), ok       ← eligible
//                        two      inactive calc 5 %, CAM×1 (₹47.50 → ₹48), ok                         ← eligible
//             blocked  INACTIVE, no pooja; one tier draft (inactive, no lines) → activation blocked
//             live     ACTIVE, poojaOn; main ACTIVE default fixed ₹75, CAM×1 + WCK×1 (items ₹80)
//             live2    ACTIVE, poojaOn; main ACTIVE default calc none, CAM×1 (₹50)
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { assertLocalDbUrl } from './local-db';

export const SA_EMAIL = 'e2e-store-admin@sannidhi.test';
const RUN_ID = /^[a-z0-9-]{1,24}$/;

/** The shared inactive top-level category every run's category sits under (created once). */
export const E2E4A_ROOT = { slug: 'e2e4a-root', name: 'E2E4A Test Data' } as const;

/** sort_order of every scenario kit, pooja and type (never in the home rail's first 4, P12). */
export const SCENARIO_SORT_ORDER = 9000;

export const LOW_STOCK_ALERT = 5;

export type VariantCode = 'CAM' | 'WCK' | 'LMP' | 'OFF';
export const VARIANT_PLAN: readonly {
  code: VariantCode;
  product: string;
  productTa: string | null;
  label: string;
  pricePaise: number;
  mrpPaise: number;
  onHand: number;
  isActive: boolean;
}[] = [
  { code: 'CAM', product: 'Camphor', productTa: 'கற்பூரம்', label: '50 g', pricePaise: 5000, mrpPaise: 6000, onHand: 20, isActive: true },
  { code: 'WCK', product: 'Wicks', productTa: null, label: '100 pcs', pricePaise: 3000, mrpPaise: 4000, onHand: 10, isActive: true },
  { code: 'LMP', product: 'Lamp', productTa: null, label: '1 piece', pricePaise: 10000, mrpPaise: 12000, onHand: 0, isActive: true },
  { code: 'OFF', product: 'Thread', productTa: null, label: '1 roll', pricePaise: 2000, mrpPaise: 2500, onHand: 5, isActive: false },
];

export type PlanLine = { code: VariantCode; role: 'included' | 'optional'; qty: number };
export type PlanPricing =
  | { mode: 'fixed'; fixedPaise: number }
  | { mode: 'calculated'; discount: 'none' }
  | { mode: 'calculated'; discount: 'percent'; bp: number };
export type PlanTier = {
  key: string;
  slug: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  isDefault: boolean;
  pricing: PlanPricing;
  lines: readonly PlanLine[];
  /** hand-computed from the §4.2 SQL (limit 1500 bp): what the admin reads show */
  expected: { itemsPaise: number; mrpPaise: number; pricePaise: number; priceCheck: 'ok' | 'above_mrp_total' | 'above_items_total' | 'discount_over_limit' | null; eligible: boolean };
};
export type KitKey = 'ready' | 'dormant' | 'blocked' | 'live' | 'live2';
export type PlanKit = { key: KitKey; name: string; slug: string; pooja: 'poojaOn' | null; isActive: boolean; tiers: readonly PlanTier[] };

const tier = (t: PlanTier): PlanTier => t;

/** The scenario as data (pure; tests/unit/fixtures/kits-fixtures.test.ts checks it). Names use the run id. */
export function kitScenarioPlan(run: string) {
  const name = (s: string) => `E2E4A ${run} ${s}`;
  const slug = (s: string) => `e2e4a-${run}-${s}`;
  const kits: PlanKit[] = [
    {
      key: 'ready',
      name: name('Ready Kit'),
      slug: slug('ready-kit'),
      pooja: 'poojaOn',
      isActive: false,
      tiers: [
        tier({
          key: 'basic',
          slug: 'basic',
          name: 'Basic',
          sortOrder: 10,
          isActive: true,
          isDefault: true,
          pricing: { mode: 'fixed', fixedPaise: 10000 },
          lines: [
            { code: 'CAM', role: 'included', qty: 1 },
            { code: 'WCK', role: 'included', qty: 2 },
          ],
          expected: { itemsPaise: 11000, mrpPaise: 14000, pricePaise: 10000, priceCheck: 'ok', eligible: false },
        }),
        tier({
          key: 'standard',
          slug: 'standard',
          name: 'Standard',
          sortOrder: 20,
          isActive: false,
          isDefault: false,
          pricing: { mode: 'calculated', discount: 'percent', bp: 1000 },
          lines: [
            { code: 'CAM', role: 'included', qty: 2 },
            { code: 'WCK', role: 'included', qty: 2 },
          ],
          expected: { itemsPaise: 16000, mrpPaise: 20000, pricePaise: 14400, priceCheck: 'ok', eligible: true },
        }),
        tier({
          key: 'draft',
          slug: 'draft',
          name: 'Draft',
          sortOrder: 30,
          isActive: false,
          isDefault: false,
          pricing: { mode: 'calculated', discount: 'none' },
          lines: [],
          expected: { itemsPaise: 0, mrpPaise: 0, pricePaise: 0, priceCheck: null, eligible: false },
        }),
      ],
    },
    {
      key: 'dormant',
      name: name('Dormant Kit'),
      slug: slug('dormant-kit'),
      pooja: null,
      isActive: false,
      tiers: [
        tier({
          key: 'one',
          slug: 'one',
          name: 'One',
          sortOrder: 10,
          isActive: false,
          isDefault: false,
          pricing: { mode: 'fixed', fixedPaise: 7000 },
          lines: [
            { code: 'CAM', role: 'included', qty: 1 },
            { code: 'WCK', role: 'included', qty: 1 },
          ],
          expected: { itemsPaise: 8000, mrpPaise: 10000, pricePaise: 7000, priceCheck: 'ok', eligible: true },
        }),
        tier({
          key: 'two',
          slug: 'two',
          name: 'Two',
          sortOrder: 20,
          isActive: false,
          isDefault: false,
          pricing: { mode: 'calculated', discount: 'percent', bp: 500 },
          lines: [{ code: 'CAM', role: 'included', qty: 1 }],
          expected: { itemsPaise: 5000, mrpPaise: 6000, pricePaise: 4800, priceCheck: 'ok', eligible: true },
        }),
      ],
    },
    {
      key: 'blocked',
      name: name('Blocked Kit'),
      slug: slug('blocked-kit'),
      pooja: null,
      isActive: false,
      tiers: [
        tier({
          key: 'draft',
          slug: 'draft',
          name: 'Draft',
          sortOrder: 10,
          isActive: false,
          isDefault: false,
          pricing: { mode: 'calculated', discount: 'none' },
          lines: [],
          expected: { itemsPaise: 0, mrpPaise: 0, pricePaise: 0, priceCheck: null, eligible: false },
        }),
      ],
    },
    {
      key: 'live',
      name: name('Live Kit'),
      slug: slug('live-kit'),
      pooja: 'poojaOn',
      isActive: true,
      tiers: [
        tier({
          key: 'main',
          slug: 'main',
          name: 'Main',
          sortOrder: 10,
          isActive: true,
          isDefault: true,
          pricing: { mode: 'fixed', fixedPaise: 7500 },
          lines: [
            { code: 'CAM', role: 'included', qty: 1 },
            { code: 'WCK', role: 'included', qty: 1 },
          ],
          expected: { itemsPaise: 8000, mrpPaise: 10000, pricePaise: 7500, priceCheck: 'ok', eligible: false },
        }),
      ],
    },
    {
      key: 'live2',
      name: name('Second Live Kit'),
      slug: slug('second-live-kit'),
      pooja: 'poojaOn',
      isActive: true,
      tiers: [
        tier({
          key: 'main',
          slug: 'main',
          name: 'Main',
          sortOrder: 10,
          isActive: true,
          isDefault: true,
          pricing: { mode: 'calculated', discount: 'none' },
          lines: [{ code: 'CAM', role: 'included', qty: 1 }],
          expected: { itemsPaise: 5000, mrpPaise: 6000, pricePaise: 5000, priceCheck: 'ok', eligible: false },
        }),
      ],
    },
  ];
  return {
    run,
    skuPrefix: `E2E4A-${run.toUpperCase()}-`,
    sku: (code: VariantCode) => `E2E4A-${run.toUpperCase()}-${code}`,
    category: { slug: slug('items'), name: name('Items') },
    products: VARIANT_PLAN.map((v) => ({ code: v.code, slug: slug(v.product.toLowerCase()), name: name(v.product), nameTa: v.productTa })),
    types: {
      typeOn: { slug: slug('type-on'), name: name('Type On'), isActive: true },
      typeOff: { slug: slug('type-off'), name: name('Type Off'), isActive: false },
    },
    poojas: {
      poojaOn: { slug: slug('pooja-on'), name: name('Pooja On'), type: 'typeOn' as const, isActive: true },
      poojaOff: { slug: slug('pooja-off'), name: name('Pooja Off'), type: 'typeOff' as const, isActive: false },
    },
    kits,
  };
}
export type KitScenarioPlan = ReturnType<typeof kitScenarioPlan>;

export type ScenarioVariant = { id: string; productId: string; sku: string; productName: string; label: string; pricePaise: number; mrpPaise: number; onHand: number; isActive: boolean };
export type ScenarioTier = PlanTier & { id: string };
export type ScenarioKit = Omit<PlanKit, 'tiers'> & { id: string; poojaId: string | null; tiers: Record<string, ScenarioTier>; tierList: ScenarioTier[] };
export type ScenarioPooja = { id: string; slug: string; name: string; typeId: string; isActive: boolean };
export type ScenarioType = { id: string; slug: string; name: string; isActive: boolean };

export type KitScenario = {
  runId: string;
  saId: string;
  /** SKU prefix of every variant of this scenario ("E2E4A-<RUN>-") */
  skuPrefix: string;
  /** search term matching every name of this scenario (the run id) */
  q: string;
  rootCategoryId: string;
  categoryId: string;
  variants: Record<VariantCode, ScenarioVariant>;
  types: { typeOn: ScenarioType; typeOff: ScenarioType };
  poojas: { poojaOn: ScenarioPooja; poojaOff: ScenarioPooja };
  kits: Record<KitKey, ScenarioKit>;
};

async function withOwner<T>(fn: (db: pg.Client) => Promise<T>, name: string): Promise<T> {
  // Guard first: throws NonLocalDatabaseError for unset / non-postgres / non-127.0.0.1|localhost URLs.
  const url = assertLocalDbUrl(process.env.DB_URL);
  const client = new pg.Client({ connectionString: url, application_name: `sannidhi-e2e-${name}` });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** WRITE (local owner connection only). One fresh scenario under `runId` ([a-z0-9-]{1,24}). */
export async function seedKitScenario(runId: string): Promise<KitScenario> {
  assertLocalDbUrl(process.env.DB_URL);
  if (!RUN_ID.test(runId)) throw new Error('seedKitScenario: runId must be [a-z0-9-]{1,24}');
  return withOwner((db) => seed(db, kitScenarioPlan(runId)), 'seed-04a');
}

async function rootCategoryId(db: pg.Client): Promise<string> {
  await db.query(
    `insert into public.categories (id, parent_id, slug, name, sort_order, is_active) values ($1, null, $2, $3, 9000, false)
     on conflict (slug) do nothing`,
    [randomUUID(), E2E4A_ROOT.slug, E2E4A_ROOT.name],
  );
  const r = await db.query('select id, parent_id, is_active from public.categories where slug = $1', [E2E4A_ROOT.slug]);
  const row = r.rows[0] as { id: string; parent_id: string | null; is_active: boolean } | undefined;
  if (!row || row.parent_id !== null || row.is_active) throw new Error(`seedKitScenario: ${E2E4A_ROOT.slug} must be an inactive top-level category`);
  return row.id;
}

function pricingColumns(p: PlanPricing): [string, number | null, string, number] {
  if (p.mode === 'fixed') return ['fixed', p.fixedPaise, 'none', 0];
  if (p.discount === 'none') return ['calculated', null, 'none', 0];
  return ['calculated', null, 'percent', p.bp];
}

async function seed(db: pg.Client, plan: KitScenarioPlan): Promise<KitScenario> {
  const q = (text: string, params: unknown[] = []) => db.query(text, params);
  const sa = await q('select id from public.profiles where lower(email) = lower($1)', [SA_EMAIL]);
  const saId = sa.rows[0]?.id as string | undefined;
  if (!saId) throw new Error(`seedKitScenario: fixture user ${SA_EMAIL} has no profile (run e2e global setup first)`);

  // ---- catalogue: one inactive sub-category of the shared root, active products, variants with stock
  const rootId = await rootCategoryId(db);
  const categoryId = randomUUID();
  await q(`insert into public.categories (id, parent_id, slug, name, sort_order, is_active) values ($1, $2, $3, $4, 9000, false)`, [
    categoryId,
    rootId,
    plan.category.slug,
    plan.category.name,
  ]);
  const variants = {} as Record<VariantCode, ScenarioVariant>;
  for (const [i, v] of VARIANT_PLAN.entries()) {
    const product = plan.products[i];
    const productId = randomUUID();
    await q(
      `insert into public.products (id, category_id, slug, name, name_ta, description, specifications, sort_order, is_active)
       values ($1, $2, $3, $4, $5, 'Invented e2e product. Not for sale.', '[]'::jsonb, 0, true)`,
      [productId, categoryId, product.slug, product.name, product.nameTa],
    );
    const id = randomUUID();
    const sku = plan.sku(v.code);
    await q(
      `insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, low_stock_threshold, sort_order, is_active)
       values ($1, $2, $3, $4, $5, $6, $7, 10, $8)`,
      [id, productId, sku, v.label, v.pricePaise, v.mrpPaise, LOW_STOCK_ALERT, v.isActive],
    );
    if (v.onHand > 0) {
      await q(`select * from private.receive_stock_core($1, $2, 'E2E seed receipt', 'seed:e2e4a', $3)`, [id, v.onHand, `e2e4a-${plan.run}-${v.code.toLowerCase()}`]);
    }
    variants[v.code] = { id, productId, sku, productName: product.name, label: v.label, pricePaise: v.pricePaise, mrpPaise: v.mrpPaise, onHand: v.onHand, isActive: v.isActive };
  }

  // ---- pooja types and poojas (final is_active; the owner may insert active rows)
  const types = {} as KitScenario['types'];
  for (const key of ['typeOn', 'typeOff'] as const) {
    const t = plan.types[key];
    const id = randomUUID();
    await q(`insert into public.pooja_types (id, slug, name, sort_order, is_active) values ($1, $2, $3, $4, $5)`, [id, t.slug, t.name, SCENARIO_SORT_ORDER, t.isActive]);
    types[key] = { id, slug: t.slug, name: t.name, isActive: t.isActive };
  }
  const poojas = {} as KitScenario['poojas'];
  for (const key of ['poojaOn', 'poojaOff'] as const) {
    const p = plan.poojas[key];
    const id = randomUUID();
    const typeId = types[p.type].id;
    await q(
      `insert into public.poojas (id, pooja_type_id, slug, name, description, sort_order, is_active)
       values ($1, $2, $3, $4, 'Invented e2e pooja.', $5, $6)`,
      [id, typeId, p.slug, p.name, SCENARIO_SORT_ORDER, p.isActive],
    );
    poojas[key] = { id, slug: p.slug, name: p.name, typeId, isActive: p.isActive };
  }

  // ---- kits: insert inactive, tiers inactive, lines, activate tiers, set defaults, activate kits (FR-12 order)
  const kits = {} as Record<KitKey, ScenarioKit>;
  for (const k of plan.kits) {
    const id = randomUUID();
    const poojaId = k.pooja ? poojas[k.pooja].id : null;
    await q(
      `insert into public.kits (id, pooja_id, slug, name, description, sort_order, is_active) values ($1, $2, $3, $4, 'Invented e2e kit.', $5, false)`,
      [id, poojaId, k.slug, k.name, SCENARIO_SORT_ORDER],
    );
    const tiers: Record<string, ScenarioTier> = {};
    const tierList: ScenarioTier[] = [];
    for (const t of k.tiers) {
      const tierId = randomUUID();
      const [mode, fixed, dtype, dvalue] = pricingColumns(t.pricing);
      await q(
        `insert into public.kit_tiers (id, kit_id, slug, name, sort_order, is_active, pricing_mode, fixed_price_paise, discount_type, discount_value)
         values ($1, $2, $3, $4, $5, false, $6, $7, $8, $9)`,
        [tierId, id, t.slug, t.name, t.sortOrder, mode, fixed, dtype, dvalue],
      );
      for (const [n, line] of t.lines.entries()) {
        await q(
          `insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order) values ($1, $2, $3, $4, $5)`,
          [tierId, variants[line.code].id, line.role, line.qty, (n + 1) * 10],
        );
      }
      const st = { ...t, id: tierId };
      tiers[t.key] = st;
      tierList.push(st);
    }
    for (const t of tierList.filter((x) => x.isActive)) {
      await q('update public.kit_tiers set is_active = true where id = $1 and not is_active', [t.id]);
    }
    const def = tierList.find((t) => t.isDefault);
    if (def) await q('update public.kits set default_tier_id = $2 where id = $1', [id, def.id]);
    if (k.isActive) await q('update public.kits set is_active = true where id = $1 and not is_active', [id]);
    kits[k.key] = { key: k.key, name: k.name, slug: k.slug, pooja: k.pooja, isActive: k.isActive, id, poojaId, tiers, tierList };
  }

  return {
    runId: plan.run,
    saId,
    skuPrefix: plan.skuPrefix,
    q: plan.run,
    rootCategoryId: rootId,
    categoryId,
    variants,
    types,
    poojas,
    kits,
  };
}
