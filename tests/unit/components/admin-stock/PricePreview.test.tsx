// 03b step 22 — PricePreview, step 3 "Preview" of /admin/catalogue/prices (spec Part A AC-17–AC-24, FR-5, FR-6;
// Part B §8.3, "Refusals at apply time", §10; A11Y-8–A11Y-12, A11Y-15; D6; C13; G5; plan step 22).
// Contract ('@/components/admin/prices/price-preview', 'use client'):
//   export function PricePreview(props: {
//     rows: BulkPreviewRow[];   // previewBulkPrices(...).rows, in the function's order (lower(name), sort_order, id)
//     rule: BulkPriceRule;      // the complete, valid rule from the URL
//     filter: BulkPriceFilter;  // the step 1 filters (links after success)
//     idempotencyKey: string;   // crypto.randomUUID() rendered by the page (FR-5)
//     stale?: boolean;          // true once a step 1 / step 2 field changed after this preview (Part B §8.3)
//   })
//   * Section with h2 "Preview" (tabIndex -1) that takes focus on mount. Summary role="status": the rule in words
//     (Part B example, exact: "Increase price by 10%, rounded to whole rupees. MRP unchanged.") then
//     "{a} variants will change · {b} already at that price (no change) · {c} problems", counted over INCLUDED rows
//     only (changed & no error · unchanged & no error · error); counts follow the ticks (may be debounced ≤ 500 ms).
//   * BatchProblems kind="preview" (role="alert") only while an included row has an error_code.
//   * One <table> (cards below 1024 px, 03a display:contents pattern) with caption "Price changes, {n} variants";
//     one `tbody > tr` per row: problem rows first, then the given order (C13). Each row: checkbox named
//     "Include {SKU}" with id "include-{variantId}", ticked by default; product, label, SKU; "Inactive" badge for an
//     inactive variant; price as BeforeAfter (old → new, sr-only "changes to"); MRP as BeforeAfter when the rule
//     changes MRP, else "₹{mrp} (unchanged)"; result text + icon: "Will change" · "No change" · "Problem: {Part B
//     reason}" · "Not included" (unticked rows stay in place).
//   * "Include all" / "Include none" buttons; Select "Show" (All rows · Problems only · Will change · No change · Not
//     included) hides rows client-side (removed from the DOM or `hidden` attribute, not a CSS class alone), never
//     changes the counts, and announces "Showing {n} rows: {option lowercased}" in a polite region.
//   * Two Apply buttons "Apply new prices to {n} variants" (n = ticked rows), always enabled:
//       included problem → no dialog, focus into BatchProblems, polite "Fix {n} problems before applying.";
//       nothing would change (0 ticked rows changed) → role="alert" "No prices would change. …", focus stays;
//       stale → no dialog, focus to the rule form's submit (document.getElementById('preview-changes'));
//       else ConfirmDialog "Change prices for {n} variants?" (body: rule in words, "All {n} change together, or none
//       do.", the customers line, "{k} of them are inactive, …" when k > 0) with "Apply new prices" / "Go back" (focus
//       back to the Apply button used; Escape the same).
//   * Confirm → ONE applyBulkPricesAction(null, formData) (in-flight guard): mode, direction (percent/amount only),
//     value, applyToMrp = '1' only when the rule ticks MRP, one `row` = "{variantId}:{oldPricePaise}:{oldMrpPaise}"
//     per ticked row, idempotencyKey (also rendered as a hidden input). The key is kept across refusals and retries.
//   * Success → ResultBox: h2 "Prices updated" focused, "{changed} variant prices changed in one update.", "Reference"
//     and the first 8 characters of batchId in a <code>/monospace element, "Each change is in its product's
//     history.", replayed line when replayed; links "Start another price update" (prices page with the same q,
//     category, status; no rule) and "Back to products" (/admin/catalogue with q and category only). The rows and
//     Apply buttons are gone.
//   * Refusals (dialog closes, rows stay, focus moves into the alert): BULK_PRICE_INVALID → BatchProblems
//     kind="refused" from details.rows (reason values from the preview rows) and those rows show "Problem: …";
//     CONFLICT → role="alert" h2 "Prices changed since your preview" + "{SKUs from the preview rows, first 10, then
//     'and {n} more'} were changed by someone else after you previewed. No prices were changed." + button "Preview
//     again" (router.refresh(): the URL keeps filters and rule, client state keeps the unticked rows);
//     BULK_TOO_MANY / FORBIDDEN / UNAUTHENTICATED / other → the Part B FormAlert copy; VALIDATION_FAILED on a rule
//     field → "Check the change and preview again.", on row / rows → "The selection is not valid any more. …"
//     (never the generic "This value is not valid."); a thrown call → "We couldn't confirm the price update. …" +
//     "Try again" re-sending the SAME FormData.
//   * Unsaved guard while the preview is shown and not applied: beforeunload is prevented and an in-app link opens
//     a dialog "Leave without applying?" ("Your preview will be lost.", "Stay" / "Leave"); off after success.
// Copy expectations are literals (tests/fixtures/admin-stock-copy.ts), never imported from src.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Link from 'next/link';
import type { ComponentType } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BULK, BULK_ERRORS, BULK_TEXT } from '../../../fixtures/admin-stock-copy';
import { loadExport } from '../../../fixtures/load-component';

