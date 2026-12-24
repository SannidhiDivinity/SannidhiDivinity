'use client';
// PriceCheckPanel, the live price check of the tier editor (04a spec Part A AC-11, AC-13, FR-6; Part B §10.4, §15;
// A11Y-12, A11Y-21; plan step 19, P8). Every figure and the status come from previewTierAction (the same Postgres
// quote as saved tiers); the browser only subtracts two server numbers to name a difference. One request 500 ms after
// the last change; only the latest answer is shown; a pending wait is cancelled on unmount. Nothing is called on
// mount: the saved tier's figures are shown as they are.
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { previewTierAction } from '@/app/admin/kits/actions';
import { AlertIcon, CheckCircleIcon } from '@/components/ui/icons';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { TierQuote } from '@/server/services/admin-kits';
import { percentText, percentTextUp } from './format';
import type { PricingDraft } from './pricing-fields';
import type { RecipeLine } from './recipe-editor';
import { lineFields, pricingComplete, pricingFields, validQuantity } from './tier-draft';

const t = messages.adminKits.tier;
const WAIT_MS = 500;

export type PriceCheckPanelProps = {
  tierId: string | null;
  pricing: PricingDraft;
  lines: RecipeLine[];
  limitBp: number;
  initialQuote: TierQuote | null;
  onQuote?(quote: TierQuote | null): void;
};

type View = { kind: 'idle' } | { kind: 'notCheckable' } | { kind: 'failed' } | { kind: 'quote'; quote: TierQuote };

function checkable(pricing: PricingDraft, lines: RecipeLine[]): boolean {
  return lines.some((l) => l.role === 'included') && lines.every((l) => validQuantity(l.quantity)) && pricingComplete(pricing);
}

/** The request's fields, or null when the draft cannot be priced yet. */
function requestFields(tierId: string | null, pricing: PricingDraft, lines: RecipeLine[]): [string, string][] | null {
  if (!checkable(pricing, lines)) return null;
  return [['tierId', tierId ?? ''], ...pricingFields(pricing), ...lineFields(lines)];
}

function initialView(fields: [string, string][] | null, quote: TierQuote | null): View {
  if (fields === null) return { kind: 'notCheckable' };
  return quote ? { kind: 'quote', quote } : { kind: 'idle' };
}

function InfoIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" aria-hidden="true" focusable="false" className="mt-0.5 shrink-0 text-info">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  );
}

