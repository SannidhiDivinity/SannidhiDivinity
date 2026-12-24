'use client';
// ConflictAlert (03a spec Part B §9, AC-34, A11Y-12): shown on CONFLICT. Focus moves to its heading on mount.
// Edit mode (onSaveMine given) lists the differing fields and offers to re-submit; reload mode (toggles,
// hide/show, alt text) only explains that the latest version is loaded.
import { useEffect, useId, useRef } from 'react';
import { formatIstTime } from '@/lib/catalogue/ist-time';
import { messages } from '@/lib/i18n/messages/en';
import { AlertIcon } from './icons';
import { Button } from './button';

const t = messages.adminCatalogue.conflict;

export type ConflictDifference = { label: string; theirs: string; yours: string };

export type ConflictAlertProps = {
  entity: 'product' | 'variant' | 'category' | 'kit' | 'tier' | 'pooja' | 'pooja type';
  updatedBy: { email: string } | null;
  updatedAt: string;
  differences?: ConflictDifference[];
  onLoadTheirs?: () => void;
  onSaveMine?: () => void;
  /** Replaces the "{actor} saved changes at {time}…" line (04a tier: "… saved this tier at {time} …"). */
  message?: string;
};

export function ConflictAlert({ entity, updatedBy, updatedAt, differences = [], onLoadTheirs, onSaveMine, message }: ConflictAlertProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const editMode = Boolean(onSaveMine);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <div role="alert" aria-labelledby={headingId} className="flex flex-col gap-3 rounded-card border-2 border-error bg-error-bg p-4 text-ink-900">
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className="flex items-center gap-2 text-body font-bold text-error">
        <AlertIcon width={20} height={20} className="shrink-0" />
        {t.heading(entity)}
      </h2>
      <p>{message ?? t.saved(updatedBy?.email || t.someone, formatIstTime(updatedAt))}</p>
      {editMode && differences.length > 0 ? (
        <ul className="flex list-disc flex-col gap-1 pl-6">
          {differences.map((d) => (
            <li key={d.label}>{t.difference(d.label, d.theirs, d.yours)}</li>
          ))}
        </ul>
      ) : null}
      {editMode ? null : <p>{t.reload}</p>}
      {onLoadTheirs || onSaveMine ? (
        <div className="flex flex-col gap-3 sm:flex-row">
          {onLoadTheirs ? (
            <Button variant="secondary" onClick={onLoadTheirs}>
              {t.loadTheirs}
            </Button>
          ) : null}
          {onSaveMine ? <Button onClick={onSaveMine}>{t.saveMine}</Button> : null}
        </div>
      ) : null}
    </div>
  );
}
