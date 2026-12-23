// 04a step 8 — the kit section of supabase/seed.sql is idempotent (spec Part A FR-12, Part C §3.1, §2.3 FR-12).
// @writes: ephemeral/local DB only. Runs supabase/seed.sql through `pg` (plain SQL). The first run makes sure the seed
// is loaded (CI loads it already); a second run must insert 0 rows into the six kit tables, update no fixture row
// (updated_at unchanged, so the guards ran only once) and write no audit entry; the stock ledger still reconciles.
// Red first: before the migration the kit tables do not exist (42P01); before the step-8 seed the fixture kits are
// missing.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURE_KITS, KIT_TABLES, POOJAS, POOJA_TYPES } from '../fixtures/kits';
import { connectOwner, localDbUrl, type PgClient } from '../fixtures/pg-local';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SEED = readFileSync(join(ROOT, 'supabase/seed.sql'), 'utf8');

let owner: PgClient;

// Fixture rows only: rows of other tests (slugs `tst-…`, `e2e4a-…`) may be written concurrently and are ignored.
const TEST_ROW = `(slug like 'tst-%' or slug like 'e2e4a-%')`;
const SCOPED: Record<(typeof KIT_TABLES)[number], string> = {
  store_settings: `select count(*)::int as n from public.store_settings`,
  pooja_types: `select count(*)::int as n from public.pooja_types where not ${TEST_ROW}`,
  poojas: `select count(*)::int as n from public.poojas where not ${TEST_ROW}`,
  kits: `select count(*)::int as n from public.kits where not ${TEST_ROW}`,
  kit_tiers: `select count(*)::int as n from public.kit_tiers t join public.kits k on k.id = t.kit_id
              where not (k.slug like 'tst-%' or k.slug like 'e2e4a-%')`,
  kit_tier_components: `select count(*)::int as n from public.kit_tier_components c join public.kit_tiers t on t.id = c.tier_id
                        join public.kits k on k.id = t.kit_id where not (k.slug like 'tst-%' or k.slug like 'e2e4a-%')`,
};

const KIT_IDS = FIXTURE_KITS.map((k) => k.id);
const TIER_IDS = FIXTURE_KITS.flatMap((k) => k.tiers.map((t) => t.id));
const POOJA_IDS = Object.values(POOJAS).map((p) => p.id);
const TYPE_IDS = POOJA_TYPES.map((t) => t.id);
const ALL_IDS = [...KIT_IDS, ...TIER_IDS, ...POOJA_IDS, ...TYPE_IDS];

async function counts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of KIT_TABLES) {
    const { rows } = await owner.query<{ n: number }>(SCOPED[t]);
    out[t] = rows[0].n;
  }
  return out;
}

/** updated_at and flags of every fixture row, keyed by id. */
async function fixtureState(): Promise<Record<string, string>> {
  const { rows } = await owner.query<{ id: string; s: string }>(
    `select id::text, concat_ws('|', updated_at, is_active) as s from public.pooja_types where id = any($1::uuid[])
     union all select id::text, concat_ws('|', updated_at, is_active) from public.poojas where id = any($1::uuid[])
     union all select id::text, concat_ws('|', updated_at, is_active, default_tier_id, popular_tier_id) from public.kits where id = any($1::uuid[])
     union all select id::text, concat_ws('|', updated_at, is_active) from public.kit_tiers where id = any($1::uuid[])
     union all select 'lines:' || tier_id::text, string_agg(concat_ws('|', id, variant_id, role, quantity, sort_order, updated_at), ';' order by id)
               from public.kit_tier_components where tier_id = any($1::uuid[]) group by tier_id
     union all select 'settings', concat_ws('|', updated_at, kit_discount_warn_bp) from public.store_settings`,
    [ALL_IDS],
  );
  return Object.fromEntries(rows.map((r) => [r.id, r.s]));
}

async function kitAuditCount(): Promise<number> {
  const { rows } = await owner.query<{ n: number }>(
    `select count(*)::int as n from public.audit_log
      where entity_type in ('store_settings', 'pooja_types', 'poojas', 'kits', 'kit_tiers')`,
  );
  return rows[0].n;
}

beforeAll(async () => {
  localDbUrl();
  owner = await connectOwner();
});

afterAll(async () => {
  if (owner) await owner.end();
});

describe('kit fixture seed idempotency (DBM, ephemeral only)', () => {
  it('FR-12 @writes the first run loads every fixture kit, tier, pooja and type', async () => {
    await owner.query(SEED); // ensure loaded (no-op when CI already ran it)
    const { rows } = await owner.query<{ id: string }>(
      `select id::text from public.kits where id = any($1::uuid[])
       union all select id::text from public.kit_tiers where id = any($1::uuid[])
       union all select id::text from public.poojas where id = any($1::uuid[])
       union all select id::text from public.pooja_types where id = any($1::uuid[])`,
      [ALL_IDS],
    );
    expect(rows.map((r) => r.id).sort()).toEqual([...ALL_IDS].sort());
    const active = await owner.query<{ id: string }>(`select id::text from public.kits where id = any($1::uuid[]) and is_active`, [KIT_IDS]);
    expect(active.rows.map((r) => r.id).sort()).toEqual(FIXTURE_KITS.filter((k) => k.isActive).map((k) => k.id).sort());
  }, 60_000);

  it('FR-12 @writes running supabase/seed.sql again inserts 0 kit rows, updates no fixture row and writes no audit entry', async () => {
    await owner.query(SEED);
    const before = await counts();
    const stateBefore = await fixtureState();
    const auditBefore = await kitAuditCount();
    expect(before.kits, 'seed loaded kits').toBeGreaterThan(0);
    expect(before.store_settings, 'exactly one settings row').toBe(1);

    await owner.query(SEED);

    expect(await counts()).toEqual(before);
    expect(await fixtureState()).toEqual(stateBefore);
    expect(await kitAuditCount()).toBe(auditBefore);
    const { rows } = await owner.query<{ n: number }>('select count(*)::int as n from public.stock_ledger_drift()');
    expect(rows[0].n).toBe(0);
  }, 60_000);
});
