'use client';
// AuditList (03a spec Part A AC-14; Part B §8): newest-first history entries with who, when (Asia/Kolkata) and
// one line per change. The arrow is decorative; screen readers hear "changed to".
// 03b AC-23 / Part B §9: a bulk price entry adds the history.batchLine (ref = first 8 chars, ink-600).
import Link from 'next/link';
import { formatIstDateTime } from '@/lib/catalogue/ist-time';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import type { HistoryChange, HistoryEntry } from '@/server/services/admin-catalogue';

const t = messages.adminCatalogue.history;

function Arrow() {
  return (
    <>
      {' '}
      <span aria-hidden="true">→</span>
      <span className="sr-only">{t.changedTo}</span>{' '}
    </>
  );
}

function ChangeLine({ change, entry }: { change: HistoryChange; entry: HistoryEntry }) {
  const sku = entry.sku ?? '';
  if (change.field === 'price' || change.field === 'mrp') {
    return (
      <li>
        {change.field === 'price' ? t.price(sku) : t.mrp(sku)} {change.old ?? '—'}
        <Arrow />
        {change.new}
      </li>
    );
  }
  if (entry.sku !== null) return <li>{change.new ? t.variantActivated(sku) : t.variantDeactivated(sku)}</li>;
  if (entry.entityType === 'categories') return <li>{change.new ? t.categoryActivated : t.categoryDeactivated}</li>;
  return <li>{change.new ? t.productActivated : t.productDeactivated}</li>;
}

/** With `retryHref` the retry is a plain link (works without JS); otherwise it reloads the page. */
export function AuditList({ entries, error, retryHref }: { entries: HistoryEntry[]; error?: boolean; retryHref?: string }) {
  if (error) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="font-medium text-error">
          {t.error}
        </p>
        {retryHref ? (
          <Link href={retryHref} className={cn(buttonBase, buttonVariants.secondary)}>
            {t.retry}
          </Link>
        ) : (
          <button type="button" className={cn(buttonBase, buttonVariants.secondary)} onClick={() => window.location.reload()}>
            {t.retry}
          </button>
        )}
      </div>
    );
  }
  if (entries.length === 0) return <p className="text-ink-600">{t.empty}</p>;
  return (
    <ol className="flex flex-col divide-y divide-line-soft">
      {entries.map((entry) => (
        <li key={entry.id} className="flex flex-col gap-1 py-3">
          <p className="flex flex-wrap gap-x-2 text-small text-ink-600">
            <time dateTime={entry.createdAt}>{formatIstDateTime(entry.createdAt)}</time>
            <span>{entry.actor}</span>
          </p>
          {entry.batchId ? (
            <p className="text-small text-ink-600">
              {t.batchLine('')}
              <code className="font-mono">{entry.batchId.slice(0, 8)}</code>
            </p>
          ) : null}
          <ul className="flex flex-col gap-0.5 text-body text-ink-900">
            {entry.changes.map((change, i) => (
              <ChangeLine key={`${change.field}-${i}`} change={change} entry={entry} />
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
