// 04a step 23 — KitDetails, the text column of /kits/[slug] that owns the selected tier (spec Part B §7.1–§7.5, §15
// "Storefront tier change"; Part A AC-24; A11Y-4 replaceState + announcement, A11Y-5, A11Y-6, A11Y-18; the 02
// ProductDetails pattern). The page (step 24) renders Breadcrumbs and the kit image beside it; everything below is here.
// Contract: '@/components/kits/kit-details' exports `KitDetails(props)` (client component, 'use client'):
//   { kit: KitDetailDto }
// Renders, top to bottom: the ONE h1 = kit.name; "For {pooja}" (messages.kits.forPooja) as a link → /poojas/<slug>
// only when kit.pooja is not null; kit.description when present (plain text); TierChooser (only when the kit has 2 or
// more tiers; selectedSlug = the current tier); KitPriceBlock(tier = current tier, anotherTierInStock = some other tier
// is not out_of_stock); KitContents(tier = current tier); a polite live region (role="status", aria-live="polite",
// visually hidden) that is empty on first render.
// - Initial tier = kit.selectedTierSlug (the service already applied ?tier= and Part B §7.2).
// - On a tier change (TierChooser onSelect): price block and contents switch in place (all tiers are in the props, no
//   server round trip); the status region holds
//     messages.kits.kit.tierSelected(tier.name, formatPaise(tier.pricePaise), catalogue.stock[tier.stockStatus])
//   e.g. "Complete selected. ₹1,195. Out of stock."; a tier priced under ₹1 (pricePaise < 100, second review
//   2026-12-24) is announced WITHOUT a price, with that tier's own stock status text:
//     messages.kits.kit.tierSelectedNoPrice(tier.name, catalogue.stock[tier.stockStatus])  ("Complete selected. Out of stock.")
//   (no "₹" in the announcement); ₹1 (100 paise) and above use tierSelected; and the URL becomes `<pathname>?tier=<slug>` with REPLACE
//   semantics (window.history.replaceState or useRouter().replace(…, { scroll: false })), never a push.
// - One tier: no chooser, no radio, and the tier name is not shown (the page reads as a single kit).
// - English only: no Tamil name of the kit, tier, pooja or items. No "Add to cart", quantity, wishlist or rating.
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { KitDetailDto } from '@/lib/validation/kits';
import { K } from '../../../fixtures/kits-copy';
import { KIT_OUT_OF_SCOPE, kitDetail, singleTierKit } from '../../../fixtures/kit-dtos';
import { loadExport } from '../../../fixtures/load-component';