const applyBulkPricesAction = vi.hoisted(() => vi.fn());
vi.mock('@/app/admin/catalogue/actions', () => ({ applyBulkPricesAction }));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/catalogue/prices',
  useSearchParams: () => new URLSearchParams(),
}));

type Code = 'PRICE_NOT_POSITIVE' | 'PRICE_TOO_HIGH' | 'MRP_TOO_HIGH' | 'PRICE_ABOVE_MRP';
type Row = {
  variantId: string;
  sku: string;
  label: string;
  productId: string;
  productName: string;
  variantIsActive: boolean;
  oldPricePaise: number;
  newPricePaise: number;
  oldMrpPaise: number;
  newMrpPaise: number;
  changed: boolean;
  errorCode: Code | null;
};
type Rule = { mode: 'percent' | 'amount' | 'set'; direction?: 'up' | 'down'; value: string; applyToMrp: boolean };
type Filter = { q?: string; category?: string; status?: 'active' | 'inactive' };
type Props = { rows: Row[]; rule: Rule; filter: Filter; idempotencyKey: string; stale?: boolean };
let PricePreview: ComponentType<Props>;

beforeAll(async () => {
  const proto = HTMLDialogElement.prototype;
  proto.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  proto.close = vi.fn(function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  });
  PricePreview = await loadExport<ComponentType<Props>>('@/components/admin/prices/price-preview', 'PricePreview');
});
beforeEach(() => {
  applyBulkPricesAction.mockReset();
  router.refresh.mockReset();
});
afterEach(() => vi.useRealTimers());

const vid = (n: number) => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P1 = '30000000-0000-4000-8000-000000000001';
const P2 = '30000000-0000-4000-8000-000000000002';
const CAT = '30000000-0000-4000-8000-0000000000c1';
const row = (n: number, sku: string, over: Partial<Row>): Row => ({
  variantId: vid(n),
  sku,
  label: `Pack ${n}`,
  productId: P1,
  productName: 'Test Alpha Lamp',
  variantIsActive: true,
  oldPricePaise: 10000,
  newPricePaise: 11000,
  oldMrpPaise: 15000,
  newMrpPaise: 15000,
  changed: true,
  errorCode: null,
  ...over,
});
// Function order A, B, C, D, E; screen order: problems first (B, E), then A, C, D.
const A = row(11, 'TST-BP-A', {});
const B = row(12, 'TST-BP-B', { oldMrpPaise: 10500, newMrpPaise: 10500, errorCode: 'PRICE_ABOVE_MRP' });
const C = row(13, 'TST-BP-C', { productId: P2, productName: 'Test Beta Bell', oldPricePaise: 100, newPricePaise: 100, oldMrpPaise: 200, newMrpPaise: 200, changed: false });
const D = row(14, 'TST-BP-D', { productId: P2, productName: 'Test Beta Bell', variantIsActive: false, oldPricePaise: 20000, newPricePaise: 22000, oldMrpPaise: 30000, newMrpPaise: 30000 });
const E = row(15, 'TST-BP-E', { productName: 'Test Gamma Cup', oldPricePaise: 100, newPricePaise: 0, oldMrpPaise: 200, newMrpPaise: 200, errorCode: 'PRICE_NOT_POSITIVE' });
const ROWS = [A, B, C, D, E];
const RULE: Rule = { mode: 'percent', direction: 'up', value: '10', applyToMrp: false };
const FILTER: Filter = { q: 'lamp', category: CAT, status: 'inactive' };
const KEY = 'key-bulk-1';
const BATCH = '9f8e7d6c-5b4a-4321-8fed-cba987654321';

const mount = (p: Partial<Props> = {}) =>
  render(
    <>
      <button type="submit" id={BULK_TEXT.previewButtonId}>
        {BULK.previewChanges}
      </button>
      <Link href="/admin/catalogue">Products</Link>
      <PricePreview rows={ROWS} rule={RULE} filter={FILTER} idempotencyKey={KEY} {...p} />
    </>,
  );
