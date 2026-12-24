// 04a admin copy expectations (spec Part B §1, §2, §8–§16; Part A AC-13 "not priced yet"; plan step 15, P6).
// Literal copies of the spec text, never imported from src/ (01 rule). Tester-owned; builder never edits.
// The builder puts every string here into src/lib/i18n/messages/en.ts under `adminKits.*` at step 15 (frozen there so
// steps 18–21 never edit en.ts again). Generic words that 03a already has (Cancel, Active, Search, Display order, …)
// may be reused from `adminCatalogue.*` instead. tests/unit/i18n/messages-admin-kits.test.ts checks:
//   * a few key paths that components and pages share (KEYED below), and
//   * every other string here exists as a value (static strings) or as a formatter (templates) somewhere in the
//     namespace. FORMATTER RULE (contract): every template is a function taking its placeholders IN THE ORDER THEY
//     APPEAR IN THE SENTENCE; counts and percentages as numbers or strings as noted per entry, amounts as already
//     formatted strings ("₹1,499"). One formatter per entry below (a plural formatter covers its singular sample).
// Copy marked [tester] is not quoted by Part B and is fixed here so no builder guesses it; it is listed in the
// step 15–17 handoff for the designer to confirm.

/** Part B §1 sub-nav (fixed keys: adminKits.subnav.*). */
export const KITS_SUBNAV = {
  label: 'Kit sections',
  kits: 'Kits',
  poojas: 'Poojas',
  types: 'Pooja types',
  priceCheck: 'Price check',
  priceCheckCount: (n: number) => `Price check (${n})`,
} as const;

/** Part B §2 PriceCheckStatus (fixed keys: adminKits.priceCheckStatus.*; `limit` is the percent text, "15" / "12.5"). */
export const PRICE_CHECK_STATUS = {
  ok: 'Price check OK',
  above_mrp_total: 'Above MRP total',
  above_items_total: 'Costs more than the items',
  discount_over_limit: (limit: string) => `Discount over ${limit}%`,
  /** Part A AC-13 "not priced yet" (status null: no included item). */
  notPriced: 'Not priced yet',
} as const;

/** Part B §10.4 profit note (fixed key: adminKits.profitNote; A11Y-12: the only place "profit" may appear). */
export const PROFIT_NOTE =
  "This check compares selling prices and MRP only. It doesn't know what the items cost you, so it can't tell you whether the kit makes a profit.";

/** Part B §16 titles as generateMetadata returns them (the root template adds " · Sannidhi"). */
export const META_TITLES = {
  kits: 'Poojas & kits',
  kitNew: 'Add kit · Admin',
  kit: (kit: string) => `${kit} · Admin`,
  tierNew: (kit: string) => `Add tier · ${kit} · Admin`,
  tier: (tier: string, kit: string) => `${tier} · ${kit} · Admin`,
  priceCheck: 'Price check · Admin',
  poojas: 'Poojas · Admin',
  poojaNew: 'Add pooja · Admin',
  pooja: (pooja: string) => `${pooja} · Admin`,
  types: 'Pooja types · Admin',
} as const;

/** The same titles in the browser tab. */
export const TITLES = {
  kits: 'Poojas & kits · Sannidhi',
  kitNew: 'Add kit · Admin · Sannidhi',
  kit: (kit: string) => `${kit} · Admin · Sannidhi`,
  tierNew: (kit: string) => `Add tier · ${kit} · Admin · Sannidhi`,
  tier: (tier: string, kit: string) => `${tier} · ${kit} · Admin · Sannidhi`,
  priceCheck: 'Price check · Admin · Sannidhi',
  poojas: 'Poojas · Admin · Sannidhi',
  poojaNew: 'Add pooja · Admin · Sannidhi',
  pooja: (pooja: string) => `${pooja} · Admin · Sannidhi`,
  types: 'Pooja types · Admin · Sannidhi',
} as const;

