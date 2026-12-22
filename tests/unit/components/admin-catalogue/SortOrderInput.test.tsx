// 03a step 15 — SortOrderInput (spec Part B §2, §4–§5, §12; A11Y-4 labels, A11Y-5 errors).
// Contract ('@/components/admin/catalogue/sort-order-input'):
//   export function SortOrderInput(props: { name?: string; defaultValue?: number; error?: string })
//   A number input (type="number" or inputmode="numeric") labelled "Display order", name defaults to "sortOrder",
//   default value 0, helper "Lower numbers show first." linked by aria-describedby; no drag control.
//   error → aria-invalid="true" and the error text also in its aria-describedby.
import { render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { SORT_ORDER } from '../../../fixtures/admin-catalogue-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { name?: string; defaultValue?: number; error?: string };
let SortOrderInput: ComponentType<Props>;
beforeAll(async () => {
  SortOrderInput = await loadExport<ComponentType<Props>>('@/components/admin/catalogue/sort-order-input', 'SortOrderInput');
});

const describedText = (el: HTMLElement) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');

describe('Part B §2 SortOrderInput', () => {
  it('A11Y-4 labelled "Display order", name sortOrder, default 0, helper linked', () => {
    render(<SortOrderInput />);
    const input = screen.getByLabelText(SORT_ORDER.label) as HTMLInputElement;
    expect(input.name).toBe('sortOrder');
    expect(input.value).toBe('0');
    expect(input.type === 'number' || input.getAttribute('inputmode') === 'numeric').toBe(true);
    expect(describedText(input)).toContain(SORT_ORDER.helper);
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('Part B §2 keeps a given value and name', () => {
    render(<SortOrderInput name="order" defaultValue={30} />);
    const input = screen.getByLabelText(SORT_ORDER.label) as HTMLInputElement;
    expect(input.name).toBe('order');
    expect(input.value).toBe('30');
  });

  it('A11Y-5 an error marks the field invalid and is described', () => {
    render(<SortOrderInput error="Enter a whole number from -100,000 to 100,000." />);
    const input = screen.getByLabelText(SORT_ORDER.label);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(describedText(input)).toContain('Enter a whole number from -100,000 to 100,000.');
  });
});
