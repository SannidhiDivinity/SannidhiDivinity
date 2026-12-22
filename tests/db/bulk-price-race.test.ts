// 03b step 8 — DBM AC-25 (with AC-24): bulk price apply under race. @writes: ephemeral/local DB only.
// Run: `npm run test:db` (CI db job, after pgTAP) or `DB_URL=<local> npx vitest run -c vitest.db.config.ts`.
//
// Contract (builder; verification-only step, nothing new beyond spec Part A §4 migration 2 sections 5–8):
//   - public.bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid) exactly as spec §4: SA gate,
//     rule check, `price-batch:<id>` advisory lock + replay from audit_log, then the selected product_variants rows
//     locked `for no key update` IN ID ORDER before any check, PRICES_CHANGED (P0001, DETAIL {"variant_ids": [...]}
//     sorted) when a row's price or MRP differs from the expected arrays, all or nothing, batch marker on audit.
//   - The 03a single-variant edit is `update public.product_variants set … where id = $1 and updated_at = $2`
//     (src/server/services/admin-write.ts `.eq('updated_at', token)`); 0 rows → the service returns CONFLICT.
//   - 02 receive_stock / reserve_stock and 03b adjust_stock insert stock_movements (FK → FOR KEY SHARE on the
//     variant), which NO KEY UPDATE does not block.
// Who calls: bulk apply, single edit, receive and adjust as a store_admin JWT (fixture user
// e2e-dbm-<run>-store-admin@sannidhi.test); reserve as service_role (02 grants).
// Rows: products `tst-bp-<run>-…` in INACTIVE categories, SKUs `TST-BP-<RUN>-…`, price ₹10 / MRP ₹20; the rule is
// +10 % without MRP (₹10 → ₹11). Hosted runs never execute this file.
//
// Scenarios ×10 each, "held" (alternating which side holds its transaction open) and "together":
//   1. batch vs 03a single edit on one variant: never both applied, exactly one audit entry.
//   2. two overlapping batches (rows 1–6 and 4–9 of 9, same expected prices): the loser gets PRICES_CHANGED listing
//      rows 4–6 only and changes nothing; never 40P01.
//   3. the same batch id twice at once: one batch (replayed = [false, true]), audit rows = changed count.
//   4. batch held open while receive / reserve / adjust run on its variants: none waits on a Lock within 500 ms.
// Negative controls (Part C §5), committed fixtures loaded by this file and required to be caught at least once in 10:
//   tests/fixtures/db/bulk-price-apply-no-lock.sql    no `for no key update` → scenario 1 shows both writes applied
//   tests/fixtures/db/bulk-price-apply-desc-lock.sql  rows locked in DESCENDING id order (50 ms apart), raced against
//                                                     the real ascending function on overlapping rows → 40P01
// If a control is NOT caught: `Blocked - needs architect` (plan step 8), never a weaker verdict.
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
  type PairMode,
  type PairResult,
} from '../fixtures/db/race';
import { closeAll, connectOwner, connectServiceRole, localDbUrl, runId, type PgClient } from '../fixtures/pg-local';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const RUN = runId();
const RUNS = 10;
const PRICE = 1000; // ₹10
const MRP = 2000; // ₹20
const NEW_PRICE = 1100; // +10 % (1000 basis points), MRP untouched
const SINGLE_PRICE = 1500; // the 03a single edit's new price

type ApplyFn = 'public.bulk_price_apply' | 'tests_nc.bulk_price_apply';
type Style = 'held' | 'together';
type Checked = { problems: string[]; wait: string };

let owner: PgClient;
let saId: string;
let seq = 0;

const modeFor = (style: Style, i: number): PairMode =>
  style === 'together' ? 'together' : i % 2 === 0 ? 'a-held' : 'b-held';

