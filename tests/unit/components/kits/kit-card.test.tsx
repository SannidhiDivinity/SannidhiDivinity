// 04a step 23 — KitCard (spec Part B §2 "ProductCard twin", §3, §6; Part A AC-23, AC-19; problems-fixed row "From only
// when some tier costs more"; plan P12: card props carry no quantity or available* key).
// Contract: '@/components/kits/kit-card' exports `KitCard(props)` (server-safe, no hooks):
//   { kit: KitCardDto; priority?: boolean }
// - One <article>; exactly ONE link, to `/kits/<slug>`, whose accessible name includes the kit name. No buttons,
//   inputs or nested interactive elements (the "For {pooja}" line is plain text inside the link, never a second link).
// - Image inside that link with alt="" (kit images have no alt text, UQ5); width/height fall back to 800 when the DTO
//   says 0 (as ProductCard). No image → no <img>; a decorative lotus tile (svg inside aria-hidden="true").
// - Name as visible text in the link (2-line clamp is styling). nameTa is NOT rendered (storefront English only).
// - "For {pooja}" (messages.kits.forPooja) only when kit.pooja is not null.
// - StockBadge (02 component) for kit.stockStatus: "In stock" / "Only a few left" / "Out of stock", never a number.
// - PriceTag (02 component) with pricePaise as both price and MRP, so there is no struck MRP, no "MRP" and no "% off";
//   "From " prefix (catalogue.price.from) exactly when kit.priceVaries. No saving line.
// - tierCount is not shown; the only digits on the card are the price.
// - Price under ₹1 (pricePaise < 100; only an out-of-stock tier whose price has drifted, review 2026-12-24): no PriceTag,
//   no "From", no "₹" amount and no saving line; the card still says "Out of stock" (StockBadge).
import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import type { KitCardDto } from '@/lib/validation/kits';
import { K } from '../../../fixtures/kits-copy';
import { KIT_OUT_OF_SCOPE, kitCard } from '../../../fixtures/kit-dtos';
import { loadExport } from '../../../fixtures/load-component';

type Props = { kit: KitCardDto; priority?: boolean };
let KitCard: ComponentType<Props>;
beforeAll(async () => {
  KitCard = await loadExport<ComponentType<Props>>('@/components/kits/kit-card', 'KitCard');
});

