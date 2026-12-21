'use client';

import type { FormEvent, RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { messages } from '@/lib/i18n/messages/en';
import { FormAlert } from './form-alert';

const m = messages.signIn;

type EmailStepProps = {
  email: string;
  onEmailChange: (value: string) => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  pending: boolean;
  emailError?: string;
  formError?: string;
  emailRef: RefObject<HTMLInputElement | null>;
};

/** Step 1 (Part B §4): email → "Send code". Validation happens on the server (noValidate, A11Y-10). */
export function EmailStep({ email, onEmailChange, onSubmit, pending, emailError, formError, emailRef }: EmailStepProps) {
  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
      <h1 className="font-serif text-h1 font-bold text-maroon-700">{m.emailHeading}</h1>
      <FormAlert message={formError} />
      <Input
        ref={emailRef}
        label={m.emailLabel}
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        value={email}
        onChange={(e) => onEmailChange(e.target.value)}
        helper={m.emailHelper}
        error={emailError}
        readOnly={pending}
      />
      <Button type="submit" loading={pending} loadingText={m.sending} className="w-full">
        {m.sendCode}
      </Button>
    </form>
  );
}