/** h1 per page (Part B §8 "Poojas & kits", §10 "Add tier" / "{tier} · {kit}", §11–§13; [tester] "Add kit", "Add pooja"). */
export const H1 = {
  kits: 'Poojas & kits',
  kitNew: 'Add kit',
  kit: (kit: string) => kit,
  tierNew: 'Add tier',
  tier: (tier: string, kit: string) => `${tier} · ${kit}`,
  priceCheck: 'Price check',
  poojas: 'Poojas',
  poojaNew: 'Add pooja',
  pooja: (pooja: string) => pooja,
  types: 'Pooja types',
} as const;

/** Part B §8 kits list. */
export const KIT_LIST = {
  addKit: 'Add kit',
  searchKits: 'Search kits',
  searchHelper: 'Name or Tamil name',
  pooja: 'Pooja',
  allPoojas: 'All poojas',
  noPooja: 'No pooja',
  inactiveOption: (name: string) => `${name} (inactive)`,
  status: 'Status',
  all: 'All',
  active: 'Active',
  inactive: 'Inactive',
  search: 'Search',
  /** singular "of 1 kit" (review 2026-12-24) */
  showing: (from: number, to: number, total: number) => `Showing ${from}–${to} of ${total} ${total === 1 ? 'kit' : 'kits'}`,
  /** "3 tiers (2 active)"; singular [tester] */
  tiers: (total: number, active: number) => `${total} ${total === 1 ? 'tier' : 'tiers'} (${active} active)`,
  /** "₹999 – ₹2,299"; equal ends show one price [tester] */
  priceRange: (min: string, max: string) => `${min} – ${max}`,
  /** "1 tier needs attention" (§8) / "{n} tiers need attention" (§11) */
  attention: (n: number) => (n === 1 ? '1 tier needs attention' : `${n} tiers need attention`),
  caption: 'Kits',
  columns: ['Image', 'Kit', 'Pooja', 'Tiers', 'Price', 'Price check', 'Status'],
  emptyTitle: 'No kits yet',
  emptyText: 'Add your first kit. It stays hidden from the shop until you activate it. You can link it to a pooja now or later.',
  noMatchTitle: 'No kits match',
  noMatchText: 'Check the spelling, or clear the filters.',
  clearFilters: 'Clear search and filters',
  loadError: "We couldn't load kits",
} as const;

