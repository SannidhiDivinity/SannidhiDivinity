'use client';
// Stock adjust form (03b spec Part A AC-1–AC-6, FR-5, FR-6; Part B §4, §10; A11Y-5–A11Y-10; D1, D2). Built like the
// 03a ReceiveForm: the Idempotency-Key lives in state from the first render (a revalidated page never swaps it),
// Review → ConfirmDialog → one adjustStockAction call (in-flight guard), "Try again" after a lost response re-sends
// the same FormData, the adjust-again link starts a new adjustment with a fresh key.
// expectedOnHand is the on-hand figure the form shows: the page's figure, then the server's after a refusal or a
// success (D2). Refusals keep every typed value and the key (nothing was written, so a re-send is not a replay)
// and refresh the page so the header figures show the server's.
// No JS: the same <form> posts through useActionState; the server render lists all seven reasons and the action
// echoes a refused reason/direction pair so the page can name it.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useId, useRef, useState, useSyncExternalStore, useTransition, type FormEvent, type MouseEvent } from 'react';
import { adjustStockAction } from '@/app/admin/inventory/actions';
import type { ActionError } from '@/app/admin/_shared/action-result';
import { BeforeAfter } from '@/components/admin/before-after';
import { freshKey } from '@/components/admin/catalogue/client-hooks';
import { ResultBox } from '@/components/admin/result-box';
import { FormAlert } from '@/components/auth/form-alert';
import { Button, buttonBase, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ErrorSummary } from '@/components/ui/error-summary';
import { AlertIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { RadioGroup, type RadioOption } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { ADJUST_REASONS, type AdjustReason } from '@/lib/validation/admin-stock';

const t = messages.adminInventory.adjust;
const reasonLabels = messages.adminInventory.reasons;
const hints = messages.adminInventory.reasonHints;
const LARGE = 1000;
const MAX_QTY = 100_000;
const NOTE_MAX = 200;

type Dir = 'up' | 'down';

/** Part B §4 item 3: option order per change; the server render (no JS) lists all seven. */
const ORDER_DOWN: AdjustReason[] = ['damaged', 'expired', 'lost', 'count_correction', 'returned_to_supplier', 'other'];
const ORDER_UP: AdjustReason[] = ['found', 'count_correction', 'other'];
const ORDER_ALL: AdjustReason[] = ['damaged', 'expired', 'lost', 'count_correction', 'found', 'returned_to_supplier', 'other'];

const isReason = (v: unknown): v is AdjustReason => typeof v === 'string' && Object.hasOwn(ADJUST_REASONS, v);
const isDir = (v: unknown): v is Dir => v === 'up' || v === 'down';
const allowed = (code: AdjustReason, dir: Dir) => (ADJUST_REASONS[code] as readonly string[]).includes(dir);

function reasonOptions(dir: Dir | null, mounted: boolean): RadioOption[] {
  if (!mounted)
    return ORDER_ALL.map((code) => ({
      value: code,
      label: reasonLabels[code],
    }));
  if (dir === null) return [];
  return (dir === 'down' ? ORDER_DOWN : ORDER_UP).map((code) => ({
    value: code,
    label: reasonLabels[code],
    hint:
      code === 'count_correction'
        ? dir === 'down'
          ? hints.countCorrectionDown
          : hints.countCorrectionUp
        : code === 'found'
          ? hints.found
          : undefined,
  }));
}

/** "'Damaged' can only be used when removing stock." for a one-way reason. */
const wrongDirection = (code: AdjustReason) => {
  const dirs = ADJUST_REASONS[code] as readonly Dir[];
  return messages.adminInventory.errors.reasonWrongDirection(reasonLabels[code], dirs[0] ?? 'down');
};

const noSubscribe = () => () => {};
/** false in the server HTML and during hydration (no JS yet: all seven reasons), true once React runs here. */
const useHydrated = () =>
  useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );

export type AdjustFormProps = {
  variantId: string;
  sku: string;
  label: string;
  productName: string;
  onHand: number;
  reserved: number;
  lowStockThreshold: number;
  idempotencyKey: string;
  adjustHref: string;
  historyHref: string;
  backHref: string;
  backLabel: string;
};

