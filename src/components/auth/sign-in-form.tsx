'use client';

import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { requestOtp, verifyOtp } from '@/app/(auth)/sign-in/actions';
import type { AuthActionResult } from '@/app/(auth)/sign-in/types';
import { useToast } from '@/components/ui/toast';
import { messages } from '@/lib/i18n/messages/en';
import { CodeStep } from './code-step';
import { EmailStep } from './email-step';

type SignInFormProps = {
  /** Raw `next` from the URL; the server action keeps only a safe same-origin path (FR-2). */
  next?: string;
  /** Show the expired/used magic-link alert (AC-3). */
  linkInvalid?: boolean;
  /** Seconds before "Resend code" is enabled (server setting OTP_RESEND_SECONDS). */
  resendSeconds: number;
};

type Errors = { email?: string; token?: string; form?: string };

function errorsOf(result: AuthActionResult | undefined): Errors {
  if (!result || 'ok' in result) return {};
  const { fieldErrors, message } = result.error;
  const email = fieldErrors?.email?.[0];
  const token = fieldErrors?.token?.[0];
  return email || token ? { email, token } : { form: message };
}

/** Two-step email sign-in (Part B §4): email, then the emailed code; one client component, server actions. */
export function SignInForm({ next, linkInvalid = false, resendSeconds }: SignInFormProps) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [showLinkAlert, setShowLinkAlert] = useState(linkInvalid);
  const [resendLeft, setResendLeft] = useState(0);
  const [sending, startSending] = useTransition();
  const [verifying, startVerifying] = useTransition();
  const [resending, startResending] = useTransition();
  const toast = useToast();

  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const codeHeadingRef = useRef<HTMLHeadingElement>(null);
  const focusTarget = useRef<'email' | 'code' | 'codeHeading' | null>(null);

  // Focus moves after the DOM for the new state exists (A11Y-3, A11Y-10).
  useEffect(() => {
    const target = focusTarget.current;
    focusTarget.current = null;
    if (target === 'email') emailRef.current?.focus();
    if (target === 'code') {
      codeRef.current?.focus();
      codeRef.current?.select();
    }
    if (target === 'codeHeading') codeHeadingRef.current?.focus();
  });

  useEffect(() => {
    if (resendLeft <= 0) return;
    const timer = setTimeout(() => setResendLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendLeft]);

  function send(onOk: () => void, start: typeof startSending) {
    const data = new FormData();
    data.set('email', email);
    if (next) data.set('next', next);
    start(async () => {
      const result = await requestOtp(undefined, data);
      const errs = errorsOf(result);
      setErrors(errs);
      if ('ok' in result) {
        setResendLeft(resendSeconds);
        onOk();
      } else if (errs.email) {
        focusTarget.current = 'email';
      } else if (result.error.code === 'RATE_LIMITED' && step === 'code') {
        setResendLeft(Math.max(resendSeconds, 1));
      }
    });
  }

  function onEmailSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setShowLinkAlert(false);
    send(() => {
      setCode('');
      setStep('code');
      focusTarget.current = 'codeHeading';
    }, startSending);
  }

  function onResend() {
    if (resendLeft > 0 || resending) return;
    send(() => {
      toast.show({ message: messages.signIn.codeResent, tone: 'success' });
    }, startResending);
  }

  function onCodeSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData();
    data.set('email', email);
    data.set('token', code);
    startVerifying(async () => {
      // Success redirects (server action); a returned value is an error.
      const result = await verifyOtp(undefined, data);
      const errs = errorsOf(result);
      setErrors(errs);
      if (errs.token) focusTarget.current = 'code';
    });
  }

  function onUseDifferentEmail() {
    setErrors({});
    setStep('email');
    focusTarget.current = 'email';
  }

  if (step === 'email') {
    return (
      <EmailStep
        email={email}
        onEmailChange={setEmail}
        onSubmit={onEmailSubmit}
        pending={sending}
        emailError={errors.email}
        formError={errors.form ?? (showLinkAlert ? messages.signIn.errors.linkInvalid : undefined)}
        emailRef={emailRef}
      />
    );
  }

  return (
    <CodeStep
      email={email}
      code={code}
      onCodeChange={setCode}
      onSubmit={onCodeSubmit}
      onResend={onResend}
      onUseDifferentEmail={onUseDifferentEmail}
      pending={verifying}
      resending={resending}
      resendLeft={resendLeft}
      codeError={errors.token}
      formError={errors.form}
      codeRef={codeRef}
      headingRef={codeHeadingRef}
    />
  );
}
