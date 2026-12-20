'use client';

import { useId, type Ref, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { Field, controlClass, describedBy } from './field';

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  helper?: string;
  error?: string;
  ref?: Ref<HTMLTextAreaElement>;
};

export function Textarea({ label, helper, error, id, className, rows = 3, 'aria-describedby': callerIds, ...rest }: TextareaProps) {
  const generated = useId();
  const textareaId = id ?? generated;
  const helperId = `${textareaId}-helper`;
  const errorId = `${textareaId}-error`;
  return (
    <Field id={textareaId} label={label} helper={helper} helperId={helperId} error={error} errorId={errorId}>
      <textarea
        id={textareaId}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(callerIds, helper ? helperId : undefined, error ? errorId : undefined)}
        className={cn(controlClass, 'resize-y', className)}
        {...rest}
      />
    </Field>
  );
}
