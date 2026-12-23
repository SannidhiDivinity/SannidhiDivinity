// 03b copy expectations (spec Part B §1–§11, AC text first; plan "Copy keys"). Literal copies of the spec text,
// never imported from src/ (01 rule). Tester-owned. The builder puts the same strings in
// src/lib/i18n/messages/en.ts under adminInventory.* and adminCatalogue.bulkPrice.* (C18; no `adminPrices`).
// Key names are fixed only where plan "Copy keys" fixes them (checked in tests/unit/i18n/messages-stock-ops.test.ts);
// everything else must exist as a value somewhere in the namespace.

/** Part B §11 reasons (code → label) and their option hints (§4 item 3). */
export const REASONS = {
  damaged: 'Damaged',
  expired: 'Expired or spoiled',
  lost: 'Lost or missing',
  count_correction: 'Count correction',
  found: 'Found',
  returned_to_supplier: 'Returned to supplier',
  other: 'Other',
} as const;

export const REASON_HINTS = {
  countCorrectionDown: 'The shelf has fewer than the screen shows',
  countCorrectionUp: 'The shelf has more than the screen shows',
  found: 'Stock that turned up after being counted as missing',
} as const;

/** Part B §11 movement types (code → label). */
export const MOVEMENT_TYPES = {
  receive: 'Received',
  adjust: 'Adjusted',
  reserve: 'Reserved for an order',
  release: 'Released',
} as const;

/** Part B §1 inventory sub-nav. */
export const INVENTORY_SUBNAV = {
  label: 'Inventory sections',
  all: 'All variants',
  lowStock: (n: number) => `Low stock (${n})`,
  lowStockNoCount: 'Low stock',
} as const;

/** Part B §1 variant stock nav. */
export const STOCK_NAV = {
  label: (sku: string) => `Stock actions for ${sku}`,
  receive: 'Receive',
  adjust: 'Adjust',
  history: 'History',
} as const;

/** Part B §3, §6, §9 row links (visible text short, accessible name with the SKU). */
export const LINKS = {
  receive: 'Receive stock',
  receiveName: (sku: string) => `Receive stock for ${sku}`,
  adjust: 'Adjust',
  history: 'History',
  adjustName: (sku: string) => `Adjust stock for ${sku}`,
  historyName: (sku: string) => `Stock history for ${sku}`,
  changeAlert: 'Change alert level',
  changeAlertName: (sku: string) => `Change low-stock alert for ${sku}`,
} as const;

/** Part B §11 headings (h1) and document titles (AC-41 pattern; root template adds " · Sannidhi"). */
export const H1 = {
  adjust: 'Adjust stock',
  history: 'Stock history',
  lowStock: 'Low stock',
  prices: 'Bulk price update',
} as const;

export const TITLES = {
  adjust: (sku: string) => `Adjust stock · ${sku} · Admin · Sannidhi`,
  history: (sku: string) => `Stock history · ${sku} · Admin · Sannidhi`,
  lowStock: 'Low stock · Admin · Sannidhi',
  prices: 'Bulk price update · Admin · Sannidhi',
} as const;

/** The same titles as generateMetadata returns them (without the root " · Sannidhi" template). */
export const META_TITLES = {
  adjust: (sku: string) => `Adjust stock · ${sku} · Admin`,
  history: (sku: string) => `Stock history · ${sku} · Admin`,
  lowStock: 'Low stock · Admin',
  prices: 'Bulk price update · Admin',
} as const;

/** Part B §2 SignedQuantity and BeforeAfter. */
export const SIGNED = { added: 'added', removed: 'removed', minus: '\u2212' } as const;
export const BEFORE_AFTER = { changesTo: 'changes to', unchanged: '(unchanged)' } as const;

/** Part B §6 low-stock list. */
export const LOW_STOCK = {
  h1: 'Low stock',
  intro: 'Active variants at or below their low-stock alert. Out of stock first.',
  show: 'Show',
  showBoth: 'Out of stock and low stock',
  showOut: 'Out of stock only',
  showLow: 'Low stock only',
  apply: 'Apply',
  summary: (total: number, out: number, low: number) => `${total} variants: ${out} out of stock, ${low} low`,
  available: (available: number, threshold: number) => `Available ${available} · Alert at ${threshold}`,
  reservedForOrders: (n: number) => `(${n} reserved for orders)`,
  caption: 'Low-stock variants',
  emptyTitle: 'Nothing is low on stock',
  emptyText: 'Every active variant has more available than its low-stock alert.',
  seeAll: 'See all variants',
  noOutTitle: 'No variants are out of stock',
  noLowTitle: 'No variants are low on stock',
  showBothButton: 'Show both',
  errorTitle: "We couldn't load the low-stock list",
} as const;

