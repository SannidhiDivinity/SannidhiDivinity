// 04a step 9 — DBM AC-35 (with AC-5, AC-8, AC-10): kit tier saves and activation under race. @writes: ephemeral/local
// DB only. Run: `npm run test:db` (CI db job, after pgTAP) or `DB_URL=<local> npx vitest run -c vitest.db.config.ts`.
//
// Contract (builder; verification-only step, nothing new beyond spec Part A §4.2 sections 4–6):
//   - public.save_kit_tier(…14 args) and public.set_kit_tier_active(uuid, boolean, timestamptz) exactly as §4.2: lock
//     order kits row (`for no key update`) → kit_tiers row → the recipe's product_variants rows FOR SHARE in id order;
//     replay before the token check; PRICES_CHANGED / KIT_TIER_CHANGED refusals (P0001, DETAIL json).
//   - A kit activation from the app is the PostgREST update `update public.kits set is_active = true where id = $1`
//     (row lock on kits, guarded by private.kits_guard). The 03a single price edit is
//     `update public.product_variants set price_paise = … where id = $1 and updated_at = $2` (0 rows → CONFLICT).
//   - 03b bulk_price_apply locks variants `for no key update` in id order; 02 receive_stock / reserve_stock and 03b
//     adjust_stock lock inventory_levels and insert stock_movements (FK → FOR KEY SHARE on the variant), which FOR
//     SHARE does not block.
// Who calls: saves, activations, kit updates, price edits, bulk apply, receive and adjust as store_admin JWTs (fixture
// users e2e-dbm-<run>-store-admin@sannidhi.test, two of them for (a)); reserve as service_role (02 grants).
// Rows: products `tst-kr-<run>-…` (active) in INACTIVE categories, SKUs `TST-KR-<RUN>-…`, price ₹10 / MRP ₹20; kits
// `tst-kr-<run>-…` built as the owner in FR-12 order (insert inactive, lines, activate tiers, default, kit). Hosted
// runs never execute this file.
//
// Scenarios (Part C §5), ×20 "held" (alternating which side holds its transaction open; the second must wait on a
// Lock, which proves overlap) and ×20 "together" (same tick), except (g) which is held only:
//   (a) two SAs save one tier with the same token, different values → one ok, one KIT_TIER_CHANGED {updated_at}
//   (b) save vs 03a price edit on a recipe variant → held edit: the save waits, then PRICES_CHANGED [variant]; held
//       save: the edit waits, then succeeds; the edit is never refused
//   (c) kit activation vs deactivation of its only active (default) tier → never an active kit with an inactive default
//   (d) save vs bulk_price_apply over overlapping variants → no 40P01; the bulk batch always applies; the save is ok
//       or PRICES_CHANGED for exactly the overlapping variants
//   (e) deactivating the last two active tiers of an active kit at once → the kit ends inactive, never active without
//       an active default
//   (f) one create key (tier id) submitted twice at once → one created, one replayed, one audit entry, no 23505
//   (g) a save held open on its recipe's variants → receive_stock, reserve_stock and adjust_stock on them finish
//       within 500 ms and never wait on a Lock
// Invariants after every run: no 40P01; stock_ledger_drift() = 0 rows; no active kit whose default tier is null or
// inactive; a popular tier always belongs to its kit (≤ 1 per kit by construction); audit rows = successful writes.
//
// Negative controls (Part C §5), committed fixtures loaded by this file (schema tests_nc, dropped after each):
//   tests/fixtures/db/set-kit-tier-active-no-kit-lock.sql  no kits row lock → (c) and (e) each leave an active kit
//                                                          with an inactive default at least once in 20
//   tests/fixtures/db/save-kit-tier-no-kit-lock.sql        no kits row lock → (f) shows 23505 at least once in 20
//   tests/fixtures/db/save-kit-tier-desc-lock.sql          variants locked in DESCENDING id order, 50 ms apart, raced
//                                                          against the real bulk_price_apply → (d) 40P01 at least once
// (b) has no committed control: without FOR SHARE, save-then-edit is still a valid order (Part C §5), so its proof
// is the held-edit run where the save must wait.
// If a control is NOT caught: `Blocked - needs architect` (plan step 9), never a weaker verdict.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  attempt,
  backendPid,
  connectAsUser,
  createStoreAdmin,
  describeOutcome,
  isDeadlock,
  runPair,
  waitForLockOrDone,
  type Outcome,
  type PairCall,
  type PairMode,
  type PairResult,
} from '../fixtures/db/race';
import { closeAll, connectOwner, connectServiceRole, localDbUrl, runId, type PgClient } from '../fixtures/pg-local';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const RUN = runId();
const RUNS = 20;
const PRICE = 1000; // ₹10
const MRP = 2000; // ₹20
const EDIT_PRICE = 1500; // the 03a single edit's new price
const BULK_PRICE = 1100; // bulk +10 %