/** n variants (price ₹10, MRP ₹20) of one product; `active` makes category inactive but product + variants active. */
async function createVariants(n: number, active = false): Promise<string[]> {
  seq += 1;
  const tag = `${RUN}-${seq}`;
  const { rows: p } = await owner.query<{ id: string }>(
    `with c as (
       insert into public.categories (slug, name, is_active) values ($1, $2, false) returning id
     )
     insert into public.products (category_id, slug, name, is_active)
     select c.id, $1, $2, $3 from c returning id`,
    [`tst-bp-${tag}`, `DBM bulk ${tag}`, active],
  );
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const { rows } = await owner.query<{ id: string }>(
      `insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise, sort_order, is_active)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [p[0].id, `TST-BP-${tag}-${i}`.toUpperCase().slice(0, 40), `Race unit ${i}`, PRICE, MRP, i, active],
    );
    ids.push(rows[0].id);
  }
  return ids.sort(); // lowercase uuid text order = Postgres uuid order
}

const applySql = (fn: ApplyFn) =>
  `select * from ${fn}('percent', 1000, false, $1::uuid[], $2::bigint[], $3::bigint[], $4::uuid)`;
const applyCall = (client: PgClient, fn: ApplyFn, ids: string[], batchId: string) => ({
  client,
  sql: applySql(fn),
  params: [ids, ids.map(() => PRICE), ids.map(() => MRP), batchId],
});

async function prices(ids: string[]): Promise<Map<string, number>> {
  const { rows } = await owner.query<{ id: string; p: string }>(
    'select id, price_paise::text as p from public.product_variants where id = any ($1::uuid[])',
    [ids],
  );
  return new Map(rows.map((r) => [r.id, Number(r.p)]));
}

async function auditCount(where: string, params: unknown[]): Promise<number> {
  const { rows } = await owner.query<{ n: number }>(
    `select count(*)::int as n from public.audit_log
      where entity_type = 'product_variants' and action = 'product_variant.updated' and ${where}`,
    params,
  );
  return rows[0].n;
}
const batchAudit = (batchId: string) => auditCount(`details ->> 'batch_id' = $1`, [batchId]);

const isP0001 = (o: Outcome, message: string): boolean =>
  !o.ok && o.error.code === 'P0001' && o.error.message === message;
const detailIds = (o: Outcome): unknown =>
  o.ok ? null : (JSON.parse(o.error.detail ?? '{}') as { variant_ids?: unknown }).variant_ids;

/** 1. batch (A) vs 03a single edit (B) on one variant. Exactly one applies; one audit entry. */
async function batchVsSingle(fn: ApplyFn, mode: PairMode): Promise<Checked> {
  const [v] = await createVariants(1);
  const { rows } = await owner.query<{ t: string }>('select updated_at::text as t from public.product_variants where id = $1', [v]);
  const [sa1, sa2] = await Promise.all([connectAsUser(saId), connectAsUser(saId)]);
  let r: PairResult;
  try {
    r = await runPair(owner, applyCall(sa1, fn, [v], randomUUID()), {
      client: sa2,
      sql: `update public.product_variants set price_paise = ${SINGLE_PRICE} where id = $1 and updated_at = $2::timestamptz returning id`,
      params: [v, rows[0].t],
    }, mode);
  } finally {
    await closeAll([sa1, sa2]);
  }
  const problems: string[] = [];
  if (isDeadlock(r.a) || isDeadlock(r.b)) problems.push('deadlock (40P01)');
  const batchApplied = r.a.ok && r.a.rows[0]?.changed === true;
  const singleApplied = r.b.ok && r.b.rows.length === 1;
  if (batchApplied && singleApplied) problems.push('both the batch and the single edit were applied (lost update)');
  if (!batchApplied && !singleApplied) {
    problems.push(`neither applied: batch ${describeOutcome(r.a)}, single ${describeOutcome(r.b)}`);
  }
  if (!r.a.ok && !(isP0001(r.a, 'PRICES_CHANGED') && JSON.stringify(detailIds(r.a)) === JSON.stringify([v]))) {
    problems.push(`batch refused with ${describeOutcome(r.a)} ${r.a.error.detail ?? ''}, expected PRICES_CHANGED [v]`);
  }
  if (!r.b.ok) problems.push(`single edit errored: ${describeOutcome(r.b)} (expected 1 or 0 rows, never an error)`);
  const price = (await prices([v])).get(v);
  const want = batchApplied && !singleApplied ? NEW_PRICE : singleApplied && !batchApplied ? SINGLE_PRICE : null;
  if (want !== null && price !== want) problems.push(`final price ${String(price)}, expected ${want}`);
  const audits = await auditCount('entity_id = $1', [v]);
  if (audits !== 1) problems.push(`${audits} product_variant.updated audit entries, expected exactly 1`);
  return { problems, wait: r.wait };
}

/**
 * 2. overlapping batches: X = rows 1–6 (public, always), Y = rows 4–9 (`fnY`). 'staggered' starts Y first and X
 * 175 ms later (used for the descending-lock control, whose 50 ms per-row pauses put Y on row 6 but not yet row 5).
 */
async function overlappingBatches(fnY: ApplyFn, mode: PairMode | 'staggered'): Promise<Checked & { deadlock: boolean }> {
  const ids = await createVariants(9);
  const xs = ids.slice(0, 6);
  const ys = ids.slice(3, 9);
  const overlap = ids.slice(3, 6);
  const [bx, by] = [randomUUID(), randomUUID()];
  const [sa1, sa2] = await Promise.all([connectAsUser(saId), connectAsUser(saId)]);
  let r: PairResult;
  try {
    if (mode === 'staggered') {
      const pb = attempt(sa2, applySql(fnY), applyCall(sa2, fnY, ys, by).params);
      await new Promise((res) => setTimeout(res, 175));
      const pa = attempt(sa1, applySql('public.bulk_price_apply'), applyCall(sa1, 'public.bulk_price_apply', xs, bx).params);
      const [a, b] = await Promise.all([pa, pb]);
      r = { a, b, wait: 'together' };
    } else {
      r = await runPair(owner, applyCall(sa1, 'public.bulk_price_apply', xs, bx), applyCall(sa2, fnY, ys, by), mode);
    }
  } finally {
    await closeAll([sa1, sa2]);
  }
  const problems: string[] = [];
  const deadlock = isDeadlock(r.a) || isDeadlock(r.b);
  if (deadlock) problems.push('deadlock (40P01)');
  if (r.a.ok === r.b.ok) {
    problems.push(`batches: ${describeOutcome(r.a)} / ${describeOutcome(r.b)}, expected exactly one to apply`);
  } else {
    const [winner, loser, winIds, loseIds, winBatch, loseBatch] = r.a.ok
      ? [r.a, r.b, xs, ys, bx, by]
      : [r.b, r.a, ys, xs, by, bx];
    if (!(isP0001(loser, 'PRICES_CHANGED') && JSON.stringify(detailIds(loser)) === JSON.stringify(overlap))) {
      problems.push(
        `loser refused with ${describeOutcome(loser)} ${loser.ok ? '' : (loser.error.detail ?? '')}, expected PRICES_CHANGED listing rows 4–6 only`,
      );
    }
    if (winner.ok && winner.rows.filter((x) => x.changed === true).length !== 6) problems.push('winner did not change its 6 rows');
    const now = await prices(ids);
    for (const id of winIds) if (now.get(id) !== NEW_PRICE) problems.push(`winner row ${id} price ${String(now.get(id))}`);
    for (const id of loseIds.filter((x) => !winIds.includes(x))) {
      if (now.get(id) !== PRICE) problems.push(`loser-only row ${id} changed to ${String(now.get(id))}`);
    }
    if ((await batchAudit(winBatch)) !== 6) problems.push('winner batch audit entries != 6');
    if ((await batchAudit(loseBatch)) !== 0) problems.push('loser batch wrote audit entries');
  }
  return { problems, wait: r.wait, deadlock };
}

/** 3. the same batch id from two connections: one batch, one replay. */
async function sameBatchId(mode: PairMode): Promise<Checked> {
  const ids = await createVariants(3);
  const batchId = randomUUID();
  const [sa1, sa2] = await Promise.all([connectAsUser(saId), connectAsUser(saId)]);
  let r: PairResult;
  try {
    r = await runPair(
      owner,
      applyCall(sa1, 'public.bulk_price_apply', ids, batchId),
      applyCall(sa2, 'public.bulk_price_apply', ids, batchId),
      mode,
    );
  } finally {
    await closeAll([sa1, sa2]);
  }
  const problems: string[] = [];
  if (isDeadlock(r.a) || isDeadlock(r.b)) problems.push('deadlock (40P01)');
  if (!r.a.ok || !r.b.ok) {
    problems.push(`same batch id: ${describeOutcome(r.a)} / ${describeOutcome(r.b)}, expected both ok (one replay)`);
  } else {
    const replays = [r.a.rows[0]?.replayed, r.b.rows[0]?.replayed].map(Boolean).sort();
    if (replays[0] !== false || replays[1] !== true) problems.push(`replayed flags ${JSON.stringify(replays)}, expected [false,true]`);
  }
  const audits = await batchAudit(batchId);
  if (audits !== 3) problems.push(`${audits} audit entries with the batch id, expected 3 (changed count)`);
  const now = await prices(ids);
  for (const id of ids) if (now.get(id) !== NEW_PRICE) problems.push(`row ${id} price ${String(now.get(id))}, expected ${NEW_PRICE} (applied once)`);
  return { problems, wait: r.wait };
}

/** 4. batch held open on 3 active variants; receive, reserve and adjust on them must not wait on a Lock. */
async function batchVsStock(n: number): Promise<string[]> {
  const ids = await createVariants(3, true);
  for (const id of ids) {
    await owner.query(`select * from private.receive_stock_core($1, 10, 'DBM bulk race opening stock', null, null)`, [id]);
  }
  const [batch, sa, svc] = await Promise.all([connectAsUser(saId), connectAsUser(saId), connectServiceRole()]);
  const problems: string[] = [];
  try {
    await batch.query('begin');
    const held = await attempt(batch, applySql('public.bulk_price_apply'), applyCall(batch, 'public.bulk_price_apply', ids, randomUUID()).params);
    if (!held.ok) problems.push(`held batch failed: ${describeOutcome(held)}`);
    const calls: [string, PgClient, string, unknown[]][] = [
      ['receive_stock', sa, `select * from public.receive_stock($1, 1, 'DBM bulk race receipt', null, null)`, [ids[0]]],
      [
        'reserve_stock',
        svc,
        'select * from public.reserve_stock($1::jsonb, $2)',
        [JSON.stringify([{ variant_id: ids[1], quantity: 1 }]), `test:bp-${RUN}-${n}`],
      ],
      [
        'adjust_stock',
        sa,
        `select * from public.adjust_stock($1, -1, 'damaged', null, 10, $2)`,
        [ids[2], `admin-adjust:tst-bp-${RUN}-${n}`],
      ],
    ];
    for (const [name, client, sql, params] of calls) {
      const pid = await backendPid(client);
      const pending = attempt(client, sql, params);
      const state = await waitForLockOrDone(owner, pid, pending, 500);
      if (state !== 'done') problems.push(`${name} ${state} within 500 ms while the batch was open (expected done)`);
      const out = await pending;
      if (!out.ok) problems.push(`${name} failed: ${describeOutcome(out)}`);
    }
    await batch.query('commit');
  } finally {
    await batch.query('rollback').catch(() => undefined);
    await closeAll([batch, sa, svc]);
  }
  const now = await prices(ids);
  for (const id of ids) if (now.get(id) !== NEW_PRICE) problems.push(`row ${id} price ${String(now.get(id))} after commit`);
  return problems;
}

async function repeatPair(f: (mode: PairMode) => Promise<Checked>, style: Style): Promise<{ problems: string[]; waits: string[] }> {
  const problems: string[] = [];
  const waits: string[] = [];
  for (let i = 0; i < RUNS; i++) {
    const mode = modeFor(style, i);
    const r = await f(mode);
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
  saId = await createStoreAdmin(owner, `bp${RUN}`);
});

afterAll(async () => {
  if (owner) {
    await owner.query('drop schema if exists tests_nc cascade').catch(() => undefined);
    await owner.end();
  }
});

describe('bulk price races (DBM, ephemeral only)', () => {
  it(`AC-25 @writes batch vs 03a single edit on one variant: never both applied, one audit entry (×${RUNS} held)`, async () => {
    const r = await repeatPair((m) => batchVsSingle('public.bulk_price_apply', m), 'held');
    expect(r.problems).toEqual([]);
    expect(r.waits, 'the second writer must block on the variant row lock').toEqual(Array(RUNS).fill('blocked'));
  }, 120_000);

  it(`AC-25 @writes batch vs 03a single edit on one variant: never both applied, one audit entry (×${RUNS} together)`, async () => {
    const r = await repeatPair((m) => batchVsSingle('public.bulk_price_apply', m), 'together');
    expect(r.problems).toEqual([]);
  }, 120_000);

  it(`AC-25 @writes overlapping batches (rows 1–6 vs 4–9): the second gets PRICES_CHANGED for 4–6 only, no 40P01 (×${RUNS} held)`, async () => {
    const r = await repeatPair((m) => overlappingBatches('public.bulk_price_apply', m), 'held');
    expect(r.problems).toEqual([]);
    expect(r.waits, 'the second batch must block on the first batch row locks').toEqual(Array(RUNS).fill('blocked'));
  }, 120_000);

  it(`AC-25 @writes overlapping batches (rows 1–6 vs 4–9): the second gets PRICES_CHANGED for 4–6 only, no 40P01 (×${RUNS} together and staggered)`, async () => {
    const together = await repeatPair((m) => overlappingBatches('public.bulk_price_apply', m), 'together');
    const staggered: string[] = [];
    for (let i = 0; i < RUNS; i++) {
      const r = await overlappingBatches('public.bulk_price_apply', 'staggered');
      staggered.push(...r.problems.map((p) => `run ${i + 1} (staggered): ${p}`));
    }
    expect([...together.problems, ...staggered]).toEqual([]);
  }, 120_000);

  it(`AC-24 @writes the same batch id from two connections at once: one batch, the other replayed (×${RUNS} held)`, async () => {
    const r = await repeatPair(sameBatchId, 'held');
    expect(r.problems).toEqual([]);
    expect(r.waits, 'the second call must block on the batch advisory lock').toEqual(Array(RUNS).fill('blocked'));
  }, 120_000);

  it(`AC-24 @writes the same batch id from two connections at once: one batch, the other replayed (×${RUNS} together)`, async () => {
    const r = await repeatPair(sameBatchId, 'together');
    expect(r.problems).toEqual([]);
  }, 120_000);

  it(`AC-25 @writes batch held open: receive_stock, reserve_stock and adjust_stock on its variants never wait on a Lock (×${RUNS})`, async () => {
    const problems: string[] = [];
    for (let i = 0; i < RUNS; i++) problems.push(...(await batchVsStock(i)).map((p) => `run ${i + 1}: ${p}`));
    expect(problems).toEqual([]);
    const { rows } = await owner.query<{ n: number }>('select count(*)::int as n from public.stock_ledger_drift()');
    expect(rows[0].n, 'stock_ledger_drift() rows').toBe(0);
  }, 120_000);

  it('AC-25 @writes negative control: the same harness flags a batch without `for no key update` (both writes applied)', async () => {
    const r = await withControl('bulk-price-apply-no-lock.sql', () =>
      repeatPair((m) => batchVsSingle('tests_nc.bulk_price_apply', m), 'held'),
    );
    expect(
      r.problems.filter((p) => p.includes('both the batch and the single edit were applied')).length,
      'the lock-free batch must lose an update at least once in 10',
    ).toBeGreaterThan(0);
  }, 120_000);

  it('AC-25 @writes negative control: a batch locking in descending id order deadlocks against the real one', async () => {
    const deadlocks = await withControl('bulk-price-apply-desc-lock.sql', async () => {
      let n = 0;
      for (let i = 0; i < RUNS; i++) if ((await overlappingBatches('tests_nc.bulk_price_apply', 'staggered')).deadlock) n += 1;
      return n;
    });
    expect(deadlocks, 'opposite lock orders must deadlock at least once in 10 (else the harness is not overlapping)').toBeGreaterThan(0);
  }, 180_000);
});
