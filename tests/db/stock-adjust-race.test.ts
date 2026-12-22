// 03b step 8 — DBM AC-36 (with AC-3, AC-4, AC-7): stock adjust never oversells under race. @writes: ephemeral/local
// DB only. Run: `npm run test:db` (CI db job, after pgTAP) or `DB_URL=<local> npx vitest run -c vitest.db.config.ts`.
//
// Contract (builder; verification-only step, nothing new beyond spec Part A §4 migration 2 section 2):
//   - public.adjust_stock(uuid, integer, text, text, integer, text) exactly as spec §4: idempotency advisory lock via
//     private.check_stock_call('adjust', …), then ONE inventory_levels row `for update`, replay lookup before the
//     stale-count check, ADJUST_BELOW_RESERVED / STOCK_CHANGED refusals (P0001), never clamped; EXECUTE to
//     authenticated (SA/IO gate inside).
//   - 02 public.reserve_stock (service_role, as 05's checkout will call it), public.receive_stock (SA JWT),
//     public.stock_ledger_drift() unchanged.
// Who calls: adjust and receive as a store_admin JWT (fixture user e2e-dbm-<run>-store-admin@sannidhi.test);
// reserve as service_role (the only role with EXECUTE on reserve_stock, 02 grants).
// Rows: active product + active variant (reserve needs both) in an INACTIVE category, slugs `tst-sa-<run>-…`,
// SKUs `TST-SA-<RUN>-…`, so nothing shows on the storefront; hosted runs never execute this file.
//
// Each scenario runs ×20 "held" (alternating which side holds its transaction open while the other starts) and
// ×20 "together" (both fired in the same tick). In held runs the second call must wait on a lock (overlap proof).
// After every run: reserved ≤ on_hand, the variant's ledger sums equal its levels, stock_ledger_drift() = 0 rows,
// no 40P01.
//
// Negative controls (Part C §5), committed fixtures loaded by this file and required to be caught at least once in
// 20 runs (else the harness is "not overlapping" and the pass above would be luck):
//   tests/fixtures/db/adjust-stock-no-lock.sql      tests_nc.adjust_stock without `for update` → (a) and (b) flagged
//   tests/fixtures/db/adjust-stock-no-advisory.sql  tests_nc.adjust_stock without the advisory lock → (c) flagged
// If a control is NOT caught: `Blocked - needs architect` (plan step 8), never a weaker verdict.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createStoreAdmin,
  connectAsUser,
  describeOutcome,
  isDeadlock,
  runPair,
  type Outcome,
  type PairMode,
  type PairResult,
} from '../fixtures/db/race';
import { closeAll, connectOwner, connectServiceRole, localDbUrl, runId, type PgClient } from '../fixtures/pg-local';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const RUN = runId();
const RUNS = 20;

type AdjustFn = 'public.adjust_stock' | 'tests_nc.adjust_stock';
type Level = { on_hand: number; reserved: number };
type Style = 'held' | 'together';

let owner: PgClient;
let saId: string;
let seq = 0;

const modeFor = (style: Style, i: number): PairMode =>
  style === 'together' ? 'together' : i % 2 === 0 ? 'a-held' : 'b-held';

async function createVariant(onHand: number): Promise<string> {
  seq += 1;
  const tag = `${RUN}-${seq}`;
  const { rows } = await owner.query<{ id: string }>(
    `with c as (
       insert into public.categories (slug, name, is_active) values ($1, $2, false) returning id
     ), p as (
       insert into public.products (category_id, slug, name, is_active)
       select c.id, $1, $2, true from c returning id
     )
     insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise, is_active)
     select p.id, $3, 'Race unit', 1000, 1000, true from p returning id`,
    [`tst-sa-${tag}`, `DBM adjust ${tag}`, `TST-SA-${tag}`.toUpperCase().slice(0, 40)],
  );
  const id = rows[0].id;
  await owner.query(`select * from private.receive_stock_core($1, $2, 'DBM adjust race opening stock', null, null)`, [
    id,
    onHand,
  ]);
  return id;
}

