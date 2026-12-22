// 03b step 21 — PriceRuleForm, step 2 "Choose the change" of /admin/catalogue/prices (spec Part A AC-18, AC-19, FR-4,
// FR-7; Part B §8.2, "Preview-time states" Validation row, §10; A11Y-5, A11Y-6; D4, D5; C7; plan P2, P4).
// Contract ('@/components/admin/prices/price-rule-form', 'use client'):
//   export function PriceRuleForm(props: {
//     filter: { q?: string; category?: string; status?: 'active' | 'inactive' };     // parseBulkPriceParams().filter
//     raw: { mode?: string; direction?: string; value?: string; mrp?: string };      // parseBulkPriceParams().raw
//     errors?: Partial<Record<'mode' | 'direction' | 'value' | 'applyToMrp', string>>; // parseBulkPriceParams().ruleErrors
//     onEdit?: () => void;   // called on every change of a rule field (feeds the stale-preview banner, Part B §8.3)
//   })
//   * ONE <form method="get"> (action '/admin/catalogue/prices' or none) that also carries the current step 1 filters
//     as hidden inputs named q / category / status (only those that are set), so a preview always matches the
//     selection on screen and the rule goes into the URL (FR-4, C7). Field names are the URL keys: `mode`
//     (percent | amount | set), `direction` (up | down), `value`, `mrp` (checkbox, value "1"). Submit button
//     "Preview changes" with id="preview-changes" (PricePreview moves focus to it when a preview is stale).
//   * RadioGroup "Change type" (no default): "Change by percentage" · "Change by rupees" · "Set to a price".
//     RadioGroup "Direction" ("Increase" up · "Decrease" down) for percent / amount; NOT rendered for "Set to a price".
//     Amount label follows the type: "Percentage (%)" (inputmode decimal) · "Amount (₹)" · "New price (₹)" whose
//     description holds "Inclusive of all taxes." and "Each variant keeps its MRP. …" (D4). Checkbox "Change MRP by
//     the same rule" (description: Part B helper) for percent / amount only, not rendered for "Set to a price".
//     The rounding note is always shown.
//   * Server render (no effects, no JS): the three `mode` radios, an input named `value` and the submit button exist,
//     so the form works without JavaScript; `raw` pre-fills the fields (a preview URL re-renders the same form).
//   * `errors` (server, no-JS path): each message on its own field/group (aria-invalid + aria-describedby; radios of
//     a group aria-invalid); ErrorSummary role="alert" "Fix {n} problems to preview" when 2 or more. The page passes
//     parseBulkPriceParams().ruleErrors, i.e. Part B copy, never the generic "This value is not valid.".
//   * With JS the form's submit handler validates first (Part B §8.2 limits, D5) and calls preventDefault on any
//     error: messages per field as above, ErrorSummary for 2+, focus on the first invalid control (first radio of a
//     group). A valid rule submits normally (GET).
// Copy expectations are literals (tests/fixtures/admin-stock-copy.ts), never imported from src.
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BULK, BULK_ERRORS, BULK_TEXT } from '../../../fixtures/admin-stock-copy';
import { loadExport } from '../../../fixtures/load-component';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/catalogue/prices',
  useSearchParams: () => new URLSearchParams(),
}));

type RuleField = 'mode' | 'direction' | 'value' | 'applyToMrp';
type Props = {
  filter: { q?: string; category?: string; status?: 'active' | 'inactive' };
  raw: { mode?: string; direction?: string; value?: string; mrp?: string };
  errors?: Partial<Record<RuleField, string>>;
  onEdit?: () => void;
};
let PriceRuleForm: ComponentType<Props>;

beforeAll(async () => {
  PriceRuleForm = await loadExport<ComponentType<Props>>('@/components/admin/prices/price-rule-form', 'PriceRuleForm');
});

const CAT = '30000000-0000-4000-8000-0000000000c1';
const mount = (p: Partial<Props> = {}) => render(<PriceRuleForm filter={{}} raw={{}} {...p} />);
const group = (name: string) => screen.getByRole('group', { name });
const queryGroup = (name: string) => screen.queryByRole('group', { name });
const pick = (groupName: string, option: string) => fireEvent.click(within(group(groupName)).getByRole('radio', { name: option }));
const mode = (m: 'percent' | 'amount' | 'set') => pick(BULK.changeType, m === 'percent' ? BULK.byPercent : m === 'amount' ? BULK.byRupees : BULK.setTo);
const direction = (d: 'up' | 'down') => pick(BULK.direction, d === 'up' ? BULK.increase : BULK.decrease);
const amountField = (label: string) => screen.getByLabelText(label, { exact: true }) as HTMLInputElement;
const setAmount = (label: string, v: string) => fireEvent.change(amountField(label), { target: { value: v } });
const theForm = () => {
  const form = screen.getByRole('button', { name: BULK.previewChanges }).closest('form');
  expect(form, '"Preview changes" sits inside the rule form').not.toBeNull();
  return form as HTMLFormElement;
};
/** fireEvent returns false when a handler called preventDefault: false = the browser would NOT navigate. */
const submit = () => fireEvent.submit(theForm());
const describedText = (el: Element) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
const radiosOf = (name: string) => within(group(name)).getAllByRole('radio') as HTMLInputElement[];
const alertWith = (text: string) => screen.queryAllByRole('alert').filter((a) => (a.textContent ?? '').includes(text));

