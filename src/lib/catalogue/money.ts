// Money helpers (spec Part A §5.3, FR-10, NFR-D1). Integer paise in, en-IN rupee text out. Pure.
const whole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const fractional = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "₹1,799" for whole rupees, "₹49.50" otherwise; Indian digit grouping ("₹1,00,000"). */
export function formatPaise(paise: number): string {
  return paise % 100 === 0 ? whole.format(paise / 100) : fractional.format(paise / 100);
}

/** Whole percent off MRP, floored; null when there is no discount of at least 1 %. */
export function discountPercent(pricePaise: number, mrpPaise: number): number | null {
  if (!(mrpPaise > pricePaise) || mrpPaise <= 0) return null;
  const pct = Math.floor(((mrpPaise - pricePaise) * 100) / mrpPaise);
  return pct > 0 ? pct : null;
}