async function level(variantId: string): Promise<Level> {
  const { rows } = await owner.query<Level>('select on_hand, reserved from public.inventory_levels where variant_id = $1', [
    variantId,
  ]);
  return rows[0];
}

async function ledgerSum(variantId: string): Promise<Level> {
  const { rows } = await owner.query<Level>(
    `select coalesce(sum(on_hand_delta), 0)::int as on_hand, coalesce(sum(reserved_delta), 0)::int as reserved
       from public.stock_movements where variant_id = $1`,
    [variantId],
  );
  return rows[0];
}

async function movements(variantId: string, type: string): Promise<{ on_hand_after: number; on_hand_delta: number }[]> {
  const { rows } = await owner.query<{ on_hand_after: number; on_hand_delta: number }>(
    `select on_hand_after, on_hand_delta from public.stock_movements
      where variant_id = $1 and movement_type = $2 order by created_at, id`,
    [variantId, type],
  );
  return rows;
}

async function driftRows(): Promise<number> {
  const { rows } = await owner.query<{ n: number }>('select count(*)::int as n from public.stock_ledger_drift()');
  return rows[0].n;
}

const isP0001 = (o: Outcome, message: string): boolean =>
  !o.ok && o.error.code === 'P0001' && o.error.message === message;

/** Invariants every scenario shares: no deadlock, reserved ≤ on_hand, ledger = levels, global drift 0. */
async function common(variantId: string, r: PairResult): Promise<string[]> {
  const problems: string[] = [];
  if (isDeadlock(r.a) || isDeadlock(r.b)) problems.push('deadlock (40P01)');
  const lv = await level(variantId);
  if (!(lv.reserved <= lv.on_hand && lv.reserved >= 0)) problems.push(`levels broken: ${JSON.stringify(lv)}`);
  const sum = await ledgerSum(variantId);
  if (sum.on_hand !== lv.on_hand || sum.reserved !== lv.reserved) {
    problems.push(`ledger ${JSON.stringify(sum)} != levels ${JSON.stringify(lv)}`);
  }
  const drift = await driftRows();
  if (drift !== 0) problems.push(`stock_ledger_drift() returned ${drift} rows`);
  return problems;
}

const adjustSql = (fn: AdjustFn) => `select * from ${fn}($1, $2, $3, null, $4, $5)`;

/** (a) H=5, R=0: A adjust −4 'damaged' (expected 5) vs B reserve 3. Exactly one succeeds. */
async function scenarioA(fn: AdjustFn, mode: PairMode, n: number): Promise<{ problems: string[]; wait: string }> {
  const v = await createVariant(5);
  const [sa, svc] = await Promise.all([connectAsUser(saId), connectServiceRole()]);
  let r: PairResult;
  try {
    r = await runPair(
      owner,
      { client: sa, sql: adjustSql(fn), params: [v, -4, 'damaged', 5, `admin-adjust:tst-sa-${RUN}-a-${fn}-${mode}-${n}`] },
      {
        client: svc,
        sql: 'select * from public.reserve_stock($1::jsonb, $2)',
        params: [JSON.stringify([{ variant_id: v, quantity: 3 }]), `test:sa-${RUN}-a-${mode}-${n}`],
      },
      mode,
    );
  } finally {
    await closeAll([sa, svc]);
  }
  const problems = await common(v, r);
  const lv = await level(v);
  if (r.a.ok === r.b.ok) {
    problems.push(`adjust ${describeOutcome(r.a)} / reserve ${describeOutcome(r.b)}: expected exactly one to succeed`);
  } else if (r.a.ok) {
    if (!isP0001(r.b, 'INSUFFICIENT_STOCK')) problems.push(`reserve refused with ${describeOutcome(r.b)}, expected INSUFFICIENT_STOCK`);
    if (lv.on_hand !== 1 || lv.reserved !== 0) problems.push(`after adjust-first: ${JSON.stringify(lv)}, expected 1/0`);
  } else {
    if (!isP0001(r.a, 'ADJUST_BELOW_RESERVED')) problems.push(`adjust refused with ${describeOutcome(r.a)}, expected ADJUST_BELOW_RESERVED`);
    if (lv.on_hand !== 5 || lv.reserved !== 3) problems.push(`after reserve-first: ${JSON.stringify(lv)}, expected 5/3`);
  }
  const adj = (await movements(v, 'adjust')).length;
  const res = (await movements(v, 'reserve')).length;
  if (adj !== (r.a.ok ? 1 : 0) || res !== (r.b.ok ? 1 : 0)) problems.push(`${adj} adjust / ${res} reserve movements`);
  return { problems, wait: r.wait };
}

