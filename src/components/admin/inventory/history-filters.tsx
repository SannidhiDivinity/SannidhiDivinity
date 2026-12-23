'use client';
// Stock-history filter form (03b spec Part A AC-10; Part B §5, §10; A11Y-19). A GET form that works without JS
// (the server drops an inverted range, C9). With JS an inverted range is caught before anything navigates: the
// check runs in the capture phase, ahead of BusyRegion's submit listener, which skips a default-prevented submit.
import Link from 'next/link';
import { useId, useState, type FormEvent } from 'react';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { MOVEMENT_TYPES } from '@/lib/validation/admin-stock';

const t = messages.adminInventory.history;
const types = messages.adminInventory.movementTypes;

export type HistoryFiltersProps = {
  formId: string;
  action: string;
  /** Back-link origin carried through every filter change ('' = default). */
  from: string;
  type: string;
  fromDate: string;
  toDate: string;
  /** The clear-filters link (shown only when a filter is set). */
  clearHref: string | null;
};

export function HistoryFilters({ formId, action, from, type, fromDate, toDate, clearHref }: HistoryFiltersProps) {
  const ids = useId();
  const [rangeError, setRangeError] = useState<string | null>(null);
  const toId = `${ids}-to`;

  function onSubmitCapture(e: FormEvent<HTMLFormElement>) {
    const fd = new FormData(e.currentTarget);
    const a = String(fd.get('from_date') ?? '');
    const b = String(fd.get('to_date') ?? '');
    if (a !== '' && b !== '' && a > b) {
      e.preventDefault();
      setRangeError(t.dateRangeError);
      document.getElementById(toId)?.focus();
      return;
    }
    setRangeError(null);
  }

  return (
    <form
      id={formId}
      role="search"
      aria-label={t.filterLabel}
      method="get"
      action={action}
      onSubmitCapture={onSubmitCapture}
      className="flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-end"
    >
      {from ? <input type="hidden" name="from" value={from} /> : null}
      <Select name="type" label={t.type} defaultValue={type} className="lg:min-w-56">
        <option value="">{t.allTypes}</option>
        {MOVEMENT_TYPES.map((code) => (
          <option key={code} value={code}>
            {types[code]}
          </option>
        ))}
      </Select>
      <fieldset className="flex min-w-0 flex-col gap-1" aria-describedby={`${ids}-ist`}>
        <legend className="mb-1 text-body font-medium text-ink-900">{t.dateRange}</legend>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Input id={`${ids}-from`} type="date" name="from_date" label={t.from} defaultValue={fromDate} />
          <Input id={toId} type="date" name="to_date" label={t.to} defaultValue={toDate} error={rangeError ?? undefined} />
        </div>
        <p id={`${ids}-ist`} className="text-small text-ink-600">
          {t.ist}
        </p>
      </fieldset>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button type="submit" className={cn(buttonBase, buttonVariants.secondary, 'max-sm:w-full')}>
          {t.applyFilters}
        </button>
        {clearHref ? (
          <Link href={clearHref} className={cn(buttonBase, buttonVariants.ghost, 'max-sm:w-full')}>
            {t.clearFilters}
          </Link>
        ) : null}
      </div>
    </form>
  );
}
