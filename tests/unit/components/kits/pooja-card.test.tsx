// 04a step 23 — PoojaCard (spec Part B §2, §4; Part A AC-21; A11Y-7).
// Contract: '@/components/kits/pooja-card' exports `PoojaCard(props)` (server-safe, no hooks):
//   { pooja: PoojaCardDto }
// - One <article>; exactly ONE link, to `/poojas/<slug>`, whose accessible name includes the pooja name; nothing else
//   interactive.
// - Round image inside the link with alt=""; no image → no <img>, decorative lotus (svg inside aria-hidden="true").
// - Name as visible text in the link. nameTa is NOT rendered (storefront English only).
// - Kit count line: messages.kits.kitCount(n) ("3 kits", "1 kit") when kitCount > 0, else messages.kits.kitsComingSoon
//   ("Kits coming soon"; a pooja with no visible kit is still listed, 06 reuses poojas).
// - The type is not shown on the card (the chips filter by it). PoojaCardDto has no description, so the card shows
//   none (Part B §2's "one-line description" is not in the approved DTO: see the step 23 report).
import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PoojaCardDto } from '@/lib/validation/kits';
import { K } from '../../../fixtures/kits-copy';
import { KIT_OUT_OF_SCOPE, poojaCard } from '../../../fixtures/kit-dtos';
import { loadExport } from '../../../fixtures/load-component';

type Props = { pooja: PoojaCardDto };
let PoojaCard: ComponentType<Props>;
beforeAll(async () => {
  PoojaCard = await loadExport<ComponentType<Props>>('@/components/kits/pooja-card', 'PoojaCard');
});

const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('PoojaCard', () => {
  it('Part B §2 is an <article> with exactly one link to /poojas/<slug>, named with the pooja name', () => {
    const { container } = render(<PoojaCard pooja={poojaCard()} />);
    expect(container.querySelector('article')).not.toBeNull();
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/poojas/ganapathy-homam');
    expect(links[0]).toHaveAccessibleName(expect.stringContaining('Ganapathy Homam'));
    expect(within(links[0]).getByText('Ganapathy Homam')).toBeInTheDocument();
    expect(container.querySelectorAll('button, input, select, textarea')).toHaveLength(0);
  });

  it('UQ5 the image is inside the link with alt=""', () => {
    const { container } = render(<PoojaCard pooja={poojaCard()} />);
    const link = screen.getByRole('link');
    const imgs = Array.from(container.querySelectorAll('img'));
    expect(imgs.length).toBeGreaterThan(0);
    for (const img of imgs) {
      expect(link.contains(img)).toBe(true);
      expect(img.getAttribute('alt')).toBe('');
    }
  });

  it('missing image: no <img>, decorative lotus only', () => {
    const { container } = render(<PoojaCard pooja={poojaCard({ image: null })} />);
    expect(container.querySelectorAll('img')).toHaveLength(0);
    for (const svg of Array.from(container.querySelectorAll('svg'))) expect(svg.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it.each([
    [3, K.kitCount(3)],
    [1, K.kitCount(1)],
  ])('AC-21 kitCount %i → "%s"', (n, label) => {
    const { container } = render(<PoojaCard pooja={poojaCard({ kitCount: n })} />);
    expect(text(container)).toContain(label);
    expect(text(container)).not.toContain(K.kitsComingSoon);
  });

  it('Part B §4 a pooja with no visible kit says "Kits coming soon" and is still a link', () => {
    const { container } = render(<PoojaCard pooja={poojaCard({ kitCount: 0, slug: 'varalakshmi-vratam', name: 'Varalakshmi Vratam' })} />);
    expect(text(container)).toContain(K.kitsComingSoon);
    expect(text(container)).not.toMatch(/\b0 kits\b/);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/poojas/varalakshmi-vratam');
  });

  it('Part B §0 the Tamil name is not rendered', () => {
    const { container } = render(<PoojaCard pooja={poojaCard()} />);
    expect(text(container)).not.toContain('கணபதி');
    expect(container.querySelector('[lang="ta"]')).toBeNull();
  });

  it('A11Y-7 no booking, cart or out-of-scope wording', () => {
    const { container } = render(<PoojaCard pooja={poojaCard()} />);
    for (const t of KIT_OUT_OF_SCOPE.text) expect(text(container)).not.toMatch(t);
    expect(text(container)).not.toMatch(/book a prohithar|book now/i);
  });
});
