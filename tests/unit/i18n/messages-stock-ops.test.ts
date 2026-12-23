// 03b step 16 — stock ops and bulk price copy (spec Part A FR-8, FR-10, FR-11, C12, C18; Part B §3–§11; A11Y-18
// reasons and movement types come from catalogue keys; plan "Copy keys").
// Contract (src/lib/i18n/messages/en.ts, new keys only; tests/unit/i18n/messages-admin-catalogue.test.ts unchanged):
//   Fixed keys (plan "Copy keys"; checked by path here):
//     adminInventory.reasons.<code>              7 codes → Part B §11 labels
//     adminInventory.reasonHints.{countCorrectionDown,countCorrectionUp,found}
//     adminInventory.movementTypes.<type>        receive, adjust, reserve, release → Part B §11 labels
//     adminInventory.subnav.{label, all, lowStock(n), lowStockNoCount}
//     adminInventory.stockNav.{label(sku), receive, adjust, history}
//     adminInventory.links.{adjust, history, adjustName(sku), historyName(sku), changeAlert, changeAlertName(sku)}
//     adminInventory.{adjust, history, lowStock, card}  objects (leaves = Part B §4–§7 text; leaf names builder's)
//     adminInventory.errors.{reasonCode, reasonWrongDirection(reason, allowedDir), belowReserved, stockChanged,
//       dateRange}  (step 10 names, kept)
//     adminCatalogue.bulkPrice.{navLabel, fromProductsLink, title} strings; .{steps, rule, preview, rowResult,
//       rowErrors, confirm, success, errors} objects; rowErrors.{PRICE_NOT_POSITIVE, PRICE_TOO_HIGH, MRP_TOO_HIGH,
//       PRICE_ABOVE_MRP} strings or formatters; errors.* = the step 10 leaves (chooseType, …), Part B §8 text
//     adminCatalogue.history.batchLine(ref) → "Bulk price update · ref {ref}" (§9)
//   Every other Part B static string listed in tests/fixtures/admin-stock-copy.ts must exist as a value in the
//   namespace (§3–§7: adminInventory, or an existing adminCatalogue value reused, e.g. "Former staff member";
//   §8: adminCatalogue). No `adminPrices` and no `inventory` namespace.
//   Every leaf in the new subtrees is a non-empty trimmed string or a formatter.
import { describe, expect, it } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import {
  ADJUST,
  BATCH_LINE,
  BULK,
  CARD,
  HISTORY,
  INVENTORY_SUBNAV,
  LINKS,
  LOW_STOCK,
  MOVEMENT_TYPES,
  REASON_HINTS,
  REASONS,
  SECTION_11_STATIC,
  STEP_OF,
  STOCK_NAV,
} from '../../fixtures/admin-stock-copy';

type Leaf = [path: string, value: unknown];
function leaves(o: unknown, prefix = ''): Leaf[] {
  if (o !== null && typeof o === 'object' && !Array.isArray(o)) {
    return Object.entries(o).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
  }
  if (Array.isArray(o)) return o.flatMap((v, i) => leaves(v, `${prefix}[${i}]`));
  return [[prefix, o]];
}
/** Value at a dotted path, or undefined (the keys may not exist yet: read untyped). */
function at(path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o !== null && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), messages);
}
const fn = (path: string): ((...a: unknown[]) => unknown) => {
  const v = at(path);
  expect(typeof v, `${path} is a formatter`).toBe('function');
  return v as (...a: unknown[]) => unknown;
};
const stringsIn = (path: string): Set<string> =>
  new Set(
    leaves(at(path), path)
      .map(([, v]) => v)
      .filter((v): v is string => typeof v === 'string'),
  );

const INVENTORY_STATIC = [
  ...Object.values(ADJUST),
  ...Object.values(HISTORY),
  ...(Object.values(LOW_STOCK) as unknown[]).filter((v): v is string => typeof v === 'string'),
  ...(Object.values(CARD) as unknown[]).filter((v): v is string => typeof v === 'string'),
  LINKS.receive,
  LINKS.adjust,
  LINKS.history,
  LINKS.changeAlert,
];
const BULK_STATIC = Object.values(BULK);

describe('FR-8 / C12 reasons and movement types keyed by code (A11Y-18)', () => {
  it.each(Object.entries(REASONS))('FR-8 adminInventory.reasons.%s = "%s"', (code, label) => {
    expect(at(`adminInventory.reasons.${code}`)).toBe(label);
  });

  it('FR-8 adminInventory.reasons has exactly the 7 codes', () => {
    expect(Object.keys((at('adminInventory.reasons') ?? {}) as object).sort()).toEqual(Object.keys(REASONS).sort());
  });

  it.each(Object.entries(REASON_HINTS))('Part B §4 adminInventory.reasonHints.%s = "%s"', (key, text) => {
    expect(at(`adminInventory.reasonHints.${key}`)).toBe(text);
  });

  it.each(Object.entries(MOVEMENT_TYPES))('C12 adminInventory.movementTypes.%s = "%s"', (type, label) => {
    expect(at(`adminInventory.movementTypes.${type}`)).toBe(label);
  });

  it('C12 adminInventory.movementTypes has exactly the 4 types', () => {
    expect(Object.keys((at('adminInventory.movementTypes') ?? {}) as object).sort()).toEqual(Object.keys(MOVEMENT_TYPES).sort());
  });
});

