// 03b step 19 — AdjustForm, the client form of the adjust page (spec Part A AC-1–AC-6, FR-5, FR-6; Part B §4, §10;
// A11Y-5, A11Y-6, A11Y-7, A11Y-8, A11Y-10; D1, D2; C4, C21, C22).
// Contract ('@/components/admin/inventory/adjust-form', 'use client'):
//   export function AdjustForm(props: {
//     variantId: string; sku: string; label: string; productName: string;
//     onHand: number; reserved: number; lowStockThreshold: number;   // the figures the page showed
//     idempotencyKey: string;                                         // UUID v4 rendered by the page (FR-5)
//     adjustHref: string;      // "Adjust again" link href (this page, `from` kept)
//     historyHref: string;     // "View stock history" link href (`from` kept)
//     backHref: string;        // "Back to {backLabel}" link href (per `from`, P6 backLink)
//     backLabel: string;       // "Inventory" | "Low stock" | product name
//   })
//   * Built like the 03a ReceiveForm: key held in state from the first render (a re-render with a new
//     `idempotencyKey` prop never swaps it), Review → ConfirmDialog → ONE adjustStockAction(null, fd) call
//     (in-flight guard: a double click sends once), a thrown call → FormAlert ADJUST.unconfirmed + "Try again"
//     re-sending the SAME FormData/key; the alert and an idle, enabled "Try again" appear in the SAME commit (never
//     the alert beside a busy "Try again Saving…": state set after `await` inside startTransition must itself be
//     wrapped in startTransition so it commits with the pending flag's reset); "Adjust again" → fresh key, empty form, focus on the first "Change" radio.
//   * The <form> also carries a no-JS path (Part B §4 "Without JS, all seven options show and the server validates
//     the pair"): field names exactly variantId, direction ('down'|'up'), quantity, reasonCode (code), note,
//     expectedOnHand, idempotencyKey (hidden inputs for variantId, expectedOnHand, idempotencyKey). The SERVER render
//     (no effects run) lists all seven reason radios; after mount the reasons follow the chosen change.
//   * expectedOnHand = the on-hand figure the form currently shows: the `onHand` prop at first, then the server's
//     figure after a ADJUST_BELOW_RESERVED / CONFLICT refusal (details.onHand) or a success (data.onHand).
//   * Refusals (Part B §4 states): the dialog closes; a role="alert" box (FormAlert or equivalent) whose text holds
//     the heading ("Nothing was removed" / "Nothing was changed") and the sentence with the server's figures; focus
//     moves into that box (the box or its heading); typed values, chosen radios and the key stay.
//     ADJUST_BELOW_RESERVED also marks Quantity aria-invalid with "You can remove up to {available}." and the client
//     check then uses the server's figures. FORBIDDEN / UNAUTHENTICATED / anything else → the §4 copy.
//   * Field errors: aria-invalid + a linked error (aria-describedby) on the field; for a RadioGroup the error is on
//     the group (Part B §2 RadioGroup) and its radios are aria-invalid. ErrorSummary (role="alert") for 2+ errors.
//   * One polite live region (aria-live="polite") inside the form announces "Reason cleared. …" (Part B §10).
//   * The page may call router.refresh() (next/navigation is mocked here); figures in the page header are e2e-tested.
// Copy expectations are literals (tests/fixtures/admin-stock-copy.ts), never imported from src.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADJUST, ADJUST_TEXT, REASON_HINTS, REASONS, REASONS_ALL, REASONS_DOWN, REASONS_UP } from '../../../fixtures/admin-stock-copy';
import { loadExport } from '../../../fixtures/load-component';

const adjustStockAction = vi.hoisted(() => vi.fn());
vi.mock('@/app/admin/inventory/actions', () => ({ adjustStockAction, receiveStockAction: vi.fn() }));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/inventory/variants/40000000-0000-4000-8000-0000000000a1/adjust',
  useSearchParams: () => new URLSearchParams(),
}));

type Props = {
  variantId: string;
  sku: string;
  label: string;
  productName: string;
  onHand: number;
  reserved: number;
  lowStockThreshold: number;
  idempotencyKey: string;
  adjustHref: string;
  historyHref: string;
  backHref: string;
  backLabel: string;
};
let AdjustForm: ComponentType<Props>;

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
  AdjustForm = await loadExport<ComponentType<Props>>('@/components/admin/inventory/adjust-form', 'AdjustForm');
});