/** (b) H=10: A receive +5 vs B adjust −2 'damaged' with expected 10. Never a lost update. */
async function scenarioB(fn: AdjustFn, mode: PairMode, n: number): Promise<{ problems: string[]; wait: string }> {
  const v = await createVariant(10);
  const [sa1, sa2] = await Promise.all([connectAsUser(saId), connectAsUser(saId)]);
  let r: PairResult;
  try {
    r = await runPair(
      owner,
      { client: sa1, sql: `select * from public.receive_stock($1, 5, 'DBM adjust race receipt', null, null)`, params: [v] },
      { client: sa2, sql: adjustSql(fn), params: [v, -2, 'damaged', 10, `admin-adjust:tst-sa-${RUN}-b-${fn}-${mode}-${n}`] },
      mode,
    );
  } finally {
    await closeAll([sa1, sa2]);
  }
  const problems = await common(v, r);
  const lv = await level(v);
  if (!r.a.ok) problems.push(`the receipt failed: ${describeOutcome(r.a)}`);
  if (lv.on_hand === 8) problems.push('lost update: on_hand is H−2 = 8, the receipt vanished');
  if (r.b.ok) {
    const adj = await movements(v, 'adjust');
    const base = adj.length === 1 ? adj[0].on_hand_after - adj[0].on_hand_delta : null;
    if (base !== 10) {
      problems.push(`adjust succeeded on on_hand ${String(base)} although the form showed 10 (stale count not refused)`);
    }
    if (lv.on_hand !== 13) problems.push(`final on_hand ${lv.on_hand}, expected 13 (adjust then receipt)`);
  } else {
    if (!isP0001(r.b, 'STOCK_CHANGED')) problems.push(`adjust refused with ${describeOutcome(r.b)}, expected STOCK_CHANGED`);
    else {
      const d = JSON.parse(r.b.error.detail ?? '{}') as Record<string, unknown>;
      if (d.on_hand !== 15 || d.reserved !== 0 || d.available !== 15) {
        problems.push(`STOCK_CHANGED detail ${r.b.error.detail ?? ''}, expected the post-receipt figures 15/0/15`);
      }
    }
    if (lv.on_hand !== 15) problems.push(`final on_hand ${lv.on_hand}, expected 15 (adjust refused)`);
  }
  return { problems, wait: r.wait };
}

/** (c) H=10: two adjusts −2 'damaged' (expected 10) with ONE key. One movement, the other replays. */
async function scenarioC(fn: AdjustFn, mode: PairMode, n: number): Promise<{ problems: string[]; wait: string }> {
  const v = await createVariant(10);
  const key = `admin-adjust:tst-sa-${RUN}-c-${fn}-${mode}-${n}`;
  const [sa1, sa2] = await Promise.all([connectAsUser(saId), connectAsUser(saId)]);
  let r: PairResult;
  try {
    const call = (client: PgClient) => ({ client, sql: adjustSql(fn), params: [v, -2, 'damaged', 10, key] });
    r = await runPair(owner, call(sa1), call(sa2), mode);
  } finally {
    await closeAll([sa1, sa2]);
  }
  const problems = await common(v, r);
  if (!r.a.ok || !r.b.ok) {
    problems.push(`same-key adjusts: ${describeOutcome(r.a)} / ${describeOutcome(r.b)}, expected both ok (one replay)`);
  } else {
    const replays = [r.a.rows[0]?.replayed, r.b.rows[0]?.replayed].map(Boolean).sort();
    if (replays[0] !== false || replays[1] !== true) problems.push(`replayed flags ${JSON.stringify(replays)}, expected [false,true]`);
  }
  const { rows } = await owner.query<{ n: number }>(
    `select count(*)::int as n from public.stock_movements where movement_type = 'adjust' and idempotency_key = $1`,
    [key],
  );
  if (rows[0].n !== 1) problems.push(`${rows[0].n} movements for one key, expected 1`);
  const lv = await level(v);
  if (lv.on_hand !== 8) problems.push(`final on_hand ${lv.on_hand}, expected 8 (applied once)`);
  return { problems, wait: r.wait };
}