type SaveFn = 'public.save_kit_tier' | 'tests_nc.save_kit_tier';
type ActiveFn = 'public.set_kit_tier_active' | 'tests_nc.set_kit_tier_active';
type Style = 'held' | 'together';
type Checked = { problems: string[]; wait: string };

let owner: PgClient;
let saId: string;
let sa2Id: string;
let seq = 0;

const modeFor = (style: Style, i: number): PairMode =>
  style === 'together' ? 'together' : i % 2 === 0 ? 'a-held' : 'b-held';

const nextTag = (): string => {
  seq += 1;
  return `${RUN}-${seq}`;
};

/** n active variants (₹10 / MRP ₹20) of one active product in an inactive category; ids in uuid order. */
async function createVariants(n: number): Promise<string[]> {
  const tag = nextTag();
  const { rows: p } = await owner.query<{ id: string }>(
    `with c as (
       insert into public.categories (slug, name, is_active) values ($1, $2, false) returning id
     )
     insert into public.products (category_id, slug, name, is_active)
     select c.id, $1, $2, true from c returning id`,
    [`tst-kr-${tag}`, `DBM kit race ${tag}`],
  );
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const { rows } = await owner.query<{ id: string }>(
      `insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise, sort_order, is_active)
       values ($1, $2, $3, $4, $5, $6, true) returning id`,
      [p[0].id, `TST-KR-${tag}-${i}`.toUpperCase().slice(0, 40), `Race unit ${i}`, PRICE, MRP, i],
    );
    ids.push(rows[0].id);
  }
  return ids.sort(); // lowercase uuid text order = Postgres uuid order
}

type Kit = { kitId: string; tiers: string[]; variants: string[] };

/**
 * A kit built as the owner in FR-12 order: kit and tiers inserted inactive, each tier with every variant as an
 * included line (qty 1, calculated, no discount: price = items total ≤ MRP total), then `activeTiers` of them
 * activated (guards run), the first made the default, and the kit activated when `kitActive`.
 */
async function createKit(nTiers: number, activeTiers: number, kitActive: boolean, variants: string[]): Promise<Kit> {
  const tag = nextTag();
  const { rows: k } = await owner.query<{ id: string }>(
    `insert into public.kits (slug, name) values ($1, $2) returning id`,
    [`tst-kr-${tag}`, `DBM kit ${tag}`],
  );
  const kitId = k[0].id;
  const tiers: string[] = [];
  for (let t = 0; t < nTiers; t++) {
    const { rows } = await owner.query<{ id: string }>(
      `insert into public.kit_tiers (kit_id, slug, name, sort_order) values ($1, $2, $3, $4) returning id`,
      [kitId, `t${t + 1}`, `Tier ${t + 1}`, (t + 1) * 10],
    );
    tiers.push(rows[0].id);
    await owner.query(
      `insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order)
       select $1, v, 'included', 1, o * 10 from unnest($2::uuid[]) with ordinality as x(v, o)`,
      [rows[0].id, variants],
    );
  }
  for (let t = 0; t < activeTiers; t++) {
    await owner.query('update public.kit_tiers set is_active = true where id = $1', [tiers[t]]);
  }
  if (activeTiers > 0) {
    await owner.query('update public.kits set default_tier_id = $2 where id = $1', [kitId, tiers[0]]);
  }
  if (kitActive) await owner.query('update public.kits set is_active = true where id = $1', [kitId]);
  return { kitId, tiers, variants };
}

async function token(tierId: string): Promise<string> {
  const { rows } = await owner.query<{ t: string }>('select updated_at::text as t from public.kit_tiers where id = $1', [tierId]);
  return rows[0].t;
}

async function variantToken(id: string): Promise<string> {
  const { rows } = await owner.query<{ t: string }>('select updated_at::text as t from public.product_variants where id = $1', [id]);
  return rows[0].t;
}

type Line = { variant_id: string; role: 'included' | 'optional'; quantity: number; price_paise?: number; mrp_paise?: number };
const lines = (variants: string[], seen = false): Line[] =>
  variants.map((v) => ({
    variant_id: v,
    role: 'included',
    quantity: 1,
    ...(seen ? { price_paise: PRICE, mrp_paise: MRP } : {}),
  }));

const saveSql = (fn: SaveFn) =>
  `select * from ${fn}($1::uuid, $2::uuid, $3::timestamptz, $4, $5, null, null, $6::int, false,
                       'calculated', null, 'none', 0, $7::jsonb)`;
const saveCall = (
  client: PgClient,
  fn: SaveFn,
  tierId: string,
  kitId: string,
  tok: string | null,
  name: string,
  ls: Line[],
  slug = 't1',
): PairCall => ({ client, sql: saveSql(fn), params: [tierId, kitId, tok, slug, name, 10, JSON.stringify(ls)] });