describe('Part B §8.2 fields (A11Y-5)', () => {
  it('AC-18 "Change type" offers the three types, values percent / amount / set, none chosen by default', () => {
    mount();
    const radios = radiosOf(BULK.changeType);
    expect(radios.map((r) => r.value)).toEqual(['percent', 'amount', 'set']);
    expect(radios.map((r) => r.name)).toEqual(['mode', 'mode', 'mode']);
    expect(radios.map((r) => r.checked)).toEqual([false, false, false]);
    expect(within(group(BULK.changeType)).getByRole('radio', { name: BULK.byPercent })).toBe(radios[0]);
    expect(within(group(BULK.changeType)).getByRole('radio', { name: BULK.byRupees })).toBe(radios[1]);
    expect(within(group(BULK.changeType)).getByRole('radio', { name: BULK.setTo })).toBe(radios[2]);
  });

  it('AC-18 percentage: Direction group (up / down), "Percentage (%)" with inputmode decimal, MRP checkbox, rounding note', () => {
    mount();
    mode('percent');
    const dirs = radiosOf(BULK.direction);
    expect(dirs.map((r) => [r.name, r.value])).toEqual([
      ['direction', 'up'],
      ['direction', 'down'],
    ]);
    expect(within(group(BULK.direction)).getByRole('radio', { name: BULK.increase }).getAttribute('value')).toBe('up');
    expect(within(group(BULK.direction)).getByRole('radio', { name: BULK.decrease }).getAttribute('value')).toBe('down');
    const pct = amountField(BULK.percent);
    expect(pct.name).toBe('value');
    expect(pct.getAttribute('inputmode')).toBe('decimal');
    const mrp = screen.getByRole('checkbox', { name: BULK.applyToMrp }) as HTMLInputElement;
    expect(mrp.name).toBe('mrp');
    expect(mrp.value).toBe('1');
    expect(mrp.checked).toBe(false);
    expect(describedText(mrp)).toContain(BULK.mrpHelper);
    expect(screen.getByText(BULK.rounding, { exact: false })).toBeInTheDocument();
  });

  it('AC-18 rupees: Direction group and "Amount (₹)"; the MRP checkbox stays', () => {
    mount();
    mode('amount');
    expect(group(BULK.direction)).toBeInTheDocument();
    expect(amountField(BULK.amount).name).toBe('value');
    expect(screen.queryByLabelText(BULK.percent, { exact: true })).toBeNull();
    expect(screen.getByRole('checkbox', { name: BULK.applyToMrp })).toBeInTheDocument();
  });

  it('AC-19 / D4 "Set to a price": no Direction group, no MRP checkbox; "New price (₹)" says taxes are included and MRP is kept', () => {
    mount();
    mode('percent');
    fireEvent.click(screen.getByRole('checkbox', { name: BULK.applyToMrp }));
    mode('set');
    expect(queryGroup(BULK.direction)).toBeNull();
    expect(screen.queryByRole('checkbox', { name: BULK.applyToMrp })).toBeNull();
    expect(theForm().querySelector('input[name="mrp"]'), 'no mrp field is submitted with "Set to"').toBeNull();
    const price = amountField(BULK.newPrice);
    expect(price.name).toBe('value');
    expect(describedText(price)).toContain(BULK.inclusiveTaxes);
    expect(describedText(price)).toContain(BULK.setKeepsMrp);
    expect(screen.getByText(BULK.rounding, { exact: false })).toBeInTheDocument();
  });

  it('FR-4 / C7 one GET form carrying the step 1 filters as hidden fields; "Preview changes" is its submit (id preview-changes)', () => {
    mount({ filter: { q: 'ghee', category: CAT, status: 'inactive' } });
    const form = theForm();
    expect((form.getAttribute('method') ?? 'get').toLowerCase()).toBe('get');
    const action = form.getAttribute('action');
    if (action !== null && action !== '') expect(action).toBe('/admin/catalogue/prices');
    const hidden = Object.fromEntries(
      [...form.querySelectorAll<HTMLInputElement>('input[type="hidden"]')].filter((i) => ['q', 'category', 'status'].includes(i.name)).map((i) => [i.name, i.value]),
    );
    expect(hidden).toEqual({ q: 'ghee', category: CAT, status: 'inactive' });
    const button = screen.getByRole('button', { name: BULK.previewChanges }) as HTMLButtonElement;
    expect(button.type).toBe('submit');
    expect(button.id).toBe(BULK_TEXT.previewButtonId);
    expect(form.contains(group(BULK.changeType))).toBe(true);
  });

  it('FR-4 only the filters that are set become hidden fields', () => {
    mount({ filter: { category: CAT } });
    const names = [...theForm().querySelectorAll<HTMLInputElement>('input[type="hidden"]')].map((i) => i.name).filter((n) => ['q', 'category', 'status'].includes(n));
    expect(names).toEqual(['category']);
  });

  it('FR-4 a preview URL re-renders the form filled in (raw values from the URL)', () => {
    mount({ raw: { mode: 'percent', direction: 'down', value: '12.5', mrp: '1' } });
    expect((within(group(BULK.changeType)).getByRole('radio', { name: BULK.byPercent }) as HTMLInputElement).checked).toBe(true);
    expect((within(group(BULK.direction)).getByRole('radio', { name: BULK.decrease }) as HTMLInputElement).checked).toBe(true);
    expect(amountField(BULK.percent).value).toBe('12.5');
    expect((screen.getByRole('checkbox', { name: BULK.applyToMrp }) as HTMLInputElement).checked).toBe(true);
  });

  it('FR-4 no JavaScript: the server HTML already holds the three mode radios, a `value` input and the submit button', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToString(<PriceRuleForm filter={{ category: CAT }} raw={{}} />);
    expect([...host.querySelectorAll<HTMLInputElement>('input[type="radio"][name="mode"]')].map((r) => r.value)).toEqual(['percent', 'amount', 'set']);
    expect(host.querySelectorAll('input[type="radio"][name="mode"][checked]')).toHaveLength(0);
    expect(host.querySelectorAll('input[name="value"]').length).toBeGreaterThanOrEqual(1);
    expect(host.querySelector('input[type="hidden"][name="category"]')?.getAttribute('value')).toBe(CAT);
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === BULK.previewChanges);
    expect(button?.getAttribute('type') ?? 'submit').toBe('submit');
  });

  it('Part B §8.3 onEdit is called when any rule field changes (stale-preview banner input)', () => {
    const onEdit = vi.fn();
    mount({ onEdit, raw: { mode: 'percent', direction: 'up', value: '10' } });
    setAmount(BULK.percent, '12');
    expect(onEdit).toHaveBeenCalled();
    onEdit.mockClear();
    direction('down');
    expect(onEdit).toHaveBeenCalled();
    onEdit.mockClear();
    fireEvent.click(screen.getByRole('checkbox', { name: BULK.applyToMrp }));
    expect(onEdit).toHaveBeenCalled();
    onEdit.mockClear();
    mode('amount');
    expect(onEdit).toHaveBeenCalled();
  });
});

