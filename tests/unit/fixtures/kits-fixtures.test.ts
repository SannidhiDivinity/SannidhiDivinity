// 04a step 15 — kit e2e fixtures (spec Part C §3.2 "seedKitScenario … unit-tested in kits-fixtures.test.ts"; plan
// step 15, P8 root category, P12 E2E4A- SKUs only; zero-growth rule 1). Tester-owned: checks tests/fixtures/admin-kits.ts
// itself (host guard before any connection, run id shape, and that the invented plan obeys the guards and the hand-
// computed figures the 04a e2e specs rely on). No builder contract.
import { afterAll, describe, expect, it, vi } from 'vitest';

const connect = vi.fn();
vi.mock('pg', () => {
  class Client {
    connect = connect;
    query = vi.fn();
    end = vi.fn();
  }
  return { default: { Client }, Client };
});

import { E2E4A_ROOT, kitScenarioPlan, SCENARIO_SORT_ORDER, seedKitScenario, VARIANT_PLAN, type PlanTier } from '../../fixtures/admin-kits';
import { DEFAULT_DISCOUNT_LIMIT_BP, FIXTURE_KITS } from '../../fixtures/kits';
import { NonLocalDatabaseError } from '../../fixtures/local-db';

describe('seedKitScenario host guard (Part C §3.2; zero-growth rule 1)', () => {
  const saved = process.env.DB_URL;
  afterAll(() => {
    if (saved === undefined) delete process.env.DB_URL;
    else process.env.DB_URL = saved;
  });

  it.each([
    ['unset', undefined],
    ['hosted pooler', 'postgresql://postgres.example@aws-0-ap-south-1.pooler.supabase.com:6543/postgres'],
    ['hosted direct', 'postgresql://postgres@db.example.supabase.co:5432/postgres'],
    ['lookalike host', 'postgresql://postgres@127.0.0.1.example.test:5432/postgres'],
    ['http scheme', 'http://127.0.0.1:54322/postgres'],
  ])('Zero-growth 1 refuses %s before any connection is opened', async (_label, url) => {
    if (url === undefined) delete process.env.DB_URL;
    else process.env.DB_URL = url;
    connect.mockClear();
    await expect(seedKitScenario('run1')).rejects.toBeInstanceOf(NonLocalDatabaseError);
    expect(connect).not.toHaveBeenCalled();
  });

  it('Zero-growth 1 a local URL passes the guard; a runId outside [a-z0-9-]{1,24} is refused before connecting', async () => {
    process.env.DB_URL = 'postgresql://postgres@127.0.0.1:54322/postgres';
    const outcome = await seedKitScenario('run1').then(
      () => null,
      (e: unknown) => e,
    );
    expect(outcome).not.toBeInstanceOf(NonLocalDatabaseError);
    connect.mockClear();
    await expect(seedKitScenario('BAD RUN')).rejects.toThrow(/runId/);
    await expect(seedKitScenario('x'.repeat(25))).rejects.toThrow(/runId/);
    expect(connect).not.toHaveBeenCalled();
  });
});

