// 04a step 23 — TierChooser (spec Part B §2, §7.2; Part A AC-24; A11Y-4 group "Choose your kit", A11Y-5 out-of-stock
// tier selectable, A11Y-8 no-JS "Show this kit"; 02 VariantSelector look).
// Contract: '@/components/kits/tier-chooser' exports `TierChooser(props)` (client component, 'use client'):
//   { tiers: KitTierDto[]; selectedSlug: string; onSelect(slug: string): void }
// - A `<form method="get">` with no action (the browser submits to the current kit URL, so the query becomes
//   `?tier=<slug>`), holding a <fieldset> whose <legend> is messages.kits.chooseYourKit; role group "Choose your kit".
// - One NATIVE radio per tier, in the given order: name="tier", value=tier.slug, never disabled (an out-of-stock tier
//   stays selectable), accessible name starting with the tier name; exactly one checked (= selectedSlug).
// - Each tier card (the radio's <label>) shows: tier name, tier.description when present, the tier price
//   (formatPaise, e.g. "₹716"), "Popular" (messages.kits.popular, text) only on isPopular tiers, and
//   "Out of stock" (catalogue.stock.out_of_stock, with BanIcon) only on out_of_stock tiers. No "From", no MRP, no
//   saving, no stock number, no Tamil name.
// - A tier priced under ₹1 (pricePaise < 100; only an out-of-stock tier whose price has drifted, review 2026-12-24):
//   its card shows "Out of stock" and no price (no "₹" amount); it stays a selectable radio like any out-of-stock tier.
// - Choosing a radio calls onSelect(tier.slug) (the parent updates price, stock, contents and the URL in place).
// - A `<noscript>` inside the form holds the submit button messages.kits.showThisKit ("Show this kit"); with
//   JavaScript there is no other button in the chooser.
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { KitTierDto } from '@/lib/validation/kits';
import { K } from '../../../fixtures/kits-copy';
import { kitDetail } from '../../../fixtures/kit-dtos';
import { loadExport } from '../../../fixtures/load-component';

type Props = { tiers: KitTierDto[]; selectedSlug: string; onSelect(slug: string): void };
let TierChooser: ComponentType<Props>;
beforeAll(async () => {
  TierChooser = await loadExport<ComponentType<Props>>('@/components/kits/tier-chooser', 'TierChooser');
});

const tiers = () => kitDetail().tiers;
const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
const radio = (name: string) => screen.getByRole('radio', { name: new RegExp(`^${name}`) });
const card = (name: string) => (radio(name).closest('label') ?? radio(name).parentElement!) as HTMLElement;