describe('Part B §8 "Validation (step 2)" — server errors without JavaScript (P4 ruleErrors)', () => {
  it('builder open item: a value error shows the Part B sentence on the amount field, not the generic line', () => {
    mount({ raw: { mode: 'percent', direction: 'down', value: '95' }, errors: { value: BULK_ERRORS.percentDown } });
    const field = amountField(BULK.percent);
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(describedText(field)).toContain(BULK_ERRORS.percentDown);
    expect(document.body.textContent).not.toContain(BULK_ERRORS.generic);
    expect(alertWith(BULK_TEXT.errorSummary(1))).toHaveLength(0);
  });

  it('A11Y-6 a direction error sits on the Direction group and marks its radios aria-invalid', () => {
    mount({ raw: { mode: 'amount', value: '50' }, errors: { direction: BULK_ERRORS.chooseDirection } });
    expect(describedText(group(BULK.direction))).toContain(BULK_ERRORS.chooseDirection);
    for (const r of radiosOf(BULK.direction)) expect(r).toHaveAttribute('aria-invalid', 'true');
  });

  it('A11Y-6 a mode error sits on the Change type group', () => {
    mount({ raw: { mode: 'bogus' }, errors: { mode: BULK_ERRORS.chooseType } });
    expect(describedText(group(BULK.changeType))).toContain(BULK_ERRORS.chooseType);
    for (const r of radiosOf(BULK.changeType)) expect(r).toHaveAttribute('aria-invalid', 'true');
  });

  it('Part B §8 two or more errors: ErrorSummary "Fix 2 problems to preview" listing both messages', () => {
    mount({ raw: { mode: 'amount', value: '49.50' }, errors: { direction: BULK_ERRORS.chooseDirection, value: BULK_ERRORS.wholeRupees } });
    const [summary] = alertWith(BULK_TEXT.errorSummary(2));
    expect(summary, 'ErrorSummary role="alert"').toBeDefined();
    expect(summary.textContent).toContain(BULK_ERRORS.chooseDirection);
    expect(summary.textContent).toContain(BULK_ERRORS.wholeRupees);
    expect(describedText(amountField(BULK.amount))).toContain(BULK_ERRORS.wholeRupees);
    expect(document.body.textContent).not.toContain(BULK_ERRORS.generic);
  });

  it('D4 a "Set to" value error reads the set-price sentence', () => {
    mount({ raw: { mode: 'set', value: '0' }, errors: { value: BULK_ERRORS.setPrice } });
    expect(describedText(amountField(BULK.newPrice))).toContain(BULK_ERRORS.setPrice);
  });
});

