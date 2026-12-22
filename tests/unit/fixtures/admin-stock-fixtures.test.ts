// 03b step 17 — stock ops fixtures (spec Part C §3; Part B §12 "Fixtures needed"; zero-growth rule 1). Tester-owned:
// checks tests/fixtures/admin-stock.ts itself (host guard before any connection, run id shape, and that the invented
// data has the shapes the 03b e2e specs rely on). No builder contract.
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

import {
  BULK_VARIANTS,
  HIST_DATES,
  histPlan,
  longNoteText,
  plusPercentRounded,
  seedBulkTooMany,
  seedStockScenario,
  STOCK_SCENARIO,
} from '../../fixtures/admin-stock';
import { NonLocalDatabaseError } from '../../fixtures/local-db';

describe('seedStockScenario / seedBulkTooMany host guard (Part C §3; zero-growth rule 1)', () => {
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
  ])('Zero-growth 1 both seeds refuse %s before any connection is opened', async (_label, url) => {
    if (url === undefined) delete process.env.DB_URL;
    else process.env.DB_URL = url;
    connect.mockClear();
    await expect(seedStockScenario('run1')).rejects.toBeInstanceOf(NonLocalDatabaseError);
    await expect(seedBulkTooMany('run1')).rejects.toBeInstanceOf(NonLocalDatabaseError);
    expect(connect).not.toHaveBeenCalled();
  });

  it('Zero-growth 1 a local URL passes the guard; a runId outside [a-z0-9-]{1,24} is refused before connecting', async () => {
    process.env.DB_URL = 'postgresql://postgres@127.0.0.1:54322/postgres';
    const outcome = await seedStockScenario('run1').then(
      () => null,
      (e: unknown) => e,
    );
    expect(outcome).not.toBeInstanceOf(NonLocalDatabaseError);
    connect.mockClear();
    await expect(seedStockScenario('BAD RUN')).rejects.toThrow(/runId/);
    await expect(seedBulkTooMany('x'.repeat(25))).rejects.toThrow(/runId/);
    expect(connect).not.toHaveBeenCalled();
  });
});

