// Display helpers for the admin kit screens. Formatting only: every amount and percentage comes from the server
// (basis points and paise as Postgres computed them); nothing here computes a price, total or stock figure.
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import type { AdminTier } from '@/server/services/admin-kits';

/** Basis points as percent text with at most one decimal, integer maths only: 1500 → "15", 1250 → "12.5", 10 → "0.1". */
export function percentText(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const tenth = Math.trunc((bp % 100) / 10);
  return tenth === 0 ? String(whole) : `${whole}.${tenth}`;
}

/**
 * Basis points as percent text rounded UP to one decimal, for "more than the limit" messages, so an over-limit
 * discount never reads as equal to or below the limit: 1508 → "15.1", 1697 → "17", 1510 → "15.1". Non-negative bp.
 */
export function percentTextUp(bp: number): string {
  return percentText(Math.ceil(bp / 10) * 10);
}

/** "₹999 – ₹2,299", or one price when both ends are equal; null when nothing is priced. */
export function priceRangeText(min: number | null, max: number | null): string | null {
  if (min === null || max === null) return null;
  return min === max ? formatPaise(min) : messages.adminKits.list.priceRange(formatPaise(min), formatPaise(max));
}

/** Part B §9 tiers list: "₹1,499 · Fixed price" / "₹1,517 · Items total less 10%"; null when the tier has no price. */
export function tierPriceLine(tier: Pick<AdminTier, 'pricePaise' | 'pricingMode' | 'discountType' | 'discountValue'>): string | null {
  if (tier.pricePaise === null) return null;
  const k = messages.adminKits.kit;
  const price = formatPaise(tier.pricePaise);
  if (tier.pricingMode === 'fixed') return k.priceFixed(price);
  if (tier.discountType === 'percent') return k.pricePercent(price, percentText(tier.discountValue));
  if (tier.discountType === 'amount') return k.priceAmount(price, formatPaise(tier.discountValue));
  return k.priceNone(price);
}
