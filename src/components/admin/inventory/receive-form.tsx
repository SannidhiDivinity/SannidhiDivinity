'use client';
// Stock receipt form (03a spec Part A AC-21, AC-22, AC-23; Part B §11; A11Y-17; C7). One Idempotency-Key per
// receipt: it is held in state from the first render, so a page refresh after the action (revalidatePath) never
// swaps it, and "Try again" after a lost response re-sends the same key (the server replays, never double-counts).
// The receive-more link starts a new receipt with a fresh key. Figures shown after success come from the
// server's row, never from the typed quantity.
import Link from 'next/link';
import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type MouseEvent } from 'react';
import { receiveStockAction } from '@/app/admin/inventory/actions';
import { FormAlert } from '@/components/auth/form-alert';
import { freshKey } from '@/components/admin/catalogue/client-hooks';
import { ResultBox } from '@/components/admin/result-box';
import { Button, buttonBase, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

const t = messages.adminInventory;
const LARGE = 1000;
const REFERENCE = /^[A-Za-z0-9._:-]{1,100}$/;

export type ReceiveFormProps = {
  variantId: string;
  sku: string;
  label: string;
  productName: string;
  onHand: number;
  idempotencyKey: string;
  receiveHref: string;
  productHref: string;
};

type Values = { quantity: number; note: string; reference: string };
type Success = { quantity: number; onHand: number; replayed: boolean };
type Focus = 'quantity' | 'heading' | null;

function check(fd: FormData): { errors: Record<string, string>; values: Values | null } {
  const errors: Record<string, string> = {};
  const qtyRaw = String(fd.get('quantity') ?? '').trim();
  const note = String(fd.get('note') ?? '').trim();
  const reference = String(fd.get('reference') ?? '').trim();
  const qty = Number(qtyRaw);
  if (qtyRaw === '') errors.quantity = t.qtyMissing;
  else if (!/^\d+$/.test(qtyRaw) || qty < 1 || qty > 100_000) errors.quantity = t.errors.quantity;
  if (note.length < 3) errors.note = t.errors.note;
  else if (note.length > 200) errors.note = t.noteLong;
  if (reference !== '' && !REFERENCE.test(reference)) errors.reference = t.errors.reference;
  return Object.keys(errors).length > 0 ? { errors, values: null } : { errors, values: { quantity: qty, note, reference } };
}

const SERVER_FIELD: Record<string, string> = { quantity: t.errors.quantity, note: t.errors.note, reference: t.errors.reference };

export function ReceiveForm({ variantId, sku, label, productName, onHand, idempotencyKey, receiveHref, productHref }: ReceiveFormProps) {
  const ids = useId();
  const [key, setKey] = useState(idempotencyKey);
  const [formKey, setFormKey] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [review, setReview] = useState<{ values: Values; fd: FormData } | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<{ values: Values; fd: FormData } | null>(null);
  const [success, setSuccess] = useState<Success | null>(null);
  const [pending, startTransition] = useTransition();
  const [focus, setFocus] = useState<{ target: Focus; tick: number }>({ target: null, tick: 0 });
  const inFlight = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const qtyId = `${ids}-quantity`;

  // A11Y-6: runs after the dialog's own close effect (which returns focus to "Review"), so this target wins.
  useEffect(() => {
    if (focus.tick === 0) return;
    if (focus.target === 'heading') headingRef.current?.focus();
    if (focus.target === 'quantity') document.getElementById(qtyId)?.focus();
  }, [focus, qtyId]);

  const moveFocus = (target: Focus) => setFocus((f) => ({ target, tick: f.tick + 1 }));

  function onReview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const { errors: local, values } = check(fd);
    setFormError(null);
    setUnconfirmed(null);
    if (!values) {
      setErrors(local);
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setErrors({});
    setReview({ values, fd });
  }

  function send(entry: { values: Values; fd: FormData }) {
    if (inFlight.current) return;
    inFlight.current = true;
    setFormError(null);
    startTransition(async () => {
      try {
        let res: Awaited<ReturnType<typeof receiveStockAction>>;
        try {
          res = await receiveStockAction(null, entry.fd);
        } catch {
          // The receipt may or may not have reached the server: keep the key and offer a safe retry.
          // Updates after an await leave the transition (React 19); re-enter it so the alert commits in the same
          // render as pending=false, never next to a busy "Try again".
          startTransition(() => {
            setReview(null);
            setUnconfirmed(entry);
          });
          return;
        }
        const result = res;
        startTransition(() => {
          setReview(null);
          if (!result.ok) {
            const err = result.error;
            const fields = err.fieldErrors ? Object.keys(err.fieldErrors).filter((k) => k in SERVER_FIELD) : [];
            if (fields.length > 0) {
              setErrors(Object.fromEntries(fields.map((k) => [k, SERVER_FIELD[k] as string])));
              requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
              return;
            }
            setFormError(
              err.code === 'FORBIDDEN' ? t.forbidden : err.code === 'UNAUTHENTICATED' ? messages.adminCatalogue.sessionEnded : t.serverError,
            );
            return;
          }
          setUnconfirmed(null);
          setSuccess({ quantity: entry.values.quantity, onHand: result.data.onHand, replayed: result.data.replayed });
          moveFocus('heading');
        });
      } finally {
        inFlight.current = false;
      }
    });
  }

  function receiveMore(e: MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    setKey(freshKey());
    setSuccess(null);
    setErrors({});
    setFormError(null);
    setUnconfirmed(null);
    setFormKey((k) => k + 1);
    moveFocus('quantity');
  }

  if (success) {
    return (
      <ResultBox
        heading={t.stockReceived}
        headingRef={headingRef}
        replayedText={success.replayed ? t.replayed : undefined}
        actions={
          <>
            <Link href={receiveHref} onClick={receiveMore} className={cn(buttonBase, buttonVariants.secondary, 'max-sm:w-full')}>
              {t.receiveMore}
            </Link>
            <Link href="/admin/inventory" className={cn(buttonBase, buttonVariants.secondary, 'max-sm:w-full')}>
              {t.findAnother}
            </Link>
            <Link href={productHref} className={cn(buttonBase, buttonVariants.ghost, 'max-sm:w-full')}>
              {t.backTo(productName)}
            </Link>
          </>
        }
      >
        <p>{t.receivedText(success.quantity, sku, success.onHand)}</p>
      </ResultBox>
    );
  }

  const shown = review?.values;
  return (
    <div className="flex max-w-[640px] flex-col gap-4">
      {unconfirmed ? (
        <div className="flex flex-col items-start gap-3">
          <FormAlert message={t.unconfirmed} />
          <Button type="button" variant="secondary" loading={pending} loadingText={t.adding} onClick={() => send(unconfirmed)}>
            {t.tryAgain}
          </Button>
        </div>
      ) : null}
      {formError ? <FormAlert message={formError} /> : null}
      <form key={formKey} ref={formRef} noValidate onSubmit={onReview} className="flex flex-col gap-4">
        <input type="hidden" name="idempotencyKey" value={key} />
        <input type="hidden" name="variantId" value={variantId} />
        <Input id={qtyId} name="quantity" label={t.quantity} inputMode="numeric" autoComplete="off" required error={errors.quantity} />
        <Input id={`${ids}-note`} name="note" label={t.note} helper={t.noteHelper} required autoComplete="off" error={errors.note} />
        <Input id={`${ids}-reference`} name="reference" label={t.reference} helper={t.referenceHelper} autoComplete="off" error={errors.reference} />
        <Button type="submit" className="self-start max-sm:w-full">
          {t.review}
        </Button>
      </form>
      <ConfirmDialog
        open={review !== null}
        title={shown ? t.confirmTitle(shown.quantity, sku) : ''}
        description={shown ? t.confirmBody(productName, label, onHand, onHand + shown.quantity) : undefined}
        confirmLabel={t.addToStock}
        cancelLabel={t.goBack}
        confirmLoading={pending}
        confirmLoadingText={t.adding}
        onConfirm={() => {
          if (review) send(review);
        }}
        onCancel={() => {
          setReview(null);
          moveFocus('quantity');
        }}
        // Escape: focus returns to the trigger ("Review", A11Y-11); "Go back" moves it to Quantity (Part B §11).
        onEscape={() => setReview(null)}
      >
        {shown && shown.quantity > LARGE ? <p className="font-semibold text-ink-900">{t.largeQuantity}</p> : null}
      </ConfirmDialog>
    </div>
  );
}
