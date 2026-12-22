// 02 step 4 — DBM concurrency (spec AC-23, AC-25, AC-20; Part C §3). @writes: ephemeral/local DB only.
// Run: `npm run test:db` (CI db job, after pgTAP) or `DB_URL=<local> npx vitest run -c vitest.db.config.ts`.
//
// Contract (builder): nothing new beyond spec §4 migration 2. These tests need
//   - DB_URL pointing at 127.0.0.1/localhost (checked before connecting; anything else throws),
//   - `postgres` able to `set role service_role` (true on Supabase stacks),
//   - public.reserve_stock / release_stock / stock_ledger_drift and private.receive_stock_core as in spec.
// Rows are created with unique `tst-cc-<run>` slugs and `TST-CC-<RUN>` SKUs in an INACTIVE category,
// so they never show in the storefront, in 17_fixture_contract or in hosted runs (which never run this).
//
// Negative control: tests/fixtures/db/reserve-stock-no-lock.sql installs tests_nc.reserve_stock, the
// same function without `for update`. The same harness and verdict must flag it; otherwise the 20 calls
// are not really overlapping and the AC-23 pass would be luck.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  asDbError,
  closeAll,
  connectOwner,
  connectServiceRole,
  localDbUrl,
  runId,
  type DbError,
  type PgClient,
} from '../fixtures/pg-local';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const RUN = runId();
const PARALLEL = 20;
const ON_HAND = 7;
const REPEATS = 5;
const DEADLOCK_ITERATIONS = 50;

type Outcome = { ok: true; ms: number } | { ok: false; ms: number; error: DbError };
type Level = { on_hand: number; reserved: number };
type RaceResult = { outcomes: Outcome[]; level: Level; reserveMovements: number; drift: number };

let owner: PgClient;
const timings: Record<string, unknown>[] = [];
let seq = 0;

async function createVariant(label: string, onHand: number): Promise<string> {
  seq += 1;
  const tag = `${RUN}-${label}-${seq}`;
  const { rows } = await owner.query<{ id: string }>(
    `with c as (
       insert into public.categories (slug, name, is_active) values ($1, $2, false) returning id
     ), p as (
       insert into public.products (category_id, slug, name, is_active)
       select c.id, $1, $2, true from c returning id
     )
     insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise, is_active)
     select p.id, $3, 'Test unit', 1000, 1000, true from p returning id`,
    [`tst-cc-${tag}`, `Concurrency ${tag}`, `TST-CC-${tag}`.toUpperCase().slice(0, 40)],
  );
  const id = rows[0].id;
  if (onHand > 0) {
    await owner.query(`select * from private.receive_stock_core($1, $2, 'concurrency test', null, null)`, [id, onHand]);
  }
  return id;
}

async function level(variantId: string): Promise<Level> {
  const { rows } = await owner.query<Level>(
    'select on_hand, reserved from public.inventory_levels where variant_id = $1',
    [variantId],
  );
  return rows[0];
}

async function movementCount(variantId: string, type: string): Promise<number> {
  const { rows } = await owner.query<{ n: number }>(
    'select count(*)::int as n from public.stock_movements where variant_id = $1 and movement_type = $2',
    [variantId, type],
  );
  return rows[0].n;
}

async function driftRows(): Promise<number> {
  const { rows } = await owner.query<{ n: number }>('select count(*)::int as n from public.stock_ledger_drift()');
  return rows[0].n;
}

const lines = (...items: [string, number][]) =>
  JSON.stringify(items.map(([variant_id, quantity]) => ({ variant_id, quantity })));

/**
 * 20 distinct connections, all connected and acting as service_role first; then every call is fired in the
 * same tick (barrier) so they contend for the same row lock instead of running one after another.
 */
async function race(fn: 'public.reserve_stock' | 'tests_nc.reserve_stock', label: string): Promise<RaceResult> {
  const variantId = await createVariant(label, ON_HAND);
  const clients = await Promise.all(Array.from({ length: PARALLEL }, () => connectServiceRole()));
  try {
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls = clients.map(async (client, i): Promise<Outcome> => {
      await barrier;
      const t0 = performance.now();
      try {
        await client.query(`select * from ${fn}($1::jsonb, $2)`, [lines([variantId, 1]), `test:cc-${RUN}-${label}-${i}`]);
        return { ok: true, ms: performance.now() - t0 };
      } catch (e) {
        return { ok: false, ms: performance.now() - t0, error: asDbError(e) };
      }
    });
    release();
    const outcomes = await Promise.all(calls);
    return {
      outcomes,
      level: await level(variantId),
      reserveMovements: await movementCount(variantId, 'reserve'),
      drift: await driftRows(),
    };
  } finally {
    await closeAll(clients);
  }
}

/** Everything that is wrong with a 20-way race result; [] means AC-23 holds. */
function verdict(r: RaceResult): string[] {
  const problems: string[] = [];
  const ok = r.outcomes.filter((o) => o.ok).length;
  const failed = r.outcomes.filter((o): o is Extract<Outcome, { ok: false }> => !o.ok);
  const insufficient = failed.filter((o) => o.error.code === 'P0001' && o.error.message === 'INSUFFICIENT_STOCK');
  if (ok !== ON_HAND) problems.push(`${ok} reservations succeeded, expected ${ON_HAND}`);
  if (insufficient.length !== PARALLEL - ON_HAND) {
    const other = failed.filter((o) => !insufficient.includes(o)).map((o) => `${o.error.code}:${o.error.message}`);
    problems.push(
      `${insufficient.length} INSUFFICIENT_STOCK rejections, expected ${PARALLEL - ON_HAND}; other errors: ${JSON.stringify(other)}`,
    );
  }
  if (r.level.reserved !== ON_HAND) problems.push(`final reserved ${r.level.reserved}, expected ${ON_HAND}`);
  if (r.level.on_hand !== ON_HAND) problems.push(`final on_hand ${r.level.on_hand}, expected ${ON_HAND}`);
  if (r.reserveMovements !== ON_HAND) problems.push(`${r.reserveMovements} reserve movements, expected ${ON_HAND}`);
  if (r.drift !== 0) problems.push(`stock_ledger_drift() returned ${r.drift} rows`);
  return problems;
}

