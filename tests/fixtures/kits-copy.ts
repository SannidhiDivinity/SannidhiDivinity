// 04a storefront kit copy (spec Part B §3–§7, §16; Part A FR-10; plan P6, step 23). Tester-owned literal expectations:
// component, page and e2e tests import THESE strings, never the builder's en.ts values, so a wrong key or a wrong word
// fails a test (01 rule). tests/unit/i18n/messages-kits.test.ts pins that en.ts holds each one at the key named here.
//
// Key contract (src/lib/i18n/messages/en.ts, new top-level namespace `kits`; fixed by the tester so the builder makes no
// naming decision): static strings at the dotted paths of KITS_STRINGS; formatters at the paths of KITS_FORMATTERS,
// taking their placeholders in the order given. Reused 02 keys (not duplicated under kits): catalogue.viewAll
// ("View all"), catalogue.shopProducts ("Shop products"), catalogue.price.taxInclusive, catalogue.price.from,
// catalogue.stock.*, catalogue.breadcrumb.home, error.retry, error.homeAction.

/** Static storefront strings by en.ts path (Part B §16 and the state copy of §3–§7). */
export const KITS_STRINGS = {
  'kits.kitsTitle': 'Pooja Kits',
  'kits.poojasTitle': 'Poojas',
  'kits.popularKits': 'Popular Pooja Kits',
  'kits.exploreKits': 'Explore kits',
  'kits.chooseYourKit': 'Choose your kit',
  'kits.showThisKit': 'Show this kit',
  'kits.popular': 'Popular',
  'kits.whatsInTheKit': "What's in the kit",
  'kits.optionalExtras': 'Optional extras',
  'kits.optionalExtrasIntro': 'Often used with this kit. Not included in the kit price; each is sold separately.',
  'kits.kitsComingSoon': 'Kits coming soon',
  'kits.poojaTypes': 'Pooja types',
  'kits.all': 'All',
  'kits.emptyText': 'Meanwhile, browse our pooja items.',
  'kits.poojaList.intro': 'Choose a pooja to see the kits made for it.',
  'kits.poojaList.emptyTitle': 'Poojas are coming soon',
  'kits.poojaList.noTypeResultsTitle': 'No poojas of this type yet',
  'kits.poojaList.showAllPoojas': 'Show all poojas',
  'kits.poojaList.errorTitle': "We couldn't load the poojas",
  'kits.pooja.kitsEmpty': 'Kits for this pooja are coming soon.',
  'kits.pooja.seeAllKits': 'See all pooja kits',
  'kits.pooja.errorTitle': "We couldn't load this pooja",
  'kits.kitList.intro': "Everything for the pooja in one box. Choose a kit to see what's inside.",
  'kits.kitList.emptyTitle': 'Pooja kits are coming soon',
  'kits.kitList.errorTitle': "We couldn't load the kits",
  'kits.kit.tierOutOfStock': 'This kit is out of stock right now. Another kit is available above.',
  'kits.kit.allOutOfStock': 'Out of stock right now. Check back soon.',
  'kits.kit.seeOtherKits': 'See other pooja kits',
  'kits.kit.errorTitle': "We couldn't load this kit",
} as const;

/** Formatter expectations by en.ts path: [arguments, expected output] pairs. */
export const KITS_FORMATTERS: Record<string, readonly (readonly [readonly unknown[], string])[]> = {
  'kits.forPooja': [[['Ganapathy Homam'], 'For Ganapathy Homam']],
  'kits.kitsFor': [[['Ganapathy Homam'], 'Kits for Ganapathy Homam']],
  'kits.includedSummary': [
    [[12], '12 items, all included in the price'],
    [[1], '1 item, all included in the price'],
  ],
  'kits.qty': [
    [[2], 'Qty 2'],
    [[1], 'Qty 1'],
  ],
  'kits.youSave': [[['₹186', '₹1,685'], 'You save ₹186 compared with buying these items separately (₹1,685).']],
  'kits.kitCount': [
    [[3], '3 kits'],
    [[1], '1 kit'],
  ],
  'kits.poojaCount': [
    [[12], '12 poojas'],
    [[1], '1 pooja'],
  ],
  'kits.typePoojas': [[['Vratam'], 'Vratam poojas']],
  'kits.kit.tierSelected': [[['Standard', '₹716', 'In stock'], 'Standard selected. ₹716. In stock.']],
  /** A tier priced under ₹1 is announced without a price (second review 2026-12-24). */
  'kits.kit.tierSelectedNoPrice': [[['Complete', 'Out of stock'], 'Complete selected. Out of stock.']],
};