const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('KitCard', () => {
  it('Part B §2 is an <article> with exactly one link to /kits/<slug>, named with the kit name', () => {
    const { container } = render(<KitCard kit={kitCard()} />);
    expect(container.querySelector('article')).not.toBeNull();
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/kits/ganapathy-homam-kit');
    expect(links[0]).toHaveAccessibleName(expect.stringContaining('Ganapathy Homam Kit'));
    expect(within(links[0]).getByText('Ganapathy Homam Kit')).toBeInTheDocument();
  });

  it('UQ5 the image sits inside the link with alt="" and nothing inside the link is interactive', () => {
    const { container } = render(<KitCard kit={kitCard()} />);
    const link = screen.getByRole('link');
    const imgs = Array.from(container.querySelectorAll('img'));
    expect(imgs.length).toBeGreaterThan(0);
    for (const img of imgs) {
      expect(link.contains(img)).toBe(true);
      expect(img.getAttribute('alt')).toBe('');
    }
    expect(link.querySelectorAll('a, button, input, select, textarea, [tabindex]')).toHaveLength(0);
    expect(container.querySelectorAll('button, input, select, textarea')).toHaveLength(0);
  });

  it('missing image: no <img>, a decorative lotus tile, link still named by the kit', () => {
    const { container } = render(<KitCard kit={kitCard({ image: null, name: 'Navagraha Shanti Kit' })} />);
    expect(container.querySelectorAll('img')).toHaveLength(0);
    const svgs = Array.from(container.querySelectorAll('svg'));
    expect(svgs.length).toBeGreaterThan(0);
    for (const svg of svgs) expect(svg.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByRole('link')).toHaveAccessibleName(expect.stringContaining('Navagraha Shanti Kit'));
  });

  it('AC-23 "From ₹244" when some tier costs more (priceVaries); plain "₹499" otherwise', () => {
    const { container, rerender } = render(<KitCard kit={kitCard({ pricePaise: 24400, priceVaries: true })} />);
    expect(text(container)).toMatch(new RegExp(`${K.from} ₹244`));
    rerender(<KitCard kit={kitCard({ pricePaise: 49900, priceVaries: false, tierCount: 1 })} />);
    expect(text(container)).toContain('₹499');
    expect(text(container)).not.toMatch(/From/);
  });

  it('AC-23 a card with several tiers but one price shows no "From" (problems-fixed row: From only when a dearer tier exists)', () => {
    const { container } = render(<KitCard kit={kitCard({ tierCount: 3, priceVaries: false })} />);
    expect(text(container)).not.toMatch(/From/);
  });

  it('Part B §2 no struck MRP, no "MRP", no "% off" and no saving line on a kit card', () => {
    const { container } = render(<KitCard kit={kitCard()} />);
    expect(container.querySelector('s, del')).toBeNull();
    expect(text(container)).not.toMatch(/MRP|% off|You save/);
  });

  it.each([
    ['in_stock', K.stock.in_stock],
    ['low_stock', K.stock.low_stock],
    ['out_of_stock', K.stock.out_of_stock],
  ] as const)('AC-23 %s shows the stock text "%s"', (status, label) => {
    render(<KitCard kit={kitCard({ stockStatus: status })} />);
    expect(screen.getAllByText(label).length).toBeGreaterThan(0);
  });

  it.each([0, 1, 50, 99])('review 2026-12-24 a price under ₹1 (%i paise, out of stock): "Out of stock", no price, no "From", no saving line', (paise) => {
    const { container } = render(<KitCard kit={kitCard({ pricePaise: paise, priceVaries: true, stockStatus: 'out_of_stock' })} />);
    expect(text(container)).toContain(K.stock.out_of_stock);
    expect(text(container)).not.toMatch(/₹/);
    expect(text(container)).not.toMatch(/From|You save/);
    expect(text(container)).toContain('Ganapathy Homam Kit');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('review 2026-12-24 control: exactly ₹1 (100 paise) is a price and is shown', () => {
    const { container } = render(<KitCard kit={kitCard({ pricePaise: 100, priceVaries: false, stockStatus: 'out_of_stock' })} />);
    expect(text(container)).toContain('₹1');
    expect(text(container)).toContain(K.stock.out_of_stock);
  });

  it('Part B §2 "For {pooja}" as plain text in the link when the kit has a visible pooja', () => {
    render(<KitCard kit={kitCard()} />);
    const link = screen.getByRole('link');
    expect(text(link)).toContain(K.forPooja('Ganapathy Homam'));
  });

  it('AC-24 no pooja line when the pooja is not visible (pooja null)', () => {
    const { container } = render(<KitCard kit={kitCard({ pooja: null })} />);
    expect(text(container)).not.toMatch(/^For |\bFor\s/);
  });

  it('AC-19 the card holds no digits other than the price (no tier count, no stock number)', () => {
    const { container } = render(<KitCard kit={kitCard({ tierCount: 3, pricePaise: 119500, priceVaries: true })} />);
    expect(text(container).replace(/₹[\d,.]+/g, '')).not.toMatch(/\d/);
  });

  it('Part B §0 the Tamil name is not rendered on the storefront card', () => {
    const { container } = render(<KitCard kit={kitCard()} />);
    expect(text(container)).not.toContain('கணபதி');
    expect(container.querySelector('[lang="ta"]')).toBeNull();
  });

  it('A11Y-7 no Add to cart, wishlist, customise, rating or festival wording on the card', () => {
    const { container } = render(<KitCard kit={kitCard()} />);
    for (const name of KIT_OUT_OF_SCOPE.names) {
      expect(screen.queryAllByRole('button', { name })).toHaveLength(0);
      expect(screen.queryAllByRole('link', { name })).toHaveLength(0);
    }
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0);
    for (const t of KIT_OUT_OF_SCOPE.text) expect(text(container)).not.toMatch(t);
  });
});
