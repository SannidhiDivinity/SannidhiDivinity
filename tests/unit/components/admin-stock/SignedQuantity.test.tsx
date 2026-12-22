// 03b step 16 — SignedQuantity (spec Part B §2; §5 "On hand +10", "On hand −5", "Reserved +2"; A11Y-15 sign + word +
// icon, never colour alone; A11Y-19 "On hand −5" with sr-only "removed").
// Contract ('@/components/admin/signed-quantity'):
//   export function SignedQuantity(props: { value: number; label?: string; kind: 'onHand' | 'reserved' })
//   value ≠ 0 (callers render one per non-zero delta). Renders, in this DOM order: the optional visible `label`
//   ("On hand" / "Reserved"), a visually hidden (class "sr-only") word "added" (value > 0) or "removed" (value < 0),
//   then the signed number "+10" / "−5" (true minus U+2212, never "-"), plus an arrow icon (svg aria-hidden).
//   Colour is a secondary cue only: never the error colour (a removal is not a mistake).
import { render } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { SIGNED } from '../../../fixtures/admin-stock-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { value: number; label?: string; kind: 'onHand' | 'reserved' };
let SignedQuantity: ComponentType<Props>;
beforeAll(async () => {
  SignedQuantity = await loadExport<ComponentType<Props>>('@/components/admin/signed-quantity', 'SignedQuantity');
});

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
/** Whitespace-insensitive comparison (spacing between the label, sr-only word and number is the builder's). */
const squash = (s: string) => s.replace(/\s+/g, '');
/** Text a screen reader reads: aria-hidden subtrees removed (sr-only text kept). */
function spoken(el: Element): string {
  const c = el.cloneNode(true) as Element;
  c.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  return norm(c.textContent);
}
/** Text on screen: sr-only and aria-hidden removed. */
function visible(el: Element): string {
  const c = el.cloneNode(true) as Element;
  c.querySelectorAll('.sr-only, [aria-hidden="true"]').forEach((n) => n.remove());
  return norm(c.textContent);
}

describe('Part B §2 SignedQuantity', () => {
  it.each([
    [10, 'On hand', 'onHand', SIGNED.added, '+10'],
    [-5, 'On hand', 'onHand', SIGNED.removed, `${SIGNED.minus}5`],
    [2, 'Reserved', 'reserved', SIGNED.added, '+2'],
    [-2, 'Reserved', 'reserved', SIGNED.removed, `${SIGNED.minus}2`],
  ] as const)('A11Y-19 value %i with label "%s" → reads "%s %s %s"', (value, label, kind, word, number) => {
    const { container } = render(<SignedQuantity value={value} label={label} kind={kind} />);
    expect(squash(spoken(container))).toBe(squash(`${label} ${word} ${number}`));
    expect(squash(visible(container))).toBe(squash(`${label} ${number}`));
  });

  it.each([
    [7, SIGNED.added, '+7'],
    [-3, SIGNED.removed, `${SIGNED.minus}3`],
  ] as const)('Part B §2 without a label: value %i → "%s %s"', (value, word, number) => {
    const { container } = render(<SignedQuantity value={value} kind="onHand" />);
    expect(squash(spoken(container))).toBe(squash(`${word} ${number}`));
  });

  it('A11Y-15 the word is visually hidden (sr-only) and comes before the number', () => {
    const { container } = render(<SignedQuantity value={-5} label="On hand" kind="onHand" />);
    const sr = [...container.querySelectorAll('.sr-only')].find((n) => norm(n.textContent) === SIGNED.removed);
    expect(sr, 'an sr-only "removed"').toBeDefined();
    const text = norm(container.textContent);
    expect(text.indexOf(SIGNED.removed)).toBeLessThan(text.indexOf(`${SIGNED.minus}5`));
  });

  it('A11Y-15 a true minus sign (U+2212), never an ASCII hyphen-minus', () => {
    const { container } = render(<SignedQuantity value={-12} kind="onHand" />);
    expect(container.textContent).toContain('\u221212');
    expect(container.textContent).not.toMatch(/-12/);
  });

  it.each([5, -5])('A11Y-15 value %i carries an arrow icon that is aria-hidden', (value) => {
    const { container } = render(<SignedQuantity value={value} kind="onHand" />);
    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBeGreaterThan(0);
    for (const s of svgs) expect(s).toHaveAttribute('aria-hidden', 'true');
  });

  it('A11Y-15 a removal is never styled with the error colour', () => {
    const { container } = render(<SignedQuantity value={-5} label="On hand" kind="onHand" />);
    expect(container.innerHTML).not.toMatch(/\btext-error\b/);
  });
});
