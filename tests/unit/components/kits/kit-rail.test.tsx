// 04a step 23 — KitRail, the home "Popular Pooja Kits" section (spec Part B §2, §3; Part A AC-23 rail = catalogue_kits(4)
// in admin order, out of stock last; A11Y-9 no section without data; ui-reference pattern 6).
// Contract: '@/components/kits/kit-rail' exports `KitRail(props)` (server-safe, no hooks):
//   { kits: KitCardDto[] }        // listKitRail(db, 4) — the order is the server's
// - kits empty → renders nothing (null): no heading, no empty state.
// - Otherwise <section aria-labelledby="popular-kits-title"> (region "Popular Pooja Kits") with the 02 SectionTitle
//   align="left", id "popular-kits-title", h2 messages.kits.popularKits, and as its action a "View all"
//   (catalogue.viewAll) link → /kits; then a list/grid of KitCards (one <article> each) in the given order, at most 4
//   (extra entries are dropped). No other links than the cards and "View all"; no buttons.
import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import type { KitCardDto } from '@/lib/validation/kits';
import { K } from '../../../fixtures/kits-copy';
import { kitCard } from '../../../fixtures/kit-dtos';
import { loadExport } from '../../../fixtures/load-component';

type Props = { kits: KitCardDto[] };
let KitRail: ComponentType<Props>;
beforeAll(async () => {
  KitRail = await loadExport<ComponentType<Props>>('@/components/kits/kit-rail', 'KitRail');
});

const five = (): KitCardDto[] =>
  ['a', 'b', 'c', 'd', 'e'].map((x, i) => kitCard({ slug: `kit-${x}`, name: `Kit ${x.toUpperCase()}`, priceVaries: false, pricePaise: 10000 * (i + 1) }));
const cardHrefs = (region: HTMLElement) =>
  within(region)
    .getAllByRole('link')
    .map((a) => a.getAttribute('href'))
    .filter((h) => h !== '/kits');

describe('KitRail', () => {
  it('Part B §3 a "Popular Pooja Kits" h2 region with a "View all" link to /kits', () => {
    render(<KitRail kits={[kitCard()]} />);
    const region = screen.getByRole('region', { name: K.popularKits });
    expect(within(region).getByRole('heading', { level: 2, name: K.popularKits })).toHaveAttribute('id', 'popular-kits-title');
    expect(within(region).getByRole('link', { name: K.viewAll })).toHaveAttribute('href', '/kits');
  });

  it('AC-23 KitCards in the given (server) order', () => {
    const kits = five().slice(0, 3);
    render(<KitRail kits={kits} />);
    const region = screen.getByRole('region', { name: K.popularKits });
    expect(region.querySelectorAll('article')).toHaveLength(3);
    expect(cardHrefs(region)).toEqual(['/kits/kit-a', '/kits/kit-b', '/kits/kit-c']);
  });

  it('AC-23 at most 4 cards', () => {
    render(<KitRail kits={five()} />);
    const region = screen.getByRole('region', { name: K.popularKits });
    expect(region.querySelectorAll('article')).toHaveLength(4);
    expect(cardHrefs(region)).toEqual(['/kits/kit-a', '/kits/kit-b', '/kits/kit-c', '/kits/kit-d']);
  });

  it('A11Y-9 no visible kit → nothing rendered (no heading, no empty state)', () => {
    const { container } = render(<KitRail kits={[]} />);
    expect(container.innerHTML).toBe('');
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('Part B §3 no buttons in the rail', () => {
    render(<KitRail kits={five()} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});