export function PriceCheckPanel({ tierId, pricing, lines, limitBp, initialQuote, onQuote }: PriceCheckPanelProps) {
  const headingId = useId();
  const fields = requestFields(tierId, pricing, lines);
  const requestKey = JSON.stringify(fields);
  const [view, setView] = useState<View>(() => initialView(fields, initialQuote));
  const [busy, setBusy] = useState(false);
  const seenKey = useRef(requestKey);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const alive = useRef(true);
  const quoteSink = useRef(onQuote);
  useEffect(() => {
    quoteSink.current = onQuote;
  }, [onQuote]);

  // A new request shows its busy (or not-checkable) state in the same render; the effect below only schedules the call.
  const [shownKey, setShownKey] = useState(requestKey);
  if (shownKey !== requestKey) {
    setShownKey(requestKey);
    if (fields === null) {
      setBusy(false);
      setView({ kind: 'notCheckable' });
    } else setBusy(true);
  }

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
  }, []);

  useEffect(() => {
    if (requestKey === seenKey.current) return;
    seenKey.current = requestKey;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    const mine = ++seq.current;
    const parsed = JSON.parse(requestKey) as [string, string][] | null;
    if (parsed === null) {
      quoteSink.current?.(null);
      return;
    }
    timer.current = setTimeout(async () => {
      timer.current = null;
      const fd = new FormData();
      for (const [k, v] of parsed) fd.append(k, v);
      let quote: TierQuote | null = null;
      try {
        const res = await previewTierAction(null, fd);
        quote = res && 'ok' in res && res.ok && res.data ? res.data : null;
      } catch {
        quote = null;
      }
      if (!alive.current || mine !== seq.current) return;
      setBusy(false);
      setView(quote ? { kind: 'quote', quote } : { kind: 'failed' });
      quoteSink.current?.(quote);
    }, WAIT_MS);
  }, [requestKey]);

  const quote = view.kind === 'quote' && view.quote.priceCheck !== null ? view.quote : null;
  const limit = percentText(limitBp);
  // Over the limit, the limit line and the saving line both show the rounded-up figure, so one panel never shows two
  // percentages for the same saving; elsewhere the truncated figure.
  const discountBp = Math.max(0, quote?.discountBp ?? 0);
  const savePct = quote?.priceCheck === 'discount_over_limit' ? percentTextUp(discountBp) : percentText(discountBp);

  let icon = <AlertIcon width={20} height={20} className="mt-0.5 shrink-0 text-gold-700" />;
  let result: ReactNode = null;
  if (view.kind === 'notCheckable' || (view.kind === 'quote' && view.quote.priceCheck === null)) {
    icon = <InfoIcon />;
    result = t.notCheckable;
  } else if (view.kind === 'failed') {
    result = t.checkFailed;
  } else if (quote) {
    const price = quote.pricePaise ?? 0;
    switch (quote.priceCheck) {
      case 'ok':
        icon = <CheckCircleIcon width={20} height={20} className="mt-0.5 shrink-0 text-success" />;
        result = t.resultOk(limit);
        break;
      case 'above_items_total':
        result = t.resultAboveItems(formatPaise(price - (quote.itemsTotalPaise ?? 0)));
        break;
      case 'above_mrp_total':
        icon = <AlertIcon width={20} height={20} className="mt-0.5 shrink-0 text-error" />;
        result = t.resultAboveMrp(formatPaise(price - (quote.mrpTotalPaise ?? 0)));
        break;
      case 'discount_over_limit':
        result = t.resultOverLimit(savePct, limit);
        break;
    }
  }

  const calcPct =
    quote && pricing.mode === 'calculated' && pricing.discountType === 'percent' && pricing.discountValue.trim() !== '' ? pricing.discountValue.trim() : null;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-card border border-line-soft bg-white p-4">
      <h2 id={headingId} className="font-serif text-h2 font-bold text-maroon-700 lg:text-h2-lg">
        {t.priceCheck}
      </h2>
      {quote ? (
        <dl aria-busy={busy || undefined} className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
          <dt className="font-semibold text-ink-900">{t.itemsTotal}</dt>
          <dd className="text-ink-900">
            {formatPaise(quote.itemsTotalPaise ?? 0)}
            <span className="block text-small text-ink-600">{t.itemsTotalSub}</span>
          </dd>
          <dt className="font-semibold text-ink-900">{t.mrpTotal}</dt>
          <dd className="text-ink-900">{formatPaise(quote.mrpTotalPaise ?? 0)}</dd>
          <dt className="font-semibold text-ink-900">{t.kitPriceLabel}</dt>
          <dd className="text-ink-900">{calcPct ? t.calcLine(formatPaise(quote.pricePaise ?? 0), calcPct) : formatPaise(quote.pricePaise ?? 0)}</dd>
          <dt className="font-semibold text-ink-900">{t.customersSave}</dt>
          <dd className="text-ink-900">
            {(quote.savingPaise ?? 0) > 0 ? t.saveLine(formatPaise(quote.savingPaise ?? 0), savePct) : t.saveNothing}
          </dd>
        </dl>
      ) : null}
      {busy ? (
        <p className="text-small font-semibold text-ink-600">
          {t.checking}
        </p>
      ) : null}
      <p role="status" className={cn('flex items-start gap-2 text-body font-medium text-ink-900', result === null && 'sr-only')}>
        {result === null ? null : (
          <>
            {icon}
            <span>{result}</span>
          </>
        )}
      </p>
      {quote?.priceCheck === 'discount_over_limit' ? (
        // Outside the status line, so the announcement is the result text alone (A11Y-12).
        <p className="-mt-2 pl-7">
          <Link href="/admin/kits/price-check" className="font-semibold text-maroon-700 underline underline-offset-2">
            {t.changeLimit}
          </Link>
        </p>
      ) : null}
      <p className="flex items-start gap-2 text-small text-ink-600">
        <InfoIcon />
        <span>{messages.adminKits.profitNote}</span>
      </p>
      <p className="text-small text-ink-600">{t.extrasNote}</p>
    </section>
  );
}
