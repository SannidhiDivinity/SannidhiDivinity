// 03b step 16 — VariantStockNav (spec Part B §1 "Variant stock nav" and "Back links and from"; §4, §5, §9 receive page;
// FR-10; A11Y-17 unique nav label + aria-current; AC-37 new links never start with "Receive stock for").
// Contract ('@/components/admin/inventory/variant-stock-nav'):
//   export function VariantStockNav(props: { variantId: string; sku: string; current: 'receive' | 'adjust' | 'history';
//     from: 'inventory' | 'low-stock' | 'product' })
//   Renders through SubNav: <nav aria-label="Stock actions for {SKU}"> with links "Receive", "Adjust", "History" →
//   /admin/inventory/variants/<id>/{receive|adjust|history}, carrying `from` (?from=low-stock / ?from=product; for the
//   default 'inventory' the param may be omitted or be ?from=inventory). 3 columns at every width (grid-cols-3). The
//   current page's link has aria-current="page". Link names are the short labels: none matches /^Receive stock for /
//   (03a e2e counts those links on /admin/inventory and the variants list).
import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { STOCK_NAV } from '../../../fixtures/admin-stock-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { variantId: string; sku: string; current: 'receive' | 'adjust' | 'history'; from: 'inventory' | 'low-stock' | 'product' };
let VariantStockNav: ComponentType<Props>;
beforeAll(async () => {
  VariantStockNav = await loadExport<ComponentType<Props>>('@/components/admin/inventory/variant-stock-nav', 'VariantStockNav');
});

const VID = '40000000-0000-4000-8000-000000000001';
const SKU = 'E2E3B-RUN-GRL';
const base = `/admin/inventory/variants/${VID}`;
const parse = (href: string | null) => new URL(href ?? '', 'http://placeholder.test');

describe('Part B §1 VariantStockNav', () => {
  it('A11Y-17 nav "Stock actions for {SKU}" with Receive, Adjust, History in order', () => {
    render(<VariantStockNav variantId={VID} sku={SKU} current="adjust" from="low-stock" />);
    const nav = screen.getByRole('navigation', { name: STOCK_NAV.label(SKU) });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent?.trim())).toEqual([STOCK_NAV.receive, STOCK_NAV.adjust, STOCK_NAV.history]);
    expect(links.map((l) => parse(l.getAttribute('href')).pathname)).toEqual([`${base}/receive`, `${base}/adjust`, `${base}/history`]);
  });

  it.each(['low-stock', 'product'] as const)('Part B §1 every link carries from=%s', (from) => {
    render(<VariantStockNav variantId={VID} sku={SKU} current="history" from={from} />);
    for (const l of screen.getAllByRole('link')) expect(parse(l.getAttribute('href')).searchParams.get('from')).toBe(from);
  });

  it('Part B §1 from=inventory (default): the param is omitted or "inventory"', () => {
    render(<VariantStockNav variantId={VID} sku={SKU} current="receive" from="inventory" />);
    for (const l of screen.getAllByRole('link')) expect([null, 'inventory']).toContain(parse(l.getAttribute('href')).searchParams.get('from'));
  });

  it.each([
    ['receive', STOCK_NAV.receive],
    ['adjust', STOCK_NAV.adjust],
    ['history', STOCK_NAV.history],
  ] as const)('A11Y-17 current=%s → only "%s" has aria-current="page"', (current, name) => {
    render(<VariantStockNav variantId={VID} sku={SKU} current={current} from="inventory" />);
    const cur = screen.getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page');
    expect(cur.map((l) => l.textContent?.trim())).toEqual([name]);
  });

  it('Part B §1 three columns at every width', () => {
    const { container } = render(<VariantStockNav variantId={VID} sku={SKU} current="receive" from="inventory" />);
    expect(container.querySelector('nav ul')?.className).toMatch(/\bgrid-cols-3\b/);
  });

  it('AC-37 no link name starts with "Receive stock for" (03a link counters stay exact)', () => {
    render(<VariantStockNav variantId={VID} sku={SKU} current="adjust" from="inventory" />);
    expect(screen.queryAllByRole('link', { name: /^Receive stock for / })).toHaveLength(0);
  });
});
