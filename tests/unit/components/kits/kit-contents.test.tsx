// 04a step 23 — KitContents (spec Part B §2, §7.4, §7.5 "No extras"; Part A AC-24 hidden items name-only, AC-17
// extras never gate; K5 per-item "Out of stock" only; UQ3 no per-item price for included items; A11Y-6 extras have no
// controls; A11Y-18 h2 order).
// Contract: '@/components/kits/kit-contents' exports `KitContents(props)` (server-safe, no hooks):
//   { tier: KitTierDto }
// - <section aria-labelledby> with h2 messages.kits.whatsInTheKit ("What's in the kit") (region of that name), the
//   sub-line messages.kits.includedSummary(tier.included.length) ("12 items, all included in the price"), then ONE <ul>
//   with one <li> per included line in the given order. Each row: a decorative check icon (svg, aria-hidden), the item
//   text "{productName}, {variantLabel}" (e.g. "Camphor Tablets, 10 g") which is ONE link to /products/<productSlug>
//   when productSlug is not null and plain text otherwise, then messages.kits.qty(quantity) ("Qty 2"), then, only when
//   the line's stockStatus is out_of_stock, the text "Out of stock" (catalogue.stock.out_of_stock). A low_stock line
//   shows no stock text (K5). No price on included rows (UQ3), no SKU, no image, no Tamil.
// - Only when tier.optional is not empty: a second <section aria-labelledby> with h2 messages.kits.optionalExtras
//   ("Optional extras"), the intro messages.kits.optionalExtrasIntro, then ONE <ul> of extras in order. Each row: the
//   item text (link rule as above), "Qty {n}", its own price for that quantity = formatPaise(pricePaise × quantity)
//   when pricePaise is not null (none for a hidden item), and "Out of stock" only when that extra is out_of_stock.
// - The two sections are separate elements, extras after included (A11Y-18). Neither contains a checkbox, radio,
//   spinbutton or button: each row's only interactive element is the product link (A11Y-6).
import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import type { KitTierDto } from '@/lib/validation/kits';
import { K } from '../../../fixtures/kits-copy';
import { KIT_OUT_OF_SCOPE, hiddenLine, kitDetail, kitLine, kitTier, singleTierKit } from '../../../fixtures/kit-dtos';
import { loadExport } from '../../../fixtures/load-component';

type Props = { tier: KitTierDto };
let KitContents: ComponentType<Props>;
beforeAll(async () => {
  KitContents = await loadExport<ComponentType<Props>>('@/components/kits/kit-contents', 'KitContents');
});

const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
const included = () => screen.getByRole('region', { name: K.whatsInTheKit });
const extras = () => screen.getByRole('region', { name: K.optionalExtras });
const rows = (region: HTMLElement) => within(region).getAllByRole('listitem');

