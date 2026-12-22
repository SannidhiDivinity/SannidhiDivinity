'use client';
// RadioGroup (03b spec Part B §2; A11Y-5, A11Y-6, A11Y-14): a fieldset whose legend names the group, one native
// radio per option (arrow keys are the browser's), each option row a full-width 48 px click target. An option hint
// is in its radio's description only; the helper and the error (icon + text) describe the fieldset, and an error
// marks every radio aria-invalid. Controlled: `value` null means nothing is chosen (no default).
import { useId } from 'react';
import { cn } from '@/lib/cn';
import { describedBy } from './field';
import { AlertIcon } from './icons';

export type RadioOption = { value: string; label: string; hint?: string };

export type RadioGroupProps = {
  name: string;
  legend: string;
  options: RadioOption[];
  value: string | null;
  onChange(value: string): void;
  required?: boolean;
  helper?: string;
  error?: string;
  id?: string;
  /** Two option columns from 1024 px when the width allows (Part B §4 desktop). */
  columns?: 1 | 2;
  className?: string;
};

export function RadioGroup({ name, legend, options, value, onChange, required, helper, error, id, columns = 1, className }: RadioGroupProps) {
  const generated = useId();
  const groupId = id ?? generated;
  const helperId = `${groupId}-helper`;
  const errorId = `${groupId}-error`;
  return (
    <fieldset
      id={groupId}
      aria-describedby={describedBy(undefined, helper ? helperId : undefined, error ? errorId : undefined)}
      className={cn('flex min-w-0 flex-col gap-1', className)}
    >
      <legend className="mb-1 text-body font-medium text-ink-900">{legend}</legend>
      {helper ? (
        <p id={helperId} className="text-small text-ink-600">
          {helper}
        </p>
      ) : null}
      {options.length > 0 ? (
        <div className={cn('flex flex-col gap-1', columns === 2 && 'lg:grid lg:grid-cols-2 lg:gap-x-4')}>
          {options.map((opt, i) => {
            const radioId = `${groupId}-${i}`;
            const labelId = `${radioId}-label`;
            const hintId = `${radioId}-hint`;
            return (
              <label
                key={opt.value}
                htmlFor={radioId}
                className="flex min-h-12 w-full cursor-pointer items-start gap-3 rounded-control px-2 py-3 hover:bg-ivory-50"
              >
                {/* A11Y-6 (Part B §12): the radios carry aria-invalid (a global ARIA 1.2 state; axe accepts it). */}
                {/* eslint-disable-next-line jsx-a11y/role-supports-aria-props */}
                <input
                  type="radio"
                  id={radioId}
                  name={name}
                  value={opt.value}
                  checked={value === opt.value}
                  onChange={() => onChange(opt.value)}
                  required={required}
                  aria-labelledby={labelId}
                  aria-describedby={opt.hint ? hintId : undefined}
                  aria-invalid={error ? true : undefined}
                  className="mt-0.5 size-5 shrink-0 accent-maroon-700"
                />
                <span className="flex flex-col gap-0.5">
                  <span id={labelId} className="text-body text-ink-900">
                    {opt.label}
                  </span>
                  {opt.hint ? (
                    <span id={hintId} className="text-small text-ink-600">
                      {opt.hint}
                    </span>
                  ) : null}
                </span>
              </label>
            );
          })}
        </div>
      ) : null}
      {error ? (
        <p id={errorId} className="flex items-start gap-1 text-small font-medium text-error">
          <AlertIcon width={18} height={18} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </fieldset>
  );
}
