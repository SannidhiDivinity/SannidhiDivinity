// 02 step 12 — Breadcrumbs (spec Part B §2, A11Y-12, AC-3, C9).
// Contract: '@/components/catalogue/breadcrumbs' exports `Breadcrumbs({ items })` where
//   items: { label: string; href?: string }[]  (in order; the last item is the current page).
// - <nav aria-label="Breadcrumb"> containing an <ol>; one <li> per item.
// - Every item except the last is a link to its href; the last is not a link and has aria-current="page".
// - A narrow-screen "‹ <parent>" back link is allowed in addition (CSS decides); it must point at the parent href.
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Breadcrumbs } from '@/components/catalogue/breadcrumbs';
import { messages } from '@/lib/i18n/messages/en';

const b = messages.catalogue.breadcrumb;
// C9: "Home › Shop › <Category> (› <Sub-category>)"
const ITEMS = [
  { label: b.home, href: '/' },
  { label: b.shop, href: '/shop' },
  { label: 'Lamps & Diyas', href: '/shop/lamps-diyas' },
  { label: 'Brass Lamps' },
];

describe('Breadcrumbs', () => {
  it('A11Y-12 a nav labelled "Breadcrumb" with an ordered list, one item per crumb', () => {
    render(<Breadcrumbs items={ITEMS} />);
    const nav = screen.getByRole('navigation', { name: b.label });
    const ol = nav.querySelector('ol');
    expect(ol).not.toBeNull();
    expect(ol!.querySelectorAll(':scope > li')).toHaveLength(4);
  });

  it('A11Y-12 / C9 every crumb but the last links to its href', () => {
    render(<Breadcrumbs items={ITEMS} />);
    const ol = screen.getByRole('navigation', { name: b.label }).querySelector('ol')!;
    for (const item of ITEMS.slice(0, -1)) {
      expect(within(ol).getByRole('link', { name: item.label })).toHaveAttribute('href', item.href);
    }
  });

  it('A11Y-12 the last crumb is not a link and has aria-current="page"', () => {
    render(<Breadcrumbs items={ITEMS} />);
    const nav = screen.getByRole('navigation', { name: b.label });
    expect(within(nav).queryAllByRole('link', { name: 'Brass Lamps' })).toHaveLength(0);
    const current = nav.querySelector('[aria-current="page"]');
    expect(current).not.toBeNull();
    expect(current!.textContent?.trim()).toBe('Brass Lamps');
    expect(current!.closest('a')).toBeNull();
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('A11Y-12 any extra back link points at the parent crumb', () => {
    render(<Breadcrumbs items={ITEMS} />);
    const nav = screen.getByRole('navigation', { name: b.label });
    const hrefs = within(nav).getAllByRole('link').map((a) => a.getAttribute('href'));
    for (const h of hrefs) expect(['/', '/shop', '/shop/lamps-diyas']).toContain(h);
  });
});
