// 03b step 16 — BeforeAfter (spec Part B §2; §4 dialog "On hand: {before} → {after}"; §8.3 preview "₹1,000 → ₹1,100
// (+₹100)", "₹1,200 (unchanged)"; A11Y-9 "before → after with sr-only 'changes to' (no arrow-only meaning)";
// A11Y-15 text, never colour alone).
// Contract ('@/components/admin/before-after'):
//   export function BeforeAfter(props: { before: number; after: number; format: 'rupees' | 'count'; showDiff?: boolean;
//     unchanged?: boolean })
//   format 'rupees': numbers are integer paise, shown as en-IN rupees (₹1,000; ₹49.50; ₹1,00,000: the 02 formatPaise
//   rule). format 'count': plain integers. Renders "{before} → {after}" where the arrow is aria-hidden and followed by
//   visually hidden (sr-only) "changes to". showDiff adds "(+₹100)" / "(−₹50)" / "(+5)" / "(−5)" (true minus U+2212).
//   unchanged prints the single value with the visible word "(unchanged)" and no arrow.
import { render } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { BEFORE_AFTER } from '../../../fixtures/admin-stock-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { before: number; after: number; format: 'rupees' | 'count'; showDiff?: boolean; unchanged?: boolean };
let BeforeAfter: ComponentType<Props>;
beforeAll(async () => {
  BeforeAfter = await loadExport<ComponentType<Props>>('@/components/admin/before-after', 'BeforeAfter');
});

const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, '');
function spoken(el: Element): string {
  const c = el.cloneNode(true) as Element;
  c.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  return squash(c.textContent);
}
function visible(el: Element): string {
  const c = el.cloneNode(true) as Element;
  c.querySelectorAll('.sr-only').forEach((n) => n.remove());
  return squash(c.textContent);
}

describe('Part B §2 BeforeAfter', () => {
  it.each([
    [100000, 110000, '₹1,000', '₹1,100'],
    [4950, 5400, '₹49.50', '₹54'],
    [10000000, 11000000, '₹1,00,000', '₹1,10,000'],
  ])('A11Y-9 rupees %i → %i paise: visible "%s → %s", read "… changes to …"', (before, after, b, a) => {
    const { container } = render(<BeforeAfter before={before} after={after} format="rupees" />);
    expect(visible(container)).toBe(squash(`${b} → ${a}`));
    expect(spoken(container)).toBe(squash(`${b} ${BEFORE_AFTER.changesTo} ${a}`));
  });

  it('A11Y-9 count 12 → 7', () => {
    const { container } = render(<BeforeAfter before={12} after={7} format="count" />);
    expect(visible(container)).toBe(squash('12 → 7'));
    expect(spoken(container)).toBe(squash(`12 ${BEFORE_AFTER.changesTo} 7`));
  });

  it('A11Y-9 the arrow is aria-hidden and "changes to" is sr-only', () => {
    const { container } = render(<BeforeAfter before={12} after={7} format="count" />);
    const arrow = [...container.querySelectorAll('[aria-hidden="true"]')].find((n) => n.textContent?.includes('→'));
    expect(arrow, 'an aria-hidden arrow').toBeDefined();
    const sr = [...container.querySelectorAll('.sr-only')].find((n) => squash(n.textContent) === squash(BEFORE_AFTER.changesTo));
    expect(sr, 'sr-only "changes to"').toBeDefined();
  });

  it.each([
    [100000, 110000, 'rupees', '(+₹100)'],
    [100000, 95000, 'rupees', '(\u2212₹50)'],
    [12, 17, 'count', '(+5)'],
    [12, 7, 'count', '(\u22125)'],
  ] as const)('Part B §2 showDiff: %i → %i (%s) adds "%s"', (before, after, format, diff) => {
    const { container } = render(<BeforeAfter before={before} after={after} format={format} showDiff />);
    expect(visible(container).endsWith(squash(diff))).toBe(true);
    expect(container.textContent).not.toMatch(/\(-/);
  });

  it('Part B §2 without showDiff there is no difference in brackets', () => {
    const { container } = render(<BeforeAfter before={100000} after={110000} format="rupees" />);
    expect(container.textContent).not.toContain('(');
  });

  it('Part B §8.3 unchanged: the single value and the visible word "(unchanged)", no arrow, no "changes to"', () => {
    const { container } = render(<BeforeAfter before={120000} after={120000} format="rupees" unchanged />);
    expect(visible(container)).toBe(squash(`₹1,200 ${BEFORE_AFTER.unchanged}`));
    expect(container.textContent).not.toContain('→');
    expect(container.textContent).not.toContain(BEFORE_AFTER.changesTo);
  });
});
