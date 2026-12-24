// 04a step 15 — admin kit copy, frozen in en.ts at this step (spec Part A FR-10; Part B §1, §2, §8–§16; A11Y-12 "the
// words margin and profit appear only in the profit note"; plan step 15, P6: this file covers adminKits.* only, the
// storefront kits.* copy is messages-kits.test.ts at step 23).
// Contract (src/lib/i18n/messages/en.ts, new keys only; messages-admin-catalogue / messages-stock-ops stay unchanged):
//   Fixed keys (components and pages share them):
//     adminKits.subnav.{label, kits, poojas, types, priceCheck}  strings; adminKits.subnav.priceCheckCount(n)
//     adminKits.priceCheckStatus.{ok, above_mrp_total, above_items_total, notPriced} strings;
//       adminKits.priceCheckStatus.discount_over_limit(limit: string)   (limit = percent text, "15" / "12.5")
//     adminKits.profitNote   the Part B §10.4 note, the ONLY leaf that may contain "profit"
//     adminKits.errors.*     step 11 keys (tests/unit/server/errors-kits.test.ts), unchanged here
//   Every other entry of tests/fixtures/admin-kits-copy.ts must exist under adminKits (or, for generic words 03a
//   already has, under adminCatalogue): static strings as values; templates as formatters taking their placeholders
//   in sentence order (see the fixture header). Key names other than the fixed ones are the builder's.
//   Every adminKits leaf is a non-empty trimmed string without "!" or a formatter. No adminKits leaf (string, or a
//   formatter's output) contains "margin"; "profit" appears only in adminKits.profitNote (A11Y-12).
import { describe, expect, it } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import {
  H1,
  KIT,
  KIT_LIST,
  KITS_SUBNAV,
  META_TITLES,
  POOJA,
  PRICE_CHECK,
  PRICE_CHECK_STATUS,
  PROFIT_NOTE,
  TIER,
  TYPES,
  USAGE,
} from '../../fixtures/admin-kits-copy';

type Leaf = [path: string, value: unknown];
function leaves(o: unknown, prefix = ''): Leaf[] {
  if (o !== null && typeof o === 'object' && !Array.isArray(o)) {
    return Object.entries(o).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
  }
  if (Array.isArray(o)) return o.flatMap((v, i) => leaves(v, `${prefix}[${i}]`));
  return [[prefix, o]];
}
/** Value at a dotted path, or undefined (the keys do not exist before step 15: read untyped). */
function at(path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o !== null && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), messages);
}
const fn = (path: string): ((...a: unknown[]) => unknown) => {
  const v = at(path);
  expect(typeof v, `${path} is a formatter`).toBe('function');
  return v as (...a: unknown[]) => unknown;
};
const NAMESPACES = ['adminKits', 'adminCatalogue'] as const;
const stringsIn = (path: string): Set<string> =>
  new Set(
    leaves(at(path), path)
      .map(([, v]) => v)
      .filter((v): v is string => typeof v === 'string'),
  );
const formattersIn = (path: string): ((...a: unknown[]) => unknown)[] =>
  leaves(at(path), path)
    .map(([, v]) => v)
    .filter((v): v is (...a: unknown[]) => unknown => typeof v === 'function');
const safeCall = (f: (...a: unknown[]) => unknown, args: unknown[]): unknown => {
  try {
    return f(...args);
  } catch {
    return undefined;
  }
};
/** Some formatter under adminKits (or adminCatalogue) turns `args` into `expected`. */
const hasFormatter = (args: unknown[], expected: string): boolean =>
  NAMESPACES.some((ns) => formattersIn(ns).some((f) => safeCall(f, args) === expected));
const hasString = (s: string): boolean => NAMESPACES.some((ns) => stringsIn(ns).has(s));

const staticStrings = (o: Record<string, unknown>): string[] =>
  Object.values(o).flatMap((v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []));

const STATIC = [
  ...staticStrings(KIT_LIST),
  ...staticStrings(KIT),
  ...staticStrings(TIER),
  ...staticStrings(PRICE_CHECK),
  ...staticStrings(POOJA),
  ...staticStrings(TYPES),
  ...staticStrings(USAGE),
  // h1s; "Poojas & kits" is the 01 section label (messages.admin.sections.kits), checked below
  ...staticStrings(H1).filter((s) => s !== H1.kits),
];

