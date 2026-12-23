'use client';
// ErrorSummary (03a spec Part B §2, A11Y-5): shown for 2 or more field errors; each link moves focus to its field.
import type { MouseEvent } from 'react';
import { messages } from '@/lib/i18n/messages/en';
import { AlertIcon } from './icons';

export type SummaryError = { fieldId: string; message: string };

/** `title` overrides the 03a "Fix {n} problems to save" heading (03b adjust: "…to continue"). */
export function ErrorSummary({ errors, title }: { errors: SummaryError[]; title?: (n: number) => string }) {
  if (errors.length < 2) return null;

  function focusField(e: MouseEvent<HTMLAnchorElement>, fieldId: string) {
    const field = document.getElementById(fieldId);
    if (!field) return;
    e.preventDefault();
    field.scrollIntoView?.({ block: 'center' });
    field.focus();
  }

  return (
    <div role="alert" className="flex flex-col gap-2 rounded-card border-2 border-error bg-error-bg p-4 text-ink-900">
      <h2 className="flex items-center gap-2 text-body font-bold text-error">
        <AlertIcon width={20} height={20} className="shrink-0" />
        {(title ?? messages.adminCatalogue.errorSummary.title)(errors.length)}
      </h2>
      <ul className="flex list-disc flex-col gap-1 pl-6">
        {errors.map((err, i) => (
          <li key={`${err.fieldId}-${i}`}>
            <a href={`#${err.fieldId}`} onClick={(e) => focusField(e, err.fieldId)} className="text-maroon-700 underline underline-offset-2">
              {err.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
