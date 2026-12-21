// 02 step 12 — CategoryRail + CategoryTile (spec Part B §2/§3, AC-1, A11Y-5, A11Y-16, ui-reference pattern 8).
// Contract:
//   '@/components/catalogue/category-tile' exports `CategoryTile({ category }: { category: CategoryDto })`:
//     one link to `/shop/<slug>` whose accessible name is the category name; image alt="" (the label names it);
//     no imageUrl → no <img>, a decorative (aria-hidden) lotus fallback instead.
//   '@/components/catalogue/category-rail' exports `CategoryRail({ categories }: { categories: CategoryDto[] })`
//     (client component): a <ul> of CategoryTiles in the given order inside its own horizontal scroll container.
//     When the container overflows (scrollWidth > clientWidth) it shows icon buttons "Previous categories" /
//     "Next categories" (Previous hidden at the start). A button scrolls the container with
//     element.scrollBy({ left: ±n, behavior }) where behavior is 'auto' under prefers-reduced-motion: reduce,
//     else 'smooth'. Overflow is measured on mount (and on resize/scroll; ResizeObserver may be used).
//     Empty list → renders nothing.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CategoryRail } from '@/components/catalogue/category-rail';
import { CategoryTile } from '@/components/catalogue/category-tile';
import { messages } from '@/lib/i18n/messages/en';
import { category } from '../../../fixtures/catalogue-dtos';

const r = messages.catalogue.rail;
const CATS = [
  category({ slug: 'lamps-diyas', name: 'Lamps & Diyas' }),
  category({ slug: 'idols-murtis', name: 'Idols & Murtis', imageUrl: '/catalogue-placeholders/idol.svg' }),
  category({ slug: 'pooja-utensils', name: 'Pooja Utensils', imageUrl: null }),
  category({ slug: 'pooja-samagri', name: 'Pooja Samagri', imageUrl: '/catalogue-placeholders/kumkum.svg' }),
];

// ---- layout + media stubs (jsdom has no layout, no ResizeObserver, no matchMedia) ----
let reduced = false;
const scrollBy = vi.fn();
const restore: Array<() => void> = [];
function stubProp(proto: object, key: string, get: (this: HTMLElement) => number) {
  const before = Object.getOwnPropertyDescriptor(proto, key);
  Object.defineProperty(proto, key, { configurable: true, get, set() {} });
  restore.push(() => (before ? Object.defineProperty(proto, key, before) : delete (proto as Record<string, unknown>)[key]));
}
beforeEach(() => {
  reduced = false;
  scrollBy.mockReset();
  // Every element "overflows": 1200 px of content in a 360 px box, scrolled to the start.
  stubProp(HTMLElement.prototype, 'scrollWidth', () => 1200);
  stubProp(HTMLElement.prototype, 'clientWidth', () => 360);
  stubProp(HTMLElement.prototype, 'offsetWidth', () => 360);
  (Element.prototype as unknown as { scrollBy: typeof scrollBy }).scrollBy = scrollBy;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private cb: ResizeObserverCallback) {}
      observe(target: Element) {
        this.cb([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion') && query.includes('reduce') ? reduced : false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
});
afterEach(() => {
  while (restore.length) restore.pop()!();
  vi.unstubAllGlobals();
});

describe('CategoryTile', () => {
  it('AC-1 one link to /shop/<slug>, named by the category; the image has alt=""', () => {
    const { container } = render(<CategoryTile category={CATS[1]} />);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/shop/idols-murtis');
    expect(link).toHaveAccessibleName('Idols & Murtis');
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img!.getAttribute('alt')).toBe('');
    expect(link.contains(img)).toBe(true);
  });

  it('Part B §3 missing image: no <img>, decorative fallback only', () => {
    const { container } = render(<CategoryTile category={CATS[2]} />);
    expect(container.querySelector('img')).toBeNull();
    for (const svg of Array.from(container.querySelectorAll('svg'))) expect(svg.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByRole('link')).toHaveAccessibleName('Pooja Utensils');
  });
});

describe('CategoryRail', () => {
  it('AC-1 a list of tile links in the given order, each to /shop/<slug>', () => {
    render(<CategoryRail categories={CATS} />);
    const list = screen.getByRole('list');
    const links = within(list).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(CATS.map((c) => `/shop/${c.slug}`));
    expect(links.map((a) => a.textContent?.trim())).toEqual(CATS.map((c) => c.name));
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
  });

  it('A11Y-5 when the rail overflows, the icon button "Next categories" is shown and named', async () => {
    render(<CategoryRail categories={CATS} />);
    expect(await screen.findByRole('button', { name: r.next })).toBeInTheDocument();
  });

  it('Part B §2 at the start, "Previous categories" is not shown', async () => {
    render(<CategoryRail categories={CATS} />);
    await screen.findByRole('button', { name: r.next });
    expect(screen.queryByRole('button', { name: r.previous })).toBeNull();
  });

  it('A11Y-5 after scrolling right, "Previous categories" appears with its name', async () => {
    let left = 0;
    stubProp(HTMLElement.prototype, 'scrollLeft', () => left);
    render(<CategoryRail categories={CATS} />);
    await screen.findByRole('button', { name: r.next });
    left = 360;
    const list = screen.getByRole('list');
    await act(async () => {
      for (let el: HTMLElement | null = list; el; el = el.parentElement) fireEvent.scroll(el);
    });
    expect(await screen.findByRole('button', { name: r.previous })).toBeInTheDocument();
  });

  it('A11Y-16 "Next categories" scrolls smoothly by default', async () => {
    render(<CategoryRail categories={CATS} />);
    fireEvent.click(await screen.findByRole('button', { name: r.next }));
    expect(scrollBy).toHaveBeenCalled();
    const arg = scrollBy.mock.calls[0][0] as ScrollToOptions;
    expect(arg.left).toBeGreaterThan(0);
    expect(arg.behavior).toBe('smooth');
  });

  it('A11Y-16 under reduced motion the rail scrolls with behavior "auto"', async () => {
    reduced = true;
    render(<CategoryRail categories={CATS} />);
    fireEvent.click(await screen.findByRole('button', { name: r.next }));
    const arg = scrollBy.mock.calls[0][0] as ScrollToOptions;
    expect(arg.behavior).toBe('auto');
  });

  it('Part B §3 no categories: nothing is rendered', () => {
    const { container } = render(<CategoryRail categories={[]} />);
    expect(container.querySelector('ul')).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});
