// Perf seed for 04a `tests/perf/kits-speed.test.ts` (spec AC-34, Part C §4; plan steps 10 and 26). Tester-owned.
// @writes: on the LOCAL throwaway perf stack only. Every connection goes through tests/fixtures/pg-local
// (assertLocalDbUrl: 127.0.0.1/localhost), so nothing here can reach a hosted database.
//
// Runs AFTER the 02 volume seed (tests/fixtures/perf.ts ensureVolumeSeed: ~5 000 `VOL-` variants, ~10 % out of
// stock), as postgres, once per database (skipped when `perf-kit-%` kits exist), in one transaction:
//   - 6 pooja types `perf-type-<n>` and 60 poojas `perf-pooja-<nn>` (10 per type), all active;
//   - 300 kits `perf-kit-<nnn>` (pooja n mod 60) × 3 tiers (Basic / Standard / Complete) × 15 included `VOL-` lines,
//     plus 2 optional extras on tier 3. Lines come from in-stock `VOL-` variants on visible products, picked by
//     index arithmetic over the SKU order, so the seed is deterministic for a given volume seed;
//   - pricing by (kit + tier) mod 3: fixed (price = items total − 10 % in whole rupees, never above the MRP total;
//     every 11th kit's fixed tiers sit at the MRP total, so above the items total), calculated with no discount,
//     calculated with a 5–14 % discount; percent tiers of every 7th kit take 25 % (over the 15 % limit, ≈ 5 % of
//     tiers, listed by the price check);
//   - every 10th kit has one out-of-stock included line in each tier (≈ 10 % of kits out of stock, listed last);
//   - FR-12 order: kits and tiers inserted inactive, lines inserted, then tiers activated (kit_tiers_guard runs for
//     every tier), Standard made the default (and Popular on even kits), kits, poojas and types activated;
//   - one more kit `perf-kit-save` (inactive, no pooja) with one active 40-line tier for the save and preview cases,
//     and two 40-variant recipes (A, B) the save case alternates between;
//   - `analyze` of the six kit tables only, never public.products / public.product_variants (02 AC-30 reads their
//     last_analyze; plan P8).
// The run is timed and recorded in test-results/perf/kits-seed.json (budget 60 s, recorded, Part C §4).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PERF_DIR } from './perf';
import type { PgClient } from './pg-local';

export const PERF_KITS = {
  types: 6,
  poojas: 60,
  kits: 300,
  tiersPerKit: 3,
  linesPerTier: 15,
  extrasOnTier3: 2,
  saveLines: 40,
} as const;
export const KIT_SEED_BUDGET_MS = 60_000;
export const KIT_SEED_RECORD = join(PERF_DIR, 'kits-seed.json');
export const SAVE_KIT_SLUG = 'perf-kit-save';
/** A kit in stock, not on the first page's edge: used by the catalogue_kit and admin_kit_tiers cases. */
export const SAMPLE_KIT_SLUG = 'perf-kit-151';

export type KitSeedRecord = { startedAt: string; finishedAt: string; durationMs: number };
export type SaveLine = { variant_id: string; role: 'included'; quantity: number; price_paise: number; mrp_paise: number };
export type KitPerfFixture = {
  seed: KitSeedRecord | null;
  sampleKitId: string;
  saveKitId: string;
  saveTierId: string;
  recipeA: SaveLine[];
  recipeB: SaveLine[];
};

