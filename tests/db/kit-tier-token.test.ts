// 04a AC-5 gap (second review 2026-12-24) — DBM: "Any tier write, including activation, moves the token", proved
// across REAL separate transactions (pgTAP runs in one transaction, where now() never moves, so it cannot prove it).
// @writes: ephemeral/local DB only. Run: `npm run test:db` or `DB_URL=<local> npx vitest run -c vitest.db.config.ts
// tests/db/kit-tier-token.test.ts`.
//
// Contract (spec Part A AC-5, §4.2 sections 5–6; nothing new for the builder beyond the approved SQL):
//   - public.set_kit_tier_active(tier, active, token), committed in its own transaction by one store_admin session,
//     moves kit_tiers.updated_at: the returned updated_at and the row's updated_at are both later than the token read
//     before it (activation and deactivation alike).
//   - public.save_kit_tier with that earlier token and different values, from ANOTHER store_admin session in a later
//     transaction → P0001 'KIT_TIER_CHANGED', DETAIL json { updated_at } = the row's current updated_at; nothing
//     written (name, is_active and updated_at unchanged; no kit_tier.updated audit entry).
//   - Control: the same save with the token read AFTER the activation succeeds (replayed = false), so the refusal
//     above is the stale token and nothing else.
// Rows: one active product `tst-kt-<run>-…` in an INACTIVE category, SKUs `TST-KT-<RUN>-…` (₹10 / MRP ₹20); one
// inactive kit with one inactive tier whose recipe is those variants (calculated, no discount). Fixture users
// e2e-dbm-<run>-store-admin@sannidhi.test (createStoreAdmin). Hosted runs never execute this file.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attempt, connectAsUser, createStoreAdmin, describeOutcome, type Outcome } from '../fixtures/db/race';
import { closeAll, connectOwner, localDbUrl, runId, type PgClient } from '../fixtures/pg-local';

const RUN = runId();
const PRICE = 1000; // ₹10
const MRP = 2000; // ₹20

let owner: PgClient;
let pageA: PgClient; // the session that activates (one admin tab)
let pageB: PgClient; // the session that saves with the token it read earlier (another admin tab)
let saId: string;
let sa2Id: string;
let seq = 0;

type Fixture = { kitId: string; tierId: string; variants: string[] };

async function createFixture(): Promise<Fixture> {
  seq += 1;
  const tag = `${RUN}-${seq}`;
  const { rows: p } = await owner.query<{ id: string }>(
    `with c as (insert into public.categories (slug, name, is_active) values ($1, $2, false) returning id)
     insert into public.products (category_id, slug, name, is_active) select c.id, $1, $2, true from c returning id`,
    [`tst-kt-${tag}`, `DBM kit token ${tag}`],
  );
  const variants: string[] = [];
  for (let i = 0; i < 2; i++) {
    const { rows } = await owner.query<{ id: string }>(
      `insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise, sort_order, is_active)
       values ($1, $2, $3, $4, $5, $6, true) returning id`,
      [p[0].id, `TST-KT-${tag}-${i}`.toUpperCase().slice(0, 40), `Token unit ${i}`, PRICE, MRP, i],
    );
    variants.push(rows[0].id);
  }
  variants.sort();
  const { rows: k } = await owner.query<{ id: string }>(`insert into public.kits (slug, name) values ($1, $2) returning id`, [
    `tst-kt-${tag}`,
    `DBM token kit ${tag}`,
  ]);
  const { rows: t } = await owner.query<{ id: string }>(
    `insert into public.kit_tiers (kit_id, slug, name, sort_order) values ($1, 't1', 'Tier 1', 10) returning id`,
    [k[0].id],
  );
  await owner.query(
    `insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order)
     select $1, v, 'included', 1, o * 10 from unnest($2::uuid[]) with ordinality as x(v, o)`,
    [t[0].id, variants],
  );
  return { kitId: k[0].id, tierId: t[0].id, variants };
}

type TierRow = { name: string; is_active: boolean; t: string };
async function tierRow(tierId: string): Promise<TierRow> {
  const { rows } = await owner.query<TierRow>('select name, is_active, updated_at::text as t from public.kit_tiers where id = $1', [tierId]);
  return rows[0];
}

/** a < b as Postgres timestamps (microsecond precision; never compared as text). */
async function earlier(a: string, b: string): Promise<boolean> {
  const { rows } = await owner.query<{ lt: boolean }>('select $1::timestamptz < $2::timestamptz as lt', [a, b]);
  return rows[0].lt;
}
async function sameInstant(a: string, b: string): Promise<boolean> {
  const { rows } = await owner.query<{ eq: boolean }>('select $1::timestamptz = $2::timestamptz as eq', [a, b]);
  return rows[0].eq;
}

async function auditCount(tierId: string, action: string): Promise<number> {
  const { rows } = await owner.query<{ n: number }>('select count(*)::int as n from public.audit_log where entity_id = $1 and action = $2', [
    tierId,
    action,
  ]);
  return rows[0].n;
}

/** set_kit_tier_active in its own explicit transaction, committed before this returns. */
async function setActiveCommitted(client: PgClient, tierId: string, active: boolean, tok: string): Promise<Outcome> {
  await client.query('begin');
  const o = await attempt(client, 'select * from public.set_kit_tier_active($1::uuid, $2, $3::timestamptz)', [tierId, active, tok]);
  await client.query(o.ok ? 'commit' : 'rollback');
  return o;
}

