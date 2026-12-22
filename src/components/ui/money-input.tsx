'use client';
// MoneyInput (03a spec Part B §2, A11Y-4, A11Y-18): rupees as text with a visible, aria-hidden "₹" prefix,
// inputmode decimal; commas are stripped on blur (the server strips them too, C14). Works without JS as a
// plain text field.
import { useId, type FocusEvent, type InputHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { Field, controlClass, describedBy } from './field';

export type MoneyInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label: string;
  helper?: string;
  error?: string;
};

export function MoneyInput({ label, helper, error, id, className, onBlur, 'aria-describedby': callerIds, ...rest }: MoneyInputProps) {
  const generated = useId();
  const inputId = id ?? generated;
  const helperId = `${inputId}-helper`;
  const errorId = `${inputId}-error`;

  function handleBlur(e: FocusEvent<HTMLInputElement>) {
    const el = e.currentTarget;
    if (el.value.includes(',')) el.value = el.value.replaceAll(',', '');
    onBlur?.(e);
  }

  return (
    <Field id={inputId} label={label} helper={helper} helperId={helperId} error={error} errorId={errorId}>
      <div className="relative">
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-body text-ink-600">
          ₹
        </span>
        <input
          id={inputId}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(callerIds, helper ? helperId : undefined, error ? errorId : undefined)}
          className={cn(controlClass, 'pl-7 text-base', className)}
          onBlur={handleBlur}
          {...rest}
        />
      </div>
    </Field>
  );
}