const SEED_SQL = `
create temp table pk_in on commit drop as
  select (row_number() over (order by v.sku) - 1)::int as i, v.id
  from public.product_variants v
  join public.products p on p.id = v.product_id
  join public.inventory_levels il on il.variant_id = v.id
  where v.sku like 'VOL-%' and v.is_active and public.product_visible(p.id) and il.on_hand - il.reserved >= 1;
create temp table pk_out on commit drop as
  select (row_number() over (order by v.sku) - 1)::int as i, v.id
  from public.product_variants v
  join public.products p on p.id = v.product_id
  join public.inventory_levels il on il.variant_id = v.id
  where v.sku like 'VOL-%' and v.is_active and public.product_visible(p.id) and il.on_hand - il.reserved = 0;
do $$ begin
  if (select count(*) from pk_in) < 2000 or (select count(*) from pk_out) < 30 then
    raise exception 'perf-kits: the 02 volume seed is missing (in-stock % / out-of-stock %)',
      (select count(*) from pk_in), (select count(*) from pk_out);
  end if;
end $$;

insert into public.pooja_types (slug, name, sort_order)
select 'perf-type-' || g, 'Perf Type ' || g, g from generate_series(1, 6) g;
insert into public.poojas (slug, name, pooja_type_id, sort_order)
select 'perf-pooja-' || lpad(g::text, 2, '0'), 'Perf Pooja ' || g,
       (select t.id from public.pooja_types t where t.slug = 'perf-type-' || (1 + (g - 1) % 6)), g
from generate_series(1, 60) g;
insert into public.kits (slug, name, pooja_id, sort_order)
select 'perf-kit-' || lpad(n::text, 3, '0'), 'Perf Kit ' || lpad(n::text, 3, '0'),
       (select p.id from public.poojas p where p.slug = 'perf-pooja-' || lpad((1 + (n - 1) % 60)::text, 2, '0')), n
from generate_series(1, 300) n;

-- planned lines: (kit n, tier t, line l) → variant; line 0 of every 10th kit is out of stock
create temp table pk_lines on commit drop as
with nin as (select count(*)::int as c from pk_in), nout as (select count(*)::int as c from pk_out),
plan as (
  select n, t, l, 'included'::text as role,
         case when l = 0 and n % 10 = 0 then (n * 7 + t) % nout.c end as out_i,
         (n * 37 + t * 11 + l * 101) % nin.c as in_i
  from generate_series(1, 300) n, generate_series(1, 3) t, generate_series(0, 14) l, nin, nout
  union all
  select n, 3, 15 + e, 'optional', null, (n * 53 + e * 211 + 7) % nin.c
  from generate_series(1, 300) n, generate_series(0, 1) e, nin
)
select plan.n, plan.t, plan.l, plan.role, coalesce(o.id, i.id) as variant_id
from plan join pk_in i on i.i = plan.in_i left join pk_out o on o.i = plan.out_i;

create temp table pk_tiers on commit drop as
with totals as (
  select l.n, l.t, sum(v.price_paise)::bigint as items, sum(v.mrp_paise)::bigint as mrp
  from pk_lines l join public.product_variants v on v.id = l.variant_id
  where l.role = 'included' group by l.n, l.t
)
select tt.n, tt.t, gen_random_uuid() as id, k.id as kit_id,
       case (tt.n + tt.t) % 3 when 0 then 'fixed' else 'calculated' end as mode,
       case when (tt.n + tt.t) % 3 = 0 then
         case when tt.n % 11 = 0 then floor(tt.mrp / 100.0)::bigint * 100
              else least(greatest(floor(tt.items * 0.9 / 100.0)::bigint * 100, 100), floor(tt.mrp / 100.0)::bigint * 100) end
       end as fixed,
       case (tt.n + tt.t) % 3 when 2 then 'percent' else 'none' end as dtype,
       case when (tt.n + tt.t) % 3 = 2 then case when tt.n % 7 = 0 then 2500 else 500 + (tt.n % 10) * 100 end else 0 end as dval
from totals tt join public.kits k on k.slug = 'perf-kit-' || lpad(tt.n::text, 3, '0');

insert into public.kit_tiers (id, kit_id, slug, name, sort_order, pricing_mode, fixed_price_paise, discount_type, discount_value)
select id, kit_id, (array['basic', 'standard', 'complete'])[t], (array['Basic', 'Standard', 'Complete'])[t], t * 10,
       mode, fixed, dtype, dval
from pk_tiers;
insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order)
select pt.id, l.variant_id, l.role, 1, (l.l + 1) * 10
from pk_lines l join pk_tiers pt on pt.n = l.n and pt.t = l.t;

update public.kit_tiers set is_active = true where id in (select id from pk_tiers);
update public.kits k set default_tier_id = pt.id, popular_tier_id = case when pt.n % 2 = 0 then pt.id end
from pk_tiers pt where pt.kit_id = k.id and pt.t = 2;
update public.kits set is_active = true where slug like 'perf-kit-%';
update public.pooja_types set is_active = true where slug like 'perf-type-%';
update public.poojas set is_active = true where slug like 'perf-pooja-%';

-- the save / preview kit: inactive, one active 40-line tier (recipe A)
insert into public.kits (slug, name, sort_order) values ('${SAVE_KIT_SLUG}', 'Perf Kit Save', 9000);
insert into public.kit_tiers (kit_id, slug, name, sort_order)
select k.id, 'forty', 'Forty lines', 10 from public.kits k where k.slug = '${SAVE_KIT_SLUG}';
insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order)
select t.id, i.id, 'included', 1, (g + 1) * 10
from generate_series(0, 39) g
join pk_in i on i.i = (g * 61 + 5) % (select count(*) from pk_in)
cross join public.kit_tiers t join public.kits k on k.id = t.kit_id
where k.slug = '${SAVE_KIT_SLUG}';
update public.kit_tiers t set is_active = true from public.kits k where k.id = t.kit_id and k.slug = '${SAVE_KIT_SLUG}';
update public.kits k set default_tier_id = t.id from public.kit_tiers t where t.kit_id = k.id and k.slug = '${SAVE_KIT_SLUG}';

create temp table pk_recipes on commit drop as
select 'A'::text as recipe, g, i.id from generate_series(0, 39) g join pk_in i on i.i = (g * 61 + 5) % (select count(*) from pk_in)
union all
select 'B', g, i.id from generate_series(0, 39) g join pk_in i on i.i = (g * 61 + 29) % (select count(*) from pk_in);
`;

