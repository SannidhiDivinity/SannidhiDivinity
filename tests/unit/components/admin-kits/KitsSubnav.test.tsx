// 04a step 15 — KitsSubnav (spec Part B §1 "Admin sub-nav (every /admin/kits* page)"; §2 SubNav reused; A11Y-16
// 48 px links, A11Y-18 "Kit sections" is a nav landmark with aria-current; plan step 15).
// Contract ('@/components/admin/kits/kits-subnav'; a server component, no 'use client' needed):
//   export function KitsSubnav(props: { current: 'kits' | 'poojas' | 'types' | 'price-check'; attentionCount: number | null })
//   Renders through the 03b SubNav ('@/components/admin/sub-nav', columns 2 → a 2 × 2 grid below 640 px, one row
//   above): <nav aria-label="Kit sections"> with, in order,
//     "Kits" → /admin/kits · "Poojas" → /admin/kits/poojas · "Pooja types" → /admin/kits/types ·
//     "Price check ({n})" → /admin/kits/price-check, where n = attentionCount (tiers needing attention);
//   plain "Price check" when attentionCount is 0 or null (null = the count could not be read).
//   aria-current="page" on the current link only. Which `current` each page passes: /admin/kits, /admin/kits/new,
//   /admin/kits/[id] and its tier pages → 'kits'; /admin/kits/poojas/** → 'poojas'; /admin/kits/types → 'types';
//   /admin/kits/price-check → 'price-check' (tests/unit/admin/kits-pages-require-role.test.ts).
import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { KITS_SUBNAV } from '../../../fixtures/admin-kits-copy';
import { loadExport } from '../../../fixtures/load-component';

type Current = 'kits' | 'poojas' | 'types' | 'price-check';
type Props = { current: Current; attentionCount: number | null };
let KitsSubnav: ComponentType<Props>;
beforeAll(async () => {
  KitsSubnav = await loadExport<ComponentType<Props>>('@/components/admin/kits/kits-subnav', 'KitsSubnav');
});

const nav = () => screen.getByRole('navigation', { name: KITS_SUBNAV.label });

describe('Part B §1 KitsSubnav', () => {
  it('A11Y-18 nav "Kit sections" with four links in order and their hrefs; 2 columns below 640 px', () => {
    render(<KitsSubnav current="kits" attentionCount={3} />);
    const links = within(nav()).getAllByRole('link');
    expect(links.map((l) => l.textContent?.trim())).toEqual([
      KITS_SUBNAV.kits,
      KITS_SUBNAV.poojas,
      KITS_SUBNAV.types,
      KITS_SUBNAV.priceCheckCount(3),
    ]);
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/admin/kits', '/admin/kits/poojas', '/admin/kits/types', '/admin/kits/price-check']);
    expect(nav().querySelector('ul')?.className).toMatch(/\bgrid-cols-2\b/);
  });

  it.each([
    [3, KITS_SUBNAV.priceCheckCount(3)],
    [1, KITS_SUBNAV.priceCheckCount(1)],
    [27, KITS_SUBNAV.priceCheckCount(27)],
  ])('Part B §1 attentionCount %i → "%s"', (n, text) => {
    render(<KitsSubnav current="kits" attentionCount={n} />);
    expect(within(nav()).getByRole('link', { name: text })).toHaveAttribute('href', '/admin/kits/price-check');
  });

  it.each([0, null])('Part B §1 attentionCount %s → plain "Price check" with no number', (n) => {
    render(<KitsSubnav current="kits" attentionCount={n} />);
    const link = within(nav()).getByRole('link', { name: KITS_SUBNAV.priceCheck });
    expect(link.textContent?.trim()).toBe(KITS_SUBNAV.priceCheck);
    expect(link.textContent).not.toMatch(/\d|\(/);
  });

  it.each([
    ['kits', KITS_SUBNAV.kits],
    ['poojas', KITS_SUBNAV.poojas],
    ['types', KITS_SUBNAV.types],
    ['price-check', KITS_SUBNAV.priceCheckCount(2)],
  ] as const)('A11Y-18 current=%s → only "%s" has aria-current="page"', (current, name) => {
    render(<KitsSubnav current={current} attentionCount={2} />);
    const cur = within(nav()).getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page');
    expect(cur.map((l) => l.textContent?.trim())).toEqual([name]);
  });

  it('A11Y-16 every link is at least 48 px tall (the shared SubNav link style)', () => {
    render(<KitsSubnav current="types" attentionCount={null} />);
    for (const l of within(nav()).getAllByRole('link')) expect(l.className).toMatch(/\bmin-h-12\b/);
  });
});