describe('scenario plan (P8, P12)', () => {
  const plan = kitScenarioPlan('ab12cd34ef');

  it('P8 one shared inactive top-level root; every kit, pooja and type sorts at 9000 or later', () => {
    expect(E2E4A_ROOT.slug).toBe('e2e4a-root');
    expect(SCENARIO_SORT_ORDER).toBeGreaterThanOrEqual(9000);
  });

  it('P12 SKUs are E2E4A-<RUN>-…, ≤ 40 characters, and no recipe line uses anything else', () => {
    const skus = VARIANT_PLAN.map((v) => plan.sku(v.code));
    for (const s of skus) {
      expect(s.startsWith('E2E4A-AB12CD34EF-')).toBe(true);
      expect(s.length).toBeLessThanOrEqual(40);
    }
    const codes = new Set(VARIANT_PLAN.map((v) => v.code));
    for (const k of plan.kits) for (const t of k.tiers) for (const l of t.lines) expect(codes.has(l.code)).toBe(true);
    const fixtureSkus = new Set(FIXTURE_KITS.flatMap((k) => k.tiers.flatMap((t) => [...t.included, ...t.optional].map((l) => l.sku))));
    for (const s of skus) expect(fixtureSkus.has(s)).toBe(false);
  });

  it('Part C §3.2 names and slugs carry the run id; slugs match the 02 slug rule and never start with tst-', () => {
    const slugs = [
      plan.category.slug,
      ...plan.products.map((p) => p.slug),
      plan.types.typeOn.slug,
      plan.types.typeOff.slug,
      plan.poojas.poojaOn.slug,
      plan.poojas.poojaOff.slug,
      ...plan.kits.map((k) => k.slug),
    ];
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of slugs) {
      expect(s).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(s.startsWith('e2e4a-ab12cd34ef-')).toBe(true);
    }
    for (const k of plan.kits) expect(k.name).toContain('ab12cd34ef');
  });

  it('AC-10 (a) / (c) the plan obeys the guards: active tiers have an included item and a price within ₹1–MRP total; active kits have an active default', () => {
    for (const k of plan.kits) {
      for (const t of k.tiers) {
        if (t.isActive) {
          expect(t.lines.some((l) => l.role === 'included')).toBe(true);
          expect(t.expected.pricePaise).toBeGreaterThanOrEqual(100);
          expect(t.expected.pricePaise).toBeLessThanOrEqual(t.expected.mrpPaise);
        }
      }
      const defaults = k.tiers.filter((t) => t.isDefault);
      expect(defaults.length).toBeLessThanOrEqual(1);
      if (k.isActive) expect(defaults[0]?.isActive).toBe(true);
    }
  });

  it('AC-6 / AC-13 the hand-computed figures match an independent integer reference (limit 1500 bp)', () => {
    const v = Object.fromEntries(VARIANT_PLAN.map((x) => [x.code, x]));
    const reference = (t: PlanTier) => {
      const inc = t.lines.filter((l) => l.role === 'included');
      const items = inc.reduce((s, l) => s + v[l.code].pricePaise * l.qty, 0);
      const mrp = inc.reduce((s, l) => s + v[l.code].mrpPaise * l.qty, 0);
      let price: number;
      if (t.pricing.mode === 'fixed') price = t.pricing.fixedPaise;
      else if (t.pricing.discount === 'none') price = Math.floor(items / 100) * 100;
      else {
        const raw = items * (10000 - t.pricing.bp); // paise × 10 000
        let rounded = Math.floor((raw + 500_000) / 1_000_000) * 100; // nearest rupee, halves up
        if (rounded > items) rounded = Math.floor(items / 100) * 100; // never above the items total (D3)
        price = rounded;
      }
      const check =
        inc.length === 0
          ? null
          : price > mrp
            ? 'above_mrp_total'
            : price > items
              ? 'above_items_total'
              : (items - price) * 10000 > DEFAULT_DISCOUNT_LIMIT_BP * items
                ? 'discount_over_limit'
                : 'ok';
      return { items, mrp, price: inc.length === 0 ? 0 : price, check };
    };
    for (const k of plan.kits) {
      for (const t of k.tiers) {
        const r = reference(t);
        expect([k.key, t.key, t.expected.itemsPaise, t.expected.mrpPaise, t.expected.pricePaise, t.expected.priceCheck]).toEqual([
          k.key,
          t.key,
          r.items,
          r.mrp,
          r.price,
          r.check,
        ]);
      }
    }
  });

  it('P5 eligible = inactive, ≥ 1 included item, price ≥ ₹1, not above the MRP total; ready offers 1, dormant 2, blocked 0', () => {
    const eligible = (t: PlanTier) =>
      !t.isActive && t.lines.some((l) => l.role === 'included') && t.expected.pricePaise >= 100 && t.expected.priceCheck !== 'above_mrp_total';
    for (const k of plan.kits) for (const t of k.tiers) expect(t.expected.eligible, `${k.key}.${t.key}`).toBe(eligible(t));
    const count = (key: string) => plan.kits.find((k) => k.key === key)!.tiers.filter(eligible).length;
    expect([count('ready'), count('dormant'), count('blocked')]).toEqual([1, 2, 0]);
    expect(plan.kits.find((k) => k.key === 'dormant')!.tiers.some((t) => t.isDefault)).toBe(false);
  });

  it('Part B §12 poojaOn has 3 kits, 2 of them active; poojaOff has none and is inactive', () => {
    const on = plan.kits.filter((k) => k.pooja === 'poojaOn');
    expect([on.length, on.filter((k) => k.isActive).length]).toEqual([3, 2]);
    expect(plan.poojas.poojaOff.isActive).toBe(false);
    expect(plan.types.typeOff.isActive).toBe(false);
  });

  it('Part C §3.3 invented data: one Tamil product name, prices ≤ ₹5,000, price ≤ MRP; one inactive and one out-of-stock variant', () => {
    expect(VARIANT_PLAN.filter((x) => x.productTa !== null)).toHaveLength(1);
    for (const x of VARIANT_PLAN) {
      expect(x.pricePaise % 100).toBe(0);
      expect(x.pricePaise).toBeLessThanOrEqual(x.mrpPaise);
      expect(x.mrpPaise).toBeLessThanOrEqual(500000);
    }
    expect(VARIANT_PLAN.filter((x) => !x.isActive).map((x) => x.code)).toEqual(['OFF']);
    expect(VARIANT_PLAN.filter((x) => x.onHand === 0).map((x) => x.code)).toEqual(['LMP']);
  });
});
