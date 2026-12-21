'use client';

import { useId, type InputHTMLAttributes, type Ref } from 'react';
import { cn } from '@/lib/cn';
import { Field, controlClass, describedBy } from './field';

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  helper?: string;
  error?: string;
  ref?: Ref<HTMLInputElement>;
};

export function Input({ label, helper, error, id, className, 'aria-describedby': callerIds, ...rest }: InputProps) {
  const generated = useId();
  const inputId = id ?? generated;
  const helperId = `${inputId}-helper`;
  const errorId = `${inputId}-error`;
  return (
    <Field id={inputId} label={label} helper={helper} helperId={helperId} error={error} errorId={errorId}>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(callerIds, helper ? helperId : undefined, error ? errorId : undefined)}
        className={cn(controlClass, className)}
        {...rest}
      />
    </Field>
  );
}
