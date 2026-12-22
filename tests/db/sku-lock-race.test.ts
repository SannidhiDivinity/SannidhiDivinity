// 03a step 5 — DBM AC-35 (D9): the SKU lock holds against a concurrent FIRST receipt. @writes: ephemeral/local only.
// Run: `npm run test:db` (CI db job, after pgTAP) or `DB_URL=<local> npx vitest run -c vitest.db.config.ts`.
//
// Contract (builder, spec Part A §4 section 3c + note): trigger product_variants_sku_lock refuses a SKU change with
// P0001 'SKU_LOCKED' once ANY stock_movements row exists for the variant. No extra lock is taken: the SKU change
// (unique, so key, column) locks the variant row FOR UPDATE and the receipt's movement insert needs FOR KEY SHARE on
// the same row (FK), so the two serialise, and the trigger's query sees a movement committed while it waited.
// Pass = never "SKU changed although a movement already existed" (checked with server clock_timestamp(): when both
// succeed, the SKU update must have happened before the receipt finished), never 40P01, exactly one movement.
// A = receive_stock as service_role (the app calls it as SA/IO; the lock path is the same); B = SKU UPDATE as owner
// (the trigger applies to every caller). Rows: inactive category/product `tst-dbm-sku-<run>-…`, SKUs TST-DBM-….
//
// Negative control (Part C §5): tests/fixtures/db/sku-lock-on-hand.sql swaps in a lock that reads
// inventory_levels.on_hand > 0 instead of movement existence; on a received-then-zero variant the same harness
// must flag it. on_hand is forced to 0 with the stock-function switch and restored to the ledger value afterwards,
// so stock_ledger_drift() is clean again before tests/db/stock-concurrency runs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  attempt,
  backendPid,
  barrier,
  createHiddenProduct,
  describeOutcome,
  waitForLockOrDone,
  type Outcome,
} from '../fixtures/db/race';
import { closeAll, connectOwner, connectServiceRole, localDbUrl, runId, type PgClient } from '../fixtures/pg-local';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const RUN = runId();
const REPEATS = 5;

type Clock = { t: string }; // server clock_timestamp() in epoch microseconds
type Race = {
  a: Outcome<Clock>;
  b: Outcome<Clock>;
  priorMovements: number;
  movements: number;
  skuChanged: boolean;
  wait: string;
};
type Mode = 'a-held' | 'b-held' | 'together';

let owner: PgClient;
let seq = 0;

async function freshVariant(label: string): Promise<{ id: string; sku: string }> {
  seq += 1;
  const tag = `${RUN}-${label}-${seq}`;
  const productId = await createHiddenProduct(owner, 'dbm-sku', tag);
  const sku = `TST-DBM-${tag}`.toUpperCase().slice(0, 36);
  const { rows } = await owner.query<{ id: string }>(
    `insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise, is_active)
     values ($1, $2, 'Race unit', 1000, 1000, false) returning id`,
    [productId, sku],
  );
  return { id: rows[0].id, sku };
}

/** Received 4 units, then on_hand forced back to 0 (stands in for 03b's adjust-out): movement exists, stock 0. */
async function receivedThenZeroVariant(label: string): Promise<{ id: string; sku: string }> {
  const v = await freshVariant(label);
  await owner.query(`select * from private.receive_stock_core($1, 4, 'DBM received then zero', null, null)`, [v.id]);
  await owner.query('begin');
  await owner.query(`select set_config('sannidhi.stock_write', 'on', true)`);
  await owner.query('update public.inventory_levels set on_hand = 0, reserved = 0 where variant_id = $1', [v.id]);
  await owner.query('commit');
  return v;
}

/** Put on_hand back to what the ledger says, so stock_ledger_drift() stays empty for later DBM files. */
async function reconcile(variantId: string): Promise<void> {
  await owner.query('begin');
  await owner.query(`select set_config('sannidhi.stock_write', 'on', true)`);
  await owner.query(
    `update public.inventory_levels il
        set on_hand = coalesce((select sum(m.on_hand_delta) from public.stock_movements m where m.variant_id = il.variant_id), 0),
            reserved = coalesce((select sum(m.reserved_delta) from public.stock_movements m where m.variant_id = il.variant_id), 0)
      where il.variant_id = $1`,
    [variantId],
  );
  await owner.query('commit');
}

async function movementCount(variantId: string): Promise<number> {
  const { rows } = await owner.query<{ n: number }>(
    'select count(*)::int as n from public.stock_movements where variant_id = $1',
    [variantId],
  );
  return rows[0].n;
}

const receiveSql = `select (extract(epoch from clock_timestamp()) * 1000000)::bigint::text as t
                      from public.receive_stock($1, 1, 'DBM sku race', null, null)`;
const skuSql = `update public.product_variants set sku = $2 where id = $1 returning (extract(epoch from clock_timestamp()) * 1000000)::bigint::text as t`;