describe('Part B §8.2 client validation before the GET (D5 limits)', () => {
  it('A11Y-6 nothing chosen: no navigation, "Choose a change type." on the group, focus on its first radio', () => {
    mount();
    expect(submit()).toBe(false);
    expect(describedText(group(BULK.changeType))).toContain(BULK_ERRORS.chooseType);
    expect(document.activeElement).toBe(radiosOf(BULK.changeType)[0]);
  });

  it('A11Y-6 percentage without direction or value: two errors, ErrorSummary, focus on the first Direction radio', () => {
    mount();
    mode('percent');
    expect(submit()).toBe(false);
    expect(alertWith(BULK_TEXT.errorSummary(2))).toHaveLength(1);
    expect(describedText(group(BULK.direction))).toContain(BULK_ERRORS.chooseDirection);
    expect(describedText(amountField(BULK.percent))).toContain(BULK_ERRORS.percentUp);
    expect(document.activeElement).toBe(radiosOf(BULK.direction)[0]);
  });

  it.each([
    ['up', '100.5', BULK_ERRORS.percentUp],
    ['up', '1.25', BULK_ERRORS.percentUp],
    ['up', '0', BULK_ERRORS.percentUp],
    ['up', 'abc', BULK_ERRORS.percentUp],
    ['down', '90.1', BULK_ERRORS.percentDown],
    ['down', '95', BULK_ERRORS.percentDown],
  ] as const)('D5 percentage %s "%s" → "%s", focus on the field, no summary for one error', (dir, value, message) => {
    mount();
    mode('percent');
    direction(dir);
    setAmount(BULK.percent, value);
    expect(submit()).toBe(false);
    const field = amountField(BULK.percent);
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(describedText(field)).toContain(message);
    expect(document.activeElement).toBe(field);
    expect(alertWith(BULK_TEXT.errorSummary(1))).toHaveLength(0);
    expect(document.body.textContent).not.toContain(BULK_ERRORS.generic);
  });

  it.each([
    ['49.50', BULK_ERRORS.wholeRupees],
    ['1,00,001', BULK_ERRORS.wholeRupees],
    ['0', BULK_ERRORS.wholeRupees],
  ] as const)('D5 rupees "%s" → "%s"', (value, message) => {
    mount();
    mode('amount');
    direction('up');
    setAmount(BULK.amount, value);
    expect(submit()).toBe(false);
    expect(describedText(amountField(BULK.amount))).toContain(message);
  });

  it.each([
    ['10,00,001', BULK_ERRORS.setPrice],
    ['0', BULK_ERRORS.setPrice],
    ['99.5', BULK_ERRORS.setPrice],
  ] as const)('D5 set to "%s" → "%s"', (value, message) => {
    mount();
    mode('set');
    setAmount(BULK.newPrice, value);
    expect(submit()).toBe(false);
    expect(describedText(amountField(BULK.newPrice))).toContain(message);
  });

  it.each([
    ['percent', 'up', '12.5'],
    ['percent', 'up', '100'],
    ['percent', 'down', '90'],
    ['percent', 'up', '0.1'],
    ['amount', 'down', '1,00,000'],
    ['amount', 'up', '50'],
    ['set', null, '10,00,000'],
    ['set', null, '99'],
  ] as const)('D5 a valid rule %s %s "%s" submits normally (GET, nothing prevented)', (m, dir, value) => {
    mount();
    mode(m);
    if (dir) direction(dir);
    setAmount(m === 'percent' ? BULK.percent : m === 'amount' ? BULK.amount : BULK.newPrice, value);
    expect(submit()).toBe(true);
    expect(alertWith(BULK_TEXT.errorSummary(2))).toHaveLength(0);
  });

  it('A11Y-6 fixing the field and submitting again lets the GET through', () => {
    mount();
    mode('percent');
    direction('up');
    setAmount(BULK.percent, '120');
    expect(submit()).toBe(false);
    setAmount(BULK.percent, '20');
    expect(submit()).toBe(true);
  });
});
