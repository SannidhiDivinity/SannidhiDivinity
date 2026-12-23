'use client';
// DiscountLimitForm, the discount-limit card of /admin/kits/price-check (04a spec Part A AC-13, FR-5; Part B §11;
// A11Y-15; plan step 20). The store-wide limit is saved with its token (store_settings.updated_at); the toast names
// the attention count of the refreshed page, never one computed here.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { setKitDiscountLimitAction } from '@/app/admin/kits/actions';
import { useNotify, useRefresh } from '@/components/admin/catalogue/client-hooks';
import { Button } from '@/components/ui/button';
import { AlertIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { messages } from '@/lib/i18n/messages/en';
import { percentText } from './format';
import { percentBp } from './tier-draft';

const pc = messages.adminKits.priceCheck;
const c = messages.adminCatalogue;

export type DiscountLimitFormProps = { limitBp: number; updatedAt: string; attentionCount: number };

export function DiscountLimitForm({ limitBp, updatedAt, attentionCount }: DiscountLimitFormProps) {
  const ids = useId();
  const [value, setValue] = useState(() => percentText(limitBp));
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const token = useRef(updatedAt);
  const seenProp = useRef(updatedAt);
  const toastDue = useRef(false);
  const busy = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const notify = useNotify();
  const refresh = useRefresh();

  // The refreshed page brings a new token: adopt it, and after a save announce the new attention count once.
  useEffect(() => {
    if (updatedAt === seenProp.current) return;
    seenProp.current = updatedAt;
    token.current = updatedAt;
    if (toastDue.current) {
      toastDue.current = false;
      notify(pc.limitSaved(attentionCount));
    }
  }, [updatedAt, attentionCount, notify]);

  useEffect(() => {
    if (focusTick > 0) field.current?.focus();
  }, [focusTick]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy.current) return;
    const limit = value.trim();
    if (percentBp(limit) === null) {
      setFieldError(messages.adminKits.tier.percentRange);
      setFocusTick((n) => n + 1);
      return;
    }
    setFieldError(null);
    setAlert(null);
    const fd = new FormData();
    fd.set('limit', limit);
    fd.set('expectedUpdatedAt', token.current);
    busy.current = true;
    setPending(true);
    let res: Awaited<ReturnType<typeof setKitDiscountLimitAction>> | null;
    try {
      res = await setKitDiscountLimitAction(null, fd);
    } catch {
      res = null;
    }
    busy.current = false;
    setPending(false);
    if (res && 'ok' in res && res.ok) {
      token.current = res.data.updatedAt;
      toastDue.current = true;
      refresh();
      return;
    }
    const error = res && 'error' in res ? res.error : null;
    if (!error) {
      setAlert(c.errors.saveFailed);
      return;
    }
    if (error.fieldErrors?.limit?.[0]) {
      setFieldError(error.fieldErrors.limit[0]);
      setFocusTick((n) => n + 1);
      return;
    }
    if (error.code === 'CONFLICT') {
      setAlert(c.conflict.reload);
      refresh();
      return;
    }
    setAlert(error.code === 'FORBIDDEN' ? messages.adminKits.kit.forbidden : error.message || c.errors.saveFailed);
  }

  const headingId = `${ids}-heading`;
  return (
    <section aria-labelledby={headingId} className="flex max-w-[640px] flex-col gap-3 rounded-card border border-line-soft bg-white p-4">
      <h2 id={headingId} className="font-serif text-h3 font-bold text-maroon-700">
        {pc.discountWarning}
      </h2>
      {alert ? (
        <p role="alert" className="flex items-start gap-2 font-medium text-error">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
          <span>{alert}</span>
        </p>
      ) : null}
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Input
          ref={field}
          id={`${ids}-limit`}
          name="limit"
          label={pc.limitLabel}
          inputMode="decimal"
          autoComplete="off"
          className="max-w-40"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          error={fieldError ?? undefined}
        />
        <Button type="submit" variant="secondary" aria-busy={pending || undefined} className="max-sm:w-full">
          {pc.saveLimit}
        </Button>
      </form>
    </section>
  );
}