const nav = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  pathname: '/kits/ganapathy-homam-kit',
  search: '',
}));
vi.mock('next/navigation', () => ({
  useRouter: () => nav,
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));

type Props = { kit: KitDetailDto };
let KitDetails: ComponentType<Props>;
beforeAll(async () => {
  KitDetails = await loadExport<ComponentType<Props>>('@/components/kits/kit-details', 'KitDetails');
});

let replaceState: MockInstance<History['replaceState']>;
let pushState: MockInstance<History['pushState']>;
beforeEach(() => {
  for (const fn of [nav.push, nav.replace, nav.refresh, nav.prefetch]) fn.mockReset();
  replaceState = vi.spyOn(window.history, 'replaceState');
  pushState = vi.spyOn(window.history, 'pushState');
});
afterEach(() => {
  replaceState.mockRestore();
  pushState.mockRestore();
});

const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
const radio = (name: string) => screen.getByRole('radio', { name: new RegExp(`^${name}`) });
const announced = () => screen.getAllByRole('status').map(text).join(' | ');
/** URLs written with replace semantics (router.replace or history.replaceState). */
const replacedUrls = (): string[] => [...nav.replace.mock.calls.map((a) => String(a[0])), ...replaceState.mock.calls.map((a) => String(a[2] ?? ''))];

describe('KitDetails: first render', () => {
  it('A11Y-18 one h1 with the kit name; "For {pooja}" links to the pooja page', () => {
    render(<KitDetails kit={kitDetail()} />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Ganapathy Homam Kit');
    expect(screen.getByRole('link', { name: K.forPooja('Ganapathy Homam') })).toHaveAttribute('href', '/poojas/ganapathy-homam');
  });

  it('AC-24 the kit stays visible without the pooja link when its pooja is hidden (pooja null)', () => {
    const { container } = render(<KitDetails kit={kitDetail({ pooja: null })} />);
    expect(screen.queryByRole('link', { name: /^For / })).toBeNull();
    expect(text(container)).not.toMatch(/\bFor Ganapathy/);
  });

  it('AC-24 the selected tier from the service drives price, saving, stock and contents', () => {
    const { container } = render(<KitDetails kit={kitDetail()} />);
    expect(radio('Standard')).toBeChecked();
    const t = text(container);
    expect(t).toContain('₹716');
    expect(t).toContain(K.taxInclusive);
    expect(t).toContain(K.youSave('₹79', '₹795'));
    expect(t).toContain(K.includedSummary(12));
    expect(screen.getByRole('heading', { level: 2, name: K.optionalExtras })).toBeInTheDocument();
  });

  it('Part B §7.2 a service-selected out-of-stock tier opens on it with the "another kit" line', () => {
    render(<KitDetails kit={kitDetail({ selectedTierSlug: 'complete' })} />);
    expect(radio('Complete')).toBeChecked();
    expect(screen.getByText(K.tierOutOfStock)).toBeInTheDocument();
  });

  it('A11Y-18 the h2s are exactly "What\'s in the kit" then "Optional extras"', () => {
    const { container } = render(<KitDetails kit={kitDetail()} />);
    expect(Array.from(container.querySelectorAll('h2')).map(text)).toEqual([K.whatsInTheKit, K.optionalExtras]);
  });

  it('A11Y-4 the polite status region exists and is empty before any change', () => {
    render(<KitDetails kit={kitDetail()} />);
    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(text(region)).toBe('');
  });

  it('Part B §0 English only: no Tamil names', () => {
    const { container } = render(<KitDetails kit={kitDetail()} />);
    expect(text(container)).not.toMatch(/[\u0B80-\u0BFF]/);
  });

  it('A11Y-7 no cart, quantity, wishlist, rating or customise', () => {
    const { container } = render(<KitDetails kit={kitDetail()} />);
    for (const name of KIT_OUT_OF_SCOPE.names) {
      expect(screen.queryAllByRole('button', { name })).toHaveLength(0);
      expect(screen.queryAllByRole('link', { name })).toHaveLength(0);
    }
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0);
    for (const t of KIT_OUT_OF_SCOPE.text) expect(text(container)).not.toMatch(t);
  });
});

describe('KitDetails: tier change with JavaScript (A11Y-4, A11Y-5)', () => {
  it('A11Y-5 choosing Complete switches price, stock and contents in place and announces it once', async () => {
    const { container } = render(<KitDetails kit={kitDetail()} />);
    await act(async () => {
      fireEvent.click(radio('Complete'));
    });
    expect(radio('Complete')).toBeChecked();
    const t = text(container);
    expect(t).toContain('₹1,195');
    expect(t).toContain(K.youSave('₹299', '₹1,494'));
    expect(t).toContain(K.tierOutOfStock);
    expect(t).toContain('Panchapatra, Large');
    expect(t).toContain(K.includedSummary(13));
    expect(screen.queryByRole('heading', { name: K.optionalExtras })).toBeNull();
    expect(announced()).toBe(K.tierSelected('Complete', '₹1,195', K.stock.out_of_stock));
  });

  it('A11Y-4 choosing Basic: no saving line, no extras, announced "Basic selected. ₹244. In stock."', async () => {
    const { container } = render(<KitDetails kit={kitDetail()} />);
    await act(async () => {
      fireEvent.click(radio('Basic'));
    });
    const t = text(container);
    expect(t).toContain('₹244');
    expect(t).not.toContain('You save');
    expect(t).toContain(K.includedSummary(4));
    expect(announced()).toBe(K.tierSelected('Basic', '₹244', K.stock.in_stock));
  });

  it.each([
    ['out of stock, 50 paise', 50, 'out_of_stock'],
    ['out of stock, 0 paise', 0, 'out_of_stock'],
    ['out of stock, 99 paise (just under ₹1)', 99, 'out_of_stock'],
    ['low stock, 50 paise (the tier\'s own status, not a fixed "Out of stock")', 50, 'low_stock'],
    ['in stock, 99 paise', 99, 'in_stock'],
  ] as const)('A11Y-4 a tier priced under ₹1 is announced with no price and its own stock status text: %s', async (_l, pricePaise, stockStatus) => {
    const base = kitDetail();
    const kit = { ...base, tiers: base.tiers.map((t) => (t.slug === 'complete' ? { ...t, pricePaise, stockStatus } : t)) };
    render(<KitDetails kit={kit} />);
    await act(async () => {
      fireEvent.click(radio('Complete'));
    });
    expect(announced()).toBe(K.tierSelectedNoPrice('Complete', K.stock[stockStatus]));
    expect(announced()).not.toContain('₹');
  });

  it('A11Y-4 control: a tier at exactly ₹1 (100 paise) is announced with its price', async () => {
    const base = kitDetail();
    const kit = { ...base, tiers: base.tiers.map((t) => (t.slug === 'complete' ? { ...t, pricePaise: 100 } : t)) };
    render(<KitDetails kit={kit} />);
    await act(async () => {
      fireEvent.click(radio('Complete'));
    });
    expect(announced()).toBe(K.tierSelected('Complete', '₹1', K.stock.out_of_stock));
  });

  it('A11Y-4 the URL gets ?tier=<slug> with replace semantics, never a new history entry', async () => {
    render(<KitDetails kit={kitDetail()} />);
    await act(async () => {
      fireEvent.click(radio('Complete'));
    });
    const urls = replacedUrls();
    expect(urls.length).toBeGreaterThan(0);
    const last = new URL(urls[urls.length - 1], 'http://localhost');
    expect(last.pathname).toBe('/kits/ganapathy-homam-kit');
    expect(last.searchParams.get('tier')).toBe('complete');
    expect(nav.push).not.toHaveBeenCalled();
    expect(pushState).not.toHaveBeenCalled();
  });
});

describe('KitDetails: one tier (Part B §7.2)', () => {
  it('Part B §7.2 a one-tier kit has no chooser, no radio and no tier name', () => {
    const { container } = render(<KitDetails kit={singleTierKit()} />);
    expect(screen.queryByRole('group', { name: K.chooseYourKit })).toBeNull();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(text(container)).not.toContain('Standard');
    expect(text(container)).toContain('₹499');
    expect(text(container)).toContain(K.stock.low_stock);
    expect(text(container)).not.toContain('You save');
  });

  it('AC-24 the hidden item is listed by name and label only', () => {
    render(<KitDetails kit={singleTierKit()} />);
    const items = screen.getAllByRole('listitem').map(text);
    expect(items.some((t) => t.includes('Fixture Seasonal Lamp, 1 piece'))).toBe(true);
    expect(screen.queryByRole('link', { name: /Fixture Seasonal Lamp/ })).toBeNull();
  });
});