describe('KitContents: included items', () => {
  it('A11Y-18 "What\'s in the kit" is an h2 region with the count sub-line', () => {
    render(<KitContents tier={kitTier()} />);
    expect(screen.getByRole('heading', { level: 2, name: K.whatsInTheKit })).toBeInTheDocument();
    expect(text(included())).toContain(K.includedSummary(12));
  });

  it('AC-24 one row per included line in the admin order, "{product}, {label}" then "Qty {n}"', () => {
    const tier = kitTier();
    render(<KitContents tier={tier} />);
    const got = rows(included()).map(text);
    expect(got).toHaveLength(tier.included.length);
    tier.included.forEach((l, i) => {
      expect(got[i]).toContain(`${l.productName}, ${l.variantLabel}`);
      expect(got[i]).toContain(K.qty(l.quantity));
    });
    expect(got[2]).toContain(K.qty(2));
  });

  it('AC-24 a visible product is one link to its product page, named by the item text', () => {
    render(<KitContents tier={kitTier()} />);
    const first = rows(included())[0];
    const links = within(first).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/products/camphor-tablets');
    expect(links[0]).toHaveAccessibleName('Camphor Tablets, 10 g');
  });

  it('AC-24 an item not visible on the shop is plain text: name, label and quantity only (no link, SKU or price)', () => {
    const kit = singleTierKit();
    const { container } = render(<KitContents tier={kit.tiers[0]} />);
    const hidden = rows(included())[1];
    expect(text(hidden)).toContain('Fixture Seasonal Lamp, 1 piece');
    expect(text(hidden)).toContain(K.qty(1));
    expect(within(hidden).queryAllByRole('link')).toHaveLength(0);
    expect(text(container)).not.toMatch(/SSN-HIDDEN|SAM-/);
  });

  it('UQ3 included rows carry no price, SKU or Tamil text', () => {
    render(<KitContents tier={kitTier({ optional: [] })} />);
    const t = text(included());
    expect(t).not.toMatch(/₹/);
    expect(t).not.toMatch(/SAM-|INC-|FLW-/);
    expect(t).not.toContain('கற்பூரம்');
  });

  it('K5 an out-of-stock included item says "Out of stock" after its quantity; a low-stock item says nothing', () => {
    const tier = kitDetail().tiers[2];
    tier.included[0] = { ...tier.included[0], stockStatus: 'low_stock' };
    render(<KitContents tier={tier} />);
    const all = rows(included());
    const last = text(all[all.length - 1]);
    expect(last).toContain('Panchapatra, Large');
    expect(last.indexOf(K.qty(1))).toBeLessThan(last.indexOf(K.stock.out_of_stock));
    expect(text(all[0])).not.toContain(K.stock.low_stock);
    expect(text(all[0])).not.toContain(K.stock.out_of_stock);
    expect(text(included())).not.toContain(K.stock.low_stock);
    expect(all.filter((r) => text(r).includes(K.stock.out_of_stock))).toHaveLength(1);
  });

  it('Part B §7.4 the check icons are decorative', () => {
    render(<KitContents tier={kitTier()} />);
    for (const svg of Array.from(included().querySelectorAll('svg'))) expect(svg.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('includedSummary is singular for one line', () => {
    render(<KitContents tier={kitTier({ included: [kitLine()], optional: [] })} />);
    expect(text(included())).toContain(K.includedSummary(1));
  });
});

describe('KitContents: optional extras', () => {
  it('A11Y-6 / A11Y-18 "Optional extras" is a second h2 region after the included items, with the intro text', () => {
    const { container } = render(<KitContents tier={kitTier()} />);
    const h2s = Array.from(container.querySelectorAll('h2')).map((h) => text(h));
    expect(h2s).toEqual([K.whatsInTheKit, K.optionalExtras]);
    expect(text(extras())).toContain(K.optionalExtrasIntro);
    expect(included().contains(extras())).toBe(false);
  });

  it('Part B §7.4 each extra: item text, "Qty {n}", its own price; out-of-stock extra says so', () => {
    render(<KitContents tier={kitTier()} />);
    const [kumkum, pancha] = rows(extras()).map(text);
    expect(kumkum).toContain('Kumkum, 100 g');
    expect(kumkum).toContain(K.qty(1));
    expect(kumkum).toContain('₹60');
    expect(kumkum).not.toContain(K.stock.out_of_stock);
    expect(pancha).toContain('Panchapatra, Small');
    expect(pancha).toContain('₹80');
    expect(pancha).toContain(K.stock.out_of_stock);
  });

  it('Part B §7.4 an extra of quantity 2 shows the price for that quantity (unit ₹40 → "₹80")', () => {
    render(<KitContents tier={kitTier({ optional: [kitLine({ productName: 'Ghee Lamp', productSlug: 'ghee-lamp', variantLabel: 'Clay', quantity: 2, pricePaise: 4000 })] })} />);
    const [row] = rows(extras()).map(text);
    expect(row).toContain(K.qty(2));
    expect(row).toContain('₹80');
    expect(row).not.toContain('₹40');
  });

  it('AC-24 a hidden extra shows no price and no link', () => {
    render(<KitContents tier={kitTier({ optional: [hiddenLine()] })} />);
    const [row] = rows(extras());
    expect(text(row)).not.toMatch(/₹/);
    expect(within(row).queryAllByRole('link')).toHaveLength(0);
  });

  it('A11Y-6 the extras offer no choice: no checkbox, radio, spinbutton or button; only product links', () => {
    render(<KitContents tier={kitTier()} />);
    for (const role of ['checkbox', 'radio', 'spinbutton', 'button'] as const) expect(within(extras()).queryAllByRole(role)).toHaveLength(0);
    for (const row of rows(extras())) {
      const interactive = row.querySelectorAll('a, button, input, select, textarea, [tabindex]');
      expect(Array.from(interactive).every((el) => el.tagName === 'A' && (el.getAttribute('href') ?? '').startsWith('/products/'))).toBe(true);
    }
  });

  it('§7.5 no extras → no "Optional extras" heading or section', () => {
    render(<KitContents tier={kitTier({ optional: [] })} />);
    expect(screen.queryByRole('heading', { name: K.optionalExtras })).toBeNull();
    expect(screen.queryByText(K.optionalExtrasIntro)).toBeNull();
  });

  it('A11Y-7 no customise wording, cart or quantity control anywhere in the contents', () => {
    const { container } = render(<KitContents tier={kitTier()} />);
    for (const t of KIT_OUT_OF_SCOPE.text) expect(text(container)).not.toMatch(t);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});