async function race(v: { id: string; sku: string }, mode: Mode): Promise<Race> {
  const priorMovements = await movementCount(v.id);
  const newSku = `${v.sku}-N`;
  const [a, b] = await Promise.all([connectServiceRole(), connectOwner()]);
  let aOut: Outcome<Clock>;
  let bOut: Outcome<Clock>;
  let wait = mode as string;
  try {
    if (mode === 'a-held') {
      const bPid = await backendPid(b);
      await a.query('begin');
      aOut = await attempt<Clock>(a, receiveSql, [v.id]);
      const bPending = attempt<Clock>(b, skuSql, [v.id, newSku]);
      wait = await waitForLockOrDone(owner, bPid, bPending);
      await a.query(aOut.ok ? 'commit' : 'rollback');
      bOut = await bPending;
    } else if (mode === 'b-held') {
      const aPid = await backendPid(a);
      await b.query('begin');
      bOut = await attempt<Clock>(b, skuSql, [v.id, newSku]);
      const aPending = attempt<Clock>(a, receiveSql, [v.id]);
      wait = bOut.ok ? await waitForLockOrDone(owner, aPid, aPending) : 'b-refused';
      await b.query(bOut.ok ? 'commit' : 'rollback');
      aOut = await aPending;
    } else {
      const { gate, open } = barrier();
      const pa = (async () => {
        await gate;
        return attempt<Clock>(a, receiveSql, [v.id]);
      })();
      const pb = (async () => {
        await gate;
        return attempt<Clock>(b, skuSql, [v.id, newSku]);
      })();
      open();
      [aOut, bOut] = await Promise.all([pa, pb]);
    }
  } finally {
    await closeAll([a, b]);
  }
  const { rows } = await owner.query<{ sku: string }>('select sku from public.product_variants where id = $1', [v.id]);
  return { a: aOut, b: bOut, priorMovements, movements: await movementCount(v.id), skuChanged: rows[0].sku !== v.sku, wait };
}

/** Everything wrong with a race result; [] means AC-35 held. */
function verdict(r: Race): string[] {
  const problems: string[] = [];
  const outs = [r.a, r.b];
  if (outs.some((o) => !o.ok && o.error.code === '40P01')) problems.push('deadlock (40P01)');
  if (!r.a.ok) problems.push(`the receipt failed: ${describeOutcome(r.a)}`);
  if (r.movements !== r.priorMovements + 1) problems.push(`${r.movements - r.priorMovements} new movements, expected 1`);
  if (r.b.ok) {
    if (!r.skuChanged) problems.push('the SKU update reported success but the SKU is unchanged');
    if (r.priorMovements > 0) problems.push('SKU changed although the variant already had a stock movement');
    else if (r.a.ok && !(BigInt(r.b.rows[0].t) < BigInt(r.a.rows[0].t))) {
      problems.push(`SKU changed after the first movement (sku update ${r.b.rows[0].t}, receipt ${r.a.rows[0].t})`);
    }
  } else {
    if (!(r.b.error.code === 'P0001' && r.b.error.message === 'SKU_LOCKED')) {
      problems.push(`SKU update refused with ${describeOutcome(r.b)}, expected SKU_LOCKED`);
    }
    if (r.skuChanged) problems.push('the SKU update was refused but the SKU changed');
  }
  return problems;
}

beforeAll(async () => {
  localDbUrl(); // host guard first
  owner = await connectOwner();
});

afterAll(async () => {
  if (owner) await owner.end();
});

describe('SKU lock vs first receipt (DBM, ephemeral only)', () => {
  it.each(Array.from({ length: REPEATS }, (_, i) => i + 1))(
    'AC-35 @writes fresh variant, first receipt held open while the SKU changes: the SKU change waits and is refused (SKU_LOCKED) (run %i of 5)',
    async (n) => {
      const r = await race(await freshVariant(`ah${n}`), 'a-held');
      expect(verdict(r), `SKU update was ${r.wait} while the receipt was open`).toEqual([]);
      expect(r.b.ok, 'the SKU change must be refused once the first receipt commits').toBe(false);
      expect(r.wait, 'the SKU change must wait for the receipt (variant row lock)').toBe('blocked');
    },
    30_000,
  );

  it.each(Array.from({ length: REPEATS }, (_, i) => i + 1))(
    'AC-35 @writes fresh variant, SKU change held open while the first receipt runs: the receipt waits, both succeed in that order (run %i of 5)',
    async (n) => {
      const r = await race(await freshVariant(`bh${n}`), 'b-held');
      expect(verdict(r)).toEqual([]);
      expect(r.b.ok && r.skuChanged, 'a SKU change before the first movement is allowed').toBe(true);
    },
    30_000,
  );

  it.each(Array.from({ length: REPEATS }, (_, i) => i + 1))(
    'AC-35 @writes fresh variant, first receipt and SKU change fired at once: never "SKU changed after a movement", never 40P01 (run %i of 5)',
    async (n) => {
      const r = await race(await freshVariant(`tg${n}`), 'together');
      expect(verdict(r)).toEqual([]);
    },
    30_000,
  );

  it('AC-35 @writes received-then-zero variant: a SKU change racing a second receipt is refused (SKU_LOCKED)', async () => {
    const v = await receivedThenZeroVariant('zero');
    try {
      const r = await race(v, 'b-held');
      expect(verdict(r)).toEqual([]);
      expect(r.b.ok).toBe(false);
    } finally {
      await reconcile(v.id);
    }
  }, 30_000);

  it('AC-35 @writes negative control: the same harness flags a lock that reads on_hand instead of movement existence', async () => {
    const sql = readFileSync(join(ROOT, 'tests/fixtures/db/sku-lock-on-hand.sql'), 'utf8');
    const v = await receivedThenZeroVariant('nc');
    try {
      await owner.query(sql);
      const r = await race(v, 'b-held');
      expect(verdict(r).length, 'the broken lock must be caught').toBeGreaterThan(0);
    } finally {
      for (const stmt of [
        'drop trigger if exists tests_nc_product_variants_sku_lock on public.product_variants',
        'alter table public.product_variants enable trigger product_variants_sku_lock',
        'drop schema if exists tests_nc cascade',
      ]) {
        await owner.query(stmt).catch(() => undefined);
      }
      await reconcile(v.id);
    }
  }, 30_000);

  it('AC-20 @writes after all runs, every variant reconciles with its ledger (stock_ledger_drift() = 0 rows)', async () => {
    const { rows } = await owner.query<{ n: number }>('select count(*)::int as n from public.stock_ledger_drift()');
    expect(rows[0].n).toBe(0);
  });
});