/** Part B §9 kit form, kit page, tiers list, checklist, activation. */
export const KIT = {
  kitName: 'Kit name',
  tamilName: 'Tamil name (optional)',
  slug: 'Web address name',
  slugHelper: (slug: string) => `Used in the web address: /kits/${slug}`,
  poojaOptional: 'Pooja (optional)',
  none: 'None',
  inactivePoojaHelper: 'This pooja is inactive, so the kit shows without it.',
  description: 'Description (optional)',
  descriptionHelper: 'The first lines show on the kit page; customers can read more.',
  displayOrder: 'Display order',
  createKit: 'Create kit',
  /** [tester] 03a edit button */
  saveChanges: 'Save changes',
  cancel: 'Cancel',
  created: "Kit created. It's inactive. Add a tier to set its contents and price.",
  // visibility line
  live: 'Live on the shop',
  hiddenInactive: 'Hidden: kit is inactive',
  hiddenNoTier: 'Hidden: no active tier with items',
  // sections
  shopStatus: 'Shop status',
  tiersHeading: 'Tiers',
  detailsHeading: 'Kit details',
  imageHeading: 'Image',
  shownFirst: 'Shown first',
  shownFirstHelper: 'The tier customers see first on the kit page.',
  kitImage: 'Kit image (optional)',
  // tiers list
  popular: 'Popular',
  priceFixed: (price: string) => `${price} · Fixed price`,
  pricePercent: (price: string, pct: string) => `${price} · Items total less ${pct}%`,
  /** [tester] ₹ discount and no discount */
  priceAmount: (price: string, amount: string) => `${price} · Items total less ${amount}`,
  priceNone: (price: string) => `${price} · Items total`,
  /** "12 included · 2 extras"; singular extra [tester] */
  lineCounts: (included: number, extras: number) => `${included} included · ${extras} ${extras === 1 ? 'extra' : 'extras'}`,
  canMake: (n: number) => `Can make ${n} now`,
  limitedBy: (sku: string) => `Limited by ${sku}`,
  edit: 'Edit',
  editTier: (name: string) => `Edit tier ${name}`,
  addTier: 'Add tier',
  addTierCopying: (name: string) => `Add a tier copying ${name}`,
  noTiers: 'No tiers yet. A tier is one version of the kit, like Basic or Complete, with its own contents and price.',
  // activation checklist
  checklist: 'Ready to go live',
  tierMet: '1 or more active tiers with included items',
  tierNotMet: 'Needs an active tier with at least one included item',
  goToTiers: 'Go to tiers',
  priceMet: 'Every active tier passes the price check',
  /** "{n} active tiers need a price check"; singular [tester] */
  priceNotMet: (n: number) => (n === 1 ? '1 active tier needs a price check' : `${n} active tiers need a price check`),
  seePriceCheck: 'See price check',
  stockMet: 'At least one tier is in stock',
  stockNotMet: "Every tier is out of stock: the shop will show 'Out of stock'",
  imageMet: 'Has an image',
  imageNotMet: "No image: the shop will show 'Image coming soon'",
  poojaMet: (name: string) => `Pooja '${name}' is active`,
  poojaNotMet: (name: string) => `Pooja '${name}' is inactive: the kit shows without it`,
  // activation
  /** [tester] 03a "Activate product" pattern */
  activateKit: 'Activate kit',
  deactivateKit: 'Deactivate kit',
  blocker: 'Activate a tier with at least one included item first.',
  activateTitle: (kit: string) => `Activate ${kit}?`,
  activateBody: 'It will appear on the shop within a minute.',
  /** Part B §18 UQ1; singular [tester] */
  alsoActivate: (n: number) =>
    n === 1 ? 'Also activate 1 tier that has included items and a price' : `Also activate ${n} tiers that have included items and a price`,
  activated: (kit: string) => `${kit} is active. It will show on the shop within a minute.`,
  deactivateTitle: (kit: string) => `Deactivate ${kit}?`,
  deactivateBody: 'It disappears from the shop within a minute. Nothing is deleted, and you can activate it again.',
  deactivateAlso: (pooja: string) => `It is also removed from the home page and the ${pooja} page.`,
  /** [tester] plan step 17: a tier refused during "Also activate", so the kit was not activated */
  tierRefused: (tier: string) => `${tier} couldn't be activated, so the kit was not activated.`,
  /** [tester] review 2026-12-24: a tier's token was stale (CONFLICT) during "Also activate"; the page reloads */
  tierChanged: (tier: string) =>
    `${tier} was changed after you opened this page, so the kit was not activated. We've loaded the latest version. Check it, then try again.`,
  confirmActivate: 'Activate',
  confirmDeactivate: 'Deactivate',
  // states
  enterName: 'Enter a kit name.',
  descriptionLong: 'Keep the description to 2,000 characters or fewer.',
  forbidden: "You don't have permission to change kits.",
} as const;

