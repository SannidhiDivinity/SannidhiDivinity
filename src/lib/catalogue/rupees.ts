// Rupee strings ⇄ integer paise (03a spec Part A AC-10, FR-6, §5.3). Pure; string arithmetic only, never floats.

const RUPEES = /^(\d{1,7})(?:\.(\d{1,2}))?$/;

/**
 * "1,799.50" → 179950. Commas are removed first; the rest must match /^\d{1,7}(\.\d{1,2})?$/.
 * Throws on anything else: callers validate with the Zod `Rupees` schema first, so a throw is a programming error.
 */
export function rupeesToPaise(s: string): number {
  const m = RUPEES.exec(s.replaceAll(',', ''));
  if (!m) throw new RangeError('rupeesToPaise: not a rupee amount');
  const whole = Number.parseInt(m[1] ?? '0', 10);
  const fraction = Number.parseInt((m[2] ?? '').padEnd(2, '0'), 10);
  return whole * 100 + fraction;
}

/** 4950 → "49.50", 10000 → "100". No grouping commas, no currency sign (form values, CONFLICT details). */
export function paiseToRupeesInput(p: number): string {
  if (!Number.isSafeInteger(p) || p < 0) throw new RangeError('paiseToRupeesInput: paise must be a non-negative safe integer');
  const whole = Math.floor(p / 100);
  const fraction = p % 100;
  return fraction === 0 ? String(whole) : `${whole}.${String(fraction).padStart(2, '0')}`;
}
