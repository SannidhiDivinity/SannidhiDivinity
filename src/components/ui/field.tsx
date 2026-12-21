import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { AlertIcon } from './icons';

export const controlClass =
  'block w-full min-h-12 rounded-control border border-line-strong bg-white px-3 py-2 text-body text-ink-900 ' +
  'placeholder:text-ink-600 aria-invalid:border-error aria-invalid:border-2 disabled:bg-ivory-100 lg:min-h-11';

/** Builds the aria-describedby list: caller ids first, then helper, then error. */
export function describedBy(callerIds: string | undefined, helperId?: string, errorId?: string): string | undefined {
  const ids = [callerIds, helperId, errorId].filter(Boolean).join(' ').trim();
  return ids.length > 0 ? ids : undefined;
}

type FieldProps = {
  id: string;
  label: string;
  helper?: string;
  helperId: string;
  error?: string;
  errorId: string;
  className?: string;
  children: ReactNode;
};

/** Label above, control, helper, then error (icon + text, never colour alone). */
export function Field({ id, label, helper, helperId, error, errorId, className, children }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="text-body font-medium text-ink-900">
        {label}
      </label>
      {children}
      {helper ? (
        <p id={helperId} className="text-small text-ink-600">
          {helper}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="flex items-start gap-1 text-small font-medium text-error">
          <AlertIcon width={18} height={18} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
