'use client';

import type { FormEvent, RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { FormAlert } from './form-alert';

const m = messages.signIn;

type CodeStepProps = {
  email: string;
  code: string;
  onCodeChange: (value: string) => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onResend: () => void;
  onUseDifferentEmail: () => void;
  pending: boolean;
  resending: boolean;
  /** Seconds until "Resend code" is enabled; 0 = enabled. */
  resendLeft: number;
  codeError?: string;
  formError?: string;
  codeRef: RefObject<HTMLInputElement | null>;
  headingRef: RefObject<HTMLHeadingElement | null>;
};

/**
 * Step 2 (Part B §4; A11Y-3, A11Y-17): one 6-digit field (numeric keypad, one-time-code autofill).
 * While the countdown runs "Resend code" is aria-disabled, so it stays in the tab order and its
 * countdown is announced.
 */
export function CodeStep({
  email,
  code,
  onCodeChange,
  onSubmit,
  onResend,
  onUseDifferentEmail,
  pending,
  resending,
  resendLeft,
  codeError,
  formError,
  codeRef,
  headingRef,
}: CodeStepProps) {
  const waiting = resendLeft > 0;
  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
      <h1 ref={headingRef} tabIndex={-1} className="font-serif text-h1 font-bold text-maroon-700 focus:outline-none">
        {m.codeHeading}
      </h1>
      <p className="text-body text-ink-900 [overflow-wrap:anywhere]">{m.codeSentTo(email)}</p>
      <FormAlert message={formError} />
      <Input
        ref={codeRef}
        label={m.codeLabel}
        name="token"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={6}
        value={code}
        onChange={(e) => onCodeChange(e.target.value.trim())}
        error={codeError}
        readOnly={pending}
        className="tracking-[0.3em]"
      />
      <Button type="submit" loading={pending} loadingText={m.signingIn} className="w-full">
        {m.submitCode}
      </Button>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
        <Button
          variant="ghost"
          onClick={onResend}
          loading={resending}
          aria-disabled={waiting || undefined}
          className={cn('px-3', waiting && 'cursor-not-allowed text-ink-600 hover:bg-transparent')}
        >
          {waiting ? m.resendIn(resendLeft) : m.resendCode}
        </Button>
        <Button variant="ghost" onClick={onUseDifferentEmail} className="px-3">
          {m.useDifferentEmail}
        </Button>
      </div>
    </form>
  );
}