describe('HIST ledger plan (AC-8, AC-9, AC-10, A11Y-19)', () => {
  const plan = histPlan('run1');

  it('AC-8 30 rows of all four types: 8 receive, 8 reserve, 7 release, 7 adjust (2 pages of 25)', () => {
    expect(plan).toHaveLength(STOCK_SCENARIO.hist.rows);
    const count = (t: string) => plan.filter((r) => r.type === t).length;
    expect([count('receive'), count('reserve'), count('release'), count('adjust')]).toEqual([8, 8, 7, 7]);
  });

  it('AC-7 every row is valid and consistent: after-values = running sums, 0 ≤ reserved ≤ on hand, delta shape', () => {
    let onHand = 0;
    let reserved = 0;
    for (const r of plan) {
      onHand += r.onHandDelta;
      reserved += r.reservedDelta;
      expect([r.onHandAfter, r.reservedAfter]).toEqual([onHand, reserved]);
      expect(reserved).toBeGreaterThanOrEqual(0);
      expect(reserved).toBeLessThanOrEqual(onHand);
      if (r.type === 'receive') expect([r.onHandDelta, r.reservedDelta]).toEqual([r.quantity, 0]);
      if (r.type === 'reserve') expect([r.onHandDelta, r.reservedDelta]).toEqual([0, r.quantity]);
      if (r.type === 'release') expect([r.onHandDelta, r.reservedDelta]).toEqual([0, -r.quantity]);
      if (r.type === 'adjust') {
        expect(Math.abs(r.onHandDelta)).toBe(r.quantity);
        expect(r.reservedDelta).toBe(0);
        expect(r.reasonCode).toBe('count_correction');
      } else {
        expect(r.reasonCode).toBeNull();
      }
    }
    expect([onHand, reserved]).toEqual([STOCK_SCENARIO.hist.finalOnHand, STOCK_SCENARIO.hist.finalReserved]);
  });

  it('AC-10 10 rows on each of the three IST dates (10:00 IST onwards), strictly increasing times', () => {
    const istDate = (iso: string) => new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 10);
    for (const [d, date] of HIST_DATES.entries()) {
      expect(plan.filter((r) => istDate(r.createdAt) === date)).toHaveLength(10);
      const first = Date.parse(plan[d * 10].createdAt);
      expect(first).toBeGreaterThanOrEqual(Date.parse(`${date}T04:30:00Z`));
      expect(first).toBeLessThan(Date.parse(`${date}T05:30:00Z`));
    }
    for (let i = 1; i < plan.length; i++) expect(Date.parse(plan[i].createdAt)).toBeGreaterThan(Date.parse(plan[i - 1].createdAt));
  });

  it('AC-9 actors: staff rows by the SA (one former staff, one System); reserve/release by an order (one System each), never staff', () => {
    const staff = plan.filter((r) => r.type === 'receive' || r.type === 'adjust');
    const order = plan.filter((r) => r.type === 'reserve' || r.type === 'release');
    expect(staff.filter((r) => r.actor === 'former')).toHaveLength(1);
    expect(staff.filter((r) => r.actor === null)).toHaveLength(1);
    expect(staff.every((r) => r.actor === 'sa' || r.actor === 'former' || r.actor === null)).toBe(true);
    expect(order.filter((r) => r.actor === null)).toHaveLength(2);
    expect(order.every((r) => r.actor === 'customer' || r.actor === null)).toBe(true);
  });

  it('Part C §3 references match the 02 reference format; notes are 3–200 invented characters', () => {
    for (const r of plan) {
      if (r.reference !== null) expect(r.reference).toMatch(/^[a-z_]{1,30}:[A-Za-z0-9._:-]{1,100}$/);
      if (r.note !== null) expect(r.note.length).toBeGreaterThanOrEqual(3);
    }
    const note = longNoteText();
    expect(note).toHaveLength(STOCK_SCENARIO.long.noteLength);
    expect(note).toBe(note.trim());
    expect(note).toMatch(/^E2E /);
  });
});

describe('bulk price variants (AC-17–AC-21, A11Y-4)', () => {
  it('AC-17 12 variants: 2 in the sub-category, 1 inactive', () => {
    expect(BULK_VARIANTS).toHaveLength(12);
    expect(BULK_VARIANTS.filter((b) => b.product === 'gamma')).toHaveLength(2);
    expect(BULK_VARIANTS.filter((b) => !b.isActive)).toHaveLength(1);
  });

  it('AC-18 the halves-up rounding helper reproduces the spec examples', () => {
    expect(plusPercentRounded(4950, 10)).toBe(5400);
    expect(plusPercentRounded(4500, 10)).toBe(5000);
    expect(plusPercentRounded(100, 10)).toBe(100);
  });

  it('AC-20 +10 %: exactly one PRICE_ABOVE_MRP row, exactly one "No change" row, 10 changes', () => {
    const after = BULK_VARIANTS.map((b) => ({ ...b, next: plusPercentRounded(b.pricePaise, 10) }));
    const breaks = after.filter((b) => b.next > b.mrpPaise);
    const same = after.filter((b) => b.next === b.pricePaise);
    expect(breaks.map((b) => b.role)).toEqual(['mrpBreak']);
    expect(same.map((b) => b.role)).toEqual(['noChange']);
    expect(after.length - breaks.length - same.length).toBe(10);
  });

  it('Part C §3 prices are invented round values within ₹1–₹5,000 and price ≤ MRP', () => {
    for (const b of BULK_VARIANTS) {
      expect(b.pricePaise % 100).toBe(0);
      expect(b.pricePaise).toBeGreaterThanOrEqual(100);
      expect(b.mrpPaise).toBeLessThanOrEqual(500000);
      expect(b.pricePaise).toBeLessThanOrEqual(b.mrpPaise);
    }
  });
});