type Figures = { onHand: number; reserved: number };
type Values = {
  direction: Dir;
  quantity: number;
  reasonCode: AdjustReason;
  note: string;
};
type Entry = { values: Values; fd: FormData };
type Success = {
  values: Values;
  onHand: number;
  available: number;
  replayed: boolean;
};
type Refusal = { heading: string; text: string };
type Errors = Partial<Record<'direction' | 'quantity' | 'reasonCode' | 'note', string>>;
type Focus = 'heading' | 'quantity' | 'refusal' | 'firstChange' | 'invalid' | null;

const asNumber = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);

/** Server field errors → screen copy (Part B §4 validation rows). */
function fieldErrorsFrom(err: ActionError, dir: Dir | null, reason: AdjustReason | null): Errors {
  const fields = err.fieldErrors ?? {};
  const out: Errors = {};
  if (fields.direction) out.direction = t.chooseChange;
  if (fields.quantity) out.quantity = t.qtyRange;
  if (fields.reasonCode) {
    const details = (err.details ?? {}) as {
      reasonCode?: unknown;
      direction?: unknown;
    };
    const code = isReason(details.reasonCode) ? details.reasonCode : reason;
    const d = isDir(details.direction) ? details.direction : dir;
    out.reasonCode = code && d && !allowed(code, d) ? wrongDirection(code) : t.chooseReason;
  }
  if (fields.note) out.note = reason === 'other' ? t.otherNote : t.noteShort;
  return out;
}

/** A refusal that is not about one field → the form-level copy. */
function formErrorFor(code: string): string {
  if (code === 'FORBIDDEN') return t.forbidden;
  if (code === 'UNAUTHENTICATED') return t.sessionEnded;
  return t.serverError;
}