/** Part B §7 admin home card. */
export const CARD = {
  title: 'Stock to check',
  total: (n: number) => `${n} variants`,
  split: (out: number, low: number) => `${out} out of stock · ${low} low on stock`,
  onlyLow: (n: number) => `${n} variants low on stock`,
  seeLowStock: 'See low stock',
  none: 'Nothing is low on stock.',
  goToInventory: 'Go to inventory',
  error: "We couldn't check stock levels.",
} as const;

/** Part B §4 adjust (static strings). */
export const ADJUST = {
  title: 'Adjust stock',
  change: 'Change',
  remove: 'Remove from stock',
  removeHint: 'Damaged, spoiled, lost or sent back',
  add: 'Add to stock',
  addHint: 'Found, or the count was too low',
  quantity: 'Quantity',
  reason: 'Reason',
  chooseChangeFirst: 'Choose remove or add first.',
  note: 'Note',
  noteRequired: 'Note (required)',
  noteHelper: "Required when the reason is Other. For example: 'Rain damage in the store room'. Don't enter customer details.",
  review: 'Review',
  goBack: 'Go back',
  stockAdjusted: 'Stock adjusted',
  adjustAgain: 'Adjust again',
  viewHistory: 'View stock history',
  replayed: 'This adjustment was already recorded. It was not counted twice.',
  chooseChange: 'Choose whether to remove or add stock.',
  qtyRemove: 'Enter how many to remove.',
  qtyAdd: 'Enter how many to add.',
  qtyRange: 'Enter a whole number from 1 to 100,000.',
  chooseReason: 'Choose a reason.',
  otherNote: "Add a note of at least 3 characters to explain 'Other'.",
  noteLong: 'Keep the note to 200 characters or fewer.',
  noteShort: 'Write at least 3 characters, or leave the note empty.',
  nothingRemoved: 'Nothing was removed',
  nothingChanged: 'Nothing was changed',
  unconfirmed: "We couldn't confirm the adjustment. Try again. It won't be counted twice.",
  serverError: 'Something went wrong and the stock was not changed. Please try again.',
  forbidden: "You don't have permission to adjust stock.",
  largeQuantity: "That's a large quantity. Check it before confirming.",
  tryAgain: 'Try again',
} as const;

/** Part B §5 stock history (static strings). */
export const HISTORY = {
  title: 'Stock history',
  filterLabel: 'Filter stock history',
  type: 'Type',
  allTypes: 'All types',
  dateRange: 'Date range',
  from: 'From',
  to: 'To',
  ist: 'India time (IST).',
  applyFilters: 'Apply filters',
  clearFilters: 'Clear filters',
  emptyTitle: 'No stock changes yet',
  noResultsTitle: 'No changes match these filters',
  noResultsText: 'Try another type or a wider date range.',
  errorTitle: "We couldn't load the stock history",
  order: 'Order',
  system: 'System',
  formerStaff: 'Former staff member',
  dateRangeError: "The 'To' date must be on or after the 'From' date.",
} as const;