/** Part B §10 tier editor (frozen at step 15; used by steps 18–19). */
export const TIER = {
  tierDetails: 'Tier details',
  tierName: 'Tier name',
  tierNameHelper: 'What customers choose, like Basic, Standard or Complete.',
  slugHelper: (kit: string, slug: string) => `Used in the web address: /kits/${kit}?tier=${slug}`,
  shortDescription: 'Short description (optional)',
  shortDescriptionHelper: "One line under the tier name, like 'Essential items for a simple pooja'.",
  popularCheckbox: "Show the 'Popular' label",
  popularHelper: (tier: string) => `Only one tier can carry it. Ticking this removes it from ${tier}.`,
  contents: 'Contents',
  startWith: 'Start with the contents of',
  nothing: 'Nothing (empty tier)',
  copyOption: (tier: string, n: number) => `${tier} (${n} ${n === 1 ? 'item' : 'items'})`,
  copyHelper: 'Copies the items and quantities, not the price.',
  copy: 'Copy',
  copied: (n: number, tier: string) => `Copied ${n} ${n === 1 ? 'item' : 'items'} from ${tier}.`,
  addAnotherCopying: (tier: string) => `Add another tier copying ${tier}`,
  counter: (included: number, extras: number, total: number) =>
    `${included} included · ${extras} ${extras === 1 ? 'optional extra' : 'optional extras'} · ${total} of 40 lines`,
  atLimit: 'This tier has 40 lines, the most allowed. Remove one to add another.',
  findItems: 'Find items to add',
  findAnItem: 'Find an item',
  findHelper: 'Product name, Tamil name or SKU',
  skuLine: (sku: string) => `SKU: ${sku}`,
  add: 'Add',
  addItem: (product: string, label: string, sku: string) => `Add ${product}, ${label} (${sku})`,
  inThisTier: 'In this tier',
  itemsFound: (n: number) => `${n} ${n === 1 ? 'item' : 'items'} found`,
  noItemsMatch: (q: string) => `No items match '${q}'. Check the spelling or try the SKU.`,
  added: (item: string, n: number) => `Added ${item}. ${n} included ${n === 1 ? 'item' : 'items'}.`,
  includedHeading: 'Included in the kit price',
  optionalHeading: 'Optional extras, not in the price',
  each: (price: string, total: string, qty: number) => `${price} each · ${total} for ${qty}`,
  outOfStock: 'Out of stock',
  quantityFor: (sku: string) => `Quantity for ${sku}`,
  decrease: (sku: string) => `Decrease quantity of ${sku}`,
  increase: (sku: string) => `Increase quantity of ${sku}`,
  makeOptional: 'Make optional',
  makeIncluded: 'Make included',
  makeOptionalName: (sku: string) => `Make ${sku} an optional extra`,
  includeName: (sku: string) => `Include ${sku} in the kit price`,
  movedToOptional: (item: string) => `${item} moved to optional extras.`,
  movedToIncluded: (item: string) => `${item} moved to included items.`,
  remove: 'Remove',
  removeName: (sku: string) => `Remove ${sku} from this tier`,
  removed: (item: string) => `Removed ${item}. Not saved yet.`,
  needsJs: 'Changing the contents needs JavaScript.',
  // §10.3
  price: 'Price',
  pricing: 'Pricing',
  fixedPrice: 'Fixed price',
  fixedHint: "You type the price. It doesn't change when item prices change.",
  calculated: 'Calculated from the items',
  calculatedHint: 'Items total, less an optional discount. It follows item price changes.',
  kitPrice: 'Kit price (₹)',
  inclusive: 'Inclusive of all taxes.',
  discount: 'Discount',
  noDiscount: 'No discount',
  percentOff: 'Percentage off',
  rupeesOff: 'Rupees off',
  discountPercent: 'Discount (%)',
  discountRupees: 'Discount (₹)',
  roundingNote: 'Calculated prices are rounded to the nearest whole rupee (₹1,516.50 becomes ₹1,517).',
  // §10.4
  priceCheck: 'Price check',
  itemsTotal: 'Items total',
  itemsTotalSub: "Included items at today's selling prices",
  mrpTotal: 'MRP total',
  kitPriceLabel: 'Kit price',
  calcLine: (price: string, pct: string) => `${price}: items total less ${pct}%, rounded`,
  customersSave: 'Customers save',
  saveLine: (amount: string, pct: string) => `${amount} (${pct}% off the items total)`,
  nothing2: 'Nothing',
  resultOk: (limit: string) => `Looks right. The kit price is below the items total and the discount is within your ${limit}% limit.`,
  resultAboveItems: (x: string) => `The kit costs ${x} more than buying the items separately. Customers would be better off buying them one by one.`,
  resultAboveMrp: (x: string) => `The kit price is ${x} above the MRP total. A fixed price above the MRP total can't be saved.`,
  resultOverLimit: (p: string, limit: string) => `The discount is ${p}%, more than your ${limit}% limit. Check that this price is intended.`,
  changeLimit: 'Change the limit',
  extrasNote: 'Optional extras are not part of these totals.',
  notCheckable: 'Add an included item and a price to see the price check.',
  checking: 'Checking…',
  checkFailed: "We couldn't check the price just now. It is checked again when you save.",
  // §10.5
  createTier: 'Create tier',
  saveTier: 'Save tier',
  tierCreated: (name: string) => `Tier ${name} created. It's inactive. Activate it when the contents and price are right.`,
  tierSaved: (name: string) => `Tier ${name} saved.`,
  activateTier: 'Activate tier',
  deactivateTier: 'Deactivate tier',
  tierAboveMrp: (mrp: string) => `The kit price is above the MRP total of its items (${mrp}). Lower the price or change the items first.`,
  activateTierTitle: (tier: string) => `Activate ${tier}?`,
  activateTierBody: 'Customers can choose it once the kit is live.',
  deactivateTierTitle: (tier: string) => `Deactivate ${tier}?`,
  deactivateTierBody: "Customers can't choose it any more.",
  lastActiveTier: "This is the kit's last active tier. The kit will disappear from the shop.",
  handOver: (next: string) => `It is shown first; ${next} will be shown first instead.`,
  enterTierName: 'Enter a tier name.',
  choosePricing: 'Choose fixed or calculated pricing.',
  enterKitPrice: 'Enter the kit price in whole rupees, like 1499.',
  chooseDiscount: 'Choose a discount type.',
  percentRange: 'Enter a percentage from 0.1 to 90.',
  wholeRupees: 'Enter whole rupees, like 100.',
  quantityRange: 'Enter a whole number from 1 to 999.',
  tooManyLines: (n: number) => `A tier can have at most 40 lines. Remove ${n} to save.`,
  conflictSaved: (actor: string, time: string) => `${actor} saved this tier at ${time}, after you opened it. Your changes are not saved yet.`,
  saveFailed: "We couldn't save the tier. Please try again.",
} as const;