export function AdjustForm(props: AdjustFormProps) {
  const { variantId, sku, label, productName, lowStockThreshold, idempotencyKey, adjustHref, historyHref, backHref, backLabel } = props;
  const ids = useId();
  const router = useRouter();
  // No-JS path: the form's action. The JS path prevents the native submit and calls the action itself.
  const [actionState, formAction] = useActionState(adjustStockAction, null);
  const noJsError = actionState && !actionState.ok ? actionState.error : null;
  const noJsPair = (noJsError?.details ?? {}) as {
    reasonCode?: unknown;
    direction?: unknown;
  };

  const [key, setKey] = useState(idempotencyKey);
  const [formKey, setFormKey] = useState(0);
  const mounted = useHydrated();
  const [direction, setDirection] = useState<Dir | null>(isDir(noJsPair.direction) ? noJsPair.direction : null);
  const [reason, setReason] = useState<AdjustReason | null>(isReason(noJsPair.reasonCode) ? noJsPair.reasonCode : null);
  const [note, setNote] = useState('');
  const [announce, setAnnounce] = useState('');
  const [errors, setErrors] = useState<Errors>(() => (noJsError ? fieldErrorsFrom(noJsError, null, null) : {}));
  const [formError, setFormError] = useState<string | null>(() =>
    noJsError && Object.keys(fieldErrorsFrom(noJsError, null, null)).length === 0 ? formErrorFor(noJsError.code) : null,
  );
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [review, setReview] = useState<Entry | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<Entry | null>(null);
  const [success, setSuccess] = useState<Success | null>(null);
  const [pending, startTransition] = useTransition();
  const [focus, setFocus] = useState<{ target: Focus; tick: number }>({
    target: null,
    tick: 0,
  });
  const inFlight = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const refusalRef = useRef<HTMLHeadingElement>(null);

  // The figures the form works from (D2): the page's, replaced by the server's after a refusal or a success, and
  // by the page's again whenever a refreshed page passes new ones.
  const [figures, setFigures] = useState<Figures>({
    onHand: props.onHand,
    reserved: props.reserved,
  });
  const [propFigures, setPropFigures] = useState<Figures>({
    onHand: props.onHand,
    reserved: props.reserved,
  });
  if (propFigures.onHand !== props.onHand || propFigures.reserved !== props.reserved) {
    setPropFigures({ onHand: props.onHand, reserved: props.reserved });
    setFigures({ onHand: props.onHand, reserved: props.reserved });
  }
  const available = figures.onHand - figures.reserved;

  const changeId = `${ids}-change`;
  const reasonId = `${ids}-reason`;
  const qtyId = `${ids}-quantity`;
  const noteId = `${ids}-note`;

  // Runs after the dialog's own close effect (which returns focus to "Review"), so this target wins.
  useEffect(() => {
    if (focus.tick === 0) return;
    if (focus.target === 'heading') headingRef.current?.focus();
    else if (focus.target === 'refusal') refusalRef.current?.focus();
    else if (focus.target === 'quantity') document.getElementById(qtyId)?.focus();
    else if (focus.target === 'firstChange') document.getElementById(`${changeId}-0`)?.focus();
    else if (focus.target === 'invalid') formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focus, qtyId, changeId]);

  const moveFocus = (target: Focus) => setFocus((f) => ({ target, tick: f.tick + 1 }));

  function onDirection(value: string) {
    if (!isDir(value)) return;
    setDirection(value);
    if (reason && !allowed(reason, value)) {
      setReason(null);
      setAnnounce(t.reasonCleared(value));
    } else {
      setAnnounce('');
    }
  }

  function check(fd: FormData): { errors: Errors; values: Values | null } {
    const out: Errors = {};
    const qtyRaw = String(fd.get('quantity') ?? '').trim();
    const noteText = String(fd.get('note') ?? '').trim();
    const qty = Number(qtyRaw);
    if (direction === null) out.direction = t.chooseChange;
    if (qtyRaw === '') out.quantity = direction === 'up' ? t.qtyAdd : t.qtyRemove;
    else if (!/^\d+$/.test(qtyRaw) || qty < 1 || qty > MAX_QTY) out.quantity = t.qtyRange;
    else if (direction === 'down' && qty > available) {
      out.quantity = figures.reserved > 0 ? t.moreThanAvailable(available, sku, figures.onHand, figures.reserved) : t.moreThanOnHand(figures.onHand);
    }
    if (reason === null) out.reasonCode = t.chooseReason;
    else if (direction !== null && !allowed(reason, direction)) out.reasonCode = wrongDirection(reason);
    if (noteText.length > NOTE_MAX) out.note = t.noteLong;
    else if (reason === 'other' && noteText.length < 3) out.note = t.otherNote;
    else if (noteText.length > 0 && noteText.length < 3) out.note = t.noteShort;
    if (Object.keys(out).length > 0 || direction === null || reason === null) return { errors: out, values: null };
    return {
      errors: out,
      values: { direction, quantity: qty, reasonCode: reason, note: noteText },
    };
  }

  function onReview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const { errors: local, values } = check(fd);
    setFormError(null);
    setRefusal(null);
    setUnconfirmed(null);
    setErrors(local);
    if (!values) {
      moveFocus('invalid');
      return;
    }
    setReview({ values, fd });
  }

  function refuse(err: ActionError, entry: Entry) {
    const d = (err.details ?? {}) as Record<string, unknown>;
    const onHand = asNumber(d.onHand);
    const reserved = asNumber(d.reserved);
    if (err.code === 'ADJUST_BELOW_RESERVED' || err.code === 'CONFLICT') {
      router.refresh(); // nothing was revalidated: the header figures re-read the server's
      if (onHand === null || reserved === null) {
        setFormError(err.code === 'CONFLICT' ? messages.adminInventory.errors.stockChanged : messages.adminInventory.errors.belowReserved);
        return;
      }
      const avail = asNumber(d.available) ?? asNumber(d.maxDecrease) ?? onHand - reserved;
      setFigures({ onHand, reserved });
      if (err.code === 'CONFLICT') {
        setRefusal({
          heading: t.nothingChanged,
          text: t.stockChangedText(sku, onHand, reserved, avail),
        });
      } else {
        setRefusal({
          heading: t.nothingRemoved,
          text: avail > 0 ? t.belowReservedText(sku, onHand, reserved, avail) : t.belowReservedNone(sku, reserved),
        });
        setErrors({ quantity: t.upTo(Math.max(avail, 0)) });
      }
      moveFocus('refusal');
      return;
    }
    const fields = fieldErrorsFrom(err, entry.values.direction, entry.values.reasonCode);
    if (Object.keys(fields).length > 0) {
      setErrors(fields);
      moveFocus('invalid');
      return;
    }
    setFormError(formErrorFor(err.code));
  }

  function send(entry: Entry) {
    if (inFlight.current) return;
    inFlight.current = true;
    setFormError(null);
    setRefusal(null);
    startTransition(async () => {
      try {
        let res: Awaited<ReturnType<typeof adjustStockAction>>;
        try {
          res = await adjustStockAction(null, entry.fd);
        } catch {
          // The adjustment may or may not have reached the server: keep the key and offer a safe retry.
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
          setUnconfirmed(null);
          if (!result.ok) {
            refuse(result.error, entry);
            return;
          }
          setErrors({});
          setFigures({ onHand: result.data.onHand, reserved: result.data.reserved });
          setSuccess({
            values: entry.values,
            onHand: result.data.onHand,
            available: result.data.available,
            replayed: result.data.replayed,
          });
          moveFocus('heading');
          router.refresh();
        });
      } finally {
        inFlight.current = false;
      }
    });
  }

  function adjustAgain(e: MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    setKey(freshKey());
    setSuccess(null);
    setErrors({});
    setFormError(null);
    setRefusal(null);
    setUnconfirmed(null);
    setDirection(null);
    setReason(null);
    setNote('');
    setAnnounce('');
    setFormKey((k) => k + 1);
    moveFocus('firstChange');
  }

  if (success) {
    const v = success.values;
    const reasonText = reasonLabels[v.reasonCode];
    return (
      <ResultBox
        heading={t.stockAdjusted}
        headingRef={headingRef}
        replayedText={success.replayed ? t.replayed : undefined}
        actions={
          <>
            <Link href={adjustHref} onClick={adjustAgain} className={cn(buttonBase, buttonVariants.secondary, 'max-sm:w-full')}>
              {t.adjustAgain}
            </Link>
            <Link href={historyHref} className={cn(buttonBase, buttonVariants.secondary, 'max-sm:w-full')}>
              {t.viewHistory}
            </Link>
            <Link href={backHref} className={cn(buttonBase, buttonVariants.ghost, 'max-sm:w-full')}>
              {t.backTo(backLabel)}
            </Link>
          </>
        }
      >
        <p>
          {v.direction === 'down'
            ? t.removedText(v.quantity, sku, reasonText, success.onHand, success.available)
            : t.addedText(v.quantity, sku, reasonText, success.onHand, success.available)}
        </p>
      </ResultBox>
    );
  }

  const shown = review?.values;
  const delta = shown ? (shown.direction === 'up' ? shown.quantity : -shown.quantity) : 0;
  const availableAfter = available + delta;
  const summaryErrors = (
    [
      ['direction', `${changeId}-0`],
      ['quantity', qtyId],
      ['reasonCode', mounted && direction === null ? reasonId : `${reasonId}-0`],
      ['note', noteId],
    ] as const
  )
    .filter(([field]) => errors[field])
    .map(([field, fieldId]) => ({ fieldId, message: errors[field] as string }));
  const noteRequired = reason === 'other';

  return (
    <div className="flex max-w-[480px] flex-col gap-4">
      {unconfirmed ? (
        <div className="flex flex-col items-start gap-3">
          <FormAlert message={t.unconfirmed} />
          <Button type="button" variant="secondary" loading={pending} loadingText={t.saving} onClick={() => send(unconfirmed)}>
            {t.tryAgain}
          </Button>
        </div>
      ) : null}
      {refusal ? (
        <div role="alert" className="flex items-start gap-2 rounded-control border-l-4 border-error bg-error-bg p-3 text-body text-ink-900">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0 text-error" />
          <div className="flex flex-col gap-1">
            <h2 ref={refusalRef} tabIndex={-1} className="font-semibold text-ink-900 focus:outline-none">
              {refusal.heading}
            </h2>
            <p>{refusal.text}</p>
          </div>
        </div>
      ) : null}
      {formError ? <FormAlert message={formError} /> : null}
      <ErrorSummary errors={summaryErrors} title={t.errorSummary} />
      <form key={formKey} ref={formRef} action={formAction} noValidate onSubmit={onReview} className="flex flex-col gap-5">
        <input type="hidden" name="idempotencyKey" value={key} />
        <input type="hidden" name="variantId" value={variantId} />
        <input type="hidden" name="expectedOnHand" value={figures.onHand} />
        <RadioGroup
          id={changeId}
          name="direction"
          legend={t.change}
          required
          value={direction}
          onChange={onDirection}
          error={errors.direction}
          options={[
            { value: 'down', label: t.remove, hint: t.removeHint },
            { value: 'up', label: t.add, hint: t.addHint },
          ]}
        />
        <Input
          id={qtyId}
          name="quantity"
          label={t.quantity}
          inputMode="numeric"
          autoComplete="off"
          required
          helper={direction === 'down' ? t.removeUpTo(Math.max(available, 0), figures.reserved) : undefined}
          error={errors.quantity}
        />
        <RadioGroup
          id={reasonId}
          name="reasonCode"
          legend={t.reason}
          required
          columns={2}
          value={reason}
          onChange={(value) => {
            if (isReason(value)) setReason(value);
          }}
          helper={mounted && direction === null ? t.chooseChangeFirst : undefined}
          error={errors.reasonCode}
          options={reasonOptions(direction, mounted)}
        />
        <div className="flex flex-col gap-1">
          <Textarea
            id={noteId}
            name="note"
            label={noteRequired ? t.noteRequired : t.note}
            helper={t.noteHelper}
            aria-required={noteRequired ? true : undefined}
            autoComplete="off"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            error={errors.note}
          />
          <p className="text-small text-ink-600">{t.noteCount(note.length)}</p>
        </div>
        <p aria-live="polite" className="sr-only">
          {announce}
        </p>
        <Button type="submit" className="self-start max-sm:w-full">
          {t.review}
        </Button>
      </form>
      <ConfirmDialog
        open={review !== null}
        title={shown ? (shown.direction === 'down' ? t.confirmRemoveTitle(shown.quantity, sku) : t.confirmAddTitle(shown.quantity, sku)) : ''}
        description={shown ? t.confirmBody(productName, label, reasonLabels[shown.reasonCode]) : undefined}
        confirmLabel={shown?.direction === 'up' ? t.confirmAdd : t.confirmRemove}
        cancelLabel={t.goBack}
        confirmLoading={pending}
        confirmLoadingText={t.saving}
        onConfirm={() => {
          if (review) send(review);
        }}
        onCancel={() => {
          setReview(null);
          moveFocus('quantity');
        }}
        // Escape: focus returns to the trigger ("Review"); "Go back" moves it to Quantity (Part B §4).
        onEscape={() => setReview(null)}
      >
        {shown ? (
          <div className="flex flex-col gap-2">
            <p>
              {t.onHandLine} <BeforeAfter before={figures.onHand} after={figures.onHand + delta} format="count" />
            </p>
            <p>
              {t.availableLine} <BeforeAfter before={available} after={availableAfter} format="count" />
            </p>
            {shown.note ? <p className="text-ink-600 [overflow-wrap:anywhere]">{shown.note}</p> : null}
            {shown.direction === 'down' && availableAfter <= 0 ? (
              <Warning text={t.warnOut(sku)} />
            ) : shown.direction === 'down' && availableAfter <= lowStockThreshold ? (
              <Warning text={t.warnLow(sku)} />
            ) : null}
            {shown.quantity > LARGE ? <Warning text={t.largeQuantity} /> : null}
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}

function Warning({ text }: { text: string }) {
  return (
    <p className="flex items-start gap-1 font-semibold text-warning">
      <AlertIcon width={18} height={18} className="mt-0.5 shrink-0" />
      <span>{text}</span>
    </p>
  );
}