/** Part B §8 bulk price update (static strings). */
export const BULK = {
  navLabel: 'Bulk prices',
  fromProductsLink: 'Update prices for these products',
  title: 'Bulk price update',
  chooseVariants: 'Choose variants',
  chooseChange: 'Choose the change',
  preview: 'Preview',
  pricesUpdated: 'Prices updated',
  searchHelper: 'Product name, Tamil name or SKU',
  includesSub: 'Includes its sub-categories.',
  variantStatus: 'Variant status',
  allVariants: 'All variants',
  activeOnly: 'Active only',
  inactiveOnly: 'Inactive only',
  findVariants: 'Find variants',
  over500: "That's more than 500. Narrow the search or choose a category to continue.",
  noMatchTitle: 'No variants match',
  noMatchText: 'Check the spelling, or choose another category.',
  clearSearch: 'Clear search and filters',
  changeType: 'Change type',
  byPercent: 'Change by percentage',
  byRupees: 'Change by rupees',
  setTo: 'Set to a price',
  direction: 'Direction',
  increase: 'Increase',
  decrease: 'Decrease',
  percent: 'Percentage (%)',
  amount: 'Amount (₹)',
  newPrice: 'New price (₹)',
  inclusiveTaxes: 'Inclusive of all taxes.',
  applyToMrp: 'Change MRP by the same rule',
  mrpHelper: "Leave this unticked to keep each variant's MRP. A price can't go above its MRP.",
  setKeepsMrp: "Each variant keeps its MRP. A variant whose MRP is below the new price can't take this change.",
  rounding: 'New prices are rounded to the nearest whole rupee (₹10.50 becomes ₹11).',
  previewChanges: 'Preview changes',
  willChange: 'Will change',
  noChange: 'No change',
  notIncluded: 'Not included',
  includeAll: 'Include all',
  includeNone: 'Include none',
  problemsFooter:
    "Untick these variants, tick 'Change MRP by the same rule', or change the rule and preview again. Nothing is changed until every included variant is valid.",
  staleBanner: 'The selection or the change was edited after this preview. Preview again before applying.',
  staleAnnounce: 'Preview is out of date.',
  noPricesWouldChange: 'No prices would change. Change the rule or the selection.',
  applyNewPrices: 'Apply new prices',
  applying: 'Applying…',
  buildingPreview: 'Building preview…',
  inHistory: "Each change is in its product's history.",
  startAnother: 'Start another price update',
  backToProducts: 'Back to products',
  replayed: 'This update was already applied. Nothing was changed twice.',
  noPricesChanged: 'No prices were changed',
  pricesChangedTitle: 'Prices changed since your preview',
  previewAgain: 'Preview again',
  leaveTitle: 'Leave without applying?',
  leaveBody: 'Your preview will be lost.',
} as const;

/** Part B §9 product History batch line. */
export const BATCH_LINE = (ref: string) => `Bulk price update · ref ${ref}`;

/** Part B §11 headings and nav (static ones; "Low stock ({n})", "Stock actions for {SKU}", "Step {n} of 3" are formatters). */
export const SECTION_11_STATIC = [
  'Adjust stock',
  'Stock adjusted',
  'Stock history',
  'Low stock',
  'All variants',
  'Inventory sections',
  'Receive',
  'Adjust',
  'History',
  'Stock to check',
  'Bulk prices',
  'Bulk price update',
  'Choose variants',
  'Choose the change',
  'Preview',
  'Prices updated',
] as const;
export const STEP_OF = (n: number) => `Step ${n} of 3`;

// ---- 03b steps 19–20 (spec Part B §4, §5; AC text first). Formatters are literal copies of the spec sentences.