const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const include = (r: Row) => screen.getByRole('checkbox', { name: BULK_TEXT.includeName(r.sku) }) as HTMLInputElement;
const rowOf = (r: Row) => {
  const tr = include(r).closest('tr');
  expect(tr, `row of ${r.sku} is a <tr>`).not.toBeNull();
  return tr as HTMLTableRowElement;
};
const bodyRows = () => [...document.querySelectorAll<HTMLTableRowElement>('tbody tr')];
const screenOrder = () => bodyRows().map((tr) => tr.querySelector<HTMLInputElement>('input[type="checkbox"]')?.id);
const isShown = (el: HTMLElement) => el.isConnected && el.closest('[hidden]') === null && getComputedStyle(el).display !== 'none';
const summary = () => {
  const s = screen.getAllByRole('status').find((el) => norm(el.textContent).includes(BULK_TEXT.ruleWordsExample));
  expect(s, 'summary role="status" with the rule in words').toBeDefined();
  return s as HTMLElement;
};
const expectCounts = (a: number, b: number, c: number) => waitFor(() => expect(norm(summary().textContent)).toContain(BULK_TEXT.counts(a, b, c)), { timeout: 2000 });
const applyButtons = (n: number) => screen.getAllByRole('button', { name: BULK_TEXT.apply(n) });
const politeText = () =>
  [...document.querySelectorAll('[aria-live="polite"], [role="status"]')].map((e) => norm(e.textContent)).join(' | ');
const alerts = () => screen.queryAllByRole('alert');
const alertWith = (text: string) => alerts().find((a) => norm(a.textContent).includes(text));
const dialog = () => screen.queryByRole('dialog');
const untick = (r: Row) => fireEvent.click(include(r));
const sent = (call = 0) => {
  const fd = applyBulkPricesAction.mock.calls[call]?.[1] as FormData;
  expect(applyBulkPricesAction.mock.calls[call]?.[0]).toBeNull();
  expect(fd, 'applyBulkPricesAction(null, formData)').toBeInstanceOf(FormData);
  return fd;
};
const rowValue = (r: Row) => `${r.variantId}:${r.oldPricePaise}:${r.oldMrpPaise}`;
const ok = (changed: number, unchanged: number, replayed = false) => ({ ok: true, data: { batchId: BATCH, changed, unchanged, replayed }, replayed });
const refused = (code: string, details?: unknown, fieldErrors?: Record<string, string[]>) => ({ error: { code, message: 'refused', details, fieldErrors } });

/** Untick the two problem rows, open the dialog from the first (top) Apply button. Ticked: A, C, D → 3. */
async function openDialog(n = 3) {
  untick(B);
  untick(E);
  await waitFor(() => expect(applyButtons(n)).toHaveLength(2));
  const button = applyButtons(n)[0];
  fireEvent.click(button);
  const d = await screen.findByRole('dialog', { name: BULK_TEXT.confirmTitle(n) });
  return { d, button };
}
const confirm = (d: HTMLElement) => fireEvent.click(within(d).getByRole('button', { name: BULK.applyNewPrices }));
/** The dialog's confirm button, located once (its label may change to "Applying…" while sending). */
const confirmButtonOf = (d: HTMLElement) => within(d).getByRole('button', { name: BULK.applyNewPrices });

