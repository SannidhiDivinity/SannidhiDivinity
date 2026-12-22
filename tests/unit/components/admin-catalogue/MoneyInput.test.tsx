// 03a step 14 — MoneyInput (spec Part B §2, §5, A11Y-4, A11Y-18; Part C row A11Y-18).
// Contract ('@/components/ui/money-input'): a text input for rupees, like the 01 Input:
//   export function MoneyInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> &
//     { label: string; helper?: string; error?: string })
//   - <label> → the input (getByLabelText(label)); a visible "₹" prefix that is aria-hidden (the label says "(₹)");
//   - inputmode="decimal", type="text"; name / defaultValue / required pass through (plain form post, no JS needed);
//   - helper and error are linked with aria-describedby; error sets aria-invalid="true";
//   - on blur, commas are stripped from the value ("1,799.50" → "1799.50"); the server strips them too (C14).
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MoneyInput } from '@/components/ui/money-input';

const LABEL = 'Price (₹)';
const HELPER = 'Inclusive of all taxes.';
const ERROR = 'Enter a price in rupees, like 1799 or 1799.50.';

function describedText(el: HTMLElement): string {
  return (el.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
}

describe('A11Y-4 / A11Y-18 MoneyInput', () => {
  it('A11Y-18 labelled input with inputmode decimal, type text, name and value passed through', () => {
    render(<MoneyInput label={LABEL} name="price" defaultValue="1799" required />);
    const input = screen.getByLabelText(LABEL) as HTMLInputElement;
    expect(input.tagName).toBe('INPUT');
    expect(input).toHaveAttribute('inputmode', 'decimal');
    expect(input.type).toBe('text');
    expect(input.name).toBe('price');
    expect(input.value).toBe('1799');
    expect(input.required || input.getAttribute('aria-required') === 'true').toBe(true);
  });

  it('A11Y-18 a visible "₹" prefix that screen readers skip', () => {
    const { container } = render(<MoneyInput label={LABEL} name="price" />);
    const prefix = [...container.querySelectorAll('[aria-hidden="true"]')].find((el) => el.textContent?.trim() === '₹');
    expect(prefix).toBeDefined();
  });

  it('A11Y-4 helper linked by aria-describedby; no error → not invalid', () => {
    render(<MoneyInput label={LABEL} name="price" helper={HELPER} />);
    const input = screen.getByLabelText(LABEL);
    expect(describedText(input)).toContain(HELPER);
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('A11Y-18 error → aria-invalid and the message in its description', () => {
    render(<MoneyInput label={LABEL} name="price" helper={HELPER} error={ERROR} />);
    const input = screen.getByLabelText(LABEL);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(describedText(input)).toContain(ERROR);
    expect(describedText(input)).toContain(HELPER);
  });

  it('A11Y-18 "1,799.50" → "1799.50" after blur (commas stripped)', () => {
    render(<MoneyInput label={LABEL} name="price" />);
    const input = screen.getByLabelText(LABEL) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '1,799.50' } });
    fireEvent.blur(input);
    expect(input.value).toBe('1799.50');
  });

  it('A11Y-18 "1,00,000" (Indian grouping) → "100000" after blur', () => {
    render(<MoneyInput label={LABEL} name="price" />);
    const input = screen.getByLabelText(LABEL) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '1,00,000' } });
    fireEvent.blur(input);
    expect(input.value).toBe('100000');
  });
});
