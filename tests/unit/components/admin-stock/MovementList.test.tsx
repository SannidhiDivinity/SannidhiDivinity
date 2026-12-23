// 03b step 20 — MovementList, the stock-history table/cards (spec Part A AC-8, AC-9; Part B §5 "MovementList entry";
// A11Y-2 cards, A11Y-15 sign + word + icon, A11Y-17 h3 per card, A11Y-19 "On hand −5" with sr-only "removed"; D3).
// Contract ('@/components/admin/inventory/movement-list'; server or client component, no hooks needed):
//   export function MovementList(props: { sku: string; rows: StockMovementRow[] })   // StockMovementRow: stock.ts
//   * One <table> (cards below 1024 px through the 03a `display: contents` pattern) with
//     <caption> "Stock history for {SKU}" (may be sr-only) and a <thead> of exactly 7 <th>: When, Type, Change,
//     After, Reason, Reference, By (may be sr-only below 1024 px).
//   * One <tbody> <tr> per row, in the given order (the service already orders newest first). Each <tr> holds an
//     <h3> "{Type label} · {When}" (card heading; may be sr-only on desktop) and a <time dateTime={createdAt}> whose
//     text is "22 Dec 2026, 4:05 pm" (Asia/Kolkata).
//   * Change: one SignedQuantity (@/components/admin/signed-quantity) per NON-ZERO delta, labelled "On hand" /
//     "Reserved" (sr-only "added"/"removed", U+2212 minus); a zero delta renders nothing.
//   * After: "On hand {onHandAfter} · Reserved {reservedAfter}".
//   * Reason: adjust → reason label (copy, never the code) plus the note; other types → the note; nothing → "—"
//     with sr-only "none". Reference: the stored reference text; none → "—".
//   * By (AC-9): staff → email; former_staff → "Former staff member"; system → "System"; order → "Order".
//     reserve / release rows never show an email, even if one were passed (defence in depth for 05).
//   * Read-only: no <button> anywhere (Part B §5 "No row has a button").
// Copy expectations are literals (tests/fixtures/admin-stock-copy.ts), never imported from src.
import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import type { StockMovementRow } from '@/server/services/stock';
import { HISTORY, HISTORY_TEXT, istWhen, MOVEMENT_TYPES, REASONS, SIGNED } from '../../../fixtures/admin-stock-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { sku: string; rows: StockMovementRow[] };
let MovementList: ComponentType<Props>;
beforeAll(async () => {
  MovementList = await loadExport<ComponentType<Props>>('@/components/admin/inventory/movement-list', 'MovementList');
});

const SKU = 'TST-HIST-1';
const STAFF_EMAIL = 'e2e-store-admin@sannidhi.test';
const row = (over: Partial<StockMovementRow> & Pick<StockMovementRow, 'id' | 'type'>): StockMovementRow => ({
  createdAt: '2026-12-22T10:35:00.000Z', // 4:05 pm IST
  quantity: 1,
  onHandDelta: 0,
  reservedDelta: 0,
  onHandAfter: 0,
  reservedAfter: 0,
  reasonCode: null,
  note: null,
  reference: null,
  actor: { kind: 'system', email: null },
  ...over,
});

const ROWS: StockMovementRow[] = [
  row({
    id: 'm-adjust',
    type: 'adjust',
    createdAt: '2026-12-22T10:35:00.000Z',
    quantity: 5,
    onHandDelta: -5,
    onHandAfter: 34,
    reservedAfter: 2,
    reasonCode: 'expired',
    note: 'E2E rain damage',
    actor: { kind: 'staff', email: STAFF_EMAIL },
  }),
  row({ id: 'm-reserve', type: 'reserve', createdAt: '2026-12-22T09:00:00.000Z', quantity: 2, reservedDelta: 2, onHandAfter: 39, reservedAfter: 2, reference: 'order:E2E-7', actor: { kind: 'order', email: null } }),
  row({ id: 'm-release', type: 'release', createdAt: '2026-12-21T18:29:00.000Z', quantity: 2, reservedDelta: -2, onHandAfter: 39, reservedAfter: 0, actor: { kind: 'system', email: null } }),
  row({
    id: 'm-receive',
    type: 'receive',
    createdAt: '2026-12-20T04:30:00.000Z',
    quantity: 10,
    onHandDelta: 10,
    onHandAfter: 39,
    note: 'E2E delivery 1',
    reference: 'receipt:INV-E2E-1',
    actor: { kind: 'former_staff', email: null },
  }),
];

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const bodyRows = () => {
  const table = screen.getByRole('table');
  const tbody = table.querySelector('tbody');
  expect(tbody, 'a <tbody>').not.toBeNull();
  return [...tbody!.querySelectorAll(':scope > tr')] as HTMLElement[];
};
const srWords = (el: HTMLElement) =>
  [...el.querySelectorAll('.sr-only')].map((e) => norm(e.textContent)).filter((t) => t === SIGNED.added || t === SIGNED.removed);