describe('preview content (AC-17, AC-18, AC-20, C13, A11Y-15)', () => {
  it('Part B §8.3 / §10 h2 "Preview" takes focus on mount', () => {
    mount();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: BULK.preview }));
  });

  it('C13 problem rows first, then the function order; caption names the count; every row ticked by default', () => {
    mount();
    expect(screen.getByRole('table', { name: BULK_TEXT.caption(5) })).toBeInTheDocument();
    expect(screenOrder()).toEqual([B, E, A, C, D].map((r) => BULK_TEXT.includeId(r.variantId)));
    for (const r of ROWS) expect(include(r).checked).toBe(true);
  });

  it('AC-17 summary role="status": the rule in words, then the counts over included rows', async () => {
    mount();
    expect(norm(summary().textContent)).toContain(BULK_TEXT.ruleWordsExample);
    await expectCounts(2, 1, 2);
  });

  it('AC-18 the rule in words follows the rule (only Part B\'s example is verbatim)', () => {
    const words = (rule: Rule) => {
      const { unmount } = render(<PricePreview rows={[A]} rule={rule} filter={{}} idempotencyKey={KEY} />);
      const text = screen.getAllByRole('status').map((s) => norm(s.textContent)).join(' ');
      unmount();
      return text;
    };
    expect(words({ mode: 'percent', direction: 'down', value: '15', applyToMrp: false })).toContain('Decrease price by 15%');
    expect(words({ mode: 'percent', direction: 'up', value: '12.5', applyToMrp: false })).toContain('Increase price by 12.5%');
    expect(words({ mode: 'amount', direction: 'up', value: '1,500', applyToMrp: false })).toContain('Increase price by ₹1,500');
    expect(words({ mode: 'set', value: '99', applyToMrp: false })).toContain('₹99');
    const ticked = words({ mode: 'percent', direction: 'up', value: '10', applyToMrp: true });
    expect(ticked).toContain('Increase price by 10%');
    expect(ticked).not.toContain('MRP unchanged.');
  });

  it('A11Y-15 each row states its result in text with an icon; problem reason as in BatchProblems', () => {
    mount();
    expect(norm(rowOf(A).textContent)).toContain(BULK.willChange);
    expect(norm(rowOf(C).textContent)).toContain(BULK.noChange);
    expect(norm(rowOf(B).textContent)).toContain(BULK_TEXT.problem(BULK_TEXT.rowError.PRICE_ABOVE_MRP(B.sku, '₹110', '₹105')));
    expect(norm(rowOf(E).textContent)).toContain(BULK_TEXT.problem(BULK_TEXT.rowError.PRICE_NOT_POSITIVE(E.sku)));
    for (const r of ROWS) expect(rowOf(r).querySelector('svg'), `${r.sku} result icon`).not.toBeNull();
  });

  it('Part B §8.3 price old → new with sr-only "changes to"; MRP "(unchanged)" when the rule leaves MRP', () => {
    mount();
    const a = norm(rowOf(A).textContent);
    expect(a).toContain('₹100');
    expect(a).toContain('₹110');
    expect(a).toContain('changes to');
    expect(a).toContain('₹150 (unchanged)');
    expect(norm(rowOf(A).textContent)).toContain(A.sku);
    expect(norm(rowOf(A).textContent)).toContain(A.productName);
    expect(norm(rowOf(A).textContent)).toContain(A.label);
  });

  it('AC-19 with "Change MRP by the same rule" the MRP shows old → new', () => {
    const t = row(21, 'TST-BP-M', { oldMrpPaise: 10500, newMrpPaise: 11600 });
    render(<PricePreview rows={[t]} rule={{ ...RULE, applyToMrp: true }} filter={{}} idempotencyKey={KEY} />);
    const text = norm(rowOf(t).textContent);
    expect(text).toContain('₹105');
    expect(text).toContain('₹116');
    expect(text).not.toContain('(unchanged)');
  });

  it('Part B §8.3 an inactive variant carries the "Inactive" badge (it is still repriced, D6)', () => {
    mount();
    expect(norm(rowOf(D).textContent)).toContain('Inactive');
    expect(norm(rowOf(D).textContent)).toContain(BULK.willChange);
    expect(norm(rowOf(A).textContent)).not.toContain('Inactive');
  });

  it('AC-20 BatchProblems (role="alert") lists the included problem rows', () => {
    mount();
    const box = alertWith(BULK_TEXT.problemsTitle(2));
    expect(box, 'BatchProblems').toBeDefined();
    expect(norm(box?.textContent)).toContain(B.sku);
    expect(norm(box?.textContent)).toContain(E.sku);
  });

  it('FR-5 the key is rendered as a hidden idempotencyKey input', () => {
    mount();
    expect(document.querySelector<HTMLInputElement>('input[type="hidden"][name="idempotencyKey"]')?.value).toBe(KEY);
  });
});

describe('include ticks and the Show filter (D6, Part B §8.3)', () => {
  it('D6 counts and the Apply label follow the ticks; an unticked row stays in place as "Not included"', async () => {
    mount();
    expect(applyButtons(5)).toHaveLength(2);
    untick(A);
    await expectCounts(1, 1, 2);
    expect(norm(rowOf(A).textContent)).toContain(BULK.notIncluded);
    expect(screenOrder()).toEqual([B, E, A, C, D].map((r) => BULK_TEXT.includeId(r.variantId)));
    await waitFor(() => expect(applyButtons(4)).toHaveLength(2));
    untick(B);
    await expectCounts(1, 1, 1);
    expect(norm(alertWith(BULK_TEXT.problemsTitle(1))?.textContent)).toContain(E.sku);
    untick(E);
    await waitFor(() => expect(alerts().filter((a) => norm(a.textContent).includes("can't take this change"))).toHaveLength(0));
  });

  it('D6 "Include none" and "Include all"', async () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: BULK.includeNone }));
    for (const r of ROWS) expect(include(r).checked).toBe(false);
    await expectCounts(0, 0, 0);
    fireEvent.click(screen.getByRole('button', { name: BULK.includeAll }));
    for (const r of ROWS) expect(include(r).checked).toBe(true);
    await expectCounts(2, 1, 2);
  });

  it('Part B §8.3 Show "Problems only" hides the other rows, keeps the counts and announces once', async () => {
    mount();
    const show = screen.getByLabelText(BULK_TEXT.show, { exact: true }) as HTMLSelectElement;
    expect([...show.options].map((o) => o.text.trim())).toEqual([...BULK_TEXT.showOptions]);
    const problemsOnly = [...show.options].find((o) => o.text.trim() === 'Problems only')!.value;
    fireEvent.change(show, { target: { value: problemsOnly } });
    await waitFor(() => expect(bodyRows().filter(isShown).length).toBe(2));
    expect(isShown(rowOf(B))).toBe(true);
    expect(isShown(rowOf(E))).toBe(true);
    await waitFor(() => expect(politeText()).toContain(BULK_TEXT.showing(2, 'Problems only')));
    await expectCounts(2, 1, 2);
  });

  it('Part B §8.3 Show "Not included" lists only unticked rows', async () => {
    mount();
    untick(C);
    const show = screen.getByLabelText(BULK_TEXT.show, { exact: true }) as HTMLSelectElement;
    fireEvent.change(show, { target: { value: [...show.options].find((o) => o.text.trim() === 'Not included')!.value } });
    await waitFor(() => expect(bodyRows().filter(isShown).length).toBe(1));
    await waitFor(() => expect(politeText()).toContain(BULK_TEXT.showing(1, 'Not included')));
  });
});

