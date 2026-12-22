// 03a step 14 — SpecListEditor (spec Part B §2, §4 item 6, A11Y-4; AC-6 ≤ 20 pairs; Part C row A11Y-4).
// Contract ('@/components/admin/catalogue/spec-list-editor'), a client component inside the product form:
//   export function SpecListEditor({ defaultValue, error? }:
//     { defaultValue: { label: string; value: string }[]; error?: string })
//   - one <fieldset> per row with <legend> "Specification {n}" (1-based, renumbered after every change);
//   - in each row a "Label" input named `specLabel` and a "Value" input named `specValue` (the form posts the
//     pairs in row order; catalogue actions read them with getAll), maxLength 40 / 120;
//   - per-row buttons (type="button", never submit) "Move specification {n} up", "Move specification {n} down",
//     "Remove specification {n}";
//   - "Add specification" (type="button") adds an empty row and focuses its Label; at 20 rows it is not rendered
//     and the note "You can add up to 20." shows instead;
//   - after a remove, focus moves to the Label of the row that took its place, or to "Add specification" when the
//     removed row was the last one.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SpecListEditor } from '@/components/admin/catalogue/spec-list-editor';
import { SPEC_LIST } from '../../../fixtures/admin-catalogue-copy';

const TWO = [
  { label: 'Material', value: 'Brass' },
  { label: 'Height', value: '12 inch' },
];

function pairs(container: HTMLElement): [string, string][] {
  const labels = [...container.querySelectorAll<HTMLInputElement>('input[name="specLabel"]')].map((i) => i.value);
  const values = [...container.querySelectorAll<HTMLInputElement>('input[name="specValue"]')].map((i) => i.value);
  expect(labels.length).toBe(values.length);
  return labels.map((l, i) => [l, values[i] ?? '']);
}
const row = (n: number) => screen.getByRole('group', { name: SPEC_LIST.legend(n) });

describe('A11Y-4 SpecListEditor', () => {
  it('A11Y-4 one fieldset per row with legend "Specification n" and labelled Label / Value inputs', () => {
    const { container } = render(<SpecListEditor defaultValue={TWO} />);
    for (const [i, spec] of TWO.entries()) {
      const group = row(i + 1);
      expect(within(group).getByLabelText(SPEC_LIST.label)).toHaveValue(spec.label);
      expect(within(group).getByLabelText(SPEC_LIST.value)).toHaveValue(spec.value);
      expect(within(group).getByLabelText(SPEC_LIST.label)).toHaveAttribute('name', 'specLabel');
      expect(within(group).getByLabelText(SPEC_LIST.value)).toHaveAttribute('name', 'specValue');
    }
    expect(pairs(container)).toEqual([
      ['Material', 'Brass'],
      ['Height', '12 inch'],
    ]);
  });

  it('A11Y-4 per-row buttons name their target; none of them submits the form', () => {
    render(<SpecListEditor defaultValue={TWO} />);
    for (const n of [1, 2]) {
      expect(screen.getByRole('button', { name: SPEC_LIST.remove(n) })).toHaveAttribute('type', 'button');
    }
    expect(screen.getByRole('button', { name: SPEC_LIST.down(1) })).toHaveAttribute('type', 'button');
    expect(screen.getByRole('button', { name: SPEC_LIST.up(2) })).toHaveAttribute('type', 'button');
    expect(screen.getByRole('button', { name: SPEC_LIST.add })).toHaveAttribute('type', 'button');
  });

  it('A11Y-4 Add specification adds an empty row 3 and focuses its Label', () => {
    const { container } = render(<SpecListEditor defaultValue={TWO} />);
    fireEvent.click(screen.getByRole('button', { name: SPEC_LIST.add }));
    expect(within(row(3)).getByLabelText(SPEC_LIST.label)).toHaveFocus();
    expect(pairs(container)).toHaveLength(3);
  });

  it('A11Y-4 an empty list still offers Add specification', () => {
    const { container } = render(<SpecListEditor defaultValue={[]} />);
    expect(pairs(container)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: SPEC_LIST.add }));
    expect(within(row(1)).getByLabelText(SPEC_LIST.label)).toHaveFocus();
  });

  it('A11Y-4 Remove specification 1 → row 2 becomes "Specification 1" and its Label gets focus', () => {
    const { container } = render(<SpecListEditor defaultValue={TWO} />);
    fireEvent.click(screen.getByRole('button', { name: SPEC_LIST.remove(1) }));
    expect(pairs(container)).toEqual([['Height', '12 inch']]);
    expect(screen.queryByRole('group', { name: SPEC_LIST.legend(2) })).toBeNull();
    expect(within(row(1)).getByLabelText(SPEC_LIST.label)).toHaveFocus();
  });

  it('A11Y-4 removing the last row moves focus to Add specification', () => {
    render(<SpecListEditor defaultValue={TWO} />);
    fireEvent.click(screen.getByRole('button', { name: SPEC_LIST.remove(2) }));
    expect(screen.getByRole('button', { name: SPEC_LIST.add })).toHaveFocus();
  });

  it('A11Y-4 Move specification 2 up swaps the rows (typed values kept)', () => {
    const { container } = render(<SpecListEditor defaultValue={TWO} />);
    fireEvent.change(within(row(2)).getByLabelText(SPEC_LIST.value), { target: { value: '15 inch' } });
    fireEvent.click(screen.getByRole('button', { name: SPEC_LIST.up(2) }));
    expect(pairs(container)).toEqual([
      ['Height', '15 inch'],
      ['Material', 'Brass'],
    ]);
  });

  it('A11Y-4 Move specification 1 down swaps the rows', () => {
    const { container } = render(<SpecListEditor defaultValue={TWO} />);
    fireEvent.click(screen.getByRole('button', { name: SPEC_LIST.down(1) }));
    expect(pairs(container)).toEqual([
      ['Height', '12 inch'],
      ['Material', 'Brass'],
    ]);
  });

  it('AC-6 at 20 rows there is no Add button and the note "You can add up to 20." shows', () => {
    const twenty = Array.from({ length: 20 }, (_, i) => ({ label: `L${i + 1}`, value: `V${i + 1}` }));
    render(<SpecListEditor defaultValue={twenty} />);
    expect(screen.queryByRole('button', { name: SPEC_LIST.add })).toBeNull();
    expect(screen.getByText(SPEC_LIST.max)).toBeInTheDocument();
    expect(screen.getAllByRole('group')).toHaveLength(20);
  });

  it('AC-6 adding the 20th row hides the Add button', () => {
    const nineteen = Array.from({ length: 19 }, (_, i) => ({ label: `L${i + 1}`, value: `V${i + 1}` }));
    render(<SpecListEditor defaultValue={nineteen} />);
    fireEvent.click(screen.getByRole('button', { name: SPEC_LIST.add }));
    expect(screen.queryByRole('button', { name: SPEC_LIST.add })).toBeNull();
    expect(screen.getByText(SPEC_LIST.max)).toBeInTheDocument();
  });

  it('AC-6 Label and Value carry the 40 / 120 character limits', () => {
    render(<SpecListEditor defaultValue={TWO} />);
    expect(within(row(1)).getByLabelText(SPEC_LIST.label)).toHaveAttribute('maxlength', '40');
    expect(within(row(1)).getByLabelText(SPEC_LIST.value)).toHaveAttribute('maxlength', '120');
  });
});
