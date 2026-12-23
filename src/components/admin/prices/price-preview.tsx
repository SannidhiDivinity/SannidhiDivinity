'use client';
// PricePreview, step 3 "Preview" of /admin/catalogue/prices (03b spec Part A AC-17–AC-24, FR-5, FR-6; Part B §8.3,
// "Refusals at apply time", "Leaving with a preview", §10; A11Y-8–A11Y-12, A11Y-15; D6; C13; G5).
// The server computed every new price (bulk_price_preview); this component only displays them, keeps the include
// ticks and sends the rule, the ticked rows' expected old prices and the idempotency key to applyBulkPricesAction.
// The key lives in state from the first render: it is kept across refusals and "Try again" (a lost response is
// re-sent with the same FormData, so the server replays instead of applying twice); a new page brings a new one.
// Ticks are a set of EXCLUDED variant ids (all included by default), rebuilt immutably on every change.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type MouseEvent } from 'react';
import { applyBulkPricesAction } from '@/app/admin/catalogue/actions';
import type { ActionError } from '@/app/admin/_shared/action-result';
import { BeforeAfter } from '@/components/admin/before-after';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { UnsavedGuard } from '@/components/admin/catalogue/unsaved-guard';
import { ResultBox } from '@/components/admin/result-box';
import { Button, buttonBase, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AlertIcon, BanIcon, CheckCircleIcon, PauseCircleIcon } from '@/components/ui/icons';
import { Select } from '@/components/ui/select';
import { toBulkPriceHref } from '@/lib/catalogue/bulk-price-params';
import { formatPaise } from '@/lib/catalogue/money';
import { rupeesToPaise } from '@/lib/catalogue/rupees';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { BulkPriceFilter, BulkPriceRule } from '@/lib/validation/admin-stock';
import type { BulkRowCode } from '@/server/http/errors';
import type { BulkPreviewRow } from '@/server/services/admin-pricing';
import { BatchProblems, includeId, problemText, type BatchProblem } from './batch-problems';
import { PREVIEW_BUTTON_ID } from './price-rule-form';

const t = messages.adminCatalogue.bulkPrice;
const p = t.preview;
const ROW_CODES: readonly string[] = ['PRICE_NOT_POSITIVE', 'PRICE_TOO_HIGH', 'MRP_TOO_HIGH', 'PRICE_ABOVE_MRP'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONFLICT_NAMED = 10;
/** Part B §10 / A11Y-16: quick include toggles announce the counts once, after the ticking stops. */
const COUNTS_DEBOUNCE_MS = 500;

/** `value`, held back until it has stopped changing for `ms` (the first render shows it at once). */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(value, settled)) return;
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, settled, ms]);
  return settled;
}

export type PricePreviewProps = {
  rows: BulkPreviewRow[];
  rule: BulkPriceRule;
  filter: BulkPriceFilter;
  idempotencyKey: string;
  stale?: boolean;
  /** Called once after a successful apply (the page hides step 2, Part B §8.3 "Success"). */
  onApplied?: () => void;
};

type Show = 'all' | 'problems' | 'change' | 'same' | 'excluded';
type Status = 'change' | 'same' | 'problem' | 'excluded';
type Applied = { batchId: string; changed: number; unchanged: number; replayed: boolean };
type Outcome =
  | { kind: 'success'; result: Applied }
  | { kind: 'invalid'; problems: BatchProblem[] }
  | { kind: 'conflict'; skus: string[] }
  | { kind: 'alert'; message: string }
  | { kind: 'unconfirmed'; fd: FormData };
type FocusTarget = 'heading' | 'problems' | 'outcome' | 'success';

const SHOW_OPTIONS: [Show, string][] = [
  ['all', p.showAll],
  ['problems', p.showProblems],
  ['change', p.showWillChange],
  ['same', p.showNoChange],
  ['excluded', p.showNotIncluded],
];

/** Part B §8.3 "rule in words" (price clause, then the MRP clause), from adminCatalogue.bulkPrice.preview.ruleWords. */
export function ruleInWords(rule: BulkPriceRule): string {
  const w = p.ruleWords;
  const up = rule.direction !== 'down';
  let price: string;
  if (rule.mode === 'percent') {
    price = w.percent(up, rule.value);
  } else {
    let money = rule.value;
    try {
      money = formatPaise(rupeesToPaise(rule.value));
    } catch {
      // a parsed rule is always whole rupees; keep the text as typed otherwise
    }
    price = rule.mode === 'amount' ? w.amount(up, money) : w.set(money);
  }
  const mrp = rule.mode !== 'set' && rule.applyToMrp ? w.mrpSameRule : w.mrpUnchanged;
  return `${price} ${mrp}`;
}