type Scenario = typeof scenarioA;

/** Runs a scenario RUNS times; returns every problem prefixed with its run, plus the held-run wait states. */
async function repeat(s: Scenario, fn: AdjustFn, style: Style): Promise<{ problems: string[]; waits: string[] }> {
  const problems: string[] = [];
  const waits: string[] = [];
  for (let i = 0; i < RUNS; i++) {
    const mode = modeFor(style, i);
    const r = await s(fn, mode, i);
    waits.push(r.wait);
    problems.push(...r.problems.map((p) => `run ${i + 1} (${mode}): ${p}`));
  }
  return { problems, waits };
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
  saId = await createStoreAdmin(owner, `sa${RUN}`);
});

afterAll(async () => {
  if (owner) {
    await owner.query('drop schema if exists tests_nc cascade').catch(() => undefined);
    await owner.end();
  }
});

describe('stock adjust races (DBM, ephemeral only)', () => {
  const scenarios: [string, Scenario][] = [
    ['(a) adjust −4 vs reserve 3 on H=5: exactly one succeeds, the other ADJUST_BELOW_RESERVED or INSUFFICIENT_STOCK', scenarioA],
    ['(b) adjust −2 (expected 10) vs receive +5 on H=10: the adjust sees the receipt or gets STOCK_CHANGED, never H−2', scenarioB],
    ['(c) two adjusts with one idempotency key: exactly one movement, the other replayed', scenarioC],
  ];

  for (const [title, s] of scenarios) {
    it(`AC-36 @writes ${title} (×${RUNS} held)`, async () => {
      const r = await repeat(s, 'public.adjust_stock', 'held');
      expect(r.problems).toEqual([]);
      // overlap proof: in every held run the second call waited on a lock held by the first
      expect(r.waits, 'second call must block on the first (row or advisory lock)').toEqual(Array(RUNS).fill('blocked'));
    }, 120_000);

    it(`AC-36 @writes ${title} (×${RUNS} together)`, async () => {
      const r = await repeat(s, 'public.adjust_stock', 'together');
      expect(r.problems).toEqual([]);
    }, 120_000);
  }

  it('AC-7 @writes after all runs, every variant reconciles with its ledger (stock_ledger_drift() = 0 rows)', async () => {
    expect(await driftRows()).toBe(0);
  });

  it('AC-36 @writes negative control: the same harness flags an adjust without `for update` in (a) and (b)', async () => {
    const [a, b] = await withControl('adjust-stock-no-lock.sql', async () => [
      await repeat(scenarioA, 'tests_nc.adjust_stock', 'held'),
      await repeat(scenarioB, 'tests_nc.adjust_stock', 'held'),
    ]);
    expect(a.problems.length, '(a) the lock-free adjust must be caught at least once in 20').toBeGreaterThan(0);
    expect(b.problems.length, '(b) the lock-free adjust must be caught at least once in 20').toBeGreaterThan(0);
  }, 180_000);

  it('AC-36 @writes negative control: the same harness flags an adjust without the idempotency advisory lock in (c)', async () => {
    const c = await withControl('adjust-stock-no-advisory.sql', () => repeat(scenarioC, 'tests_nc.adjust_stock', 'held'));
    expect(c.problems.length, '(c) the advisory-lock-free adjust must be caught at least once in 20').toBeGreaterThan(0);
  }, 120_000);

  it('AC-7 @writes after the controls, the ledger still reconciles (stock_ledger_drift() = 0 rows)', async () => {
    expect(await driftRows()).toBe(0);
  });
});