const activeCall = (client: PgClient, fn: ActiveFn, tierId: string, active: boolean, tok: string): PairCall => ({
  client,
  sql: `select * from ${fn}($1::uuid, $2, $3::timestamptz)`,
  params: [tierId, active, tok],
});

const isP0001 = (o: Outcome, message: string): boolean => !o.ok && o.error.code === 'P0001' && o.error.message === message;
const detail = (o: Outcome): Record<string, unknown> =>
  o.ok ? {} : (JSON.parse(o.error.detail ?? '{}') as Record<string, unknown>);
const savedFresh = (o: Outcome): boolean => o.ok && o.rows[0]?.replayed === false;

/** Audit entries per action for the given entities (bypasses RLS as the owner). */
async function auditByAction(ids: string[]): Promise<Map<string, number>> {
  const { rows } = await owner.query<{ action: string; n: number }>(
    `select action, count(*)::int as n from public.audit_log where entity_id = any ($1::uuid[]) group by action`,
    [ids],
  );
  return new Map(rows.map((r) => [r.action, r.n]));
}
/** Entries written since `before`, as a sorted `action:n` list (only actions whose count grew). */
async function auditSince(ids: string[], before: Map<string, number>): Promise<string[]> {
  const now = await auditByAction(ids);
  return [...now]
    .map(([a, n]) => [a, n - (before.get(a) ?? 0)] as const)
    .filter(([, n]) => n !== 0)
    .map(([a, n]) => `${a}:${n}`)
    .sort();
}

/** A control run that broke the invariant leaves an active kit with an inactive default: deactivate it (owner). */
async function repair(kitId: string, violated: boolean): Promise<void> {
  if (violated) await owner.query('update public.kits set is_active = false where id = $1', [kitId]);
}

/** Global invariants (Part C §5) plus the per-run 40P01 check. */
async function invariants(outcomes: Outcome[]): Promise<string[]> {
  const problems: string[] = [];
  if (outcomes.some((o) => isDeadlock(o))) problems.push('deadlock (40P01)');
  const { rows: d } = await owner.query<{ n: number }>('select count(*)::int as n from public.stock_ledger_drift()');
  if (d[0].n !== 0) problems.push(`stock_ledger_drift() returned ${d[0].n} rows`);
  const { rows: k } = await owner.query<{ slug: string }>(
    `select k.slug from public.kits k
      where k.is_active and (k.default_tier_id is null
            or not exists (select 1 from public.kit_tiers t where t.id = k.default_tier_id and t.is_active))`,
  );
  if (k.length) problems.push(`active kit without an active default tier: ${k.map((r) => r.slug).join(', ')}`);
  const { rows: p } = await owner.query<{ n: number }>(
    `select count(*)::int as n from public.kits k join public.kit_tiers t on t.id = k.popular_tier_id where t.kit_id <> k.id`,
  );
  if (p[0].n !== 0) problems.push(`${p[0].n} kits whose popular tier belongs to another kit`);
  return problems;
}

async function kitState(kitId: string): Promise<{ active: boolean; def: string | null; activeTiers: string[] }> {
  const { rows } = await owner.query<{ is_active: boolean; default_tier_id: string | null; act: string[] | null }>(
    `select k.is_active, k.default_tier_id,
            (select array_agg(t.id order by t.id) from public.kit_tiers t where t.kit_id = k.id and t.is_active) as act
       from public.kits k where k.id = $1`,
    [kitId],
  );
  return { active: rows[0].is_active, def: rows[0].default_tier_id, activeTiers: rows[0].act ?? [] };
}

async function withClients<T>(ids: string[], body: (clients: PgClient[]) => Promise<T>): Promise<T> {
  const clients = await Promise.all(ids.map((id) => connectAsUser(id)));
  try {
    return await body(clients);
  } finally {
    await closeAll(clients);
  }
}