/** Copy helpers for tests (pure; mirror the formatters above). */
export const K = {
  kitsTitle: KITS_STRINGS['kits.kitsTitle'],
  poojasTitle: KITS_STRINGS['kits.poojasTitle'],
  popularKits: KITS_STRINGS['kits.popularKits'],
  exploreKits: KITS_STRINGS['kits.exploreKits'],
  chooseYourKit: KITS_STRINGS['kits.chooseYourKit'],
  showThisKit: KITS_STRINGS['kits.showThisKit'],
  popular: KITS_STRINGS['kits.popular'],
  whatsInTheKit: KITS_STRINGS['kits.whatsInTheKit'],
  optionalExtras: KITS_STRINGS['kits.optionalExtras'],
  optionalExtrasIntro: KITS_STRINGS['kits.optionalExtrasIntro'],
  kitsComingSoon: KITS_STRINGS['kits.kitsComingSoon'],
  poojaTypes: KITS_STRINGS['kits.poojaTypes'],
  all: KITS_STRINGS['kits.all'],
  emptyText: KITS_STRINGS['kits.emptyText'],
  poojaListIntro: KITS_STRINGS['kits.poojaList.intro'],
  poojaListEmptyTitle: KITS_STRINGS['kits.poojaList.emptyTitle'],
  noTypeResultsTitle: KITS_STRINGS['kits.poojaList.noTypeResultsTitle'],
  showAllPoojas: KITS_STRINGS['kits.poojaList.showAllPoojas'],
  poojaListErrorTitle: KITS_STRINGS['kits.poojaList.errorTitle'],
  poojaKitsEmpty: KITS_STRINGS['kits.pooja.kitsEmpty'],
  seeAllKits: KITS_STRINGS['kits.pooja.seeAllKits'],
  poojaErrorTitle: KITS_STRINGS['kits.pooja.errorTitle'],
  kitListIntro: KITS_STRINGS['kits.kitList.intro'],
  kitListEmptyTitle: KITS_STRINGS['kits.kitList.emptyTitle'],
  kitListErrorTitle: KITS_STRINGS['kits.kitList.errorTitle'],
  tierOutOfStock: KITS_STRINGS['kits.kit.tierOutOfStock'],
  allOutOfStock: KITS_STRINGS['kits.kit.allOutOfStock'],
  seeOtherKits: KITS_STRINGS['kits.kit.seeOtherKits'],
  kitErrorTitle: KITS_STRINGS['kits.kit.errorTitle'],
  forPooja: (p: string) => `For ${p}`,
  kitsFor: (p: string) => `Kits for ${p}`,
  includedSummary: (n: number) => `${n} ${n === 1 ? 'item' : 'items'}, all included in the price`,
  qty: (n: number) => `Qty ${n}`,
  youSave: (amount: string, total: string) => `You save ${amount} compared with buying these items separately (${total}).`,
  kitCount: (n: number) => `${n} ${n === 1 ? 'kit' : 'kits'}`,
  poojaCount: (n: number) => `${n} ${n === 1 ? 'pooja' : 'poojas'}`,
  typePoojas: (t: string) => `${t} poojas`,
  tierSelected: (tier: string, price: string, stock: string) => `${tier} selected. ${price}. ${stock}.`,
  tierSelectedNoPrice: (tier: string, stock: string) => `${tier} selected. ${stock}.`,
  /** Reused 02 strings (catalogue.*), written out here. */
  viewAll: 'View all',
  shopProducts: 'Shop products',
  taxInclusive: 'Inclusive of all taxes',
  from: 'From',
  stock: { in_stock: 'In stock', low_stock: 'Only a few left', out_of_stock: 'Out of stock' },
  /** Home offerings card text after FR-10 (catalogue.home.offerings.kitsText). */
  kitsText: 'Ready-made kits for all your poojas',
  /** Document titles (Part B §16), the layout template adds " · Sannidhi". */
  titles: {
    poojas: 'Poojas · Sannidhi',
    typePoojas: (t: string) => `${t} poojas · Sannidhi`,
    pooja: (p: string) => `${p} · Sannidhi`,
    kits: 'Pooja Kits · Sannidhi',
    kit: (k: string) => `${k} · Sannidhi`,
  },
} as const;