describe('TierChooser', () => {
  it('A11Y-4 a GET form with a fieldset whose legend is "Choose your kit" (role group)', () => {
    const { container } = render(<TierChooser tiers={tiers()} selectedSlug="standard" onSelect={vi.fn()} />);
    const form = container.querySelector('form');
    expect(form).not.toBeNull();
    expect(form!.getAttribute('method')).toBe('get');
    expect(form!.hasAttribute('action')).toBe(false);
    const fieldset = form!.querySelector('fieldset');
    expect(fieldset?.querySelector('legend')?.textContent?.trim()).toBe(K.chooseYourKit);
    expect(screen.getByRole('group', { name: K.chooseYourKit })).toBe(fieldset);
  });

  it('A11Y-4 one native radio per tier, named "tier", value = slug, in order, exactly one checked', () => {
    render(<TierChooser tiers={tiers()} selectedSlug="standard" onSelect={vi.fn()} />);
    const radios = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(radios.map((r) => r.value)).toEqual(['basic', 'standard', 'complete']);
    expect(radios.every((r) => r.tagName === 'INPUT' && r.type === 'radio' && r.name === 'tier')).toBe(true);
    expect(radios.filter((r) => r.checked).map((r) => r.value)).toEqual(['standard']);
    expect(radio('Standard')).toBeChecked();
  });

  it('A11Y-4 choosing a tier calls onSelect with its slug', () => {
    const onSelect = vi.fn();
    render(<TierChooser tiers={tiers()} selectedSlug="standard" onSelect={onSelect} />);
    fireEvent.click(radio('Basic'));
    expect(onSelect).toHaveBeenCalledWith('basic');
  });

  it('A11Y-5 the out-of-stock tier stays selectable and its card says "Out of stock"; in-stock cards do not', () => {
    const onSelect = vi.fn();
    render(<TierChooser tiers={tiers()} selectedSlug="standard" onSelect={onSelect} />);
    expect(radio('Complete')).toBeEnabled();
    expect(text(card('Complete'))).toContain(K.stock.out_of_stock);
    expect(text(card('Basic'))).not.toContain(K.stock.out_of_stock);
    expect(text(card('Standard'))).not.toContain(K.stock.out_of_stock);
    fireEvent.click(radio('Complete'));
    expect(onSelect).toHaveBeenCalledWith('complete');
  });

  it.each([0, 99])('review 2026-12-24 a tier priced under ₹1 (%i paise, out of stock): its card says "Out of stock" with no price; others keep theirs', (paise) => {
    const ts = tiers().map((t) => (t.slug === 'complete' ? { ...t, pricePaise: paise, savingPaise: 0, stockStatus: 'out_of_stock' as const } : t));
    render(<TierChooser tiers={ts} selectedSlug="standard" onSelect={vi.fn()} />);
    const complete = card('Complete');
    expect(text(complete)).toContain(K.stock.out_of_stock);
    expect(text(complete)).not.toMatch(/₹/);
    expect(radio('Complete')).not.toBeDisabled();
    expect(text(card('Basic'))).toContain('₹244');
    expect(text(card('Standard'))).toContain('₹716');
  });

  it('Part B §2 each card shows its price; the description when present', () => {
    render(<TierChooser tiers={tiers()} selectedSlug="standard" onSelect={vi.fn()} />);
    expect(text(card('Basic'))).toContain('₹244');
    expect(text(card('Standard'))).toContain('₹716');
    expect(text(card('Standard'))).toContain('For a family homam');
    expect(text(card('Complete'))).toContain('₹1,195');
  });

  it('AC-9 "Popular" appears on the Popular tier card only', () => {
    render(<TierChooser tiers={tiers()} selectedSlug="standard" onSelect={vi.fn()} />);
    expect(within(card('Standard')).getByText(K.popular)).toBeInTheDocument();
    expect(text(card('Basic'))).not.toContain(K.popular);
    expect(text(card('Complete'))).not.toContain(K.popular);
  });

  it('AC-19 no "From", MRP, saving, stock number or Tamil name in the chooser', () => {
    const { container } = render(<TierChooser tiers={tiers()} selectedSlug="standard" onSelect={vi.fn()} />);
    const all = text(container);
    expect(all).not.toMatch(/From|MRP|You save|% off/);
    expect(all).not.toContain('நடுத்தர');
    expect(all.replace(/₹[\d,.]+/g, '')).not.toMatch(/\d/);
  });

  it('A11Y-8 without JS a <noscript> "Show this kit" submit button sits inside the form', () => {
    const html = renderToStaticMarkup(<TierChooser tiers={tiers()} selectedSlug="standard" onSelect={() => undefined} />);
    const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
    const form = doc.querySelector('form');
    expect(form).not.toBeNull();
    const noscript = form!.querySelector('noscript');
    expect(noscript, 'noscript inside the form').not.toBeNull();
    // jsdom parses <noscript> content as text when scripting is on; read the markup itself.
    const inner = noscript!.innerHTML.replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    expect(inner).toMatch(/<button[^>]*type="submit"[^>]*>/);
    expect(inner).toContain(K.showThisKit);
  });

  it('A11Y-4 with JavaScript the chooser has no visible button (tier change is immediate)', () => {
    render(<TierChooser tiers={tiers()} selectedSlug="standard" onSelect={vi.fn()} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0);
  });
});
