// 02 step 12 — Pagination (spec Part B §2, A11Y-12, AC-6, C5).
// Contract: '@/components/catalogue/pagination' exports `Pagination(props)`:
//   { state: Partial<ListProductsQuery>; totalPages: number }   (current page = state.page ?? 1)
// - <nav aria-label="Pagination">. Every link href = toShopHref(state, { page: n }) from
//   '@/lib/catalogue/search-params', so q, min, max, in_stock, sort and the category path are kept.
// - "Previous" / "Next" are links except at the ends, where they are not links (span, aria-disabled="true").
// - The current page number is not a link and carries aria-current="page".
// - Page numbers with ellipsis on wide screens; "Page n of total" text for narrow screens (CSS decides which
//   shows; both may be in the DOM). Duplicate Previous/Next for the two layouts are allowed: every copy must
//   follow the same rules.
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Pagination } from '@/components/catalogue/pagination';
import { toShopHref } from '@/lib/catalogue/search-params';
import { messages } from '@/lib/i18n/messages/en';

const pg = messages.catalogue.pagination;
const STATE = { category: 'pooja-samagri', q: 'diya', inStock: true, sort: 'price_asc' as const, minPricePaise: 10000, maxPricePaise: 200000 };

function nav() {
  return screen.getByRole('navigation', { name: pg.label });
}
function linksNamed(name: string | RegExp) {
  return within(nav()).queryAllByRole('link', { name });
}
function textNodesExact(t: string): HTMLElement[] {
  return within(nav()).queryAllByText(t, { exact: true });
}

describe('Pagination', () => {
  it('A11Y-12 is a nav labelled "Pagination"', () => {
    render(<Pagination state={{ ...STATE, page: 2 }} totalPages={3} />);
    expect(nav().tagName).toBe('NAV');
  });

  it('A11Y-12 on page 1 "Previous" is not a link; "Next" links to page 2 keeping every other param', () => {
    render(<Pagination state={{ ...STATE, page: 1 }} totalPages={3} />);
    expect(linksNamed(pg.previous)).toHaveLength(0);
    const prev = textNodesExact(pg.previous);
    expect(prev.length).toBeGreaterThan(0);
    for (const el of prev) {
      expect(el.closest('a')).toBeNull();
      expect(el.closest('[aria-disabled="true"]')).not.toBeNull();
    }
    const next = linksNamed(pg.next);
    expect(next.length).toBeGreaterThan(0);
    for (const a of next) expect(a).toHaveAttribute('href', toShopHref({ ...STATE, page: 1 }, { page: 2 }));
  });

  it('A11Y-12 the current page has aria-current="page" and is not a link', () => {
    render(<Pagination state={{ ...STATE, page: 2 }} totalPages={3} />);
    const current = within(nav()).getAllByText('2', { exact: true }).filter((el) => el.closest('[aria-current="page"]'));
    expect(current.length).toBeGreaterThan(0);
    for (const el of current) expect(el.closest('a')).toBeNull();
    expect(linksNamed(/^2$/)).toHaveLength(0);
    expect(nav().querySelectorAll('a[aria-current]')).toHaveLength(0);
  });

  it('A11Y-12 page numbers link with toShopHref; page 1 drops the page param', () => {
    render(<Pagination state={{ ...STATE, page: 2 }} totalPages={3} />);
    const one = linksNamed(/^1$/);
    expect(one.length).toBeGreaterThan(0);
    expect(one[0]).toHaveAttribute('href', toShopHref({ ...STATE, page: 2 }, { page: 1 }));
    expect(one[0].getAttribute('href')).not.toMatch(/page=/);
    expect(linksNamed(/^3$/)[0]).toHaveAttribute('href', toShopHref({ ...STATE, page: 2 }, { page: 3 }));
    for (const a of linksNamed(pg.previous)) expect(a).toHaveAttribute('href', toShopHref(STATE, { page: 1 }));
  });

  it('A11Y-12 on the last page "Next" is not a link', () => {
    render(<Pagination state={{ ...STATE, page: 3 }} totalPages={3} />);
    expect(linksNamed(pg.next)).toHaveLength(0);
    for (const el of textNodesExact(pg.next)) expect(el.closest('a')).toBeNull();
    expect(linksNamed(pg.previous).length).toBeGreaterThan(0);
  });

  it('Part B §2 shows "Page 2 of 12" and an ellipsis for long ranges; far pages are not all listed', () => {
    const { container } = render(<Pagination state={{ page: 2 }} totalPages={12} />);
    expect(container.textContent).toContain(pg.pageOf(2, 12));
    expect(container.textContent).toMatch(/…|\.\.\./);
    expect(linksNamed(/^12$/).length).toBeGreaterThan(0);
    expect(linksNamed(/^7$/)).toHaveLength(0);
  });

  it('A11Y-12 hrefs stay on the category path', () => {
    render(<Pagination state={{ category: 'lamps-diyas', page: 1 }} totalPages={2} />);
    expect(linksNamed(pg.next)[0]).toHaveAttribute('href', '/shop/lamps-diyas?page=2');
  });
});