// ---------------------------------------------------------------------------------------------------------------
/** (a) two SAs save one tier with the same token and different names: one ok, one KIT_TIER_CHANGED. */
async function sameToken(mode: PairMode): Promise<Checked> {
  const vs = await createVariants(2);
  const kit = await createKit(1, 0, false, vs);
  const tier = kit.tiers[0];
  const tok = await token(tier);
  const before = await auditByAction([tier, kit.kitId]);
  const r = await withClients([saId, sa2Id], ([c1, c2]) =>
    runPair(
      owner,
      saveCall(c1, 'public.save_kit_tier', tier, kit.kitId, tok, 'Saved by A', lines(vs)),
      saveCall(c2, 'public.save_kit_tier', tier, kit.kitId, tok, 'Saved by B', lines(vs)),
      mode,
    ),
  );
  const problems = await invariants([r.a, r.b]);
  const oks = [r.a, r.b].filter(savedFresh).length;
  const refused = [r.a, r.b].filter((o) => isP0001(o, 'KIT_TIER_CHANGED'));
  if (oks !== 1 || refused.length !== 1) {
    problems.push(`outcomes ${describeOutcome(r.a)} / ${describeOutcome(r.b)}, expected one ok and one KIT_TIER_CHANGED`);
  } else {
    const winnerName = savedFresh(r.a) ? 'Saved by A' : 'Saved by B';
    const d = detail(refused[0]).updated_at;
    const { rows } = await owner.query<{ name: string; t: string; same: boolean }>(
      'select name, updated_at::text as t, updated_at = $2::timestamptz as same from public.kit_tiers where id = $1',
      [tier, typeof d === 'string' ? d : null],
    );
    if (rows[0].name !== winnerName) problems.push(`tier name ${rows[0].name}, expected the winner's ${winnerName}`);
    if (rows[0].same !== true) problems.push(`KIT_TIER_CHANGED DETAIL updated_at ${String(d)}, expected the winner's ${rows[0].t}`);
  }
  const audit = await auditSince([tier, kit.kitId], before);
  if (JSON.stringify(audit) !== JSON.stringify(['kit_tier.updated:1'])) {
    problems.push(`audit ${JSON.stringify(audit)}, expected ["kit_tier.updated:1"]`);
  }
  return { problems, wait: r.wait };
}

/** (b) save (A) vs 03a single price edit (B) on one of the recipe's variants. */
async function saveVsPriceEdit(mode: PairMode): Promise<Checked & { saveWaited: boolean }> {
  const vs = await createVariants(3);
  const kit = await createKit(1, 1, true, vs);
  const tier = kit.tiers[0];
  const [tok, vtok] = [await token(tier), await variantToken(vs[1])];
  const before = await auditByAction([tier, kit.kitId, ...vs]);
  const r: PairResult = await withClients([saId, sa2Id], ([c1, c2]) =>
    runPair(
      owner,
      saveCall(c1, 'public.save_kit_tier', tier, kit.kitId, tok, 'Renamed', lines(vs, true)),
      {
        client: c2,
        sql: `update public.product_variants set price_paise = ${EDIT_PRICE} where id = $1 and updated_at = $2::timestamptz returning id`,
        params: [vs[1], vtok],
      },
      mode,
    ),
  );
  const problems = await invariants([r.a, r.b]);
  const editOk = r.b.ok && r.b.rows.length === 1;
  if (!editOk) problems.push(`price edit ${describeOutcome(r.b)} (${r.b.ok ? r.b.rows.length : '-'} rows): the edit must never be refused`);
  const saveOk = savedFresh(r.a);
  const pricesChanged =
    isP0001(r.a, 'PRICES_CHANGED') && JSON.stringify(detail(r.a).variant_ids) === JSON.stringify([vs[1]]);
  if (!saveOk && !pricesChanged) {
    problems.push(`save ${describeOutcome(r.a)} ${r.a.ok ? '' : (r.a.error.detail ?? '')}, expected ok or PRICES_CHANGED [edited variant]`);
  }
  if (mode === 'b-held' && !pricesChanged) problems.push(`held edit: save ${describeOutcome(r.a)}, expected PRICES_CHANGED after waiting`);
  if (mode === 'a-held' && !saveOk) problems.push(`held save: save ${describeOutcome(r.a)}, expected ok`);
  const audit = await auditSince([tier, kit.kitId, ...vs], before);
  const want = [...(saveOk ? ['kit_tier.updated:1'] : []), ...(editOk ? ['product_variant.updated:1'] : [])].sort();
  if (JSON.stringify(audit) !== JSON.stringify(want)) problems.push(`audit ${JSON.stringify(audit)}, expected ${JSON.stringify(want)}`);
  return { problems, wait: r.wait, saveWaited: mode === 'b-held' && r.wait === 'blocked' };
}