beforeAll(async () => {
  localDbUrl(); // host guard first: throws for unset or non-local DB_URL, before any connection
  owner = await connectOwner();
});

afterAll(async () => {
  if (owner) await owner.end();
  mkdirSync(join(ROOT, 'test-results/db'), { recursive: true });
  writeFileSync(join(ROOT, 'test-results/db/concurrency.json'), JSON.stringify({ run: RUN, timings }, null, 2));
});

describe('stock concurrency (DBM, ephemeral only)', () => {
  it.each(Array.from({ length: REPEATS }, (_, i) => i + 1))(
    'AC-23 @writes 20 parallel 1-unit reserves on on_hand 7: exactly 7 succeed, 13 INSUFFICIENT_STOCK (run %i of 5)',
    async (n) => {
      const r = await race('public.reserve_stock', `r${n}`);
      timings.push({ case: `race-${n}`, ms: r.outcomes.map((o) => Math.round(o.ms)) });
      expect(verdict(r)).toEqual([]);
    },
    60_000,
  );

  it('AC-23 @writes opposite-order two-line reserve/release × 50 on two connections: no deadlock (40P01), ledger reconciles', async () => {
    const a = await createVariant('dla', 1000);
    const b = await createVariant('dlb', 1000);
    const [c1, c2] = await Promise.all([connectServiceRole(), connectServiceRole()]);
    const errors: DbError[] = [];
    const loop = async (client: PgClient, order: [string, string], tag: string) => {
      for (let i = 0; i < DEADLOCK_ITERATIONS; i++) {
        try {
          await client.query('select * from public.reserve_stock($1::jsonb, $2)', [
            lines([order[0], 1], [order[1], 1]),
            `test:cc-${RUN}-${tag}-res-${i}`,
          ]);
          await client.query('select * from public.release_stock($1::jsonb, $2)', [
            lines([order[1], 1], [order[0], 1]),
            `test:cc-${RUN}-${tag}-rel-${i}`,
          ]);
        } catch (e) {
          errors.push(asDbError(e));
        }
      }
    };
    const t0 = performance.now();
    try {
      await Promise.all([loop(c1, [a, b], 'ab'), loop(c2, [b, a], 'ba')]);
    } finally {
      await closeAll([c1, c2]);
    }
    timings.push({ case: 'opposite-order', ms: Math.round(performance.now() - t0) });
    expect(errors.filter((e) => e.code === '40P01'), 'deadlocks').toEqual([]);
    expect(errors).toEqual([]);
    expect(await level(a)).toEqual({ on_hand: 1000, reserved: 0 });
    expect(await level(b)).toEqual({ on_hand: 1000, reserved: 0 });
    expect(await movementCount(a, 'reserve')).toBe(DEADLOCK_ITERATIONS * 2);
    expect(await movementCount(a, 'release')).toBe(DEADLOCK_ITERATIONS * 2);
    expect(await driftRows()).toBe(0);
  }, 120_000);

  it('AC-25 @writes same idempotency key and lines from two connections at once: one movement, one replay', async () => {
    const v = await createVariant('idem', 10);
    const key = `tst-cc-${RUN}-same-key`;
    const [c1, c2] = await Promise.all([connectServiceRole(), connectServiceRole()]);
    type Row = { replayed: boolean; reserved: number };
    let results: PromiseSettledResult<Row[]>[];
    try {
      let release!: () => void;
      const barrier = new Promise<void>((resolve) => {
        release = resolve;
      });
      const call = async (client: PgClient) => {
        await barrier;
        const { rows } = await client.query<Row>('select replayed, reserved from public.reserve_stock($1::jsonb, $2, $3)', [
          lines([v, 2]),
          `test:cc-${RUN}-idem`,
          key,
        ]);
        return rows;
      };
      const p = [call(c1), call(c2)];
      release();
      results = await Promise.allSettled(p);
    } finally {
      await closeAll([c1, c2]);
    }
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    const replays = results
      .map((r) => (r as PromiseFulfilledResult<Row[]>).value[0].replayed)
      .sort();
    expect(replays).toEqual([false, true]);
    expect(await level(v)).toEqual({ on_hand: 10, reserved: 2 });
    const { rows } = await owner.query<{ n: number }>(
      'select count(*)::int as n from public.stock_movements where idempotency_key = $1',
      [key],
    );
    expect(rows[0].n).toBe(1);
  }, 60_000);

  it('AC-20 @writes after all runs, every variant reconciles with its ledger (stock_ledger_drift() = 0 rows)', async () => {
    expect(await driftRows()).toBe(0);
  });

  it('AC-23 @writes negative control: the same harness flags a reserve without row locks', async () => {
    const sql = readFileSync(join(ROOT, 'tests/fixtures/db/reserve-stock-no-lock.sql'), 'utf8');
    await owner.query(sql);
    try {
      const r = await race('tests_nc.reserve_stock', 'nc');
      timings.push({ case: 'negative-control', ms: r.outcomes.map((o) => Math.round(o.ms)) });
      const problems = verdict(r);
      expect(problems.length, 'the broken function must be caught').toBeGreaterThan(0);
    } finally {
      await owner.query('drop schema if exists tests_nc cascade');
    }
  }, 60_000);
});