describe('FR-10 navigation and link copy (fixed keys)', () => {
  it('Part B §1 adminInventory.subnav', () => {
    expect(at('adminInventory.subnav.label')).toBe(INVENTORY_SUBNAV.label);
    expect(at('adminInventory.subnav.all')).toBe(INVENTORY_SUBNAV.all);
    expect(fn('adminInventory.subnav.lowStock')(12)).toBe(INVENTORY_SUBNAV.lowStock(12));
    expect(fn('adminInventory.subnav.lowStock')(0)).toBe(INVENTORY_SUBNAV.lowStock(0));
    expect(at('adminInventory.subnav.lowStockNoCount')).toBe(INVENTORY_SUBNAV.lowStockNoCount);
  });

  it('Part B §1 adminInventory.stockNav', () => {
    expect(fn('adminInventory.stockNav.label')('SKU-1')).toBe(STOCK_NAV.label('SKU-1'));
    expect(at('adminInventory.stockNav.receive')).toBe(STOCK_NAV.receive);
    expect(at('adminInventory.stockNav.adjust')).toBe(STOCK_NAV.adjust);
    expect(at('adminInventory.stockNav.history')).toBe(STOCK_NAV.history);
  });

  it('A11Y-5 adminInventory.links: short visible text, SKU in the accessible names', () => {
    expect(at('adminInventory.links.adjust')).toBe(LINKS.adjust);
    expect(at('adminInventory.links.history')).toBe(LINKS.history);
    expect(fn('adminInventory.links.adjustName')('SKU-1')).toBe(LINKS.adjustName('SKU-1'));
    expect(fn('adminInventory.links.historyName')('SKU-1')).toBe(LINKS.historyName('SKU-1'));
    expect(at('adminInventory.links.changeAlert')).toBe(LINKS.changeAlert);
    expect(fn('adminInventory.links.changeAlertName')('SKU-1')).toBe(LINKS.changeAlertName('SKU-1'));
  });

  it('AC-37 no new link name starts with "Receive stock for" (03a link counters stay exact)', () => {
    for (const p of ['adminInventory.links.adjustName', 'adminInventory.links.historyName', 'adminInventory.links.changeAlertName']) {
      expect(String(fn(p)('SKU-1'))).not.toMatch(/^Receive stock for /);
    }
  });

  it.each(['adjust', 'history', 'lowStock', 'card'])('Part B §4–§7 adminInventory.%s is an object of copy', (k) => {
    const v = at(`adminInventory.${k}`);
    expect(v !== null && typeof v === 'object').toBe(true);
  });
});

describe('Part B §3–§7 inventory copy exists in adminInventory (or is reused from adminCatalogue)', () => {
  it.each([...new Set(INVENTORY_STATIC)])('FR-11 "%s"', (s) => {
    expect(stringsIn('adminInventory').has(s) || stringsIn('adminCatalogue').has(s)).toBe(true);
  });

  it('Part B §4 adminInventory.errors (step 10 keys): reasonCode, reasonWrongDirection, belowReserved, stockChanged, dateRange', () => {
    expect(at('adminInventory.errors.reasonCode')).toBe(ADJUST.chooseReason);
    expect(fn('adminInventory.errors.reasonWrongDirection')(REASONS.found, 'up')).toBe(`'${REASONS.found}' can only be used when adding stock.`);
    expect(fn('adminInventory.errors.reasonWrongDirection')(REASONS.damaged, 'down')).toBe(`'${REASONS.damaged}' can only be used when removing stock.`);
    expect(typeof at('adminInventory.errors.belowReserved')).toBe('string');
    expect(typeof at('adminInventory.errors.stockChanged')).toBe('string');
    expect(at('adminInventory.errors.dateRange')).toBe(HISTORY.dateRangeError);
  });
});

