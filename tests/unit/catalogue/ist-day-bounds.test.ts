// 03b step 9 — IST calendar-day bounds for the stock history date filter (spec Part A AC-10: dates are Asia/Kolkata
// calendar days, both inclusive; the service sends [from 00:00 IST, to + 1 day 00:00 IST); Part C AC-10 row).
// Contract ('@/lib/catalogue/ist-time', pure; added next to formatIstTime / formatIstDateTime, which stay unchanged):
//   istDayBounds(from?: string, to?: string): { from: string | null; to: string | null }
//     from 'YYYY-MM-DD' → that day 00:00 IST as an ISO UTC instant (…Z); to 'YYYY-MM-DD' → the NEXT day 00:00 IST
//     (exclusive end); an absent value → null. IST is UTC+05:30 all year (no DST). Either "…T18:30:00Z" or
//     "…T18:30:00.000Z" is accepted (both are ISO UTC); the instant must be exact.
import { describe, expect, it } from 'vitest';
import { formatIstDateTime, istDayBounds } from '@/lib/catalogue/ist-time';

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;

function instant(v: string | null): string | null {
  if (v === null) return null;
  expect(v).toMatch(ISO_UTC);
  return new Date(v).toISOString();
}

describe('AC-10 istDayBounds', () => {
  it('AC-10 2026-12-22 → from 2026-12-21T18:30:00Z, to (exclusive) 2026-12-22T18:30:00Z', () => {
    const b = istDayBounds('2026-12-22', '2026-12-22');
    expect(instant(b.from)).toBe('2026-12-21T18:30:00.000Z');
    expect(instant(b.to)).toBe('2026-12-22T18:30:00.000Z');
  });

  it('AC-10 absent values → null', () => {
    expect(istDayBounds()).toEqual({ from: null, to: null });
    expect(istDayBounds(undefined, undefined)).toEqual({ from: null, to: null });
    const onlyFrom = istDayBounds('2026-12-01');
    expect(instant(onlyFrom.from)).toBe('2026-11-30T18:30:00.000Z');
    expect(onlyFrom.to).toBeNull();
    const onlyTo = istDayBounds(undefined, '2026-12-01');
    expect(onlyTo.from).toBeNull();
    expect(instant(onlyTo.to)).toBe('2026-12-01T18:30:00.000Z');
  });

  it.each([
    ['2026-12-31', '2026-12-30T18:30:00.000Z', '2026-12-31T18:30:00.000Z'],
    ['2027-01-01', '2026-12-31T18:30:00.000Z', '2027-01-01T18:30:00.000Z'],
    ['2026-02-28', '2026-02-27T18:30:00.000Z', '2026-02-28T18:30:00.000Z'],
    ['2028-02-29', '2028-02-28T18:30:00.000Z', '2028-02-29T18:30:00.000Z'],
    ['2026-03-01', '2026-02-28T18:30:00.000Z', '2026-03-01T18:30:00.000Z'],
    ['2026-07-15', '2026-07-14T18:30:00.000Z', '2026-07-15T18:30:00.000Z'],
  ])('AC-10 %s → [%s, %s) across month, year and leap-day boundaries', (day, from, to) => {
    const b = istDayBounds(day, day);
    expect(instant(b.from)).toBe(from);
    expect(instant(b.to)).toBe(to);
  });

  it('AC-10 a one-day range spans exactly 24 hours; to is exclusive', () => {
    const b = istDayBounds('2026-12-22', '2026-12-22');
    expect(Date.parse(b.to ?? '') - Date.parse(b.from ?? '')).toBe(24 * 3600 * 1000);
  });

  it('AC-10 the bounds read back as midnight IST on the screen formatter', () => {
    const b = istDayBounds('2026-12-22', '2026-12-22');
    expect(formatIstDateTime(b.from ?? '')).toBe('22 Dec 2026, 12:00 am');
    expect(formatIstDateTime(b.to ?? '')).toBe('23 Dec 2026, 12:00 am');
  });
});