/** Part B §4 adjust sentences with values. `{reason}` is the reason label (REASONS), never the code. */
export const ADJUST_TEXT = {
  removeUpTo: (available: number) => `You can remove up to ${available}.`,
  removeUpToReserved: (available: number, reserved: number) =>
    `You can remove up to ${available}. ${reserved} are reserved for customer orders.`,
  confirmRemoveTitle: (qty: number, sku: string) => `Remove ${qty} from ${sku}?`,
  confirmAddTitle: (qty: number, sku: string) => `Add ${qty} to ${sku}?`,
  confirmBody: (product: string, label: string, reason: string) => `${product}, ${label}. Reason: ${reason}.`,
  confirmRemove: 'Remove from stock',
  confirmAdd: 'Add to stock',
  onHandLine: 'On hand:',
  availableLine: 'Available:',
  warnOut: (sku: string) => `This leaves ${sku} out of stock. Customers will see 'Out of stock'.`,
  warnLow: (sku: string) => `This takes ${sku} to low stock.`,
  removedText: (qty: number, sku: string, reason: string, onHand: number, available: number) =>
    `${qty} removed from ${sku} (${reason}). On hand is now ${onHand}, available ${available}.`,
  addedText: (qty: number, sku: string, reason: string, onHand: number, available: number) =>
    `${qty} added to ${sku} (${reason}). On hand is now ${onHand}, available ${available}.`,
  backTo: (place: string) => `Back to ${place}`,
  errorSummary: (n: number) => `Fix ${n} problems to continue`,
  moreThanAvailable: (available: number, sku: string, onHand: number, reserved: number) =>
    `You can remove up to ${available}. ${sku} has ${onHand} on hand and ${reserved} reserved for customer orders.`,
  moreThanOnHand: (onHand: number) => `You can remove up to ${onHand}. That's all the stock on hand.`,
  belowReservedText: (sku: string, onHand: number, reserved: number, available: number) =>
    `${sku} now has ${onHand} on hand and ${reserved} reserved for customer orders, so you can remove up to ${available}. Stock may have changed since you opened this page.`,
  belowReservedNone: (sku: string, reserved: number) => `${sku} has no stock available to remove. ${reserved} are reserved for customer orders.`,
  stockChangedText: (sku: string, onHand: number, reserved: number, available: number) =>
    `${sku} now has ${onHand} on hand and ${reserved} reserved (${available} available). Someone received or adjusted it after you opened this page. Check the count, then review again.`,
  reasonCleared: (dir: 'up' | 'down') => `Reason cleared. Choose a reason for ${dir === 'up' ? 'adding' : 'removing'} stock.`,
  reasonWrongDirection: (reason: string, dir: 'up' | 'down') =>
    `'${reason}' can only be used when ${dir === 'up' ? 'adding' : 'removing'} stock.`,
  sessionEnded: 'Your session has ended. Sign in again in a new tab, then try again.',
} as const;

/** Part B §4 reason options per change, in screen order. */
export const REASONS_DOWN = ['damaged', 'expired', 'lost', 'count_correction', 'returned_to_supplier', 'other'] as const;
export const REASONS_UP = ['found', 'count_correction', 'other'] as const;
/** No-JS / server render: all seven (Part B §4 item 3). */
export const REASONS_ALL = ['damaged', 'expired', 'lost', 'count_correction', 'found', 'returned_to_supplier', 'other'] as const;

/** Part B §5 history sentences with values and column names (desktop table / card dt). */
export const HISTORY_TEXT = {
  showing: (from: number, to: number, total: number) => `Showing ${from}–${to} of ${total} ${total === 1 ? 'change' : 'changes'}`,
  caption: (sku: string) => `Stock history for ${sku}`,
  columns: ['When', 'Type', 'Change', 'After', 'Reason', 'Reference', 'By'] as const,
  afterLine: (onHand: number, reserved: number) => `On hand ${onHand} · Reserved ${reserved}`,
  emptyText: (sku: string) => `Receipts, adjustments and order holds for ${sku} will appear here.`,
  receiveStock: 'Receive stock',
  onHand: 'On hand',
  reserved: 'Reserved',
  none: 'none',
  dash: '—',
} as const;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/**
 * "22 Dec 2026, 4:05 pm" in Asia/Kolkata (UTC+05:30, no DST), computed by hand so expectations never import the
 * app's formatter (Part B ground rules, 03a §8/§9 format).
 */