describe('C18 bulk price copy under adminCatalogue.bulkPrice', () => {
  it('FR-10 fixed strings: navLabel, fromProductsLink, title', () => {
    expect(at('adminCatalogue.bulkPrice.navLabel')).toBe(BULK.navLabel);
    expect(at('adminCatalogue.bulkPrice.fromProductsLink')).toBe(BULK.fromProductsLink);
    expect(at('adminCatalogue.bulkPrice.title')).toBe(BULK.title);
  });

  it.each(['steps', 'rule', 'preview', 'rowResult', 'rowErrors', 'confirm', 'success', 'errors'])(
    'Part B §8 adminCatalogue.bulkPrice.%s is an object of copy',
    (k) => {
      const v = at(`adminCatalogue.bulkPrice.${k}`);
      expect(v !== null && typeof v === 'object').toBe(true);
    },
  );

  it.each(['PRICE_NOT_POSITIVE', 'PRICE_TOO_HIGH', 'MRP_TOO_HIGH', 'PRICE_ABOVE_MRP'])(
    'AC-20 adminCatalogue.bulkPrice.rowErrors.%s exists (keyed by the row code)',
    (code) => {
      expect(['string', 'function']).toContain(typeof at(`adminCatalogue.bulkPrice.rowErrors.${code}`));
    },
  );

  it('Part B §8.3 rowResult: "Will change", "No change", "Not included"', () => {
    const rr = stringsIn('adminCatalogue.bulkPrice.rowResult');
    for (const s of [BULK.willChange, BULK.noChange, BULK.notIncluded]) expect(rr.has(s), s).toBe(true);
  });

  it('Part B §8 "Step {n} of 3" is a formatter somewhere in bulkPrice.steps', () => {
    const fns = leaves(at('adminCatalogue.bulkPrice.steps'), 'steps').filter(([, v]) => typeof v === 'function');
    const hit = fns.some(([, f]) => {
      try {
        return (f as (n: number) => unknown)(2) === STEP_OF(2);
      } catch {
        return false;
      }
    });
    expect(hit).toBe(true);
  });

  it('Part B §8 errors (step 10 keys) keep the Part B text', () => {
    expect(at('adminCatalogue.bulkPrice.errors.chooseType')).toBe('Choose a change type.');
    expect(at('adminCatalogue.bulkPrice.errors.chooseDirection')).toBe('Choose increase or decrease.');
    expect(at('adminCatalogue.bulkPrice.errors.percentUp')).toBe('Enter a percentage from 0.1 to 100.');
    expect(at('adminCatalogue.bulkPrice.errors.percentDown')).toBe('Enter a percentage from 0.1 to 90.');
    expect(at('adminCatalogue.bulkPrice.errors.wholeRupees')).toBe('Enter whole rupees, like 50.');
    expect(at('adminCatalogue.bulkPrice.errors.setPrice')).toBe('Enter a price in whole rupees from ₹1 to ₹10,00,000.');
    expect(at('adminCatalogue.bulkPrice.errors.tooMany')).toBe(
      'A price update can include at most 500 variants. Narrow the selection or untick some variants.',
    );
    expect(at('adminCatalogue.bulkPrice.errors.noMatch')).toBe('No variants match the search. Change step 1 first.');
    expect(at('adminCatalogue.bulkPrice.errors.previewFailed')).toBe("We couldn't build the preview. Please try again.");
    expect(at('adminCatalogue.bulkPrice.errors.unconfirmed')).toBe("We couldn't confirm the price update. Try again. It won't be applied twice.");
    expect(at('adminCatalogue.bulkPrice.errors.serverError')).toBe('Something went wrong and no prices were changed. Please try again.');
    expect(at('adminCatalogue.bulkPrice.errors.forbidden')).toBe("You don't have permission to change prices.");
  });

  it.each([...new Set(BULK_STATIC)])('FR-11 "%s" exists in adminCatalogue', (s) => {
    expect(stringsIn('adminCatalogue').has(s)).toBe(true);
  });

  it('Part B §9 adminCatalogue.history.batchLine(ref)', () => {
    expect(fn('adminCatalogue.history.batchLine')('1a2b3c4d')).toBe(BATCH_LINE('1a2b3c4d'));
  });
});

describe('Part B §11 headings and nav', () => {
  it.each([...SECTION_11_STATIC])('Part B §11 "%s" exists in adminInventory or adminCatalogue', (s) => {
    expect(stringsIn('adminInventory').has(s) || stringsIn('adminCatalogue').has(s)).toBe(true);
  });
});

describe('FR-11 namespaces and leaf hygiene', () => {
  it('C18 there is no messages.adminPrices and no messages.inventory', () => {
    expect(Object.hasOwn(messages, 'adminPrices')).toBe(false);
    expect(Object.hasOwn(messages, 'inventory')).toBe(false);
  });

  it.each([
    'adminInventory.reasons',
    'adminInventory.reasonHints',
    'adminInventory.movementTypes',
    'adminInventory.subnav',
    'adminInventory.stockNav',
    'adminInventory.links',
    'adminInventory.adjust',
    'adminInventory.history',
    'adminInventory.lowStock',
    'adminInventory.card',
    'adminCatalogue.bulkPrice',
  ])('FR-11 every leaf under %s is a non-empty trimmed string or a formatter', (path) => {
    const ls = leaves(at(path), path);
    expect(ls.length).toBeGreaterThan(0);
    const bad = ls.filter(([, v]) => !(typeof v === 'function' || (typeof v === 'string' && v.length > 0 && v === v.trim())));
    expect(bad.map(([p]) => p)).toEqual([]);
  });
});
