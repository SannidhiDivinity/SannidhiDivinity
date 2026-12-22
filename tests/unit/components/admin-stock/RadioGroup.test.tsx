// 03b step 16 — RadioGroup (spec Part B §2 RadioGroup contract; §4 "Change" / "Reason"; §8.2 "Change type" /
// "Direction"; A11Y-5 groups, labels, required, option hints in the radio's description; A11Y-6 errors tied to the
// group with icon + text, aria-invalid on the radios; A11Y-14 48 px rows).
// Contract ('@/components/ui/radio-group', client component):
//   export function RadioGroup(props: {
//     name: string;                                    // native radio `name` (form field)
//     legend: string;                                  // visible <legend>; the group's accessible name
//     options: { value: string; label: string; hint?: string }[];
//     value: string | null;                            // controlled; null = nothing chosen (no default)
//     onChange(value: string): void;
//     required?: boolean;                              // each radio gets `required` or aria-required="true"
//     helper?: string;                                 // shown under the legend, in the fieldset's aria-describedby
//     error?: string;                                  // icon + text, in the fieldset's aria-describedby;
//                                                      // every radio gets aria-invalid="true"
//     id?: string;
//   })
//   <fieldset> + <legend>; one native <input type="radio"> per option, each with a visible <label> (its accessible
//   name); an option hint is a separate element linked by the radio's aria-describedby. The whole option row is the
//   click target with min-h-12 (48 px) on the <label> or the row element wrapping it. Arrow keys: native radios.
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ADJUST, REASON_HINTS, REASONS } from '../../../fixtures/admin-stock-copy';
import { loadExport } from '../../../fixtures/load-component';

type Option = { value: string; label: string; hint?: string };
type Props = {
  name: string;
  legend: string;
  options: Option[];
  value: string | null;
  onChange(value: string): void;
  required?: boolean;
  helper?: string;
  error?: string;
  id?: string;
};
let RadioGroup: ComponentType<Props>;
beforeAll(async () => {
  RadioGroup = await loadExport<ComponentType<Props>>('@/components/ui/radio-group', 'RadioGroup');
});

const CHANGE: Option[] = [
  { value: 'down', label: ADJUST.remove, hint: ADJUST.removeHint },
  { value: 'up', label: ADJUST.add, hint: ADJUST.addHint },
];
const REASON_DOWN: Option[] = [
  { value: 'damaged', label: REASONS.damaged },
  { value: 'expired', label: REASONS.expired },
  { value: 'count_correction', label: REASONS.count_correction, hint: REASON_HINTS.countCorrectionDown },
];

const isRequired = (el: HTMLElement) => el.hasAttribute('required') || el.getAttribute('aria-required') === 'true';