// Page titles (META_TITLES) are pinned per page in tests/unit/admin/kits-pages-require-role.test.ts; they may be built
// with the 03a adminCatalogue.pageTitle formatter, so no dedicated formatter is required for them here.
// [label, the fixture's formatter called with sample args] — the builder's formatter must give the same text.
type Sample = [label: string, args: unknown[], expected: string];
const sample = (label: string, f: (...a: never[]) => string, ...args: unknown[]): Sample => [label, args, (f as (...a: unknown[]) => string)(...args)];
const FORMATTERS: Sample[] = [
  sample('§8 inactive option', KIT_LIST.inactiveOption, 'Griha Pravesam'),
  sample('§8 showing', KIT_LIST.showing, 1, 25, 31),
  sample('§8 showing (1 kit)', KIT_LIST.showing, 1, 1, 1),
  sample('§8 tiers (plural)', KIT_LIST.tiers, 3, 2),
  sample('§8 tiers (singular)', KIT_LIST.tiers, 1, 1),
  sample('§8 price range', KIT_LIST.priceRange, '₹999', '₹2,299'),
  sample('§8 attention (1)', KIT_LIST.attention, 1),
  sample('§8 attention (n)', KIT_LIST.attention, 4),
  sample('§9 slug helper', KIT.slugHelper, 'ganapathy-homam-kit'),
  sample('§9 fixed price line', KIT.priceFixed, '₹1,499'),
  sample('§9 percent price line', KIT.pricePercent, '₹1,517', '10'),
  sample('§9 amount price line', KIT.priceAmount, '₹419', '₹100'),
  sample('§9 no-discount price line', KIT.priceNone, '₹244'),
  sample('§9 line counts', KIT.lineCounts, 12, 2),
  sample('§9 line counts (1 extra)', KIT.lineCounts, 1, 1),
  sample('§9 can make', KIT.canMake, 4),
  sample('§9 limited by', KIT.limitedBy, 'SAM-COPRA-2PC'),
  sample('§9 edit tier', KIT.editTier, 'Basic'),
  sample('§9 add tier copying', KIT.addTierCopying, 'Basic'),
  sample('§9 price not met (1)', KIT.priceNotMet, 1),
  sample('§9 price not met (n)', KIT.priceNotMet, 2),
  sample('§9 pooja met', KIT.poojaMet, 'Ganapathy Homam'),
  sample('§9 pooja not met', KIT.poojaNotMet, 'Ganapathy Homam'),
  sample('§9 activate title', KIT.activateTitle, 'Ganapathy Homam Kit'),
  sample('§9 also activate (1)', KIT.alsoActivate, 1),
  sample('§9 also activate (n)', KIT.alsoActivate, 2),
  sample('§9 activated toast', KIT.activated, 'Ganapathy Homam Kit'),
  sample('§9 deactivate title', KIT.deactivateTitle, 'Ganapathy Homam Kit'),
  sample('§9 deactivate also', KIT.deactivateAlso, 'Ganapathy Homam'),
  sample('§9 tier refused', KIT.tierRefused, 'Standard'),
  sample('§9 tier changed (CONFLICT during "Also activate")', KIT.tierChanged, 'Standard'),
  sample('§10.1 slug helper', TIER.slugHelper, 'ganapathy-homam-kit', 'standard'),
  sample('§10.1 popular helper', TIER.popularHelper, 'Standard'),
  sample('§10.2 copy option', TIER.copyOption, 'Basic', 10),
  sample('§10.2 copy option (1 item)', TIER.copyOption, 'Basic', 1),
  sample('§10.2 copied', TIER.copied, 10, 'Basic'),
  sample('§10.2 copied (1 item)', TIER.copied, 1, 'Basic'),
  sample('§10.5 add another copying', TIER.addAnotherCopying, 'Basic'),
  sample('§10.2 counter', TIER.counter, 12, 2, 14),
  sample('§10.2 counter (1 extra)', TIER.counter, 12, 1, 13),
  sample('§10.2 sku line', TIER.skuLine, 'SAM-CAMPHOR-10G'),
  sample('§10.2 add item', TIER.addItem, 'Camphor tablets', '50 g', 'SAM-CAMPHOR-50G'),
  sample('§10.2 items found', TIER.itemsFound, 8),
  sample('§10.2 items found (1)', TIER.itemsFound, 1),
  sample('§10.2 no items match', TIER.noItemsMatch, 'kumkum'),
  sample('§10.2 added', TIER.added, 'Camphor tablets, 50 g', 8),
  sample('§10.2 added (1 included item)', TIER.added, 'Camphor tablets, 50 g', 1),
  sample('§10.2 each', TIER.each, '₹55', '₹110', 2),
  sample('§10.2 quantity for', TIER.quantityFor, 'SAM-CAMPHOR-10G'),
  sample('§10.2 decrease', TIER.decrease, 'SAM-CAMPHOR-10G'),
  sample('§10.2 increase', TIER.increase, 'SAM-CAMPHOR-10G'),
  sample('§10.2 make optional name', TIER.makeOptionalName, 'SAM-CAMPHOR-10G'),
  sample('§10.2 include name', TIER.includeName, 'SAM-CAMPHOR-10G'),
  sample('§10.2 moved to optional', TIER.movedToOptional, 'Camphor tablets'),
  sample('§10.2 moved to included', TIER.movedToIncluded, 'Camphor tablets'),
  sample('§10.2 remove name', TIER.removeName, 'SAM-CAMPHOR-10G'),
  sample('§10.2 removed', TIER.removed, 'Camphor tablets'),
  sample('§10.4 calculated line', TIER.calcLine, '₹1,517', '10'),
  sample('§10.4 save line', TIER.saveLine, '₹186', '11'),
  sample('§10.4 ok', TIER.resultOk, '15'),
  sample('§10.4 above items', TIER.resultAboveItems, '₹51'),
  sample('§10.4 above MRP', TIER.resultAboveMrp, '₹51'),
  sample('§10.4 over limit', TIER.resultOverLimit, '20', '15'),
  sample('§10.5 created', TIER.tierCreated, 'Basic'),
  sample('§10.5 saved', TIER.tierSaved, 'Basic'),
  sample('§10.5 above MRP (activate)', TIER.tierAboveMrp, '₹1,920'),
  sample('§10.5 activate tier title', TIER.activateTierTitle, 'Basic'),
  sample('§10.5 deactivate tier title', TIER.deactivateTierTitle, 'Basic'),
  sample('§10.5 hand over', TIER.handOver, 'Basic'),
  sample('§10.5 too many lines', TIER.tooManyLines, 2),
  sample('§10.5 conflict', TIER.conflictSaved, 'Another admin', '10:42'),
  sample('§11 limit saved', PRICE_CHECK.limitSaved, 3),
  sample('§11 limit saved (1)', PRICE_CHECK.limitSaved, 1),
  sample('§11 need attention', PRICE_CHECK.needAttention, 3),
  sample('§11 need attention (1)', PRICE_CHECK.needAttention, 1),
  sample('§11 row title', PRICE_CHECK.rowTitle, 'Ganapathy Homam Kit', 'Complete'),
  sample('§11 figures', PRICE_CHECK.figures, '₹2,499', '₹2,310', '₹2,450'),
  sample('§11 calculated mode', PRICE_CHECK.modeCalc, '25'),
  sample('§11 fix name', PRICE_CHECK.fixName, 'Ganapathy Homam Kit', 'Complete'),
  sample('§12 kits count (plural)', POOJA.kitsCount, 2, 1),
  sample('§12 kits count (singular)', POOJA.kitsCount, 1, 1),
  sample('§12 slug helper', POOJA.slugHelper, 'ganapathy-homam'),
  sample('§12 activate title', POOJA.activateTitle, 'Ganapathy Homam'),
  sample('§12 deactivate title', POOJA.deactivateTitle, 'Ganapathy Homam'),
  sample('§12 deactivate kits (n)', POOJA.deactivateKits, 2),
  sample('§12 deactivate kits (1)', POOJA.deactivateKits, 1),
  sample('§13 type added', TYPES.typeAdded, 'Homam'),
  sample('§13 poojas count (n)', TYPES.poojasCount, 4),
  sample('§13 poojas count (1)', TYPES.poojasCount, 1),
  sample('§13 edit type', TYPES.editType, 'Homam'),
  sample('§13 activate type', TYPES.activateType, 'Homam'),
  sample('§13 deactivate type', TYPES.deactivateType, 'Homam'),
  sample('§13 activate title', TYPES.activateTitle, 'Homam'),
  sample('§13 deactivate title', TYPES.deactivateTitle, 'Homam'),
  sample('§13 deactivate body', TYPES.deactivateBody, 4),
  sample('§13 deactivate body (1 pooja)', TYPES.deactivateBody, 1),
  sample('§14 product included', USAGE.productIncluded, 2, 'Ganapathy Homam Kit (Standard, Complete)'),
  sample('§14 product included (1 kit)', USAGE.productIncluded, 1, 'Ganapathy Homam Kit (Standard)'),
  sample('§14 optional extra in', USAGE.extraIn, 1),
  sample('§14 optional extra in (n)', USAGE.extraIn, 3),
  sample('§14 used in', USAGE.usedIn, 2, 'Ganapathy Homam Kit (Basic), Navagraha Shanti Kit (Standard)'),
  sample('§14 used in (1 kit)', USAGE.usedIn, 1, 'Ganapathy Homam Kit (Basic)'),
  sample('§14 in n kits', USAGE.inKits, 2),
  sample('§14 in 1 kit', USAGE.inKits, 1),
  sample('§14 and n more', USAGE.andMore, 3),
  sample('AC-16 bulk preview', USAGE.bulkPreview, 4),
  sample('AC-16 bulk preview (1 kit)', USAGE.bulkPreview, 1),
];

