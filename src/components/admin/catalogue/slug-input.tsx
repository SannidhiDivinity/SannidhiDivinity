'use client';
// SlugInput (03a spec Part B §2, §4, §12; AC-2/AC-6 slug rule; AC-7 live warning). Follows slugify(source) until
// the user edits it (or when an edit form passes defaultValue); what the user types is lower-cased.
import { useId, useState } from 'react';
import { Field, controlClass, describedBy } from '@/components/ui/field';
import { messages } from '@/lib/i18n/messages/en';

export const SLUG_MAX = 80;

/** Lower-case ASCII letters and digits; every other run → one "-"; no leading/trailing "-"; ≤ 80 chars. */
export function slugify(source: string): string {
  return source
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '');
}

/** While typing: lower-case, spaces → "-", trailing hyphen allowed so the user can keep typing. */
function normaliseTyped(value: string): string {
  return value.toLowerCase().replace(/\s+/g, '-').slice(0, SLUG_MAX);
}

export type SlugInputProps = {
  label: string;
  pathPrefix: string;
  name?: string;
  defaultValue?: string;
  source?: string;
  showLiveWarning?: boolean;
  error?: string;
  id?: string;
  onEdit?: () => void;
};

export function SlugInput({ label, pathPrefix, name = 'slug', defaultValue, source, showLiveWarning = false, error, id, onEdit }: SlugInputProps) {
  const generated = useId();
  const inputId = id ?? generated;
  const helperId = `${inputId}-helper`;
  const warningId = `${inputId}-warning`;
  const errorId = `${inputId}-error`;
  const locked = Boolean(defaultValue);
  const [edited, setEdited] = useState(locked);
  const [typed, setTyped] = useState(defaultValue ?? '');
  // Follows the English name until the user edits the slug (derived, so no effect is needed).
  const value = edited ? typed : slugify(source ?? '');

  const t = messages.adminCatalogue;
  return (
    <Field id={inputId} label={label} helper={t.slugHelper(pathPrefix, value)} helperId={helperId} error={error} errorId={errorId}>
      <input
        id={inputId}
        name={name}
        type="text"
        value={value}
        autoComplete="off"
        spellCheck={false}
        maxLength={SLUG_MAX}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(showLiveWarning ? warningId : undefined, helperId, error ? errorId : undefined)}
        onChange={(e) => {
          setEdited(true);
          setTyped(normaliseTyped(e.target.value));
          onEdit?.();
        }}
        className={controlClass}
      />
      {showLiveWarning ? (
        <p id={warningId} className="order-last text-small font-medium text-ink-900">
          {t.slugLiveWarning}
        </p>
      ) : null}
    </Field>
  );
}