/** Part B §11 price check page. */
export const PRICE_CHECK = {
  intro: "Tiers whose price may need a look. Prices are checked against today's item prices, so a product price change can add a tier here.",
  discountWarning: 'Discount warning',
  limitLabel: "Warn when a kit's discount is more than (%)",
  saveLimit: 'Save limit',
  limitSaved: (n: number) => `Limit saved. ${n === 1 ? '1 tier needs' : `${n} tiers need`} attention.`,
  show: 'Show',
  allProblems: 'All problems',
  showAboveMrp: 'Above MRP total',
  showAboveItems: 'Costs more than the items',
  showOverLimit: 'Discount over the limit',
  apply: 'Apply',
  needAttention: (n: number) => (n === 1 ? '1 tier needs attention' : `${n} tiers need attention`),
  rowTitle: (kit: string, tier: string) => `${kit} · ${tier}`,
  figures: (price: string, items: string, mrp: string) => `Kit price ${price} · Items total ${items} · MRP total ${mrp}`,
  modeFixed: 'Fixed price',
  modeCalc: (pct: string) => `Calculated, ${pct}% off`,
  kitInactive: 'Kit inactive',
  tierInactive: 'Tier inactive',
  fix: 'Fix',
  fixName: (kit: string, tier: string) => `Fix price for ${kit}, ${tier}`,
  caption: 'Tiers needing a price check',
  emptyTitle: 'Every tier passes the price check',
  emptyText: 'Kits appear here when an item price change or a discount puts them outside the rules.',
  noProblem: 'No tiers have this problem.',
  showAll: 'Show all problems',
  loadError: "We couldn't load the price check",
} as const;