describe('Apply without a dialog (A11Y-11, A11Y-12, Part B §8.3)', () => {
  it('A11Y-11 included problems: no dialog, no call, focus into BatchProblems, polite "Fix 2 problems before applying."', async () => {
    mount();
    fireEvent.click(applyButtons(5)[1]);
    expect(dialog()).toBeNull();
    expect(applyBulkPricesAction).not.toHaveBeenCalled();
    const box = alertWith(BULK_TEXT.problemsTitle(2))!;
    await waitFor(() => expect(box.contains(document.activeElement)).toBe(true));
    await waitFor(() => expect(politeText()).toContain(BULK_TEXT.fixBeforeApply(2)));
  });

  it('A11Y-11 a BatchProblems link focuses that row\'s "Include {SKU}" checkbox', () => {
    mount();
    const box = alertWith(BULK_TEXT.problemsTitle(2))!;
    fireEvent.click(within(box).getAllByRole('link').find((l) => norm(l.textContent).startsWith(E.sku))!);
    expect(document.activeElement).toBe(include(E));
  });

  it('Part B §8.3 nothing would change: role="alert" "No prices would change. …", no dialog, focus stays on the button', async () => {
    mount();
    for (const r of [A, B, D, E]) untick(r); // only C (no change) stays
    await waitFor(() => expect(applyButtons(1)).toHaveLength(2));
    const button = applyButtons(1)[0];
    button.focus();
    fireEvent.click(button);
    expect(dialog()).toBeNull();
    expect(alertWith(BULK.noPricesWouldChange)).toBeDefined();
    expect(document.activeElement).toBe(button);
    expect(applyBulkPricesAction).not.toHaveBeenCalled();
  });

  it('Part B §8.3 "Include none" then Apply: the same "No prices would change" alert', async () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: BULK.includeNone }));
    await waitFor(() => expect(applyButtons(0)).toHaveLength(2));
    fireEvent.click(applyButtons(0)[0]);
    expect(dialog()).toBeNull();
    expect(alertWith(BULK.noPricesWouldChange)).toBeDefined();
  });

  it('A11Y-12 stale preview: banner, Apply moves focus to "Preview changes" without a dialog; "Preview is out of date." announced once', async () => {
    const view = mount();
    expect(norm(document.body.textContent)).not.toContain(BULK.staleBanner);
    view.rerender(
      <>
        <button type="submit" id={BULK_TEXT.previewButtonId}>
          {BULK.previewChanges}
        </button>
        <Link href="/admin/catalogue">Products</Link>
        <PricePreview rows={ROWS} rule={RULE} filter={FILTER} idempotencyKey={KEY} stale />
      </>,
    );
    expect(norm(document.body.textContent)).toContain(BULK.staleBanner);
    await waitFor(() => expect(politeText()).toContain(BULK.staleAnnounce));
    expect(politeText().split(BULK.staleAnnounce).length - 1).toBe(1);
    untick(B);
    untick(E);
    fireEvent.click(screen.getAllByRole('button', { name: /^Apply new prices to / })[0]);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(document.getElementById(BULK_TEXT.previewButtonId));
    expect(applyBulkPricesAction).not.toHaveBeenCalled();
  });
});