/** (c) kit activation (A, PostgREST update) vs deactivation of its only active, default tier (B). */
async function activationVsDefaultOff(fn: ActiveFn, mode: PairMode): Promise<Checked & { violated: boolean }> {
  const vs = await createVariants(1);
  const kit = await createKit(1, 1, false, vs);
  const tier = kit.tiers[0];
  const tok = await token(tier);
  const before = await auditByAction([tier, kit.kitId]);
  const r = await withClients([saId, sa2Id], ([c1, c2]) =>
    runPair(
      owner,
      { client: c1, sql: 'update public.kits set is_active = true where id = $1 returning id', params: [kit.kitId] },
      activeCall(c2, fn, tier, false, tok),
      mode,
    ),
  );
  const problems = await invariants([r.a, r.b]);
  const end = await kitState(kit.kitId);
  const violated = end.active && !end.activeTiers.includes(end.def ?? '');
  const activated = r.a.ok && r.a.rows.length === 1;
  if (!activated && !isP0001(r.a, 'KIT_NEEDS_ACTIVE_DEFAULT_TIER')) {
    problems.push(`kit activation ${describeOutcome(r.a)}, expected ok or KIT_NEEDS_ACTIVE_DEFAULT_TIER`);
  }
  if (!savedFresh(r.b)) problems.push(`tier deactivation ${describeOutcome(r.b)}, expected ok (never refused)`);
  if (end.active || end.activeTiers.length !== 0) {
    problems.push(`end state kit active=${end.active}, active tiers ${end.activeTiers.length}; expected both inactive`);
  }
  if (fn === 'public.set_kit_tier_active') {
    const audit = await auditSince([tier, kit.kitId], before);
    const want = [
      'kit_tier.deactivated:1',
      ...(activated ? ['kit.activated:1', 'kit.deactivated:1'] : []),
    ].sort();
    if (JSON.stringify(audit) !== JSON.stringify(want)) problems.push(`audit ${JSON.stringify(audit)}, expected ${JSON.stringify(want)}`);
  }
  await repair(kit.kitId, violated);
  return { problems, wait: r.wait, violated };
}

/** (d) save (A) on variants 1–6 vs bulk_price_apply (B) on variants 4–9. 'staggered': A first, B 75 ms later. */
async function saveVsBulk(fn: SaveFn, mode: PairMode | 'staggered'): Promise<Checked & { deadlock: boolean }> {
  const vs = await createVariants(9);
  const recipe = vs.slice(0, 6);
  const batch = vs.slice(3, 9);
  const overlap = vs.slice(3, 6);
  const kit = await createKit(1, 1, true, recipe);
  const tier = kit.tiers[0];
  const tok = await token(tier);
  const batchId = randomUUID();
  const before = await auditByAction([tier, kit.kitId]);
  const r: PairResult = await withClients([saId, sa2Id], async ([c1, c2]) => {
    const a = saveCall(c1, fn, tier, kit.kitId, tok, 'Renamed', lines(recipe, true));
    const b: PairCall = {
      client: c2,
      sql: `select * from public.bulk_price_apply('percent', 1000, false, $1::uuid[], $2::bigint[], $3::bigint[], $4::uuid)`,
      params: [batch, batch.map(() => PRICE), batch.map(() => MRP), batchId],
    };
    if (mode !== 'staggered') return runPair(owner, a, b, mode);
    const pa = attempt(a.client, a.sql, a.params);
    await new Promise((res) => setTimeout(res, 75));
    const pb = attempt(b.client, b.sql, b.params);
    const [ra, rb] = await Promise.all([pa, pb]);
    return { a: ra, b: rb, wait: 'together' as const };
  });
  const deadlock = isDeadlock(r.a) || isDeadlock(r.b);
  const problems = await invariants([r.a, r.b]);
  if (!deadlock) {
    if (!r.b.ok) problems.push(`bulk apply ${describeOutcome(r.b)}, expected ok (a save never changes prices)`);
    const saveOk = savedFresh(r.a);
    const pc = isP0001(r.a, 'PRICES_CHANGED') && JSON.stringify(detail(r.a).variant_ids) === JSON.stringify(overlap);
    if (!saveOk && !pc) {
      problems.push(`save ${describeOutcome(r.a)} ${r.a.ok ? '' : (r.a.error.detail ?? '')}, expected ok or PRICES_CHANGED [4–6]`);
    }
    if (mode === 'a-held' && !saveOk) problems.push(`held save: ${describeOutcome(r.a)}, expected ok`);
    if (mode === 'b-held' && !pc) problems.push(`held bulk: save ${describeOutcome(r.a)}, expected PRICES_CHANGED [4–6]`);
    const { rows } = await owner.query<{ n: number }>(
      `select count(*)::int as n from public.product_variants where id = any ($1::uuid[]) and price_paise = ${BULK_PRICE}`,
      [batch],
    );
    if (r.b.ok && rows[0].n !== 6) problems.push(`${rows[0].n} of 6 batch rows at the new price`);
    if (fn === 'public.save_kit_tier') {
      const audit = await auditSince([tier, kit.kitId], before);
      const want = saveOk ? ['kit_tier.updated:1'] : [];
      if (JSON.stringify(audit) !== JSON.stringify(want)) problems.push(`audit ${JSON.stringify(audit)}, expected ${JSON.stringify(want)}`);
    }
  }
  return { problems, wait: r.wait, deadlock };
}