describe('Part B §1 / §2 fixed keys (shared by components and pages)', () => {
  it('Part B §1 adminKits.subnav', () => {
    expect(at('adminKits.subnav.label')).toBe(KITS_SUBNAV.label);
    expect(at('adminKits.subnav.kits')).toBe(KITS_SUBNAV.kits);
    expect(at('adminKits.subnav.poojas')).toBe(KITS_SUBNAV.poojas);
    expect(at('adminKits.subnav.types')).toBe(KITS_SUBNAV.types);
    expect(at('adminKits.subnav.priceCheck')).toBe(KITS_SUBNAV.priceCheck);
    expect(fn('adminKits.subnav.priceCheckCount')(3)).toBe(KITS_SUBNAV.priceCheckCount(3));
    expect(fn('adminKits.subnav.priceCheckCount')(12)).toBe(KITS_SUBNAV.priceCheckCount(12));
  });

  it('Part B §2 adminKits.priceCheckStatus (one label per Part A AC-13 status, and null)', () => {
    expect(at('adminKits.priceCheckStatus.ok')).toBe(PRICE_CHECK_STATUS.ok);
    expect(at('adminKits.priceCheckStatus.above_mrp_total')).toBe(PRICE_CHECK_STATUS.above_mrp_total);
    expect(at('adminKits.priceCheckStatus.above_items_total')).toBe(PRICE_CHECK_STATUS.above_items_total);
    expect(fn('adminKits.priceCheckStatus.discount_over_limit')('15')).toBe(PRICE_CHECK_STATUS.discount_over_limit('15'));
    expect(fn('adminKits.priceCheckStatus.discount_over_limit')('12.5')).toBe(PRICE_CHECK_STATUS.discount_over_limit('12.5'));
    expect(at('adminKits.priceCheckStatus.notPriced')).toBe(PRICE_CHECK_STATUS.notPriced);
  });

  it('A11Y-12 adminKits.profitNote is the Part B §10.4 note', () => {
    expect(at('adminKits.profitNote')).toBe(PROFIT_NOTE);
  });

  it('Part B §16 the /admin/kits title stays the section label "Poojas & kits" (admin-shell.spec.ts)', () => {
    expect(messages.admin.sections.kits).toBe(META_TITLES.kits);
  });
});

