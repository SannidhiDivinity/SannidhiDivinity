// 03a step 7 — rupee strings ⇄ integer paise (spec Part A AC-10, FR-6, §5.3; Part C AC-10 row; A11Y-18).
// Contract ('@/lib/catalogue/rupees', pure, no imports from server code):
//   rupeesToPaise(s: string): number
//     Removes every ',' first, then requires /^\d{1,7}(\.\d{1,2})?$/ (no sign, no exponent, no spaces inside,
//     no leading/trailing '.'); converts by STRING parsing (whole part × 100 + fraction padded to 2 digits),
//     never via parseFloat / Number(s) * 100. Anything else throws (any Error); callers validate with the Zod
//     `Rupees` schema first, so a throw means a programming error, never a user error.
//   paiseToRupeesInput(p: number): string
//     For form inputs and CONFLICT details (AC-34 "money as rupee strings"): plain digits, no grouping commas,
//     no "₹"; whole rupees when p % 100 === 0 ("100"), else exactly two decimals ("49.50", "0.01").
//     Throws for a negative, non-integer or non-safe-integer p.
//   Round trip: rupeesToPaise(paiseToRupeesInput(p)) === p for every valid p (0 … 999 999 999).
import { describe, expect, it } from 'vitest';
import { paiseToRupeesInput, rupeesToPaise } from '@/lib/catalogue/rupees';

describe('rupeesToPaise (AC-10, FR-6)', () => {
  it.each([
    ['49.5', 4950],
    ['49.50', 4950],
    ['49', 4900],
    ['0.01', 1],
    ['0.1', 10],
    ['0', 0],
    ['007', 700],
    ['1799.50', 179950],
    ['9999999.99', 999_999_999],
    ['1000000', 100_000_000],
  ])('AC-10 %s → %i paise', (s, paise) => {
    expect(rupeesToPaise(s)).toBe(paise);
  });

  // values where a float path (Number(s) * 100, truncated) is off by one paisa
  it.each([
    ['0.29', 29],
    ['1.10', 110],
    ['1.15', 115],
    ['4.35', 435],
    ['0.57', 57],
    ['8.2', 820],
    ['9.95', 995],
    ['1234567.89', 123_456_789],
  ])('FR-6 no floating point: %s → %i exactly', (s, paise) => {
    const got = rupeesToPaise(s);
    expect(got).toBe(paise);
    expect(Number.isInteger(got)).toBe(true);
  });

  it.each([
    ['1,799.50', 179950],
    ['1,00,000', 10_000_000],
    ['10,00,000', 100_000_000],
    ['1,799', 179900],
  ])('AC-10 / A11Y-18 commas are removed first: %s → %i', (s, paise) => {
    expect(rupeesToPaise(s)).toBe(paise);
  });

  it.each([
    ['17.999'],
    ['abc'],
    [','],
    [',,'],
    [''],
    ['.5'],
    ['5.'],
    ['-1'],
    ['+1'],
    ['1e3'],
    ['1 000'],
    ['12345678'],
    ['१२'],
    ['0x10'],
    ['Infinity'],
    ['NaN'],
  ])('AC-10 %j is invalid and throws', (s) => {
    expect(() => rupeesToPaise(s)).toThrow();
  });
});

describe('paiseToRupeesInput (AC-34 rupee strings, form values)', () => {
  it.each([
    [4950, '49.50'],
    [179950, '1799.50'],
    [10000, '100'],
    [100_000_000, '1000000'],
    [1, '0.01'],
    [10, '0.10'],
    [0, '0'],
    [999_999_999, '9999999.99'],
    [123_456_789, '1234567.89'],
  ])('%i paise → %j', (p, s) => {
    expect(paiseToRupeesInput(p)).toBe(s);
  });

  it.each([[-1], [1.5], [Number.NaN], [Number.MAX_SAFE_INTEGER + 2]])('%d throws', (p) => {
    expect(() => paiseToRupeesInput(p)).toThrow();
  });

  it('round-trips every paise value through the input string', () => {
    const samples = [0, 1, 9, 10, 11, 99, 100, 101, 4950, 179950, 100_000_000, 999_999_998, 999_999_999];
    for (let p = 0; p < 2000; p += 7) samples.push(p * 1_013);
    for (const p of samples) expect(rupeesToPaise(paiseToRupeesInput(p)), String(p)).toBe(p);
  });

  it('never emits grouping commas or a currency sign', () => {
    expect(paiseToRupeesInput(123_456_789)).not.toMatch(/[,₹\s]/);
  });
});