/** (e) an active kit with exactly two active tiers (T1 default): deactivate T1 (A) and T2 (B) at once. */
async function lastTwoOff(fn: ActiveFn, mode: PairMode): Promise<Checked & { violated: boolean }> {
  const vs = await createVariants(1);
  const kit = await createKit(2, 2, true, vs);
  const [t1, t2] = kit.tiers;
  const [tok1, tok2] = [await token(t1), await token(t2)];
  const before = await auditByAction([t1, t2, kit.kitId]);
  const r = await withClients([saId, sa2Id], ([c1, c2]) =>
    runPair(owner, activeCall(c1, fn, t1, false, tok1), activeCall(c2, fn, t2, false, tok2), mode),
  );
  const problems = await invariants([r.a, r.b]);
  const end = await kitState(kit.kitId);
  const violated = end.active && !end.activeTiers.includes(end.def ?? '');
  if (fn === 'public.set_kit_tier_active') {
    if (!savedFresh(r.a) || !savedFresh(r.b)) problems.push(`deactivations ${describeOutcome(r.a)} / ${describeOutcome(r.b)}, expected both ok`);
    if (end.active || end.activeTiers.length !== 0) {
      problems.push(`end state kit active=${end.active}, active tiers ${end.activeTiers.length}; expected kit and tiers inactive`);
    }
    // T1 first: hand-over to T2 (kit.updated), then T2 last (kit.deactivated), default T2.
    // T2 first: T1 is then the last active tier (kit.deactivated only), default stays T1.
    const handedOver = end.def === t2;
    if (end.def !== t1 && end.def !== t2) problems.push(`default ${String(end.def)} is neither tier`);
    const audit = await auditSince([t1, t2, kit.kitId], before);
    const want = ['kit_tier.deactivated:2', 'kit.deactivated:1', ...(handedOver ? ['kit.updated:1'] : [])].sort();
    if (JSON.stringify(audit) !== JSON.stringify(want)) problems.push(`audit ${JSON.stringify(audit)}, expected ${JSON.stringify(want)}`);
  }
  await repair(kit.kitId, violated);
  return { problems, wait: r.wait, violated };
}

/** (f) the same create key (tier id) submitted twice at once: one created, one replayed. */
async function sameCreateKey(fn: SaveFn, mode: PairMode): Promise<Checked & { dup: boolean }> {
  const vs = await createVariants(2);
  const kit = await createKit(0, 0, false, vs);
  const tier = randomUUID();
  const before = await auditByAction([tier, kit.kitId]);
  const r = await withClients([saId, saId], ([c1, c2]) =>
    runPair(
      owner,
      saveCall(c1, fn, tier, kit.kitId, null, 'New tier', lines(vs), 'new'),
      saveCall(c2, fn, tier, kit.kitId, null, 'New tier', lines(vs), 'new'),
      mode,
    ),
  );
  const dup = [r.a, r.b].some((o) => !o.ok && o.error.code === '23505');
  const problems = await invariants([r.a, r.b]);
  if (fn === 'public.save_kit_tier') {
    if (dup) problems.push('23505 (unique violation) on a concurrent create');
    const flags = [r.a, r.b].map((o) => (o.ok ? String(o.rows[0]?.replayed) : describeOutcome(o))).sort();
    if (JSON.stringify(flags) !== JSON.stringify(['false', 'true'])) problems.push(`replayed flags ${JSON.stringify(flags)}, expected [false,true]`);
    const { rows } = await owner.query<{ n: number; c: number }>(
      `select (select count(*)::int from public.kit_tiers where kit_id = $1) as n,
              (select count(*)::int from public.kit_tier_components where tier_id = $2) as c`,
      [kit.kitId, tier],
    );
    if (rows[0].n !== 1 || rows[0].c !== 2) problems.push(`${rows[0].n} tiers / ${rows[0].c} lines, expected 1 / 2`);
    const audit = await auditSince([tier, kit.kitId], before);
    if (JSON.stringify(audit) !== JSON.stringify(['kit_tier.created:1'])) problems.push(`audit ${JSON.stringify(audit)}, expected ["kit_tier.created:1"]`);
  }
  return { problems, wait: r.wait, dup };
}

