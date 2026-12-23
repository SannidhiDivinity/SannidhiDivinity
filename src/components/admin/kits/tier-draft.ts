// Tier editor draft helpers (04a spec Part A AC-4, AC-6, FR-6; Part B §10.2–§10.5). Pure: input checks and the form
// fields shared by the save (saveTierAction) and the live price check (previewTierAction). Nothing here computes a
// price, total or status; the server prices every draft (Part B §0).
import type { PricingDraft } from './pricing-fields';
import type { RecipeLine } from './recipe-editor';

const WHOLE = /^\d{1,9}$/;
const PERCENT = /^\d{1,2}(\.\d)?$/;

/** Whole rupees ≥ 1, commas allowed ("1,499"); null when not. */
export function wholeRupees(raw: string): number | null {
  const s = raw.trim().replaceAll(',', '');
  if (!WHOLE.test(s)) return null;
  const n = Number(s);
  return n >= 1 ? n : null;
}

/** Percent 0.1–90 with at most one decimal (as basis points); null when not. */
export function percentBp(raw: string): number | null {
  const s = raw.trim();
  if (!PERCENT.test(s)) return null;
  const [whole, tenth = '0'] = s.split('.');
  const bp = Number(whole) * 100 + Number(tenth) * 10;
  return bp >= 10 && bp <= 9000 ? bp : null;
}

/** A line quantity: a whole number 1–999. */
export function validQuantity(raw: string): boolean {
  const s = raw.trim();
  return /^\d{1,3}$/.test(s) && Number(s) >= 1;
}

export function pricingComplete(p: PricingDraft): boolean {
  if (p.mode === 'fixed') return wholeRupees(p.fixedPrice) !== null;
  if (p.mode !== 'calculated') return false;
  if (p.discountType === 'none') return true;
  if (p.discountType === 'percent') return percentBp(p.discountValue) !== null;
  if (p.discountType === 'amount') return wholeRupees(p.discountValue) !== null;
  return false;
}

/** Included lines in their order, then optional extras (the display and submit order). */
export function displayOrder<T extends Pick<RecipeLine, 'role'>>(lines: readonly T[]): T[] {
  return [...lines.filter((l) => l.role === 'included'), ...lines.filter((l) => l.role === 'optional')];
}

export const lineKey = (l: Pick<RecipeLine, 'variantId' | 'role'>) => `${l.variantId}:${l.role}`;

/** The pricing fields as the actions read them: only the chosen mode's fields. */
export function pricingFields(p: PricingDraft): [string, string][] {
  const out: [string, string][] = [['pricingMode', p.mode]];
  if (p.mode === 'fixed') out.push(['fixedPrice', p.fixedPrice]);
  else if (p.mode === 'calculated') {
    out.push(['discountType', p.discountType]);
    if (p.discountType === 'percent' || p.discountType === 'amount') out.push(['discountValue', p.discountValue]);
  }
  return out;
}

/** lineVariantId / lineRole / lineQuantity / lineSeenPrice / lineSeenMrp per line, in display order. */
export function lineFields(lines: readonly RecipeLine[]): [string, string][] {
  const out: [string, string][] = [];
  for (const l of displayOrder(lines)) {
    out.push(['lineVariantId', l.variantId], ['lineRole', l.role], ['lineQuantity', l.quantity], ['lineSeenPrice', String(l.pricePaise)], ['lineSeenMrp', String(l.mrpPaise)]);
  }
  return out;
}