describe('FR-10 every Part B §8–§14 static string exists (adminKits, or a generic adminCatalogue word)', () => {
  it.each([...new Set(STATIC)])('"%s"', (s) => {
    expect(hasString(s)).toBe(true);
  });
});

describe('FR-10 every Part B §8–§16 template exists as a formatter (placeholders in sentence order)', () => {
  it.each(FORMATTERS)('%s → "%s"', (_label, args, expected) => {
    expect(hasFormatter(args, expected), `no formatter gives "${expected}" for ${JSON.stringify(args)}`).toBe(true);
  });

  it('Part B §16 "Price check · Admin" style titles go through the shared 03a page-title formatter', () => {
    expect(fn('adminCatalogue.pageTitle')('Add kit')).toBe(META_TITLES.kitNew);
    expect(fn('adminCatalogue.pageTitle')('Pooja types')).toBe(META_TITLES.types);
  });
});

describe('Part B §0 plurals: no adminKits formatter writes "1 <plural noun>" (review 2026-12-24)', () => {
  // Every adminKits formatter is called with the count 1 in each position (other positions a word), and with all
  // positions 1. A count of one is never followed by a plural noun, directly or after one adjective
  // ("1 kits", "1 active tiers", "1 included items", "1 optional extras"); "1 or more" and "1 of 40" are not counts.
  const ONE_PLURAL = /(?<![\d.,])1 (?:[a-z]+ )?(?:kits|tiers|poojas|items|extras|lines|variants|products)\b/;
  const ARGS: unknown[][] = [[1, 1, 1], [1, 'X', 'Y'], ['X', 1, 'Y'], ['X', 'Y', 1], [1, 'X', 1], ['X', 1, 1], [1, 1, 'X']];
  it('no adminKits formatter output says "1 kits", "1 tiers", "1 poojas", "1 items" …', () => {
    const fns = leaves(at('adminKits'), 'adminKits').filter(([, v]) => typeof v === 'function') as [string, (...a: unknown[]) => unknown][];
    expect(fns.length).toBeGreaterThan(20);
    const bad = fns.flatMap(([path, f]) =>
      ARGS.map((a) => safeCall(f, a))
        .filter((o): o is string => typeof o === 'string' && ONE_PLURAL.test(o))
        .map((o) => `${path}: ${o}`),
    );
    expect([...new Set(bad)]).toEqual([]);
  });

  it('the guard is not vacuous', () => {
    expect(ONE_PLURAL.test('In 1 kits')).toBe(true);
    expect(ONE_PLURAL.test('Its 1 poojas stay')).toBe(true);
    expect(ONE_PLURAL.test('1 active tiers need a price check')).toBe(true);
    expect(ONE_PLURAL.test('1 or more active tiers with included items')).toBe(false);
    expect(ONE_PLURAL.test('2 of 40 lines')).toBe(false);
    expect(ONE_PLURAL.test('In 1 kit')).toBe(false);
  });

  it('AC-16 the bulk price preview note ends with a full stop', () => {
    const outs = formattersIn('adminKits').map((f) => safeCall(f, [4])).filter((o): o is string => typeof o === 'string' && o.startsWith('These prices are used in'));
    expect(outs).toEqual([USAGE.bulkPreview(4)]);
    expect(USAGE.bulkPreview(4).endsWith('.')).toBe(true);
  });
});