function productsHref(filter: BulkPriceFilter): string {
  const params = new URLSearchParams();
  if (filter.q) params.set('q', filter.q);
  if (filter.category) params.set('category', filter.category);
  const query = params.toString();
  return query ? `/admin/catalogue?${query}` : '/admin/catalogue';
}

function alertCopy(err: ActionError): string {
  switch (err.code) {
    case 'BULK_TOO_MANY':
      return t.errors.tooMany;
    case 'FORBIDDEN':
      return t.errors.forbidden;
    case 'UNAUTHENTICATED':
      return t.errors.sessionEnded;
    case 'VALIDATION_FAILED': {
      const fields = Object.keys(err.fieldErrors ?? {});
      return fields.some((f) => f === 'row' || f === 'rows') ? t.errors.selectionChanged : t.errors.invalidRule;
    }
    default:
      return t.errors.serverError;
  }
}

function ResultIcon({ status }: { status: Status }) {
  const props = { width: 18, height: 18, className: 'mt-0.5 shrink-0' };
  if (status === 'change') return <CheckCircleIcon {...props} />;
  if (status === 'problem') return <AlertIcon {...props} />;
  if (status === 'excluded') return <BanIcon {...props} />;
  return <PauseCircleIcon {...props} />;
}

export function PricePreview({ rows, rule, filter, idempotencyKey, stale = false, onApplied }: PricePreviewProps) {
  const router = useRouter();
  const [key] = useState(idempotencyKey);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set());
  const [serverCodes, setServerCodes] = useState<Readonly<Record<string, BulkRowCode>>>({});
  const [show, setShow] = useState<Show>('all');
  const [announce, setAnnounce] = useState('');
  const [noChange, setNoChange] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [focus, setFocus] = useState<{ target: FocusTarget; n: number } | null>(null);
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);
  const refocusOnRows = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const problemsRef = useRef<HTMLHeadingElement>(null);
  const outcomeRef = useRef<HTMLDivElement>(null);
  const successRef = useRef<HTMLHeadingElement>(null);

  const moveFocus = (target: FocusTarget) => setFocus((f) => ({ target, n: (f?.n ?? 0) + 1 }));

  // Part B §8.3 / §10: the preview's h2 takes focus when it is built.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  // The conflict refresh re-read the rows: focus the (re-built) preview's h2.
  useEffect(() => {
    if (!refocusOnRows.current) return;
    refocusOnRows.current = false;
    headingRef.current?.focus();
  }, [rows]);

  useEffect(() => {
    if (!focus) return;
    const el =
      focus.target === 'heading'
        ? headingRef.current
        : focus.target === 'problems'
          ? problemsRef.current
          : focus.target === 'success'
            ? successRef.current
            : outcomeRef.current;
    el?.focus();
  }, [focus]);

  const errorOf = (r: BulkPreviewRow): BulkRowCode | null => serverCodes[r.variantId] ?? r.errorCode;
  const statusOf = (r: BulkPreviewRow): Status => {
    if (excluded.has(r.variantId)) return 'excluded';
    if (errorOf(r) !== null) return 'problem';
    return r.changed ? 'change' : 'same';
  };

  // C13: problem rows first, then the function's order.
  const ordered = [...rows.filter((r) => r.errorCode !== null), ...rows.filter((r) => r.errorCode === null)];
  const included = ordered.filter((r) => !excluded.has(r.variantId));
  const statuses = new Map(ordered.map((r) => [r.variantId, statusOf(r)] as const));
  const count = (s: Status) => included.filter((r) => statuses.get(r.variantId) === s).length;
  const willChange = count('change');
  const same = count('same');
  const problemRows = included.filter((r) => statuses.get(r.variantId) === 'problem');
  const inactiveCount = included.filter((r) => !r.variantIsActive).length;
  const words = ruleInWords(rule);
  // The summary is a live region: it shows the settled counts so 5 quick ticks give one announcement, not five.
  // The Apply buttons and each row's result follow the ticks at once.
  const settledCounts = useSettled(p.counts(willChange, same, problemRows.length), COUNTS_DEBOUNCE_MS);
  const matchesShow = (r: BulkPreviewRow): boolean => {
    const s = statuses.get(r.variantId);
    if (show === 'all') return true;
    if (show === 'problems') return s === 'problem';
    return s === show;
  };

  function setTicks(next: ReadonlySet<string>) {
    setExcluded(next);
    setNoChange(false);
  }

  function toggle(variantId: string, checked: boolean) {
    setTicks(checked ? new Set([...excluded].filter((id) => id !== variantId)) : new Set([...excluded, variantId]));
  }

  function onShow(value: string) {
    const next = (SHOW_OPTIONS.find(([v]) => v === value)?.[0] ?? 'all') as Show;
    setShow(next);
    const label = SHOW_OPTIONS.find(([v]) => v === next)?.[1] ?? p.showAll;
    const n = ordered.filter((r) => {
      const s = statuses.get(r.variantId);
      return next === 'all' ? true : next === 'problems' ? s === 'problem' : s === next;
    }).length;
    setAnnounce(p.showing(n, label));
  }

  function onApply(e: MouseEvent<HTMLButtonElement>) {
    e.currentTarget.focus(); // the dialog gives focus back to the Apply button used
    setNoChange(false);
    if (stale) {
      document.getElementById(PREVIEW_BUTTON_ID)?.focus();
      return;
    }
    if (problemRows.length > 0) {
      setAnnounce(p.fixBeforeApply(problemRows.length));
      if (outcome?.kind === 'invalid') setOutcome(null);
      moveFocus('problems');
      return;
    }
    if (willChange === 0) {
      setNoChange(true);
      return;
    }
    setDialogOpen(true);
  }

  function formData(): FormData {
    const fd = new FormData();
    fd.set('mode', rule.mode);
    if (rule.mode !== 'set' && rule.direction) fd.set('direction', rule.direction);
    fd.set('value', rule.value);
    if (rule.mode !== 'set' && rule.applyToMrp) fd.set('applyToMrp', '1');
    for (const r of included) fd.append('row', `${r.variantId}:${r.oldPricePaise}:${r.oldMrpPaise}`);
    fd.set('idempotencyKey', key);
    return fd;
  }

  function refuse(err: ActionError) {
    const details = (err.details ?? {}) as Record<string, unknown>;
    const byId = new Map(rows.map((r) => [r.variantId, r] as const));
    if (err.code === 'BULK_PRICE_INVALID') {
      const list = Array.isArray(details.rows) ? (details.rows as Record<string, unknown>[]) : [];
      const problems: BatchProblem[] = [];
      const codes: Record<string, BulkRowCode> = { ...serverCodes };
      for (const item of list) {
        const id = typeof item.variantId === 'string' ? item.variantId : '';
        const code = typeof item.code === 'string' && ROW_CODES.includes(item.code) ? (item.code as BulkRowCode) : null;
        const row = byId.get(id);
        if (!row || code === null) continue;
        codes[id] = code;
        problems.push({ variantId: id, sku: row.sku, code, newPricePaise: row.newPricePaise, newMrpPaise: row.newMrpPaise });
      }
      if (problems.length > 0) {
        setServerCodes(codes);
        setOutcome({ kind: 'invalid', problems });
        moveFocus('problems');
        return;
      }
      setOutcome({ kind: 'alert', message: t.errors.invalidRows });
      moveFocus('outcome');
      return;
    }
    if (err.code === 'CONFLICT') {
      const ids = Array.isArray(details.variantIds) ? details.variantIds.filter((v): v is string => typeof v === 'string' && UUID_RE.test(v)) : [];
      const skus = ids.map((id) => byId.get(id)?.sku).filter((s): s is string => typeof s === 'string');
      setOutcome({ kind: 'conflict', skus });
      moveFocus('outcome');
      return;
    }
    setOutcome({ kind: 'alert', message: alertCopy(err) });
    moveFocus('outcome');
  }

  function send(fd: FormData) {
    if (inFlight.current) return;
    inFlight.current = true;
    setOutcome((o) => (o?.kind === 'unconfirmed' ? o : null));
    startTransition(async () => {
      try {
        let res: Awaited<ReturnType<typeof applyBulkPricesAction>>;
        try {
          res = await applyBulkPricesAction(null, fd);
        } catch {
          // The update may or may not have reached the server: keep the key and offer a safe retry.
          setDialogOpen(false);
          setOutcome({ kind: 'unconfirmed', fd });
          moveFocus('outcome');
          return;
        }
        setDialogOpen(false);
        if (!res.ok) {
          refuse(res.error);
          return;
        }
        setOutcome({ kind: 'success', result: { ...res.data, replayed: res.data.replayed || res.replayed === true } });
        moveFocus('success');
        onApplied?.();
      } finally {
        inFlight.current = false;
      }
    });
  }

  function previewAgain() {
    setOutcome(null);
    refocusOnRows.current = true;
    router.refresh();
  }

  if (outcome?.kind === 'success') {
    const res = outcome.result;
    return (
      <div className="flex flex-col gap-4">
        <ResultBox
          heading={t.success.pricesUpdated}
          headingRef={successRef}
          replayedText={res.replayed ? t.success.replayed : undefined}
          actions={
            <>
              <Link href={toBulkPriceHref(filter)} className={cn(buttonBase, buttonVariants.secondary, 'max-sm:w-full')}>
                {t.success.startAnother}
              </Link>
              <Link href={productsHref(filter)} className={cn(buttonBase, buttonVariants.ghost, 'max-sm:w-full')}>
                {t.success.backToProducts}
              </Link>
            </>
          }
        >
          <p>
            {t.success.text(res.changed)} {t.success.reference} <code className="font-mono">{res.batchId.slice(0, 8)}</code>.
          </p>
          <p>{t.success.inHistory}</p>
        </ResultBox>
      </div>
    );
  }

  const applyCount = included.length;
  const applyButton = (
    <Button type="button" onClick={onApply} className="max-sm:w-full sm:self-start">
      {p.apply(applyCount)}
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <UnsavedGuard dirty title={t.leave.title} body={t.leave.body} />
      <input type="hidden" name="idempotencyKey" value={key} />
      <h2 ref={headingRef} tabIndex={-1} className="font-serif text-h2 font-bold text-ink-900 focus:outline-none lg:text-h2-lg">
        {t.steps.preview}
      </h2>

      {stale ? (
        <div className="flex items-start gap-2 rounded-control border-l-4 border-gold-500 bg-ivory-100 p-3 text-body text-ink-900">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
          <p>{p.staleBanner}</p>
        </div>
      ) : null}
      <p aria-live="polite" className="sr-only">
        {stale ? p.staleAnnounce : ''}
      </p>
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>

      <div className="flex flex-col gap-3 bg-ivory-50 sm:sticky sm:top-0 sm:z-10 sm:py-2">
        <div role="status" className="flex flex-col gap-1">
          <p>{words}</p>
          <p className="font-semibold">{settledCounts}</p>
        </div>
        {applyButton}
      </div>

      {outcome?.kind === 'invalid' ? (
        <BatchProblems kind="refused" problems={outcome.problems} headingRef={problemsRef} />
      ) : (
        <BatchProblems
          kind="preview"
          headingRef={problemsRef}
          problems={problemRows.map((r) => ({
            variantId: r.variantId,
            sku: r.sku,
            code: errorOf(r) as BulkRowCode,
            newPricePaise: r.newPricePaise,
            newMrpPaise: r.newMrpPaise,
          }))}
        />
      )}

      {outcome?.kind === 'conflict' ? (
        <div
          ref={outcomeRef}
          tabIndex={-1}
          role="alert"
          className="flex items-start gap-2 rounded-card border-2 border-error bg-error-bg p-4 text-ink-900 focus:outline-none"
        >
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0 text-error" />
          <div className="flex min-w-0 flex-col items-start gap-2">
            <h2 className="font-semibold text-error">{t.refusals.pricesChangedTitle}</h2>
            <p className="[overflow-wrap:anywhere]">
              {outcome.skus.length > 0
                ? t.refusals.pricesChangedText(
                    outcome.skus.length > CONFLICT_NAMED
                      ? `${outcome.skus.slice(0, CONFLICT_NAMED).join(', ')} ${t.refusals.andMore(outcome.skus.length - CONFLICT_NAMED)}`
                      : outcome.skus.join(', '),
                  )
                : t.errors.pricesChanged}
            </p>
            <Button type="button" variant="secondary" onClick={previewAgain}>
              {t.refusals.previewAgain}
            </Button>
          </div>
        </div>
      ) : null}
      {outcome?.kind === 'alert' || outcome?.kind === 'unconfirmed' ? (
        <div
          ref={outcomeRef}
          tabIndex={-1}
          role="alert"
          className="flex items-start gap-2 rounded-control border-l-4 border-error bg-error-bg p-3 text-body text-ink-900 focus:outline-none"
        >
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0 text-error" />
          <div className="flex flex-col items-start gap-3">
            <p>{outcome.kind === 'alert' ? outcome.message : t.errors.unconfirmed}</p>
            {outcome.kind === 'unconfirmed' ? (
              <Button type="button" variant="secondary" onClick={() => send(outcome.fd)}>
                {messages.adminInventory.adjust.tryAgain}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      {noChange ? (
        <div role="alert" className="flex items-start gap-2 rounded-control border-l-4 border-error bg-error-bg p-3 text-body text-ink-900">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0 text-error" />
          <p>{p.noPricesWouldChange}</p>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <Button type="button" variant="secondary" onClick={() => setTicks(new Set())}>
          {p.includeAll}
        </Button>
        <Button type="button" variant="secondary" onClick={() => setTicks(new Set(rows.map((r) => r.variantId)))}>
          {p.includeNone}
        </Button>
        <Select label={p.show} value={show} onChange={(e) => onShow(e.currentTarget.value)} className="sm:w-56">
          {SHOW_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>

      <table className="w-full border-collapse text-left max-lg:contents">
        <caption className="sr-only">{p.caption(rows.length)}</caption>
        <thead className="max-lg:sr-only">
          <tr className="border-b border-line-strong">
            {[p.include, p.product, p.price, p.mrp, p.result].map((label) => (
              <th key={label} scope="col" className="px-3 py-2 font-semibold">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="max-lg:flex max-lg:flex-col max-lg:gap-3">
          {ordered.map((r) => {
            const status = statuses.get(r.variantId) ?? 'same';
            const code = errorOf(r);
            const isIn = status !== 'excluded';
            const cell = 'px-3 py-3 align-top max-lg:p-0';
            return (
              <tr
                key={r.variantId}
                hidden={!matchesShow(r)}
                className={cn(
                  'border-b border-line-soft max-lg:flex max-lg:flex-col max-lg:gap-2 max-lg:rounded-card max-lg:border-0 max-lg:bg-ivory-100 max-lg:p-4',
                  // Stale or excluded rows are dimmed with ink-600 text, never opacity (contrast kept, A11Y-1).
                  (!isIn || stale) && 'text-ink-600',
                )}
              >
                <td className={cell}>
                  <label htmlFor={includeId(r.variantId)} className="inline-flex min-h-11 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      id={includeId(r.variantId)}
                      checked={isIn}
                      onChange={(e) => toggle(r.variantId, e.currentTarget.checked)}
                      aria-label={p.includeName(r.sku)}
                      className="size-5 shrink-0 accent-maroon-700"
                    />
                    <span aria-hidden="true">{p.include}</span>
                  </label>
                </td>
                <td className={cn(cell, '[overflow-wrap:anywhere]')}>
                  <span className="block font-semibold">{r.productName}</span>
                  <span className="block">{r.label}</span>
                  <span className="block text-small">{p.skuLine(r.sku)}</span>
                  {r.variantIsActive ? null : <StatusBadge active={false} className="mt-1" />}
                </td>
                <td className={cn(cell, 'whitespace-nowrap')}>
                  <span className="lg:hidden">{p.price}: </span>
                  {r.newPricePaise === r.oldPricePaise ? (
                    <BeforeAfter before={r.oldPricePaise} after={r.oldPricePaise} format="rupees" unchanged />
                  ) : (
                    <BeforeAfter before={r.oldPricePaise} after={r.newPricePaise} format="rupees" showDiff />
                  )}
                </td>
                <td className={cn(cell, 'whitespace-nowrap')}>
                  <span className="lg:hidden">{p.mrp}: </span>
                  {rule.mode !== 'set' && rule.applyToMrp && r.newMrpPaise !== r.oldMrpPaise ? (
                    <BeforeAfter before={r.oldMrpPaise} after={r.newMrpPaise} format="rupees" />
                  ) : (
                    <BeforeAfter before={r.oldMrpPaise} after={r.oldMrpPaise} format="rupees" unchanged />
                  )}
                </td>
                <td className={cell}>
                  <span className={cn('flex items-start gap-1', status === 'problem' && 'font-medium text-error', status === 'change' && 'text-success')}>
                    <ResultIcon status={status} />
                    <span>
                      {status === 'excluded'
                        ? t.rowResult.notIncluded
                        : status === 'problem' && code !== null
                          ? t.rowResult.problem(problemText({ sku: r.sku, code, newPricePaise: r.newPricePaise, newMrpPaise: r.newMrpPaise }))
                          : status === 'change'
                            ? t.rowResult.willChange
                            : t.rowResult.noChange}
                    </span>
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {applyButton}

      <ConfirmDialog
        open={dialogOpen}
        title={t.confirm.title(applyCount)}
        confirmLabel={t.confirm.applyNewPrices}
        cancelLabel={t.confirm.goBack}
        confirmLoading={pending}
        confirmLoadingText={t.confirm.applying}
        onConfirm={() => send(formData())}
        onCancel={() => setDialogOpen(false)}
      >
        <div className="flex flex-col gap-2 text-ink-900">
          <p>{words}</p>
          <p>{t.confirm.together(applyCount)}</p>
          <p>{t.confirm.customers}</p>
          {inactiveCount > 0 ? <p>{t.confirm.inactive(inactiveCount)}</p> : null}
        </div>
      </ConfirmDialog>
    </div>
  );
}