describe('confirm and apply (A11Y-9, A11Y-10, AC-21–AC-24, FR-5)', () => {
  it('A11Y-9 dialog title and body; "Go back" returns focus to the Apply button used; no call', async () => {
    mount();
    const { d, button } = await openDialog(3);
    const text = norm(d.textContent);
    expect(text).toContain(BULK_TEXT.ruleWordsExample);
    expect(text).toContain(BULK_TEXT.together(3));
    expect(text).toContain(BULK_TEXT.customers);
    expect(text).toContain(BULK_TEXT.inactive(1));
    fireEvent.click(within(d).getByRole('button', { name: BULK_TEXT.goBack }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(document.activeElement).toBe(button);
    expect(applyBulkPricesAction).not.toHaveBeenCalled();
  });

  it('A11Y-9 no inactive line when no inactive variant is ticked', async () => {
    mount();
    untick(D);
    const { d } = await openDialog(2);
    expect(norm(d.textContent)).not.toContain('of them are inactive');
  });

  it('A11Y-9 Escape closes the dialog without a call', async () => {
    mount();
    const { d } = await openDialog(3);
    fireEvent(d, new Event('cancel', { cancelable: true }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(applyBulkPricesAction).not.toHaveBeenCalled();
  });

  it('AC-21 / FR-4 confirm sends ONE call: the rule, one row per ticked row (id:oldPrice:oldMrp), the key; no applyToMrp', async () => {
    let resolve!: (v: unknown) => void;
    applyBulkPricesAction.mockReturnValue(new Promise((r) => (resolve = r)));
    mount();
    const { d } = await openDialog(3);
    const button = confirmButtonOf(d);
    fireEvent.click(button);
    fireEvent.click(button); // A11Y-10 double click
    await waitFor(() => expect(applyBulkPricesAction).toHaveBeenCalledTimes(1));
    const fd = sent();
    expect(fd.get('mode')).toBe('percent');
    expect(fd.get('direction')).toBe('up');
    expect(fd.get('value')).toBe('10');
    expect(fd.get('applyToMrp') === null || fd.get('applyToMrp') !== '1').toBe(true);
    expect([...fd.getAll('row')].map(String).sort()).toEqual([A, C, D].map(rowValue).sort());
    expect(fd.get('idempotencyKey')).toBe(KEY);
    await act(async () => resolve(ok(2, 1)));
  });

  it('AC-19 / P2 a rule that ticks MRP sends applyToMrp "1"; "Set to" sends no direction', async () => {
    applyBulkPricesAction.mockResolvedValue(ok(1, 0));
    const { unmount } = render(<PricePreview rows={[A]} rule={{ ...RULE, applyToMrp: true }} filter={{}} idempotencyKey={KEY} />);
    fireEvent.click(applyButtons(1)[0]);
    confirm(await screen.findByRole('dialog', { name: BULK_TEXT.confirmTitle(1) }));
    await waitFor(() => expect(applyBulkPricesAction).toHaveBeenCalledTimes(1));
    expect(sent().get('applyToMrp')).toBe('1');
    unmount();
    applyBulkPricesAction.mockClear();
    render(<PricePreview rows={[A]} rule={{ mode: 'set', value: '99', applyToMrp: false }} filter={{}} idempotencyKey={KEY} />);
    fireEvent.click(applyButtons(1)[0]);
    confirm(await screen.findByRole('dialog', { name: BULK_TEXT.confirmTitle(1) }));
    await waitFor(() => expect(applyBulkPricesAction).toHaveBeenCalledTimes(1));
    const fd = sent();
    expect(fd.get('mode')).toBe('set');
    expect(fd.get('value')).toBe('99');
    expect(fd.get('direction') ?? '').toBe('');
  });

  it('AC-21 / AC-23 success: ResultBox "Prices updated" focused, changed count, 8-character reference, links; rows gone', async () => {
    applyBulkPricesAction.mockResolvedValue(ok(2, 1));
    mount();
    const { d } = await openDialog(3);
    confirm(d);
    const h2 = await screen.findByRole('heading', { level: 2, name: BULK.pricesUpdated });
    await waitFor(() => expect(document.activeElement).toBe(h2));
    const box = h2.closest<HTMLElement>('[role="status"]')!;
    expect(box, 'ResultBox role="status"').not.toBeNull();
    expect(norm(box.textContent)).toContain(BULK_TEXT.successText(2));
    expect(norm(box.textContent)).toContain(BULK_TEXT.reference);
    expect(norm(box.textContent)).toContain(BULK.inHistory);
    const ref = [...box.querySelectorAll<HTMLElement>('*')].find((el) => norm(el.textContent) === BATCH.slice(0, 8));
    expect(ref, 'reference element with exactly the first 8 characters').toBeDefined();
    expect(ref!.tagName === 'CODE' || /\bfont-mono\b/.test(ref!.className)).toBe(true);
    expect(norm(box.textContent)).not.toContain(BULK.replayed);

    const another = new URL(within(box).getByRole('link', { name: BULK.startAnother }).getAttribute('href')!, 'http://x.test');
    expect(another.pathname).toBe('/admin/catalogue/prices');
    expect(Object.fromEntries(another.searchParams)).toEqual({ q: 'lamp', category: CAT, status: 'inactive' });
    const back = new URL(within(box).getByRole('link', { name: BULK.backToProducts }).getAttribute('href')!, 'http://x.test');
    expect(back.pathname).toBe('/admin/catalogue');
    expect(Object.fromEntries(back.searchParams)).toEqual({ q: 'lamp', category: CAT });

    expect(screen.queryByRole('checkbox', { name: BULK_TEXT.includeName(A.sku) })).toBeNull();
    expect(screen.queryAllByRole('button', { name: /^Apply new prices to / })).toHaveLength(0);
  });

  it('AC-24 / A11Y-10 a replayed apply says it was already applied', async () => {
    applyBulkPricesAction.mockResolvedValue(ok(2, 1, true));
    mount();
    const { d } = await openDialog(3);
    confirm(d);
    const h2 = await screen.findByRole('heading', { level: 2, name: BULK.pricesUpdated });
    expect(norm(h2.closest('[role="status"]')?.textContent)).toContain(BULK.replayed);
  });

  it('A11Y-10 / FR-5 a lost response: "We couldn\'t confirm …", "Try again" re-sends the same FormData and key', async () => {
    applyBulkPricesAction.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(ok(2, 1, true));
    mount();
    const { d } = await openDialog(3);
    confirm(d);
    const box = await waitFor(() => {
      const a = alertWith(BULK_TEXT.unconfirmed);
      expect(a).toBeDefined();
      return a!;
    });
    fireEvent.click(within(box).getByRole('button', { name: BULK_TEXT.tryAgain }));
    await waitFor(() => expect(applyBulkPricesAction).toHaveBeenCalledTimes(2));
    const first = [...sent(0).entries()].map(([k, v]) => [k, String(v)]).sort();
    const second = [...sent(1).entries()].map(([k, v]) => [k, String(v)]).sort();
    expect(second).toEqual(first);
    expect(sent(1).get('idempotencyKey')).toBe(KEY);
    expect(await screen.findByRole('heading', { level: 2, name: BULK.pricesUpdated })).toBeInTheDocument();
  });

  it('FR-5 the key is kept after a refusal: a second apply sends the same key', async () => {
    applyBulkPricesAction.mockResolvedValueOnce(refused('BULK_TOO_MANY', { count: 501, max: 500 })).mockResolvedValueOnce(ok(1, 1));
    mount();
    const { d } = await openDialog(3);
    confirm(d);
    await waitFor(() => expect(alertWith(BULK_TEXT.tooMany)).toBeDefined());
    untick(D);
    await waitFor(() => expect(applyButtons(2)).toHaveLength(2));
    fireEvent.click(applyButtons(2)[0]);
    confirm(await screen.findByRole('dialog', { name: BULK_TEXT.confirmTitle(2) }));
    await waitFor(() => expect(applyBulkPricesAction).toHaveBeenCalledTimes(2));
    expect(sent(1).get('idempotencyKey')).toBe(KEY);
    expect([...sent(1).getAll('row')].map(String).sort()).toEqual([A, C].map(rowValue).sort());
  });
});

describe('refusals at apply time (Part B table; AC-21, AC-22, A11Y-11, A11Y-12, G5)', () => {
  it('A11Y-11 BULK_PRICE_INVALID: "No prices were changed" lists the server rows, focus moves into it, the row shows Problem', async () => {
    applyBulkPricesAction.mockResolvedValue(refused('BULK_PRICE_INVALID', { rows: [{ variantId: A.variantId, sku: A.sku, code: 'PRICE_ABOVE_MRP' }] }));
    mount();
    const { d } = await openDialog(3);
    confirm(d);
    const box = await waitFor(() => {
      const a = alertWith(BULK.noPricesChanged);
      expect(a).toBeDefined();
      return a!;
    });
    await waitFor(() => expect(dialog()).toBeNull());
    expect(norm(box.textContent)).toContain(BULK_TEXT.invalidText(1));
    expect(norm(box.textContent)).toContain(BULK_TEXT.rowError.PRICE_ABOVE_MRP(A.sku, '₹110', '₹150'));
    await waitFor(() => expect(box.contains(document.activeElement)).toBe(true));
    expect(norm(rowOf(A).textContent)).toContain('Problem: ');
    expect(include(C)).toBeInTheDocument();
  });

  it('A11Y-12 / G5 CONFLICT: "Prices changed since your preview" names the SKU from the preview rows; "Preview again" refreshes', async () => {
    applyBulkPricesAction.mockResolvedValue(refused('CONFLICT', { variantIds: [D.variantId] }));
    mount();
    const { d } = await openDialog(3);
    confirm(d);
    const box = await waitFor(() => {
      const a = alertWith(BULK.pricesChangedTitle);
      expect(a).toBeDefined();
      return a!;
    });
    expect(within(box).getByRole('heading', { level: 2, name: BULK.pricesChangedTitle })).toBeInTheDocument();
    expect(norm(box.textContent)).toContain(BULK_TEXT.pricesChangedText([D.sku]));
    expect(norm(box.textContent)).not.toContain(D.variantId);
    await waitFor(() => expect(box.contains(document.activeElement)).toBe(true));
    fireEvent.click(within(box).getByRole('button', { name: BULK.previewAgain }));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(include(A).checked).toBe(true);
    expect(include(B).checked).toBe(false);
  });

  it('Part B CONFLICT with more than 10 SKUs names the first 10, then "and {n} more"', async () => {
    const many = Array.from({ length: 12 }, (_, i) => row(100 + i, `TST-BP-M${String(i + 1).padStart(2, '0')}`, {}));
    applyBulkPricesAction.mockResolvedValue(refused('CONFLICT', { variantIds: many.map((r) => r.variantId) }));
    render(<PricePreview rows={many} rule={RULE} filter={{}} idempotencyKey={KEY} />);
    fireEvent.click(applyButtons(12)[0]);
    confirm(await screen.findByRole('dialog', { name: BULK_TEXT.confirmTitle(12) }));
    const box = await waitFor(() => {
      const a = alertWith(BULK.pricesChangedTitle);
      expect(a).toBeDefined();
      return a!;
    });
    const text = norm(box.textContent);
    for (const r of many.slice(0, 10)) expect(text).toContain(r.sku);
    expect(text).not.toContain(many[10].sku);
    expect(text).not.toContain(many[11].sku);
    expect(text).toContain(BULK_TEXT.andMore(2));
  });

  it.each([
    ['BULK_TOO_MANY', { count: 501, max: 500 }, undefined, BULK_TEXT.tooMany],
    ['FORBIDDEN', undefined, undefined, BULK_TEXT.forbidden],
    ['INTERNAL', undefined, undefined, BULK_TEXT.serverError],
    ['VALIDATION_FAILED', undefined, { value: [BULK_ERRORS.generic] }, BULK_TEXT.invalidRule],
    ['VALIDATION_FAILED', undefined, { row: [BULK_ERRORS.generic] }, BULK_TEXT.selectionChanged],
    ['VALIDATION_FAILED', undefined, { rows: [BULK_ERRORS.generic] }, BULK_TEXT.selectionChanged],
  ] as const)('Part B %s → role="alert" with its copy, focus into it, never the generic line', async (code, details, fieldErrors, text) => {
    applyBulkPricesAction.mockResolvedValue(refused(code, details, fieldErrors as Record<string, string[]> | undefined));
    mount();
    const { d } = await openDialog(3);
    confirm(d);
    const box = await waitFor(() => {
      const a = alertWith(text);
      expect(a).toBeDefined();
      return a!;
    });
    await waitFor(() => expect(box.contains(document.activeElement)).toBe(true));
    expect(norm(document.body.textContent)).not.toContain(BULK_ERRORS.generic);
    expect(include(A)).toBeInTheDocument();
  });

  it('Part B session ended → the 03a session copy (key, rule and exclusions kept)', async () => {
    applyBulkPricesAction.mockResolvedValue(refused('UNAUTHENTICATED'));
    mount();
    const { d } = await openDialog(3);
    confirm(d);
    await waitFor(() =>
      expect(alerts().some((a) => /Your session has ended\. Sign in again in a new tab, then (save|try again)\./.test(norm(a.textContent)))).toBe(true),
    );
    expect(include(B).checked).toBe(false);
    expect(document.querySelector<HTMLInputElement>('input[type="hidden"][name="idempotencyKey"]')?.value).toBe(KEY);
  });
});

describe('unsaved guard (Part B "Leaving with a preview")', () => {
  it('Part B while a preview is unapplied, beforeunload is held and an in-app link asks "Leave without applying?"', async () => {
    mount();
    const ev = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    fireEvent.click(screen.getByRole('link', { name: 'Products' }));
    const d = await screen.findByRole('dialog', { name: BULK.leaveTitle });
    expect(norm(d.textContent)).toContain(BULK.leaveBody);
    expect(within(d).getByRole('button', { name: 'Stay' })).toBeInTheDocument();
    expect(within(d).getByRole('button', { name: 'Leave' })).toBeInTheDocument();
  });

  it('Part B after a success the guard is off', async () => {
    applyBulkPricesAction.mockResolvedValue(ok(2, 1));
    mount();
    const { d } = await openDialog(3);
    confirm(d);
    await screen.findByRole('heading', { level: 2, name: BULK.pricesUpdated });
    await waitFor(() => {
      const ev = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(false);
    });
  });
});
