// MovementList (03b spec Part A AC-8, AC-9; Part B §5; A11Y-2, A11Y-15, A11Y-17, A11Y-19; D3): one variant's stock
// ledger, newest first as given. A 7-column table from 1024 px; below it the 03a `display: contents` cards, each
// with an h3 "{Type} · {When}" so a screen-reader user can jump card to card, and the fields as dt/dd pairs.
// Read-only: the ledger is append-only, so no row has a button. Reserve and release rows never name a person
// (AC-9): "Order" when an order made them, "System" otherwise, whatever the row carries.
import { SignedQuantity } from '@/components/admin/signed-quantity';
import { formatIstDateTime } from '@/lib/catalogue/ist-time';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { StockMovementRow } from '@/server/services/stock';

const t = messages.adminInventory.history;
const types = messages.adminInventory.movementTypes;
const reasons = messages.adminInventory.reasons;

const COLUMNS = [t.columns.when, t.columns.type, t.columns.change, t.columns.after, t.columns.reason, t.columns.reference, t.columns.by];
const cell = 'px-3 py-3 align-top max-lg:flex max-lg:flex-col max-lg:gap-0.5 max-lg:p-0';
/** A labelled cell: the card stacking lives on its <dl> (label as <dt>, value as <dd>), not on the td. */
const fieldCell = 'px-3 py-3 align-top max-lg:p-0';
const fieldList = 'max-lg:flex max-lg:flex-col max-lg:gap-0.5';
const cardLabel = 'text-small text-ink-600 lg:hidden';

function Empty() {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t.none}</span>
    </>
  );
}

function actorText(row: StockMovementRow): string {
  if (row.type === 'reserve' || row.type === 'release') return row.actor.kind === 'order' ? t.order : t.system;
  switch (row.actor.kind) {
    case 'staff':
      return row.actor.email ?? t.formerStaff;
    case 'former_staff':
      return t.formerStaff;
    case 'order':
      return t.order;
    default:
      return t.system;
  }
}

function MovementRow({ row }: { row: StockMovementRow }) {
  const when = formatIstDateTime(row.createdAt);
  const reasonLabel = row.type === 'adjust' && row.reasonCode ? reasons[row.reasonCode] : null;
  return (
    <tr className="border-b border-line-soft max-lg:flex max-lg:flex-col max-lg:gap-3 max-lg:rounded-card max-lg:border max-lg:bg-white max-lg:p-4">
      <td className={cell}>
        <h3 className="font-serif text-h3 font-bold text-maroon-700 lg:sr-only">
          {types[row.type]} · <time dateTime={row.createdAt}>{when}</time>
        </h3>
        <time dateTime={row.createdAt} className="text-ink-900 max-lg:hidden">
          {when}
        </time>
      </td>
      <td className={cn(cell, 'max-lg:hidden')}>{types[row.type]}</td>
      <td className={fieldCell}>
        <dl className={fieldList}>
          <dt className={cardLabel}>{t.columns.change}</dt>
          <dd className="flex flex-col gap-1">
            {row.onHandDelta !== 0 ? <SignedQuantity value={row.onHandDelta} label={t.onHand} kind="onHand" /> : null}
            {row.reservedDelta !== 0 ? <SignedQuantity value={row.reservedDelta} label={t.reserved} kind="reserved" /> : null}
          </dd>
        </dl>
      </td>
      <td className={fieldCell}>
        <dl className={fieldList}>
          <dt className={cardLabel}>{t.columns.after}</dt>
          <dd className="text-ink-900">{t.afterLine(row.onHandAfter, row.reservedAfter)}</dd>
        </dl>
      </td>
      <td className={cn(fieldCell, '[overflow-wrap:anywhere]')}>
        <dl className={fieldList}>
          <dt className={cardLabel}>{t.columns.reason}</dt>
          {reasonLabel || row.note ? (
            <dd className="flex flex-col">
              {reasonLabel ? <span className="text-ink-900">{reasonLabel}</span> : null}
              {row.note ? <span className="text-ink-600">{row.note}</span> : null}
            </dd>
          ) : (
            <dd>
              <Empty />
            </dd>
          )}
        </dl>
      </td>
      <td className={cn(fieldCell, 'font-mono text-small [overflow-wrap:anywhere]')}>
        <dl className={fieldList}>
          <dt className={cn(cardLabel, 'font-sans')}>{t.columns.reference}</dt>
          <dd className="text-ink-900">{row.reference ? row.reference : <Empty />}</dd>
        </dl>
      </td>
      <td className={cn(fieldCell, '[overflow-wrap:anywhere]')}>
        <dl className={fieldList}>
          <dt className={cardLabel}>{t.columns.by}</dt>
          <dd className="text-ink-900">{actorText(row)}</dd>
        </dl>
      </td>
    </tr>
  );
}

export function MovementList({ sku, rows }: { sku: string; rows: StockMovementRow[] }) {
  return (
    <table className="w-full border-collapse text-left max-lg:contents">
      <caption className="sr-only">{t.caption(sku)}</caption>
      <thead className="max-lg:sr-only">
        <tr className="border-b border-line-strong">
          {COLUMNS.map((label) => (
            <th key={label} scope="col" className="px-3 py-2 font-semibold">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="max-lg:grid max-lg:gap-4 sm:max-lg:grid-cols-2">
        {rows.map((row) => (
          <MovementRow key={row.id} row={row} />
        ))}
      </tbody>
    </table>
  );
}