describe('A11Y-12 "margin" never, "profit" only in the profit note', () => {
  const kitLeaves = (): Leaf[] => leaves(at('adminKits'), 'adminKits');
  const ARG_SETS: unknown[][] = [['X', 'Y', 'Z'], [1, 2, 3], ['15', '12.5', '₹100']];
  const outputs = (): [string, string][] =>
    kitLeaves().flatMap(([path, v]) => {
      if (typeof v === 'string') return [[path, v] as [string, string]];
      if (typeof v === 'function') {
        return ARG_SETS.map((args) => safeCall(v as (...a: unknown[]) => unknown, args))
          .filter((o): o is string => typeof o === 'string')
          .map((o) => [path, o] as [string, string]);
      }
      return [];
    });

  it('A11Y-12 adminKits exists and has copy', () => {
    expect(kitLeaves().length).toBeGreaterThan(100);
  });

  it('A11Y-12 no adminKits text says "margin"', () => {
    expect(outputs().filter(([, s]) => /margin/i.test(s)).map(([p]) => p)).toEqual([]);
  });

  it('A11Y-12 "profit" appears only in adminKits.profitNote', () => {
    const hits = [...new Set(outputs().filter(([, s]) => /profit/i.test(s)).map(([p]) => p))];
    expect(hits).toEqual(['adminKits.profitNote']);
  });

  it('A11Y-12 the guard is not vacuous (fixture sanity)', () => {
    expect(/profit/i.test(PROFIT_NOTE)).toBe(true);
    expect(/margin/i.test('Kit margin')).toBe(true);
  });
});

describe('FR-10 leaf hygiene', () => {
  it('FR-10 every adminKits leaf is a non-empty trimmed string without "!", or a formatter', () => {
    const ls = leaves(at('adminKits'), 'adminKits');
    expect(ls.length).toBeGreaterThan(0);
    const bad = ls.filter(([, v]) => !(typeof v === 'function' || (typeof v === 'string' && v.length > 0 && v === v.trim() && !v.includes('!'))));
    expect(bad.map(([p]) => p)).toEqual([]);
  });

  it('FR-10 no adminKits label is a "Delete" control (Part B §0: nothing is deleted)', () => {
    const ls = leaves(at('adminKits'), 'adminKits').filter(([, v]) => typeof v === 'string') as [string, string][];
    expect(ls.filter(([, v]) => /^delete\b/i.test(v)).map(([p]) => p)).toEqual([]);
  });
});