export function istWhen(iso: string): string {
  const d = new Date(Date.parse(iso) + (5 * 60 + 30) * 60_000);
  const h24 = d.getUTCHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${h12}:${mm} ${h24 < 12 ? 'am' : 'pm'}`;
}

// ---- 03b steps 21–22 (spec Part B §8, §10; A11Y-9–A11Y-12; AC text first). Literal copies of the Part B sentences;
// the "rule in words" line is pinned only for Part B's own example (other wordings are the builder's, checked loosely).

/** Part B §8.2 / "Preview-time states" validation copy (keyed by field, per mode). */
export const BULK_ERRORS = {
  chooseType: 'Choose a change type.',
  chooseDirection: 'Choose increase or decrease.',
  percentUp: 'Enter a percentage from 0.1 to 100.',
  percentDown: 'Enter a percentage from 0.1 to 90.',
  wholeRupees: 'Enter whole rupees, like 50.',
  setPrice: 'Enter a price in whole rupees from ₹1 to ₹10,00,000.',
  /** The 03a generic field line; never shown for a rule field (builder open item, steps 9–14 log). */
  generic: 'This value is not valid.',
} as const;

/** Part B §8 sentences with values. */
export const BULK_TEXT = {
  stepOf: (n: number) => `Step ${n} of 3`,
  matches: (n: number) => `${n} ${n === 1 ? 'variant matches' : 'variants match'}.`,
  including: (names: readonly string[]) => `Including: ${names.join(', ')}`,
  overLimit: (n: number) =>
    `This selection has ${n} variants. A price update can include at most 500. Narrow the search or choose a category.`,
  noMatch: 'No variants match the search. Change step 1 first.',
  previewFailed: "We couldn't build the preview. Please try again.",
  errorSummary: (n: number) => `Fix ${n} problems to preview`,
  /** Part B §8.3 example, verbatim: percent, increase, 10, MRP not ticked. */
  ruleWordsExample: 'Increase price by 10%, rounded to whole rupees. MRP unchanged.',
  counts: (change: number, same: number, problems: number) =>
    `${change} ${change === 1 ? 'variant' : 'variants'} will change · ${same} already at that price (no change) · ${problems} ${problems === 1 ? 'problem' : 'problems'}`,
  caption: (n: number) => `Price changes, ${n} variants`,
  includeName: (sku: string) => `Include ${sku}`,
  apply: (n: number) => `Apply new prices to ${n} ${n === 1 ? 'variant' : 'variants'}`,
  problemsTitle: (n: number) => `${n} ${n === 1 ? "variant can't" : "variants can't"} take this change`,
  fixBeforeApply: (n: number) => `Fix ${n} ${n === 1 ? 'problem' : 'problems'} before applying.`,
  problem: (reason: string) => `Problem: ${reason}`,
  rowError: {
    PRICE_NOT_POSITIVE: (sku: string) => `${sku}: new price would be ₹0 or less`,
    PRICE_TOO_HIGH: (sku: string) => `${sku}: new price would be above ₹10,00,000`,
    MRP_TOO_HIGH: (sku: string) => `${sku}: new MRP would be above ₹10,00,000`,
    PRICE_ABOVE_MRP: (sku: string, price: string, mrp: string) => `${sku}: new price ${price} is above its MRP ${mrp}`,
  },
  /** "Show" filter announcement (Part B §8.3 example "Showing 2 rows: problems only"). */
  showing: (n: number, option: string) => `Showing ${n} ${n === 1 ? 'row' : 'rows'}: ${option.toLowerCase()}`,
  showOptions: ['All rows', 'Problems only', 'Will change', 'No change', 'Not included'] as const,
  show: 'Show',
  confirmTitle: (n: number) => `Change prices for ${n} ${n === 1 ? 'variant' : 'variants'}?`,
  together: (n: number) => `All ${n} change together, or none do.`,
  customers: 'Customers see the new prices within a minute. Past orders keep their prices.',
  inactive: (k: number) => `${k} of them are inactive, so customers won't see those yet.`,
  goBack: 'Go back',
  successText: (n: number) => `${n} variant ${n === 1 ? 'price' : 'prices'} changed in one update.`,
  reference: 'Reference',
  invalidText: (n: number) => `${n} ${n === 1 ? 'variant' : 'variants'} would break the price rules:`,
  pricesChangedText: (skus: readonly string[]) => `${skus.join(', ')} were changed by someone else after you previewed. No prices were changed.`,
  andMore: (n: number) => `and ${n} more`,
  tooMany: 'A price update can include at most 500 variants. Narrow the selection or untick some variants.',
  unconfirmed: "We couldn't confirm the price update. Try again. It won't be applied twice.",
  serverError: 'Something went wrong and no prices were changed. Please try again.',
  forbidden: "You don't have permission to change prices.",
  sessionEnded: 'Your session has ended. Sign in again in a new tab, then try again.',
  /** Builder copy (en.ts adminCatalogue.bulkPrice.errors, steps 9–14): an apply refused on a rule field / the rows. */
  invalidRule: 'Check the change and preview again.',
  selectionChanged: 'The selection is not valid any more. Preview again before applying.',
  tryAgain: 'Try again',
  /** id of the rule form's "Preview changes" submit button (focus target of Apply on a stale preview). */
  previewButtonId: 'preview-changes',
  /** id of each row's include checkbox (BatchProblems links point here). */
  includeId: (variantId: string) => `include-${variantId}`,
} as const;
