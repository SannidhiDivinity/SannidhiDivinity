// 03a step 5 — DBM AC-38: two reorders from the same expected order → exactly one wins. @writes: ephemeral/local only.
// Run: `npm run test:db` (CI db job, after pgTAP) or `DB_URL=<local> npx vitest run -c vitest.db.config.ts`.
//
// Contract (builder, spec Part A §4 section 7): public.reorder_product_images(product, expected, new) locks the
// product row (`for no key update`) before reading the current active order, so a second call that was built from
// the same page sees the first call's committed order and is refused with P0001 'STALE_WRITE' (→ CONFLICT, the
// page reloads the list). Both connections act as a store_admin (the function is SECURITY INVOKER, SA only).
// Rows: inactive category + product `tst-dbm-ord-<run>-…`, three active fixture images.
//
// Negative control: tests/fixtures/db/reorder-images-no-lock.sql installs tests_nc.reorder_product_images, the
// same function without the product row lock. The same harness and verdict must flag it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  attempt,
  backendPid,
  barrier,
  connectAsUser,
  createHiddenProduct,
  createStoreAdmin,
  describeOutcome,
  waitForLockOrDone,
  type Outcome,
} from '../fixtures/db/race';
import { closeAll, connectOwner, localDbUrl, runId, type PgClient } from '../fixtures/pg-local';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const RUN = runId();
const REPEATS = 5;

type Fn = 'public.reorder_product_images' | 'tests_nc.reorder_product_images';
type Race = { a: Outcome; b: Outcome; finalOrder: string[]; newOrder: string[]; wait: string };

let owner: PgClient;
let adminId: string;
let seq = 0;

/** Product with images x (10), y (20), z (30); returns product id and image ids in current order. */
async function productWithThreeImages(label: string): Promise<{ productId: string; ids: string[] }> {
  seq += 1;
  const tag = `${RUN}-${label}-${seq}`;
  const productId = await createHiddenProduct(owner, 'dbm-ord', tag);
  const { rows } = await owner.query<{ id: string }>(
    `insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order, is_active)
     select $1, 'fixtures/dbm-' || $2 || '-' || g || '.svg', 'Image ' || g, 800, 800, g * 10, true
     from generate_series(1, 3) g
     returning id`,
    [productId, tag],
  );
  const ids = (
    await owner.query<{ id: string }>(
      'select id from public.product_images where product_id = $1 and is_active order by sort_order, id',
      [productId],
    )
  ).rows.map((r) => r.id);
  expect(ids).toHaveLength(rows.length);
  return { productId, ids };
}

async function activeOrder(productId: string): Promise<string[]> {
  const { rows } = await owner.query<{ id: string }>(
    'select id from public.product_images where product_id = $1 and is_active order by sort_order, id',
    [productId],
  );
  return rows.map((r) => r.id);
}

const callSql = (fn: Fn) => `select ${fn}($1::uuid, $2::uuid[], $3::uuid[])`;

/** Both sessions send the same expected order and the same "make the last image main" order. */
async function heldRace(fn: Fn, label: string): Promise<Race> {
  const { productId, ids } = await productWithThreeImages(label);
  const newOrder = [ids[2], ids[0], ids[1]];
  const [a, b] = await Promise.all([connectAsUser(adminId), connectAsUser(adminId)]);
  try {
    const bPid = await backendPid(b);
    await a.query('begin');
    const aOut = await attempt(a, callSql(fn), [productId, ids, newOrder]);
    const bPending = attempt(b, callSql(fn), [productId, ids, newOrder]);
    const wait = await waitForLockOrDone(owner, bPid, bPending);
    await a.query(aOut.ok ? 'commit' : 'rollback');
    const bOut = await bPending;
    return { a: aOut, b: bOut, finalOrder: await activeOrder(productId), newOrder, wait };
  } finally {
    await closeAll([a, b]);
  }
}

async function togetherRace(fn: Fn, label: string): Promise<Race> {
  const { productId, ids } = await productWithThreeImages(label);
  const newOrder = [ids[2], ids[0], ids[1]];
  const [a, b] = await Promise.all([connectAsUser(adminId), connectAsUser(adminId)]);
  try {
    const { gate, open } = barrier();
    const run = async (client: PgClient) => {
      await gate;
      return attempt(client, callSql(fn), [productId, ids, newOrder]);
    };
    const pending = [run(a), run(b)];
    open();
    const [aOut, bOut] = await Promise.all(pending);
    return { a: aOut, b: bOut, finalOrder: await activeOrder(productId), newOrder, wait: 'together' };
  } finally {
    await closeAll([a, b]);
  }
}

/** Everything wrong with a race result; [] means AC-38 held. */
function verdict(r: Race): string[] {
  const problems: string[] = [];
  const outs = [r.a, r.b];
  const ok = outs.filter((o) => o.ok).length;
  const stale = outs.filter((o) => !o.ok && o.error.code === 'P0001' && o.error.message === 'STALE_WRITE').length;
  if (ok !== 1) problems.push(`${ok} reorders succeeded, expected exactly 1 (${outs.map(describeOutcome).join(', ')})`);
  if (stale !== 1) problems.push(`${stale} STALE_WRITE refusals, expected 1 (${outs.map(describeOutcome).join(', ')})`);
  if (outs.some((o) => !o.ok && o.error.code === '40P01')) problems.push('deadlock (40P01)');
  if (JSON.stringify(r.finalOrder) !== JSON.stringify(r.newOrder)) problems.push('final order is not the requested order');
  return problems;
}

beforeAll(async () => {
  localDbUrl(); // host guard first
  owner = await connectOwner();
  adminId = await createStoreAdmin(owner, `ord${RUN}`);
});

afterAll(async () => {
  if (owner) await owner.end();
});

describe('image reorder concurrency (DBM, ephemeral only)', () => {
  it.each(Array.from({ length: REPEATS }, (_, i) => i + 1))(
    'AC-38 @writes A reorders in an open transaction, B sends the same expected order: exactly one succeeds, the other STALE_WRITE (run %i of 5)',
    async (n) => {
      const r = await heldRace('public.reorder_product_images', `held${n}`);
      expect(verdict(r), `B was ${r.wait} while A held its reorder`).toEqual([]);
      expect(r.wait, 'B must wait for A (product row lock)').toBe('blocked');
    },
    30_000,
  );

  it.each(Array.from({ length: REPEATS }, (_, i) => i + 1))(
    'AC-38 @writes two reorders from the same expected order fired at once: exactly one succeeds (run %i of 5)',
    async (n) => {
      const r = await togetherRace('public.reorder_product_images', `tog${n}`);
      expect(verdict(r)).toEqual([]);
    },
    30_000,
  );

  it('AC-38 @writes negative control: the same harness flags a reorder without the product row lock', async () => {
    const sql = readFileSync(join(ROOT, 'tests/fixtures/db/reorder-images-no-lock.sql'), 'utf8');
    await owner.query(sql);
    try {
      const r = await heldRace('tests_nc.reorder_product_images', 'nc');
      expect(verdict(r).length, 'the broken function must be caught').toBeGreaterThan(0);
    } finally {
      await owner.query('drop schema if exists tests_nc cascade');
    }
  }, 30_000);
});