function saveTier(client: PgClient, f: Fixture, tok: string, name: string): Promise<Outcome> {
  const lines = f.variants.map((v) => ({ variant_id: v, role: 'included', quantity: 1, price_paise: PRICE, mrp_paise: MRP }));
  return attempt(
    client,
    `select * from public.save_kit_tier($1::uuid, $2::uuid, $3::timestamptz, 't1', $4, null, null, 10, false,
                                        'calculated', null, 'none', 0, $5::jsonb)`,
    [f.tierId, f.kitId, tok, name, JSON.stringify(lines)],
  );
}

const detailOf = (o: Outcome): Record<string, unknown> => (o.ok ? {} : (JSON.parse(o.error.detail ?? '{}') as Record<string, unknown>));

/** The stale save after a committed (de)activation: refused, nothing written; then the fresh-token control. */
async function expectStaleSaveRefused(f: Fixture, staleToken: string, expectedActive: boolean) {
  const after = await tierRow(f.tierId);
  const updatesBefore = await auditCount(f.tierId, 'kit_tier.updated');

  const stale = await saveTier(pageB, f, staleToken, 'Renamed with the old token');
  expect(stale.ok, `save with the pre-activation token: ${describeOutcome(stale)}`).toBe(false);
  if (stale.ok) return;
  expect(stale.error.code).toBe('P0001');
  expect(stale.error.message).toBe('KIT_TIER_CHANGED');
  const d = detailOf(stale).updated_at;
  expect(typeof d, 'DETAIL carries updated_at').toBe('string');
  expect(await sameInstant(String(d), after.t), `DETAIL updated_at ${String(d)} is the row's current token ${after.t}`).toBe(true);

  const unchanged = await tierRow(f.tierId);
  expect(unchanged).toEqual(after);
  expect(unchanged.is_active).toBe(expectedActive);
  expect(await auditCount(f.tierId, 'kit_tier.updated'), 'a refused save writes no audit entry').toBe(updatesBefore);

  // Control: the token read after the activation is accepted, so the refusal above was the stale token alone.
  const fresh = await saveTier(pageB, f, after.t, 'Renamed with the fresh token');
  expect(fresh.ok, `save with the post-activation token: ${describeOutcome(fresh)}`).toBe(true);
  if (fresh.ok) expect(fresh.rows[0]?.replayed).toBe(false);
  expect((await tierRow(f.tierId)).name).toBe('Renamed with the fresh token');
}

beforeAll(async () => {
  localDbUrl(); // host guard first: throws for unset or non-local DB_URL, before any connection
  owner = await connectOwner();
  saId = await createStoreAdmin(owner, `kt${RUN}`);
  sa2Id = await createStoreAdmin(owner, `kt${RUN}b`);
  pageA = await connectAsUser(saId);
  pageB = await connectAsUser(sa2Id);
});

afterAll(async () => {
  await closeAll([pageA, pageB].filter(Boolean));
  if (owner) await owner.end();
});

describe('AC-5 a tier activation moves the token (DBM, separate transactions, ephemeral only)', () => {
  it('AC-5 @writes set_kit_tier_active (committed) moves kit_tiers.updated_at; a save_kit_tier with the token read before it → KIT_TIER_CHANGED, nothing written', async () => {
    const f = await createFixture();
    const before = await tierRow(f.tierId);
    expect(before.is_active).toBe(false);

    const act = await setActiveCommitted(pageA, f.tierId, true, before.t);
    expect(act.ok, `activation: ${describeOutcome(act)}`).toBe(true);
    if (!act.ok) return;
    expect(act.rows[0]?.replayed).toBe(false);
    expect(act.rows[0]?.is_active).toBe(true);

    const after = await tierRow(f.tierId);
    expect(after.is_active).toBe(true);
    expect(await earlier(before.t, after.t), `updated_at moved forward: ${before.t} → ${after.t}`).toBe(true);
    const returned = act.rows[0]?.updated_at;
    const returnedText = returned instanceof Date ? returned.toISOString() : String(returned);
    expect(await earlier(before.t, returnedText), 'the token set_kit_tier_active returns is later than the one read before').toBe(true);

    await expectStaleSaveRefused(f, before.t, true);
  });

  it('AC-5 @writes the same for a deactivation: committed set_kit_tier_active(false) moves the token; the earlier token is refused', async () => {
    const f = await createFixture();
    const t0 = (await tierRow(f.tierId)).t;
    const on = await setActiveCommitted(pageA, f.tierId, true, t0);
    expect(on.ok, `activation: ${describeOutcome(on)}`).toBe(true);

    const before = await tierRow(f.tierId);
    const off = await setActiveCommitted(pageA, f.tierId, false, before.t);
    expect(off.ok, `deactivation: ${describeOutcome(off)}`).toBe(true);
    const after = await tierRow(f.tierId);
    expect(after.is_active).toBe(false);
    expect(await earlier(before.t, after.t), `updated_at moved forward: ${before.t} → ${after.t}`).toBe(true);

    await expectStaleSaveRefused(f, before.t, false);
  });
});