describe('Part B §5 MovementList structure', () => {
  it('AC-8 one table captioned "Stock history for {SKU}" with the 7 columns in order', () => {
    render(<MovementList sku={SKU} rows={ROWS} />);
    const table = screen.getByRole('table');
    expect(norm(table.querySelector('caption')?.textContent)).toBe(HISTORY_TEXT.caption(SKU));
    const heads = [...table.querySelectorAll('thead th')].map((th) => norm(th.textContent));
    expect(heads).toEqual([...HISTORY_TEXT.columns]);
  });

  it('AC-8 one row per movement in the given order; each has an h3 "{Type} · {When}" and a <time> in IST', () => {
    render(<MovementList sku={SKU} rows={ROWS} />);
    const rows = bodyRows();
    expect(rows).toHaveLength(ROWS.length);
    rows.forEach((tr, i) => {
      const m = ROWS[i];
      const h3 = within(tr).getByRole('heading', { level: 3 });
      expect(norm(h3.textContent)).toBe(`${MOVEMENT_TYPES[m.type]} · ${istWhen(m.createdAt)}`);
      const time = tr.querySelector('time');
      expect(time?.getAttribute('datetime')).toBe(m.createdAt);
      expect(norm(time?.textContent)).toBe(istWhen(m.createdAt));
    });
    expect(istWhen(ROWS[0].createdAt)).toBe('22 Dec 2026, 4:05 pm'); // the Part B example, as a check on the fixture
    expect(istWhen(ROWS[2].createdAt)).toBe('21 Dec 2026, 11:59 pm');
  });

  it('Part B §5 read-only: no button anywhere', () => {
    render(<MovementList sku={SKU} rows={ROWS} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});

describe('Part B §5 row content', () => {
  it('A11Y-19 adjust −5: "On hand −5" with sr-only "removed"; one signed change only; after line; reason label + note', () => {
    render(<MovementList sku={SKU} rows={ROWS} />);
    const tr = bodyRows()[0];
    const text = norm(tr.textContent);
    expect(text).toMatch(new RegExp(`${HISTORY_TEXT.onHand}\\s*${SIGNED.removed}\\s*${SIGNED.minus}5`));
    expect(srWords(tr)).toEqual([SIGNED.removed]);
    expect(text).toContain(HISTORY_TEXT.afterLine(34, 2));
    expect(text).toContain(REASONS.expired);
    expect(text).not.toContain('expired '); // the label, never the code
    expect(text).toContain('E2E rain damage');
    expect(text).toContain(STAFF_EMAIL);
  });

  it('A11Y-15 reserve +2: "Reserved +2" with sr-only "added"; no on-hand change shown; reference shown; "Order", no email', () => {
    render(<MovementList sku={SKU} rows={ROWS} />);
    const tr = bodyRows()[1];
    const text = norm(tr.textContent);
    expect(text).toMatch(new RegExp(`${HISTORY_TEXT.reserved}\\s*${SIGNED.added}\\s*\\+2`));
    expect(srWords(tr)).toEqual([SIGNED.added]);
    expect(text).toContain('E2E-7');
    expect(text).toContain(HISTORY.order);
    expect(text).not.toContain('@');
  });

  it('AC-9 release by the system: "Reserved −2", "System", empty reason as "—" with sr-only "none"', () => {
    render(<MovementList sku={SKU} rows={ROWS} />);
    const tr = bodyRows()[2];
    const text = norm(tr.textContent);
    expect(text).toMatch(new RegExp(`${HISTORY_TEXT.reserved}\\s*${SIGNED.removed}\\s*${SIGNED.minus}2`));
    expect(text).toContain(HISTORY.system);
    expect(text).toContain(HISTORY_TEXT.dash);
    expect([...tr.querySelectorAll('.sr-only')].map((e) => norm(e.textContent))).toContain(HISTORY_TEXT.none);
  });

  it('AC-9 receive by a removed staff profile: "On hand +10", note, supplier reference, "Former staff member"', () => {
    render(<MovementList sku={SKU} rows={ROWS} />);
    const tr = bodyRows()[3];
    const text = norm(tr.textContent);
    expect(text).toMatch(new RegExp(`${HISTORY_TEXT.onHand}\\s*${SIGNED.added}\\s*\\+10`));
    expect(text).toContain('E2E delivery 1');
    expect(text).toContain('INV-E2E-1');
    expect(text).toContain(HISTORY.formerStaff);
  });

  it('AC-9 / D3 reserve and release rows never show an email, even if one is passed; staff adjusts and receives do', () => {
    const leaky: StockMovementRow[] = [
      row({ id: 'r1', type: 'reserve', reservedDelta: 1, reservedAfter: 1, actor: { kind: 'order', email: 'e2e-customer@sannidhi.test' } }),
      row({ id: 'r2', type: 'release', reservedDelta: -1, actor: { kind: 'order', email: 'e2e-customer@sannidhi.test' } }),
      row({ id: 'r3', type: 'receive', onHandDelta: 3, onHandAfter: 3, actor: { kind: 'staff', email: STAFF_EMAIL } }),
    ];
    render(<MovementList sku={SKU} rows={leaky} />);
    const [reserve, release, receive] = bodyRows();
    for (const tr of [reserve, release]) {
      expect(norm(tr.textContent)).not.toContain('@');
      expect(norm(tr.textContent)).toContain(HISTORY.order);
    }
    expect(norm(receive.textContent)).toContain(STAFF_EMAIL);
  });

  it('AC-2 every reason code renders its Part B §11 label', () => {
    const codes = Object.keys(REASONS) as (keyof typeof REASONS)[];
    const rows = codes.map((code, i) =>
      row({ id: `c${i}`, type: 'adjust', onHandDelta: code === 'found' ? 1 : -1, reasonCode: code, note: code === 'other' ? 'E2E why' : null, actor: { kind: 'staff', email: STAFF_EMAIL } }),
    );
    render(<MovementList sku={SKU} rows={rows} />);
    bodyRows().forEach((tr, i) => expect(norm(tr.textContent)).toContain(REASONS[codes[i]]));
  });
});
