// 04a step 23 — TypeFilter (spec Part B §2, §4; Part A AC-21; A11Y-8 no-JS chips are links; A11Y-18 "Pooja types" is a
// nav landmark with aria-current).
// Contract: '@/components/kits/type-filter' exports `TypeFilter(props)` (server-safe, no hooks):
//   { types: PoojaTypeDto[]; current?: string }     // types = listPoojaTypes() (active types with a visible pooja)
// - Renders NOTHING (null) when fewer than 2 types are given (Part B §4: chips only when 2 or more types have a visible
//   pooja).
// - Otherwise `<nav aria-label="Pooja types">` (messages.kits.poojaTypes) holding a <ul> of chip LINKS (GET, no JS):
//   first "All" (messages.kits.all) → `/poojas`, then one per type in the given order, named exactly type.name,
//   → `/poojas?type=<slug>`. No page parameter in any chip href (a filter change starts at page 1).
// - aria-current="page" on exactly one chip: the type whose slug equals `current`; "All" when `current` is undefined
//   or names no given type (an unknown ?type= is ignored, Part B §4).
// - No buttons, checkboxes or selects (chips are links).
import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PoojaTypeDto } from '@/lib/validation/kits';
import { K } from '../../../fixtures/kits-copy';
import { poojaType } from '../../../fixtures/kit-dtos';
import { loadExport } from '../../../fixtures/load-component';

type Props = { types: PoojaTypeDto[]; current?: string };
let TypeFilter: ComponentType<Props>;
beforeAll(async () => {
  TypeFilter = await loadExport<ComponentType<Props>>('@/components/kits/type-filter', 'TypeFilter');
});

const TYPES = [poojaType({ slug: 'homam', name: 'Homam' }), poojaType({ slug: 'vratam', name: 'Vratam', poojaCount: 2 })];

const nav = () => screen.getByRole('navigation', { name: K.poojaTypes });
const chips = () => within(nav()).getAllByRole('link');
const current = () => chips().filter((a) => a.getAttribute('aria-current') === 'page');

describe('TypeFilter', () => {
  it('A11Y-18 a "Pooja types" nav of chip links: All, then each type in order', () => {
    render(<TypeFilter types={TYPES} />);
    expect(chips().map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([
      [K.all, '/poojas'],
      ['Homam', '/poojas?type=homam'],
      ['Vratam', '/poojas?type=vratam'],
    ]);
    expect(within(nav()).getByRole('list')).toBeInTheDocument();
  });

  it('A11Y-18 "All" is current when no type is chosen', () => {
    render(<TypeFilter types={TYPES} />);
    expect(current()).toHaveLength(1);
    expect(current()[0]).toHaveTextContent(K.all);
  });

  it('AC-21 the chosen type is current (aria-current="page"), and only it', () => {
    render(<TypeFilter types={TYPES} current="vratam" />);
    expect(current()).toHaveLength(1);
    expect(current()[0]).toHaveAttribute('href', '/poojas?type=vratam');
  });

  it('Part B §4 an unknown type is ignored: "All" is current', () => {
    render(<TypeFilter types={TYPES} current="house-pooja" />);
    expect(current()).toHaveLength(1);
    expect(current()[0]).toHaveTextContent(K.all);
  });

  it('Part B §4 fewer than two types → nothing is rendered', () => {
    const { container, rerender } = render(<TypeFilter types={[poojaType()]} />);
    expect(container.innerHTML).toBe('');
    rerender(<TypeFilter types={[]} />);
    expect(container.innerHTML).toBe('');
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('A11Y-8 chips are plain links: no buttons, inputs or selects; no page parameter', () => {
    const { container } = render(<TypeFilter types={TYPES} current="homam" />);
    expect(container.querySelectorAll('button, input, select')).toHaveLength(0);
    for (const a of chips()) expect(a.getAttribute('href') ?? '').not.toMatch(/page=/);
  });
});
