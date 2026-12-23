// 04a step 23 — storefront kit copy in en.ts (spec Part A FR-10; Part B §3–§7, §16; Part C §2.3 FR-10 "every Part B §16
// string, no '!', kitsText loses 'customisable'"; A11Y-7 no customise wording; plan P6: this file covers kits.* and the
// home kitsText only; adminKits.* is messages-admin-kits.test.ts).
// Contract (src/lib/i18n/messages/en.ts):
//   - a new top-level namespace `kits` holding exactly the paths of tests/fixtures/kits-copy.ts: static strings
//     (KITS_STRINGS, value equal) and formatters (KITS_FORMATTERS, called with the listed arguments in that order;
//     counts are singular for 1: "1 item", "1 kit", "1 pooja"). Other kits.* keys may be added only if they are
//     non-empty strings or formatters.
//   - catalogue.home.offerings.kitsText = "Ready-made kits for all your poojas" (FR-10: "customisable" waits for 04b).
//   - nav.kits / nav.poojas keep "Pooja Kits" / "Poojas"; home.catalogueText is unchanged (messages.test.ts pins it).
//   - No kits.* leaf (or formatter output) contains "!", "customis"/"customiz", "margin", "profit", "add to cart",
//     "wishlist", "review" or "festival".
import { describe, expect, it } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import { KITS_FORMATTERS, KITS_STRINGS } from '../../fixtures/kits-copy';

/** Value at a dotted path, or undefined (the keys do not exist before step 23: read untyped). */
function at(path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o !== null && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), messages);
}
type Leaf = [path: string, value: unknown];
function leaves(o: unknown, prefix: string): Leaf[] {
  if (o !== null && typeof o === 'object' && !Array.isArray(o)) {
    return Object.entries(o).flatMap(([k, v]) => leaves(v, `${prefix}.${k}`));
  }
  return [[prefix, o]];
}

const FORBIDDEN = /!|customi[sz]|margin|profit|add to cart|wishlist|review|festival/i;

describe('FR-10 kits.* static copy (Part B §16)', () => {
  it.each(Object.entries(KITS_STRINGS))('FR-10 messages.%s', (path, expected) => {
    expect(at(path)).toBe(expected);
  });
});

describe('FR-10 kits.* formatters (Part B §16)', () => {
  const cases = Object.entries(KITS_FORMATTERS).flatMap(([path, pairs]) => pairs.map(([args, out]) => [path, args, out] as const));
  it.each(cases)('FR-10 messages.%s(%j) → %j', (path, args, out) => {
    const f = at(path);
    expect(typeof f, `${path} is a formatter`).toBe('function');
    expect((f as (...a: unknown[]) => unknown)(...args)).toBe(out);
  });
});

describe('FR-10 namespace rules', () => {
  it('FR-10 messages.kits exists and every leaf is a non-empty trimmed string or a formatter', () => {
    const ns = at('kits');
    expect(ns !== null && typeof ns === 'object', 'messages.kits is an object').toBe(true);
    const bad = leaves(ns, 'kits').filter(([, v]) => !(typeof v === 'function' || (typeof v === 'string' && v.length > 0 && v === v.trim())));
    expect(bad).toEqual([]);
  });

  it('A11Y-7 / FR-8 no kits.* string or formatter output has "!", customise, margin, profit, cart, wishlist, review or festival', () => {
    const strings = leaves(at('kits'), 'kits').filter(([, v]) => typeof v === 'string') as [string, string][];
    expect(strings.filter(([, v]) => FORBIDDEN.test(v))).toEqual([]);
    const outputs = Object.entries(KITS_FORMATTERS).flatMap(([path, pairs]) => {
      const f = at(path);
      return typeof f === 'function' ? pairs.map(([args]) => [path, String((f as (...a: unknown[]) => unknown)(...args))] as const) : [];
    });
    expect(outputs.filter(([, v]) => FORBIDDEN.test(v))).toEqual([]);
  });

  it('FR-10 the home "Pooja Kits" offerings text loses "customisable" until 04b', () => {
    expect(at('catalogue.home.offerings.kitsText')).toBe('Ready-made kits for all your poojas');
    expect(String(at('catalogue.home.offerings.kitsText'))).not.toMatch(/customi[sz]/i);
  });

  it('FR-8 the nav labels and the home offerings title stay as shipped', () => {
    expect(at('nav.kits')).toBe('Pooja Kits');
    expect(at('nav.poojas')).toBe('Poojas');
    expect(at('catalogue.home.offerings.kitsTitle')).toBe('Pooja Kits');
  });

  it('Part B §16 the reused 02 strings the kit screens rely on are unchanged', () => {
    expect(at('catalogue.viewAll')).toBe('View all');
    expect(at('catalogue.shopProducts')).toBe('Shop products');
    expect(at('catalogue.price.taxInclusive')).toBe('Inclusive of all taxes');
    expect(at('catalogue.price.from')).toBe('From');
    expect(at('catalogue.stock')).toEqual({ in_stock: 'In stock', low_stock: 'Only a few left', out_of_stock: 'Out of stock' });
  });
});
