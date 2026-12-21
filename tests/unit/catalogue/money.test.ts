// 02-catalogue-inventory step 9 — money helpers (spec Part A §5.3, FR-10, NFR-D1, AC-2, AC-10, A11Y-9).
// Contract ('@/lib/catalogue/money', pure, no React, no server-only):
//   formatPaise(paise: number): string — Intl en-IN INR from integer paise; no fraction when whole rupees
//     ("₹1,799"), two digits otherwise ("₹49.50"); Indian digit grouping ("₹1,00,000").
//   discountPercent(pricePaise: number, mrpPaise: number): number | null
//     mrp > price ? Math.floor((mrp − price) × 100 / mrp) : null; a result of 0 → null (A11Y-9: shown only if ≥ 1).
import { describe, expect, it } from 'vitest';
import { discountPercent, formatPaise } from '@/lib/catalogue/money';

describe('formatPaise (FR-10, A11Y-9)', () => {
  it.each([
    [179900, '₹1,799'],
    [219900, '₹2,199'],
    [2000, '₹20'],
    [4950, '₹49.50'],
    [4905, '₹49.05'],
    [5, '₹0.05'],
    [100, '₹1'],
    [500000, '₹5,000'],
    [10000000, '₹1,00,000'],
    [1234567800, '₹1,23,45,678'],
  ])('A11Y-9 %i paise → %s', (paise, expected) => {
    expect(formatPaise(paise)).toBe(expected);
  });

  it('NFR-D1 uses the rupee sign and no space or "INR" text', () => {
    expect(formatPaise(89900)).toMatch(/^₹\d/);
    expect(formatPaise(89900)).not.toMatch(/INR|Rs/);
  });
});

describe('discountPercent (AC-10 floor rule)', () => {
  it.each([
    [179900, 219900, 18], // Kuthu Vilakku 12 inch: floor(40 000 × 100 / 219 900) = 18
    [89900, 99900, 10], // 10.01 → 10
    [4900, 6000, 18], // 18.33 → 18
    [50, 100, 50],
    [99, 100, 1],
    [1, 100, 99],
  ])('AC-10 price %i, MRP %i → %i', (price, mrp, pct) => {
    expect(discountPercent(price, mrp)).toBe(pct);
  });

  it('AC-2 MRP equal to price → null (no "% off")', () => {
    expect(discountPercent(2000, 2000)).toBeNull();
  });

  it('A11Y-9 a discount that floors to 0 → null', () => {
    expect(discountPercent(9950, 10000)).toBeNull();
  });

  it('AC-10 MRP below price (never valid data) → null, never negative', () => {
    expect(discountPercent(2000, 1000)).toBeNull();
  });
});