/** (g) a save held open on its recipe's 3 variants; receive, reserve and adjust on them must not wait on a Lock. */
async function saveVsStock(n: number): Promise<string[]> {
  const vs = await createVariants(3);
  for (const id of vs) {
    await owner.query(`select * from private.receive_stock_core($1, 10, 'DBM kit race opening stock', null, null)`, [id]);
  }
  const kit = await createKit(1, 1, true, vs);
  const tier = kit.tiers[0];
  const tok = await token(tier);
  const [held, sa, svc] = await Promise.all([connectAsUser(saId), connectAsUser(sa2Id), connectServiceRole()]);
  const problems: string[] = [];
  const outcomes: Outcome[] = [];
  try {
    await held.query('begin');
    const call = saveCall(held, 'public.save_kit_tier', tier, kit.kitId, tok, 'Renamed', lines(vs, true));
    const saved = await attempt(held, call.sql, call.params);
    outcomes.push(saved);
    if (!savedFresh(saved)) problems.push(`held save failed: ${describeOutcome(saved)}`);
    const calls: [string, PgClient, string, unknown[]][] = [
      ['receive_stock', sa, `select * from public.receive_stock($1, 1, 'DBM kit race receipt', null, null)`, [vs[0]]],
      [
        'reserve_stock',
        svc,
        'select * from public.reserve_stock($1::jsonb, $2)',
        [JSON.stringify([{ variant_id: vs[1], quantity: 1 }]), `test:kr-${RUN}-${n}`],
      ],
      ['adjust_stock', sa, `select * from public.adjust_stock($1, -1, 'damaged', null, 10, $2)`, [vs[2], `admin-adjust:tst-kr-${RUN}-${n}`]],
    ];
    for (const [name, client, sql, params] of calls) {
      const pid = await backendPid(client);
      const pending = attempt(client, sql, params);
      const state = await waitForLockOrDone(owner, pid, pending, 500);
      if (state !== 'done') problems.push(`${name} ${state} within 500 ms while the save was open (expected done)`);
      const out = await pending;
      outcomes.push(out);
      if (!out.ok) problems.push(`${name} failed: ${describeOutcome(out)}`);
    }
    await held.query('commit');
  } finally {
    await held.query('rollback').catch(() => undefined);
    await closeAll([held, sa, svc]);
  }
  problems.push(...(await invariants(outcomes)));
  return problems;
}

// ---------------------------------------------------------------------------------------------------------------
async function repeat<R extends Checked>(f: (mode: PairMode) => Promise<R>, style: Style): Promise<{ problems: string[]; waits: string[]; results: R[] }> {
  const problems: string[] = [];
  const waits: string[] = [];
  const results: R[] = [];
  for (let i = 0; i < RUNS; i++) {
    const mode = modeFor(style, i);
    const r = await f(mode);
    results.push(r);
    waits.push(r.wait);
    problems.push(...r.problems.map((p) => `run ${i + 1} (${mode}): ${p}`));
  }
  return { problems, waits, results };
}

async function withControl<T>(file: string, body: () => Promise<T>): Promise<T> {
  await owner.query(readFileSync(join(ROOT, 'tests/fixtures/db', file), 'utf8'));
  try {
    return await body();
  } finally {
    await owner.query('drop schema if exists tests_nc cascade');
  }
}

beforeAll(async () => {
  localDbUrl(); // host guard first: throws for unset or non-local DB_URL, before any connection
  owner = await connectOwner();
  saId = await createStoreAdmin(owner, `kr${RUN}`);
  sa2Id = await createStoreAdmin(owner, `kr${RUN}b`);
});

afterAll(async () => {
  if (owner) {
    await owner.query('drop schema if exists tests_nc cascade').catch(() => undefined);
    await owner.end();
  }
});

const HELD = Array(RUNS).fill('blocked');