/** Part B §12 poojas. */
export const POOJA = {
  addPooja: 'Add pooja',
  searchPoojas: 'Search poojas',
  type: 'Type',
  noType: 'No type',
  /** "2 kits (1 active)"; singular [tester] */
  kitsCount: (total: number, active: number) => `${total} ${total === 1 ? 'kit' : 'kits'} (${active} active)`,
  emptyTitle: 'No poojas yet',
  emptyText: 'Add the poojas you make kits for, like Ganapathy Homam. Customers can browse kits by pooja.',
  poojaName: 'Pooja name',
  slugHelper: (slug: string) => `Used in the web address: /poojas/${slug}`,
  poojaType: 'Pooja type (optional)',
  manageTypes: 'Manage pooja types',
  /** [tester] 03a "Create category" pattern */
  createPooja: 'Create pooja',
  created: "Pooja created. It's inactive.",
  activatePooja: 'Activate pooja',
  deactivatePooja: 'Deactivate pooja',
  /** [tester] dialog titles, 03a pattern */
  activateTitle: (name: string) => `Activate ${name}?`,
  deactivateTitle: (name: string) => `Deactivate ${name}?`,
  /** "{n} active kits link to it. …"; singular [tester] */
  deactivateKits: (n: number) =>
    n === 1 ? '1 active kit links to it. It stays on the shop without the pooja link.' : `${n} active kits link to it. They stay on the shop without the pooja link.`,
  activateNoKits: 'No active kits yet: the pooja page will say kits are coming soon.',
  slugTaken: 'Another pooja already uses this web address.',
  imageLabel: 'Pooja image (optional)',
} as const;

/** Part B §13 pooja types. */
export const TYPES = {
  intro: 'Types group poojas on the shop, like Homam, Vratam or House pooja.',
  addAType: 'Add a type',
  typeName: 'Type name',
  addType: 'Add type',
  typeAdded: (name: string) => `Type ${name} added. It's inactive.`,
  /** "4 poojas"; singular [tester] */
  poojasCount: (n: number) => `${n} ${n === 1 ? 'pooja' : 'poojas'}`,
  edit: 'Edit',
  editType: (name: string) => `Edit type ${name}`,
  /** [tester] A11Y-15: repeated buttons name their item */
  activateType: (name: string) => `Activate type ${name}`,
  deactivateType: (name: string) => `Deactivate type ${name}`,
  activateTitle: (name: string) => `Activate ${name}?`,
  deactivateTitle: (name: string) => `Deactivate ${name}?`,
  save: 'Save',
  deactivateBody: (n: number) =>
    `Its chip disappears from the Poojas page. Its ${n === 1 ? '1 pooja stays' : `${n} poojas stay`} on the shop under All.`,
  empty: 'No pooja types yet. Add one to start grouping poojas.',
  caption: 'Pooja types',
} as const;

/** Part B §14 / Part A AC-16 "used in kits" (03a and 03b screens; adminKits or adminCatalogue). */
export const USAGE = {
  productIncluded: (n: number, list: string) =>
    `This product is included in ${n} active ${n === 1 ? 'kit' : 'kits'}: ${list}. Those tiers will show 'Out of stock' until it's active again.`,
  extraIn: (k: number) => `It is an optional extra in ${k} ${k === 1 ? 'kit' : 'kits'} and will stop showing there.`,
  usedIn: (n: number, list: string) =>
    `Used in ${n} ${n === 1 ? 'kit' : 'kits'}: ${list}. Changing the price changes calculated kit prices and can move fixed-price kits into the price check.`,
  inKits: (n: number) => `In ${n} ${n === 1 ? 'kit' : 'kits'}`,
  andMore: (n: number) => `and ${n} more`,
  /** ends with a full stop (review 2026-12-24) */
  bulkPreview: (n: number) =>
    `These prices are used in ${n} ${n === 1 ? 'kit' : 'kits'}; calculated kits will follow; fixed kits may need a price check.`,
  failed: "We couldn't check which kits use this.",
} as const;
