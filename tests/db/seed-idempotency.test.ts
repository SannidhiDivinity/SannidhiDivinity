// 02 step 7 — fixture seed is idempotent (spec AC-29, §6.1). @writes: ephemeral/local DB only.
// Runs supabase/seed.sql through `pg` (simple query protocol, so the file must be plain SQL: no psql
// meta-commands). First run makes sure the seed is loaded (CI loads it already); the second run must
// insert 0 rows and write 0 stock movements, and the ledger must still reconcile.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CATALOGUE_TABLES } from '../fixtures/catalogue';
import { connectOwner, localDbUrl, type PgClient } from '../fixtures/pg-local';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SEED = readFileSync(join(ROOT, 'supabase/seed.sql'), 'utf8');

let owner: PgClient;

// Fixture rows only: rows of other DBM tests (slugs `tst-…`) may be written concurrently and are ignored.
const SCOPED: Record<(typeof CATALOGUE_TABLES)[number], string> = {
  categories: `select count(*)::int as n from public.categories where slug not like 'tst-%'`,
  products: `select count(*)::int as n from public.products where slug not like 'tst-%'`,
  product_variants: `select count(*)::int as n from public.product_variants v
                     join public.products p on p.id = v.product_id where p.slug not like 'tst-%'`,
  product_images: `select count(*)::int as n from public.product_images i
                   join public.products p on p.id = i.product_id where p.slug not like 'tst-%'`,
  inventory_levels: `select count(*)::int as n from public.inventory_levels il
                     join public.product_variants v on v.id = il.variant_id
                     join public.products p on p.id = v.product_id where p.slug not like 'tst-%'`,
  stock_movements: `select count(*)::int as n from public.stock_movements m
                    join public.product_variants v on v.id = m.variant_id
                    join public.products p on p.id = v.product_id where p.slug not like 'tst-%'`,
};

async function counts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of CATALOGUE_TABLES) {
    const { rows } = await owner.query<{ n: number }>(SCOPED[t]);
    out[t] = rows[0].n;
  }
  return out;
}

beforeAll(async () => {
  localDbUrl();
  owner = await connectOwner();
});

afterAll(async () => {
  if (owner) await owner.end();
});

describe('fixture seed idempotency (DBM, ephemeral only)', () => {
  it('AC-29 @writes supabase/seed.sql has no psql meta-commands (it must run through any SQL client)', () => {
    expect(SEED).not.toMatch(/^\s*\\[a-zA-Z]/m);
  });

  it('AC-29 @writes running supabase/seed.sql again inserts 0 rows and writes 0 movements; drift stays 0', async () => {
    await owner.query(SEED); // ensure loaded (no-op when CI already ran it)
    const before = await counts();
    expect(before.products, 'seed loaded products').toBeGreaterThan(0);
    await owner.query(SEED);
    const after = await counts();
    expect(after).toEqual(before);
    const { rows } = await owner.query<{ n: number }>('select count(*)::int as n from public.stock_ledger_drift()');
    expect(rows[0].n).toBe(0);
  }, 60_000);
});