describe('Part B §2 RadioGroup', () => {
  it('A11Y-5 a fieldset group named by its legend, one native radio per option named by its label, in order', () => {
    render(<RadioGroup name="direction" legend={ADJUST.change} options={CHANGE} value={null} onChange={() => {}} />);
    const group = screen.getByRole('group', { name: ADJUST.change });
    expect(group.tagName).toBe('FIELDSET');
    expect(group.querySelector('legend')?.textContent?.trim()).toBe(ADJUST.change);
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(['down', 'up']);
    expect(within(group).getByRole('radio', { name: ADJUST.remove })).toHaveAttribute('type', 'radio');
    expect(within(group).getByRole('radio', { name: ADJUST.add })).toHaveAttribute('name', 'direction');
    for (const r of radios) expect(r).toHaveAttribute('name', 'direction');
  });

  it('A11Y-5 each option hint is in its own radio\'s description, not in the other radios\'', () => {
    render(<RadioGroup name="direction" legend={ADJUST.change} options={CHANGE} value={null} onChange={() => {}} />);
    expect(screen.getByRole('radio', { name: ADJUST.remove })).toHaveAccessibleDescription(expect.stringContaining(ADJUST.removeHint));
    expect(screen.getByRole('radio', { name: ADJUST.add })).toHaveAccessibleDescription(expect.stringContaining(ADJUST.addHint));
    expect(screen.getByRole('radio', { name: ADJUST.add })).not.toHaveAccessibleDescription(expect.stringContaining(ADJUST.removeHint));
  });

  it('A11Y-5 an option without a hint has no hint description', () => {
    render(<RadioGroup name="reasonCode" legend={ADJUST.reason} options={REASON_DOWN} value={null} onChange={() => {}} />);
    expect(screen.getByRole('radio', { name: REASONS.damaged })).not.toHaveAccessibleDescription(expect.stringContaining(REASON_HINTS.countCorrectionDown));
    expect(screen.getByRole('radio', { name: REASONS.count_correction })).toHaveAccessibleDescription(
      expect.stringContaining(REASON_HINTS.countCorrectionDown),
    );
  });

  it('Part B §4 no default: value null → nothing checked; value → that radio checked', () => {
    const { rerender } = render(<RadioGroup name="direction" legend={ADJUST.change} options={CHANGE} value={null} onChange={() => {}} />);
    expect(screen.getAllByRole('radio').filter((r) => (r as HTMLInputElement).checked)).toHaveLength(0);
    rerender(<RadioGroup name="direction" legend={ADJUST.change} options={CHANGE} value="up" onChange={() => {}} />);
    expect(screen.getByRole('radio', { name: ADJUST.add })).toBeChecked();
    expect(screen.getByRole('radio', { name: ADJUST.remove })).not.toBeChecked();
  });

  it('Part B §2 choosing an option (click on its label row) calls onChange with its value', () => {
    const onChange = vi.fn();
    render(<RadioGroup name="direction" legend={ADJUST.change} options={CHANGE} value={null} onChange={onChange} />);
    fireEvent.click(screen.getByText(ADJUST.add));
    expect(onChange).toHaveBeenCalledWith('up');
  });

  it('A11Y-5 required: every radio carries required or aria-required="true"; optional groups do not', () => {
    const { rerender } = render(<RadioGroup name="direction" legend={ADJUST.change} options={CHANGE} value={null} onChange={() => {}} required />);
    for (const r of screen.getAllByRole('radio')) expect(isRequired(r)).toBe(true);
    rerender(<RadioGroup name="direction" legend={ADJUST.change} options={CHANGE} value={null} onChange={() => {}} />);
    for (const r of screen.getAllByRole('radio')) expect(isRequired(r)).toBe(false);
  });

  it('A11Y-6 error: text with an icon, in the group\'s description; every radio aria-invalid', () => {
    render(
      <RadioGroup name="reasonCode" legend={ADJUST.reason} options={REASON_DOWN} value={null} onChange={() => {}} required error={ADJUST.chooseReason} />,
    );
    const group = screen.getByRole('group', { name: ADJUST.reason });
    expect(group).toHaveAccessibleDescription(expect.stringContaining(ADJUST.chooseReason));
    const errorEl = within(group).getByText(ADJUST.chooseReason);
    const errorBox = errorEl.closest('[id]') ?? errorEl;
    expect(errorBox.querySelector('svg[aria-hidden="true"]') ?? errorBox.parentElement?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    for (const r of within(group).getAllByRole('radio')) expect(r).toHaveAttribute('aria-invalid', 'true');
  });

  it('A11Y-6 no error: no radio is aria-invalid', () => {
    render(<RadioGroup name="reasonCode" legend={ADJUST.reason} options={REASON_DOWN} value={null} onChange={() => {}} />);
    for (const r of screen.getAllByRole('radio')) expect(r).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('Part B §4 helper with no options ("Choose remove or add first."): group described by the helper, no radios', () => {
    render(<RadioGroup name="reasonCode" legend={ADJUST.reason} options={[]} value={null} onChange={() => {}} helper={ADJUST.chooseChangeFirst} />);
    const group = screen.getByRole('group', { name: ADJUST.reason });
    expect(group).toHaveAccessibleDescription(expect.stringContaining(ADJUST.chooseChangeFirst));
    expect(within(group).queryAllByRole('radio')).toHaveLength(0);
  });

  it('A11Y-14 each option row is a 48 px (min-h-12) click target', () => {
    render(<RadioGroup name="direction" legend={ADJUST.change} options={CHANGE} value={null} onChange={() => {}} />);
    for (const radio of screen.getAllByRole('radio')) {
      const label = radio.closest('label') ?? document.querySelector(`label[for="${radio.id}"]`);
      expect(label, 'each radio has a <label>').not.toBeNull();
      const row = label!.classList.contains('min-h-12') ? label : label!.parentElement;
      expect(row?.className).toMatch(/\bmin-h-12\b/);
    }
  });
});
