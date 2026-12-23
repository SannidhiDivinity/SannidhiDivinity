// 03b step 18 — the low-stock list's empty and no-result states (spec Part B §6 states; A11Y-1 axe for "low-stock
// empty"; A11Y-15 icon never the only cue). Orchestrator decision at the plan gate (plan.md session log,
// "orchestrator · plan gate", item 3): these states cannot be reached on a shared stack (the 02 fixture always has an
// out-of-stock and a low row, and parallel seeds add more), so they are proven here with a unit test of the
// empty-state component instead of e2e axe cases. axe-core (the engine behind @axe-core/playwright) runs in jsdom with
// the WCAG 2.0/2.1/2.2 A/AA tags; colour contrast is left to the e2e axe runs (jsdom has no layout).
// Contract ('@/components/admin/inventory/low-stock-empty'):
//   export function LowStockEmpty(props: { show?: 'out' | 'low' | null })
//   The low-stock page renders it when the list has no rows (Part B §6; the h1 "Low stock" is the page's):
//     show absent/null (nothing low at all): deepam motif (svg aria-hidden), h2 "Nothing is low on stock", text
//       "Every active variant has more available than its low-stock alert.", link "See all variants" → /admin/inventory
//     show 'out': h2 "No variants are out of stock" + "Show both" → /admin/inventory/low-stock (a link, or a GET form
//       button whose form action is /admin/inventory/low-stock with no `show`)
//     show 'low': h2 "No variants are low on stock" + "Show both" (same target)
import { render, screen } from '@testing-library/react';
import axe from 'axe-core';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { LOW_STOCK } from '../../../fixtures/admin-stock-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { show?: 'out' | 'low' | null };
let LowStockEmpty: ComponentType<Props>;
beforeAll(async () => {
  LowStockEmpty = await loadExport<ComponentType<Props>>('@/components/admin/inventory/low-stock-empty', 'LowStockEmpty');
});

/** Renders inside the page's landmark + h1, like the real page, and returns axe violations (rule id + nodes). */
async function axeViolations(container: HTMLElement): Promise<string[]> {
  const res = await axe.run(container, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    rules: { 'color-contrast': { enabled: false } },
  });
  return res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`);
}

function renderInPage(show: Props['show']) {
  return render(
    <main>
      <h1>{LOW_STOCK.h1}</h1>
      <LowStockEmpty show={show} />
    </main>,
  );
}

/** "Show both": a link to the unfiltered list, or a submit button of a GET form to it. */
function expectShowBoth() {
  const link = screen.queryByRole('link', { name: LOW_STOCK.showBothButton });
  if (link) {
    const to = new URL(link.getAttribute('href') ?? '', 'http://placeholder.test');
    expect(to.pathname).toBe('/admin/inventory/low-stock');
    expect(to.searchParams.get('show')).toBeNull();
    return;
  }
  const button = screen.getByRole('button', { name: LOW_STOCK.showBothButton });
  const form = button.closest('form');
  expect(form).not.toBeNull();
  expect((form!.getAttribute('method') ?? 'get').toLowerCase()).toBe('get');
  expect(form!.getAttribute('action')).toBe('/admin/inventory/low-stock');
  expect(form!.querySelector('[name="show"]')).toBeNull();
}

describe('Part B §6 low-stock empty and no-result states', () => {
  it.each([undefined, null])('Part B §6 nothing low (show %s): motif, h2, text, "See all variants"', (show) => {
    const { container } = renderInPage(show);
    expect(screen.getByRole('heading', { level: 2, name: LOW_STOCK.emptyTitle })).toBeInTheDocument();
    expect(screen.getByText(LOW_STOCK.emptyText)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: LOW_STOCK.seeAll })).toHaveAttribute('href', '/admin/inventory');
    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBeGreaterThan(0);
    for (const s of svgs) expect(s.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.queryByRole('link', { name: LOW_STOCK.showBothButton })).toBeNull();
  });

  it('Part B §6 show=out with no rows: "No variants are out of stock" and "Show both"', () => {
    renderInPage('out');
    expect(screen.getByRole('heading', { level: 2, name: LOW_STOCK.noOutTitle })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: LOW_STOCK.emptyTitle })).toBeNull();
    expectShowBoth();
  });

  it('Part B §6 show=low with no rows: "No variants are low on stock" and "Show both"', () => {
    renderInPage('low');
    expect(screen.getByRole('heading', { level: 2, name: LOW_STOCK.noLowTitle })).toBeInTheDocument();
    expectShowBoth();
  });

  it.each([undefined, 'out', 'low'] as const)('A11Y-1 axe (WCAG 2.2 A/AA, jsdom): 0 violations for show=%s', async (show) => {
    const { container } = renderInPage(show);
    expect(await axeViolations(container)).toEqual([]);
  });

  it.each([undefined, 'out', 'low'] as const)('A11Y-17 show=%s adds no h1 of its own (the page keeps exactly one)', (show) => {
    renderInPage(show);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});
