// A kit price is shown only from ₹1 (spec: a sellable tier is priced ₹1–MRP total). Below that only an out-of-stock
// tier whose price has drifted can reach the shop; it shows its stock text with no price (review 2026-12-24).
export const MIN_SHOWN_KIT_PRICE_PAISE = 100;

/** True when the kit price may be shown to customers (₹1 or more). */
export function isShownKitPrice(pricePaise: number): boolean {
  return pricePaise >= MIN_SHOWN_KIT_PRICE_PAISE;
}