beforeEach(() => {
  adjustStockAction.mockReset();
  router.refresh.mockReset();
});
afterEach(() => vi.useRealTimers());

const V = '40000000-0000-4000-8000-0000000000a1';
const SKU = 'TST-ADJ-1';
const BASE: Props = {
  variantId: V,
  sku: SKU,
  label: '1 m',
  productName: 'Test Garland',
  onHand: 12,
  reserved: 0,
  lowStockThreshold: 5,
  idempotencyKey: 'k-1',
  adjustHref: `/admin/inventory/variants/${V}/adjust`,
  historyHref: `/admin/inventory/variants/${V}/history`,
  backHref: '/admin/inventory',
  backLabel: 'Inventory',
};
const ok = (onHand: number, reserved: number, replayed = false) => ({ ok: true, data: { onHand, reserved, available: onHand - reserved, replayed }, replayed });
const refused = (code: string, details?: unknown, fieldErrors?: Record<string, string[]>) => ({ error: { code, message: 'refused', details, fieldErrors } });

const mount = (p: Partial<Props> = {}) => render(<AdjustForm {...BASE} {...p} />);
const group = (name: string) => screen.getByRole('group', { name });
const changeTo = (dir: 'down' | 'up') => fireEvent.click(within(group(ADJUST.change)).getByRole('radio', { name: dir === 'down' ? ADJUST.remove : ADJUST.add }));
const reason = (code: keyof typeof REASONS) => fireEvent.click(within(group(ADJUST.reason)).getByRole('radio', { name: REASONS[code] }));
const quantity = () => screen.getByLabelText(ADJUST.quantity) as HTMLInputElement;
const setQty = (v: string) => fireEvent.change(quantity(), { target: { value: v } });
const noteBox = () => screen.getByRole('textbox', { name: /^Note/ }) as HTMLTextAreaElement;
const setNote = (v: string) => fireEvent.change(noteBox(), { target: { value: v } });
const review = () => fireEvent.click(screen.getByRole('button', { name: ADJUST.review }));
const reasonNames = () => within(group(ADJUST.reason)).queryAllByRole('radio').map((r) => r.getAttribute('value'));
const errorOf = (el: HTMLElement) => {
  const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
};
const politeText = () => [...document.querySelectorAll('[aria-live="polite"]')].map((e) => e.textContent ?? '').join(' ');
const sentFields = (call = 0) => {
  const fd = adjustStockAction.mock.calls[call]?.[1] as FormData;
  expect(fd, 'adjustStockAction(prev, formData) was called').toBeInstanceOf(FormData);
  return Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]));
};
const hidden = (name: string) => document.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`)?.value;
const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

async function openDialog(dir: 'down' | 'up', qty: string, code: keyof typeof REASONS, note?: string) {
  changeTo(dir);
  setQty(qty);
  reason(code);
  if (note !== undefined) setNote(note);
  review();
  const title = dir === 'down' ? ADJUST_TEXT.confirmRemoveTitle(Number(qty), SKU) : ADJUST_TEXT.confirmAddTitle(Number(qty), SKU);
  return screen.findByRole('dialog', { name: title });
}
const confirmIn = (dialog: HTMLElement, dir: 'down' | 'up') =>
  within(dialog).getByRole('button', { name: dir === 'down' ? ADJUST_TEXT.confirmRemove : ADJUST_TEXT.confirmAdd });
/** The ResultBox: the role="status" element holding the "Stock adjusted" h2 (other status regions may exist). */
async function resultBox(): Promise<HTMLElement> {
  const h2 = await screen.findByRole('heading', { level: 2, name: ADJUST.stockAdjusted });
  const box = h2.closest<HTMLElement>('[role="status"]');
  expect(box, 'ResultBox is role="status"').not.toBeNull();
  return box!;
}
const alertWith = (text: string) => screen.getAllByRole('alert').find((a) => norm(a.textContent).includes(text));

describe('Part B §4 no-JS render (server HTML, no effects)', () => {
  it('AC-2 the server render lists all seven reasons as native radios named reasonCode, plus the hidden fields', () => {
    const html = renderToString(<AdjustForm {...BASE} />);
    const doc = document.createElement('template');
    doc.innerHTML = html;
    const root = doc.content;
    const reasons = [...root.querySelectorAll<HTMLInputElement>('input[type="radio"][name="reasonCode"]')].map((r) => r.value);
    expect(reasons.sort()).toEqual([...REASONS_ALL].sort());
    const dirs = [...root.querySelectorAll<HTMLInputElement>('input[type="radio"][name="direction"]')].map((r) => r.value);
    expect(dirs).toEqual(['down', 'up']); // Remove is listed first (Part B §4 item 1)
    expect(root.querySelectorAll('input[type="radio"]:checked, input[type="radio"][checked]')).toHaveLength(0); // no default
    const field = (n: string) => root.querySelector<HTMLInputElement>(`input[type="hidden"][name="${n}"]`)?.getAttribute('value');
    expect(field('variantId')).toBe(V);
    expect(field('idempotencyKey')).toBe('k-1');
    expect(field('expectedOnHand')).toBe('12');
    const qty = root.querySelector<HTMLInputElement>('input[name="quantity"]');
    expect(qty?.getAttribute('inputmode')).toBe('numeric');
    expect(qty?.getAttribute('autocomplete')).toBe('off');
    expect(root.querySelector('textarea[name="note"]')).not.toBeNull();
    expect(root.querySelector('form')).not.toBeNull();
  });
});

describe('Part B §4 change and reason (client)', () => {
  it('A11Y-5 groups "Change" and "Reason", field "Quantity" and "Note"; Remove listed first with its hints', () => {
    mount();
    const radios = within(group(ADJUST.change)).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('value'))).toEqual(['down', 'up']);
    expect(within(group(ADJUST.change)).getByRole('radio', { name: ADJUST.remove })).toHaveAccessibleDescription(expect.stringContaining(ADJUST.removeHint));
    expect(within(group(ADJUST.change)).getByRole('radio', { name: ADJUST.add })).toHaveAccessibleDescription(expect.stringContaining(ADJUST.addHint));
    expect(radios.every((r) => !(r as HTMLInputElement).checked)).toBe(true);
    expect(quantity()).toBeInTheDocument();
    expect(noteBox()).toHaveAccessibleDescription(expect.stringContaining(ADJUST.noteHelper));
  });

  it('Part B §4 item 3 before a change is chosen the Reason group shows "Choose remove or add first." and no options', () => {
    mount();
    expect(reasonNames()).toEqual([]);
    expect(group(ADJUST.reason)).toHaveTextContent(ADJUST.chooseChangeFirst);
  });

  it('AC-2 / D1 "Remove" offers the six removal reasons in order, Count correction with its "fewer" hint', () => {
    mount();
    changeTo('down');
    expect(reasonNames()).toEqual([...REASONS_DOWN]);
    expect(within(group(ADJUST.reason)).getByRole('radio', { name: REASONS.count_correction })).toHaveAccessibleDescription(
      expect.stringContaining(REASON_HINTS.countCorrectionDown),
    );
    expect(group(ADJUST.reason)).not.toHaveTextContent(ADJUST.chooseChangeFirst);
  });

  it('AC-2 / D1 "Add" offers Found, Count correction ("more" hint) and Other only', () => {
    mount();
    changeTo('up');
    expect(reasonNames()).toEqual([...REASONS_UP]);
    expect(within(group(ADJUST.reason)).getByRole('radio', { name: REASONS.found })).toHaveAccessibleDescription(expect.stringContaining(REASON_HINTS.found));
    expect(within(group(ADJUST.reason)).getByRole('radio', { name: REASONS.count_correction })).toHaveAccessibleDescription(
      expect.stringContaining(REASON_HINTS.countCorrectionUp),
    );
  });

  it('Part B §4 switching keeps a reason valid both ways (Count correction, Other) and announces nothing', () => {
    mount();
    changeTo('down');
    reason('count_correction');
    changeTo('up');
    expect(within(group(ADJUST.reason)).getByRole('radio', { name: REASONS.count_correction })).toBeChecked();
    expect(politeText()).not.toContain('Reason cleared');
    reason('other');
    changeTo('down');
    expect(within(group(ADJUST.reason)).getByRole('radio', { name: REASONS.other })).toBeChecked();
  });

  it('Part B §4 / §10 switching clears a one-way reason and the polite region says so, once, for the new change', () => {
    mount();
    changeTo('down');
    reason('damaged');
    changeTo('up');
    expect(within(group(ADJUST.reason)).queryAllByRole('radio', { checked: true })).toHaveLength(0);
    expect(politeText()).toContain(ADJUST_TEXT.reasonCleared('up'));
    reason('found');
    changeTo('down');
    expect(politeText()).toContain(ADJUST_TEXT.reasonCleared('down'));
    expect(politeText()).not.toContain(ADJUST_TEXT.reasonCleared('up'));
  });

  it('D1 Note: "Other" makes it required (label "Note (required)", aria-required); other reasons leave it optional', () => {
    mount();
    changeTo('down');
    reason('damaged');
    expect(screen.getByRole('textbox', { name: ADJUST.note })).not.toHaveAttribute('aria-required', 'true');
    reason('other');
    const box = screen.getByRole('textbox', { name: ADJUST.noteRequired });
    expect(box).toHaveAttribute('aria-required', 'true');
  });

  it('Part B §4 item 2 the Remove helper states what can be removed (from the page figures, reserved named)', () => {
    mount({ onHand: 10, reserved: 8 });
    changeTo('down');
    expect(quantity()).toHaveAccessibleDescription(expect.stringContaining(ADJUST_TEXT.removeUpToReserved(2, 8)));
    changeTo('up');
    expect(quantity()).not.toHaveAccessibleDescription(expect.stringContaining('You can remove up to'));
  });
});

describe('Part B §4 validation on Review (AC-6, A11Y-6)', () => {
  it('A11Y-6 empty Review: summary "Fix 3 problems to continue", Change/Quantity/Reason invalid, focus on the first Change radio, no dialog, no call', async () => {
    mount();
    review();
    const summary = await waitFor(() => {
      const a = alertWith(ADJUST_TEXT.errorSummary(3));
      expect(a).toBeDefined();
      return a!;
    });
    expect(summary).toBeInTheDocument();
    for (const r of within(group(ADJUST.change)).getAllByRole('radio')) expect(r).toHaveAttribute('aria-invalid', 'true');
    expect(errorOf(group(ADJUST.change))).toContain(ADJUST.chooseChange);
    expect(quantity()).toHaveAttribute('aria-invalid', 'true');
    expect(errorOf(group(ADJUST.reason))).toContain(ADJUST.chooseReason);
    await waitFor(() => expect(within(group(ADJUST.change)).getAllByRole('radio')[0]).toHaveFocus());
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(adjustStockAction).not.toHaveBeenCalled();
  });

  it.each([
    ['down', '', ADJUST.qtyRemove],
    ['up', '', ADJUST.qtyAdd],
    ['down', '0', ADJUST.qtyRange],
    ['down', '-1', ADJUST.qtyRange],
    ['up', '1.5', ADJUST.qtyRange],
    ['up', '100001', ADJUST.qtyRange],
    ['up', 'abc', ADJUST.qtyRange],
  ] as const)('AC-6 %s quantity "%s" → "%s" on Quantity, no dialog, no call', async (dir, value, message) => {
    mount();
    changeTo(dir);
    setQty(value);
    reason('count_correction');
    review();
    await waitFor(() => expect(quantity()).toHaveAttribute('aria-invalid', 'true'));
    expect(errorOf(quantity())).toContain(message);
    expect(quantity().value).toBe(value); // never changed for the user
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(adjustStockAction).not.toHaveBeenCalled();
  });

  it.each([
    ['other', '', ADJUST.otherNote],
    ['other', '  ab ', ADJUST.otherNote],
    ['damaged', 'ab', ADJUST.noteShort],
    ['damaged', 'x'.repeat(201), ADJUST.noteLong],
  ] as const)('AC-2 / D1 reason %s with note %j → "%s" on Note, no call', async (code, note, message) => {
    mount();
    changeTo('down');
    setQty('1');
    reason(code);
    setNote(note);
    review();
    await waitFor(() => expect(noteBox()).toHaveAttribute('aria-invalid', 'true'));
    expect(errorOf(noteBox())).toContain(message);
    expect(adjustStockAction).not.toHaveBeenCalled();
  });

  it('D1 a note of 3 and of 200 characters passes; an empty note passes for a non-Other reason', async () => {
    for (const note of ['abc', 'y'.repeat(200), '']) {
      const view = mount();
      changeTo('down');
      setQty('1');
      reason('expired');
      setNote(note);
      review();
      expect(await screen.findByRole('dialog', { name: ADJUST_TEXT.confirmRemoveTitle(1, SKU) })).toBeInTheDocument();
      view.unmount();
    }
  });
});

describe('Part B §4 more than available (client check, A11Y-7 first half)', () => {
  it('A11Y-7 on hand 10, reserved 8: removing 5 shows the numbers on Quantity before any dialog; the value stays 5', async () => {
    mount({ onHand: 10, reserved: 8 });
    changeTo('down');
    setQty('5');
    reason('damaged');
    review();
    await waitFor(() => expect(quantity()).toHaveAttribute('aria-invalid', 'true'));
    expect(errorOf(quantity())).toContain(ADJUST_TEXT.moreThanAvailable(2, SKU, 10, 8));
    expect(quantity().value).toBe('5');
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(adjustStockAction).not.toHaveBeenCalled();
  });

  it('Part B §4 reserved 0: "You can remove up to {onHand}. That\'s all the stock on hand."', async () => {
    mount({ onHand: 4, reserved: 0 });
    changeTo('down');
    setQty('5');
    reason('lost');
    review();
    await waitFor(() => expect(errorOf(quantity())).toContain(ADJUST_TEXT.moreThanOnHand(4)));
    expect(document.querySelector('dialog[open]')).toBeNull();
  });

  it('AC-3 removing exactly the available amount opens the dialog; adding is never capped', async () => {
    const view = mount({ onHand: 10, reserved: 8 });
    expect(await openDialog('down', '2', 'damaged')).toBeInTheDocument();
    view.unmount();
    mount({ onHand: 0, reserved: 0 });
    expect(await openDialog('up', '5', 'found')).toBeInTheDocument();
  });
});

describe('Part B §4 confirmation dialog (A11Y-9)', () => {
  it('AC-1 Remove: title, body with the reason label, on hand and available before → after, "Remove from stock"', async () => {
    mount({ onHand: 12, reserved: 0, lowStockThreshold: 5 });
    const dialog = await openDialog('down', '5', 'expired', 'E2E spoiled');
    const text = norm(dialog.textContent);
    expect(text).toContain(ADJUST_TEXT.confirmBody('Test Garland', '1 m', REASONS.expired));
    expect(text).toMatch(/On hand:\s*12\s*→?\s*changes to\s*7/);
    expect(text).toMatch(/Available:\s*12\s*→?\s*changes to\s*7/);
    expect(text).toContain('E2E spoiled');
    expect(confirmIn(dialog, 'down')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: ADJUST.goBack })).toBeInTheDocument();
    expect(text).not.toContain(ADJUST_TEXT.warnLow(SKU));
    expect(text).not.toContain(ADJUST_TEXT.warnOut(SKU));
  });

  it('AC-1 Add: "Add {qty} to {SKU}?" and "Add to stock"', async () => {
    mount({ onHand: 0, reserved: 0 });
    const dialog = await openDialog('up', '2', 'found');
    expect(norm(dialog.textContent)).toContain(ADJUST_TEXT.confirmBody('Test Garland', '1 m', REASONS.found));
    expect(norm(dialog.textContent)).toMatch(/On hand:\s*0\s*→?\s*changes to\s*2/);
    expect(confirmIn(dialog, 'up')).toBeInTheDocument();
  });

  it.each([
    [{ onHand: 12, reserved: 0 }, 'down', '12', ADJUST_TEXT.warnOut(SKU)],
    [{ onHand: 10, reserved: 8 }, 'down', '2', ADJUST_TEXT.warnOut(SKU)],
    [{ onHand: 12, reserved: 0 }, 'down', '7', ADJUST_TEXT.warnLow(SKU)],
    [{ onHand: 12, reserved: 0 }, 'down', '11', ADJUST_TEXT.warnLow(SKU)],
    [{ onHand: 0, reserved: 0 }, 'up', '1500', ADJUST.largeQuantity],
    [{ onHand: 2000, reserved: 0 }, 'down', '1001', ADJUST.largeQuantity],
  ] as const)('D1 warnings never block: %j %s %s → "%s"', async (figures, dir, qty, warning) => {
    mount({ ...figures, lowStockThreshold: 5 });
    const dialog = await openDialog(dir, qty, 'count_correction');
    expect(norm(dialog.textContent)).toContain(warning);
    expect(confirmIn(dialog, dir)).toBeEnabled();
  });

  it('Part B §4 "Go back" closes and moves focus to Quantity; nothing is sent', async () => {
    mount();
    const dialog = await openDialog('down', '1', 'damaged');
    fireEvent.click(within(dialog).getByRole('button', { name: ADJUST.goBack }));
    await waitFor(() => expect(quantity()).toHaveFocus());
    expect(adjustStockAction).not.toHaveBeenCalled();
  });
});

describe('AC-1 / FR-5 / FR-6 sending', () => {
  it('AC-1 confirm sends one action with the form fields, the key and the on-hand figure shown', async () => {
    adjustStockAction.mockResolvedValue(ok(7, 0));
    mount();
    const dialog = await openDialog('down', '5', 'expired', '  E2E spoiled  ');
    fireEvent.click(confirmIn(dialog, 'down'));
    await waitFor(() => expect(adjustStockAction).toHaveBeenCalledTimes(1));
    expect(adjustStockAction.mock.calls[0][0]).toBeNull();
    expect(sentFields()).toMatchObject({
      variantId: V,
      direction: 'down',
      quantity: '5',
      reasonCode: 'expired',
      expectedOnHand: '12',
      idempotencyKey: 'k-1',
    });
    expect(sentFields().note.trim()).toBe('E2E spoiled');
  });

  it('AC-4 / A11Y-10 a double click on confirm sends once', async () => {
    let resolve: (v: unknown) => void = () => {};
    adjustStockAction.mockImplementation(() => new Promise((r) => (resolve = r)));
    mount();
    const dialog = await openDialog('up', '3', 'found');
    const btn = confirmIn(dialog, 'up');
    fireEvent.click(btn);
    fireEvent.click(btn);
    await act(async () => {
      resolve(ok(15, 0));
    });
    expect(adjustStockAction).toHaveBeenCalledTimes(1);
  });

  it('AC-1 / A11Y-8 success: ResultBox with the SERVER figures, focus on "Stock adjusted", links per props', async () => {
    adjustStockAction.mockResolvedValue(ok(6, 1)); // differs from 12 − 5: the screen must use the server row
    mount({ backLabel: 'Low stock', backHref: '/admin/inventory/low-stock', historyHref: `/admin/inventory/variants/${V}/history?from=low-stock` });
    const dialog = await openDialog('down', '5', 'expired');
    fireEvent.click(confirmIn(dialog, 'down'));
    const box = await resultBox();
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: ADJUST.stockAdjusted })).toHaveFocus());
    expect(norm(box.textContent)).toContain(ADJUST_TEXT.removedText(5, SKU, REASONS.expired, 6, 5));
    expect(norm(box.textContent)).not.toContain(ADJUST.replayed);
    expect(within(box).getByRole('link', { name: ADJUST.adjustAgain })).toHaveAttribute('href', BASE.adjustHref);
    expect(within(box).getByRole('link', { name: ADJUST.viewHistory })).toHaveAttribute('href', `/admin/inventory/variants/${V}/history?from=low-stock`);
    expect(within(box).getByRole('link', { name: ADJUST_TEXT.backTo('Low stock') })).toHaveAttribute('href', '/admin/inventory/low-stock');
    expect(document.querySelector('dialog[open]')).toBeNull();
  });

  it('AC-1 add success sentence', async () => {
    adjustStockAction.mockResolvedValue(ok(2, 0));
    mount({ onHand: 0 });
    const dialog = await openDialog('up', '2', 'found');
    fireEvent.click(confirmIn(dialog, 'up'));
    expect(norm((await resultBox()).textContent)).toContain(ADJUST_TEXT.addedText(2, SKU, REASONS.found, 2, 2));
  });

  it('AC-4 / A11Y-10 replayed: "This adjustment was already recorded. It was not counted twice."', async () => {
    adjustStockAction.mockResolvedValue(ok(7, 0, true));
    mount();
    const dialog = await openDialog('down', '5', 'expired');
    fireEvent.click(confirmIn(dialog, 'down'));
    expect(norm((await resultBox()).textContent)).toContain(ADJUST.replayed);
  });

  it('FR-5 "Adjust again": fresh key, empty form, focus on the first "Change" radio; the reference figure is the server\'s', async () => {
    adjustStockAction.mockResolvedValue(ok(7, 0));
    mount();
    const dialog = await openDialog('down', '5', 'expired');
    fireEvent.click(confirmIn(dialog, 'down'));
    fireEvent.click(await screen.findByRole('link', { name: ADJUST.adjustAgain }));
    await waitFor(() => expect(within(group(ADJUST.change)).getAllByRole('radio')[0]).toHaveFocus());
    expect(hidden('idempotencyKey')).toBeTruthy();
    expect(hidden('idempotencyKey')).not.toBe('k-1');
    expect(hidden('expectedOnHand')).toBe('7');
    expect(quantity().value).toBe('');
    expect(within(group(ADJUST.change)).queryAllByRole('radio', { checked: true })).toHaveLength(0);
  });

  it('FR-5 a re-render with a new idempotencyKey prop (revalidation) never swaps the key held in state', () => {
    const view = mount();
    view.rerender(<AdjustForm {...BASE} idempotencyKey="k-2" />);
    expect(hidden('idempotencyKey')).toBe('k-1');
  });
});

describe('Part B §4 refusals keep values and key (AC-3, AC-5, A11Y-7)', () => {
  it('AC-3 / A11Y-7 ADJUST_BELOW_RESERVED: "Nothing was removed" with the server figures, focus inside, Quantity invalid, values and key kept', async () => {
    adjustStockAction.mockResolvedValueOnce(
      refused('ADJUST_BELOW_RESERVED', { onHand: 10, reserved: 9, maxDecrease: 1 }, { quantity: ['Nothing was removed.'] }),
    );
    mount({ onHand: 10, reserved: 8 });
    const dialog = await openDialog('down', '2', 'damaged', 'E2E crushed');
    fireEvent.click(confirmIn(dialog, 'down'));
    const alert = await waitFor(() => {
      const a = alertWith(ADJUST.nothingRemoved);
      expect(a).toBeDefined();
      return a!;
    });
    expect(norm(alert.textContent)).toContain(ADJUST_TEXT.belowReservedText(SKU, 10, 9, 1));
    await waitFor(() => expect(alert.contains(document.activeElement)).toBe(true));
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(quantity()).toHaveAttribute('aria-invalid', 'true');
    expect(errorOf(quantity())).toContain(ADJUST_TEXT.removeUpTo(1));
    expect(quantity().value).toBe('2');
    expect(within(group(ADJUST.change)).getByRole('radio', { name: ADJUST.remove })).toBeChecked();
    expect(within(group(ADJUST.reason)).getByRole('radio', { name: REASONS.damaged })).toBeChecked();
    expect(noteBox().value).toBe('E2E crushed');
    expect(hidden('idempotencyKey')).toBe('k-1');
    expect(hidden('expectedOnHand')).toBe('10');

    // the client check now uses the server's figures: 2 is more than the 1 available
    review();
    await waitFor(() => expect(errorOf(quantity())).toContain(ADJUST_TEXT.moreThanAvailable(1, SKU, 10, 9)));
    expect(document.querySelector('dialog[open]')).toBeNull();

    // removing the 1 that is left re-sends the SAME key (nothing was written, so it is not a replay)
    adjustStockAction.mockResolvedValueOnce(ok(9, 9));
    setQty('1');
    review();
    fireEvent.click(confirmIn(await screen.findByRole('dialog', { name: ADJUST_TEXT.confirmRemoveTitle(1, SKU) }), 'down'));
    await waitFor(() => expect(adjustStockAction).toHaveBeenCalledTimes(2));
    expect(sentFields(1)).toMatchObject({ idempotencyKey: 'k-1', expectedOnHand: '10', quantity: '1' });
  });

  it('Part B §4 below reserved with nothing available: "{SKU} has no stock available to remove. {reserved} are reserved …"', async () => {
    adjustStockAction.mockResolvedValueOnce(refused('ADJUST_BELOW_RESERVED', { onHand: 8, reserved: 8, maxDecrease: 0 }, { quantity: ['x'] }));
    mount({ onHand: 10, reserved: 8 });
    fireEvent.click(confirmIn(await openDialog('down', '1', 'lost'), 'down'));
    const alert = await waitFor(() => {
      const a = alertWith(ADJUST.nothingRemoved);
      expect(a).toBeDefined();
      return a!;
    });
    expect(norm(alert.textContent)).toContain(ADJUST_TEXT.belowReservedNone(SKU, 8));
  });

  it('AC-5 / D2 CONFLICT (stock changed): "Nothing was changed" with the server figures, focus inside; re-send keeps the key with the new on hand', async () => {
    adjustStockAction.mockResolvedValueOnce(refused('CONFLICT', { onHand: 16, reserved: 2, available: 14 }));
    mount({ onHand: 12, reserved: 2 });
    const dialog = await openDialog('down', '1', 'damaged');
    fireEvent.click(confirmIn(dialog, 'down'));
    const alert = await waitFor(() => {
      const a = alertWith(ADJUST.nothingChanged);
      expect(a).toBeDefined();
      return a!;
    });
    expect(norm(alert.textContent)).toContain(ADJUST_TEXT.stockChangedText(SKU, 16, 2, 14));
    await waitFor(() => expect(alert.contains(document.activeElement)).toBe(true));
    expect(quantity().value).toBe('1');
    expect(hidden('idempotencyKey')).toBe('k-1');
    expect(hidden('expectedOnHand')).toBe('16');

    adjustStockAction.mockResolvedValueOnce(ok(15, 2));
    review();
    fireEvent.click(confirmIn(await screen.findByRole('dialog', { name: ADJUST_TEXT.confirmRemoveTitle(1, SKU) }), 'down'));
    await waitFor(() => expect(adjustStockAction).toHaveBeenCalledTimes(2));
    expect(sentFields(1)).toMatchObject({ idempotencyKey: 'k-1', expectedOnHand: '16' });
    expect(norm((await resultBox()).textContent)).toContain(ADJUST_TEXT.removedText(1, SKU, REASONS.damaged, 15, 13));
  });

  it('AC-4 / A11Y-10 a thrown call (lost response): "We couldn\'t confirm…" + "Try again" re-sends the same key', async () => {
    adjustStockAction.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    mount();
    fireEvent.click(confirmIn(await openDialog('down', '4', 'expired'), 'down'));
    await screen.findByText(ADJUST.unconfirmed);
    adjustStockAction.mockResolvedValueOnce(ok(8, 0, true));
    fireEvent.click(screen.getByRole('button', { name: ADJUST.tryAgain }));
    await waitFor(() => expect(adjustStockAction).toHaveBeenCalledTimes(2));
    expect(sentFields(1)).toEqual(sentFields(0));
    expect(sentFields(1).idempotencyKey).toBe('k-1');
    expect(norm((await resultBox()).textContent)).toContain(ADJUST.replayed);
  });

  // Regression for the 2026-12-23 flake of the test above (plan.md session log "AdjustForm lost-response flake").
  // Every DOM state between the confirm click and the settled screen is recorded; no state may show the
  // "We couldn't confirm…" alert next to a busy/disabled "Try again" (name "Try again Saving…"). Such a state means
  // the alert committed before the transition's pending flag cleared, so a user (or screen reader, told "Try again"
  // by the alert) meets a dead button.
  it('AC-4 / A11Y-10 a lost response: the alert never appears while "Try again" is still busy or disabled', async () => {
    adjustStockAction.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    mount();
    const dialog = await openDialog('down', '4', 'expired');
    const bad: string[] = [];
    const check = () => {
      if (!norm(document.body.textContent).includes(ADJUST.unconfirmed)) return;
      for (const b of document.querySelectorAll('button')) {
        if (!norm(b.textContent).startsWith(ADJUST.tryAgain)) continue;
        if (b.disabled || b.getAttribute('aria-busy') === 'true') bad.push(norm(b.textContent));
      }
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    try {
      fireEvent.click(confirmIn(dialog, 'down'));
      const retry = await screen.findByRole('button', { name: ADJUST.tryAgain }, { timeout: 3000 });
      await waitFor(() => expect(retry).toBeEnabled(), { timeout: 3000 });
      check();
    } finally {
      observer.disconnect();
    }
    expect(bad, 'states where the unconfirmed alert showed a busy "Try again"').toEqual([]);
  });

  it.each([
    ['FORBIDDEN', ADJUST.forbidden],
    ['UNAUTHENTICATED', ADJUST_TEXT.sessionEnded],
    ['INTERNAL', ADJUST.serverError],
  ] as const)('Part B §4 %s → "%s"; values and key kept', async (code, message) => {
    adjustStockAction.mockResolvedValueOnce(refused(code));
    mount();
    fireEvent.click(confirmIn(await openDialog('down', '2', 'damaged'), 'down'));
    await waitFor(() => expect(alertWith(message)).toBeDefined());
    expect(quantity().value).toBe('2');
    expect(hidden('idempotencyKey')).toBe('k-1');
  });

  it('AC-2 a server VALIDATION_FAILED on reasonCode marks the Reason group invalid with a message; key kept', async () => {
    adjustStockAction.mockResolvedValueOnce(refused('VALIDATION_FAILED', undefined, { reasonCode: ['x'] }));
    mount();
    fireEvent.click(confirmIn(await openDialog('down', '2', 'damaged'), 'down'));
    await waitFor(() => expect(errorOf(group(ADJUST.reason)).trim()).not.toBe(''));
    for (const r of within(group(ADJUST.reason)).getAllByRole('radio')) expect(r).toHaveAttribute('aria-invalid', 'true');
    expect(hidden('idempotencyKey')).toBe('k-1');
  });
});