describe('kit tier races (DBM, ephemeral only)', () => {
  it(`AC-35 (a) @writes two SAs save one tier with the same token: one ok, one KIT_TIER_CHANGED (×${RUNS} held)`, async () => {
    const r = await repeat(sameToken, 'held');
    expect(r.problems).toEqual([]);
    expect(r.waits, 'the second save must block on the kit row lock').toEqual(HELD);
  }, 180_000);

  it(`AC-35 (a) @writes two SAs save one tier with the same token: one ok, one KIT_TIER_CHANGED (×${RUNS} together)`, async () => {
    expect((await repeat(sameToken, 'together')).problems).toEqual([]);
  }, 180_000);

  it(`AC-35 (b) @writes save vs 03a price edit on a recipe variant: held edit → save waits then PRICES_CHANGED; held save → edit waits then succeeds (×${RUNS} held)`, async () => {
    const r = await repeat(saveVsPriceEdit, 'held');
    expect(r.problems).toEqual([]);
    expect(r.waits, 'the second writer must block on the variant row (FOR SHARE vs the edit)').toEqual(HELD);
    expect(r.results.filter((x) => x.saveWaited).length, 'held-edit runs where the save waited').toBe(RUNS / 2);
  }, 180_000);

  it(`AC-35 (b) @writes save vs 03a price edit on a recipe variant: the edit is never refused (×${RUNS} together)`, async () => {
    expect((await repeat(saveVsPriceEdit, 'together')).problems).toEqual([]);
  }, 180_000);

  it(`AC-35 (c) @writes kit activation vs deactivation of its only active default tier: never an active kit with an inactive default (×${RUNS} held)`, async () => {
    const r = await repeat((m) => activationVsDefaultOff('public.set_kit_tier_active', m), 'held');
    expect(r.problems).toEqual([]);
    expect(r.waits, 'the second call must block on the kit row lock').toEqual(HELD);
  }, 180_000);

  it(`AC-35 (c) @writes kit activation vs deactivation of its only active default tier (×${RUNS} together)`, async () => {
    expect((await repeat((m) => activationVsDefaultOff('public.set_kit_tier_active', m), 'together')).problems).toEqual([]);
  }, 180_000);

  it(`AC-35 (d) @writes save vs bulk_price_apply on overlapping variants: no 40P01 (×${RUNS} held)`, async () => {
    const r = await repeat((m) => saveVsBulk('public.save_kit_tier', m), 'held');
    expect(r.problems).toEqual([]);
    expect(r.waits, 'the second call must block on the overlapping variant rows').toEqual(HELD);
  }, 180_000);

  it(`AC-35 (d) @writes save vs bulk_price_apply on overlapping variants: no 40P01 (×${RUNS} together and staggered)`, async () => {
    const together = await repeat((m) => saveVsBulk('public.save_kit_tier', m), 'together');
    const staggered: string[] = [];
    for (let i = 0; i < RUNS; i++) {
      const r = await saveVsBulk('public.save_kit_tier', 'staggered');
      staggered.push(...r.problems.map((p) => `run ${i + 1} (staggered): ${p}`));
    }
    expect([...together.problems, ...staggered]).toEqual([]);
  }, 240_000);

  it(`AC-35 (e) @writes deactivating the last two active tiers of an active kit at once: the kit ends inactive (×${RUNS} held)`, async () => {
    const r = await repeat((m) => lastTwoOff('public.set_kit_tier_active', m), 'held');
    expect(r.problems).toEqual([]);
    expect(r.waits, 'the second deactivation must block on the kit row lock').toEqual(HELD);
  }, 180_000);

  it(`AC-35 (e) @writes deactivating the last two active tiers of an active kit at once (×${RUNS} together)`, async () => {
    expect((await repeat((m) => lastTwoOff('public.set_kit_tier_active', m), 'together')).problems).toEqual([]);
  }, 180_000);

  it(`AC-35 (f) @writes one create key twice at once: one created, one replayed, one audit, no 23505 (×${RUNS} held)`, async () => {
    const r = await repeat((m) => sameCreateKey('public.save_kit_tier', m), 'held');
    expect(r.problems).toEqual([]);
    expect(r.waits, 'the second create must block on the kit row lock').toEqual(HELD);
  }, 180_000);

  it(`AC-35 (f) @writes one create key twice at once (×${RUNS} together)`, async () => {
    expect((await repeat((m) => sameCreateKey('public.save_kit_tier', m), 'together')).problems).toEqual([]);
  }, 180_000);

  it(`AC-35 (g) @writes a save held open: receive_stock, reserve_stock and adjust_stock on its variants never wait on a Lock (×${RUNS})`, async () => {
    const problems: string[] = [];
    for (let i = 0; i < RUNS; i++) problems.push(...(await saveVsStock(i)).map((p) => `run ${i + 1}: ${p}`));
    expect(problems).toEqual([]);
  }, 180_000);

  it('AC-35 (c) @writes negative control: set_kit_tier_active without the kit lock leaves an active kit with an inactive default', async () => {
    const r = await withControl('set-kit-tier-active-no-kit-lock.sql', () =>
      repeat((m) => activationVsDefaultOff('tests_nc.set_kit_tier_active', m), 'held'),
    );
    expect(r.results.filter((x) => x.violated).length, 'the lock-free deactivation must break (c) at least once in 20').toBeGreaterThan(0);
  }, 180_000);

  it('AC-35 (e) @writes negative control: set_kit_tier_active without the kit lock leaves an active kit with an inactive default', async () => {
    const r = await withControl('set-kit-tier-active-no-kit-lock.sql', () =>
      repeat((m) => lastTwoOff('tests_nc.set_kit_tier_active', m), 'held'),
    );
    expect(r.results.filter((x) => x.violated).length, 'the lock-free deactivations must break (e) at least once in 20').toBeGreaterThan(0);
  }, 180_000);

  it('AC-35 (f) @writes negative control: save_kit_tier without the kit lock shows 23505 on a concurrent create', async () => {
    const r = await withControl('save-kit-tier-no-kit-lock.sql', () =>
      repeat((m) => sameCreateKey('tests_nc.save_kit_tier', m), 'held'),
    );
    expect(r.results.filter((x) => x.dup).length, 'the lock-free create must hit 23505 at least once in 20').toBeGreaterThan(0);
  }, 180_000);

  it('AC-35 (d) @writes negative control: a save locking variants in descending id order deadlocks against bulk_price_apply', async () => {
    const deadlocks = await withControl('save-kit-tier-desc-lock.sql', async () => {
      let n = 0;
      for (let i = 0; i < RUNS; i++) if ((await saveVsBulk('tests_nc.save_kit_tier', 'staggered')).deadlock) n += 1;
      return n;
    });
    expect(deadlocks, 'opposite lock orders must deadlock at least once in 20 (else the harness is not overlapping)').toBeGreaterThan(0);
  }, 240_000);
});
