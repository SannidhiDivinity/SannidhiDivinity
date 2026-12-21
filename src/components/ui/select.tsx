'use client';

import { useId, type ReactNode, type Ref, type SelectHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { Field, controlClass, describedBy } from './field';

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  helper?: string;
  error?: string;
  children: ReactNode;
  ref?: Ref<HTMLSelectElement>;
};

export function Select({ label, helper, error, id, className, children, 'aria-describedby': callerIds, ...rest }: SelectProps) {
  const generated = useId();
  const selectId = id ?? generated;
  const helperId = `${selectId}-helper`;
  const errorId = `${selectId}-error`;
  return (
    <Field id={selectId} label={label} helper={helper} helperId={helperId} error={error} errorId={errorId}>
      <select
        id={selectId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(callerIds, helper ? helperId : undefined, error ? errorId : undefined)}
        className={cn(controlClass, 'pr-8', className)}
        {...rest}
      >
        {children}
      </select>
    </Field>
  );
}
