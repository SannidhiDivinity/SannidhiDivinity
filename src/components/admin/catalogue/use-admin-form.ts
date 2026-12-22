'use client';
// Shared state for the 03a create / edit forms (spec Part B §0, §4, §9; AC-34, FR-5; A11Y-5, A11Y-6, A11Y-12).
// - Submits through onSubmit (never <form action>), so React does not reset the fields after a refused save.
// - Holds the row's token (expectedUpdatedAt) and refreshes it from each saved row (no reload needed).
// - CONFLICT keeps the typed values and exposes the server's current row for load-theirs (remount with
//   their values) and save-mine (re-submit the same values with the new token).
import { useCallback, useRef, useState, useTransition, type FormEvent } from 'react';
import type { ActionError, ActionResult } from '@/app/admin/_shared/action-result';
import { messages } from '@/lib/i18n/messages/en';

export type Conflict<C> = { current: C; updatedAt: string; updatedBy: { email: string } | null };
type Submit<T> = (fd: FormData) => Promise<ActionResult<T>>;

const m = messages.adminCatalogue;

/** A form-level message for an action error that is not about one field. */
export function formMessage(error: ActionError): string {
  switch (error.code) {
    case 'FORBIDDEN':
      return m.forbidden;
    case 'UNAUTHENTICATED':
      return m.sessionEnded;
    case 'IDEMPOTENCY_CONFLICT':
    case 'NOT_FOUND':
      return m.staleToken;
    default:
      return error.message || m.errors.saveFailed;
  }
}

export function useAdminForm<C, T>({
  token: initialToken,
  defaults: initialDefaults,
  submit,
  onSuccess,
  clientCheck,
  fieldMessages,
}: {
  token?: string;
  defaults: C;
  submit: Submit<T>;
  onSuccess: (data: T, replayed: boolean) => string | void; // returns the next token, if any
  clientCheck?: (fd: FormData) => Record<string, string> | null;
  /** Screen copy for a field error the server reports generically (e.g. SKU_TAKEN names the SKU). */
  fieldMessages?: (error: ActionError, fd: FormData) => Record<string, string>;
}) {
  const [pending, startTransition] = useTransition();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict<C> | null>(null);
  const [defaults, setDefaults] = useState<C>(initialDefaults);
  const [formKey, setFormKey] = useState(0);
  const [dirty, setDirty] = useState(false);
  const token = useRef(initialToken);
  const formRef = useRef<HTMLFormElement>(null);
  const lastSent = useRef<FormData | null>(null);
  // The last submitted values, as state so a conflict view can compare them during render.
  const [lastValues, setLastValues] = useState<FormData | null>(null);
  const bindForm = useCallback((el: HTMLFormElement | null) => {
    formRef.current = el;
  }, []);

  function send(fd: FormData) {
    if (token.current !== undefined) fd.set('expectedUpdatedAt', token.current);
    lastSent.current = fd;
    setLastValues(fd);
    setFormError(null);
    startTransition(async () => {
      let res: ActionResult<T>;
      try {
        res = await submit(fd);
      } catch {
        setFormError(m.errors.saveFailed);
        return;
      }
      if (res.ok) {
        setConflict(null);
        setFieldErrors({});
        setDirty(false);
        const next = onSuccess(res.data, res.replayed === true);
        if (typeof next === 'string') token.current = next;
        return;
      }
      const error = res.error;
      if (error.code === 'CONFLICT' && error.details && typeof error.details === 'object' && 'current' in error.details) {
        setConflict(error.details as Conflict<C>);
        return;
      }
      if (error.fieldErrors && Object.keys(error.fieldErrors).length > 0) {
        if (error.fieldErrors.expectedUpdatedAt) {
          setFormError(m.staleToken);
          return;
        }
        const next: Record<string, string> = {};
        for (const [k, v] of Object.entries(error.fieldErrors)) if (v[0]) next[k] = v[0];
        setFieldErrors({ ...next, ...(fieldMessages?.(error, fd) ?? {}) });
        focusFirstInvalid();
        return;
      }
      setFormError(formMessage(error));
    });
  }

  function focusFirstInvalid() {
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const fd = new FormData(e.currentTarget);
    const local = clientCheck?.(fd) ?? null;
    if (local && Object.keys(local).length > 0) {
      setFieldErrors(local);
      focusFirstInvalid();
      return;
    }
    setFieldErrors({});
    send(fd);
  }

  function saveMine() {
    if (!conflict || !lastSent.current) return;
    token.current = conflict.updatedAt;
    const fd = lastSent.current;
    setConflict(null);
    send(fd);
  }

  function loadTheirs(focus: () => void) {
    if (!conflict) return;
    token.current = conflict.updatedAt;
    setDefaults(conflict.current);
    setConflict(null);
    setFieldErrors({});
    setDirty(false);
    setFormKey((k) => k + 1);
    requestAnimationFrame(focus);
  }

  return {
    pending,
    fieldErrors,
    setFieldErrors,
    formError,
    conflict,
    defaults,
    formKey,
    dirty,
    markDirty: () => setDirty(true),
    bindForm,
    onSubmit,
    saveMine,
    loadTheirs,
    lastValues,
  };
}