async function readFixture(owner: PgClient): Promise<Omit<KitPerfFixture, 'seed'>> {
  const one = async <T>(sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows[0] as T;
  const sample = await one<{ id: string }>('select id from public.kits where slug = $1', [SAMPLE_KIT_SLUG]);
  const save = await one<{ kit_id: string; tier_id: string }>(
    `select k.id as kit_id, t.id as tier_id from public.kits k join public.kit_tiers t on t.kit_id = k.id where k.slug = $1`,
    [SAVE_KIT_SLUG],
  );
  // recipe A = the stored lines; recipe B = 40 other in-stock VOL- variants (same arithmetic, offset 29)
  const { rows: a } = await owner.query<{ id: string; p: string; m: string }>(
    `select v.id, v.price_paise::text as p, v.mrp_paise::text as m
     from public.kit_tier_components c join public.product_variants v on v.id = c.variant_id
     where c.tier_id = $1 order by c.sort_order`,
    [save.tier_id],
  );
  const { rows: b } = await owner.query<{ id: string; p: string; m: string }>(
    `with pk_in as (
       select (row_number() over (order by v.sku) - 1)::int as i, v.id, v.price_paise, v.mrp_paise
       from public.product_variants v
       join public.products p on p.id = v.product_id
       join public.inventory_levels il on il.variant_id = v.id
       where v.sku like 'VOL-%' and v.is_active and public.product_visible(p.id) and il.on_hand - il.reserved >= 1)
     select i.id, i.price_paise::text as p, i.mrp_paise::text as m
     from generate_series(0, 39) g join pk_in i on i.i = (g * 61 + 29) % (select count(*) from pk_in) order by g`,
  );
  const toLines = (rows: { id: string; p: string; m: string }[]): SaveLine[] =>
    rows.map((r) => ({ variant_id: r.id, role: 'included', quantity: 1, price_paise: Number(r.p), mrp_paise: Number(r.m) }));
  return { sampleKitId: sample.id, saveKitId: save.kit_id, saveTierId: save.tier_id, recipeA: toLines(a), recipeB: toLines(b) };
}

/**
 * Seeds the kit volume once per database (after ensureVolumeSeed) and returns the ids the cases use. When
 * `perf-kit-%` rows already exist, returns the record left by the run that seeded them (null if none).
 */
export async function ensureKitPerfSeed(owner: PgClient): Promise<KitPerfFixture> {
  const { rows } = await owner.query<{ n: number }>(`select count(*)::int as n from public.kits where slug like 'perf-kit-%'`);
  let seed: KitSeedRecord | null = null;
  if (rows[0].n === 0) {
    const started = new Date();
    const t0 = performance.now();
    await owner.query('begin');
    try {
      await owner.query(SEED_SQL);
      await owner.query('commit');
    } catch (e) {
      await owner.query('rollback');
      throw e;
    }
    await owner.query(
      'analyze public.store_settings, public.pooja_types, public.poojas, public.kits, public.kit_tiers, public.kit_tier_components',
    );
    seed = { startedAt: started.toISOString(), finishedAt: new Date().toISOString(), durationMs: Math.round(performance.now() - t0) };
    mkdirSync(PERF_DIR, { recursive: true });
    writeFileSync(KIT_SEED_RECORD, JSON.stringify(seed, null, 2));
  } else if (existsSync(KIT_SEED_RECORD)) {
    seed = JSON.parse(readFileSync(KIT_SEED_RECORD, 'utf8')) as KitSeedRecord;
  }
  return { seed, ...(await readFixture(owner)) };
}
