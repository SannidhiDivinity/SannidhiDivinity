'use client';
// BatchProblems (03b spec Part A AC-20, AC-21; Part B §2, §8.3, "Refusals at apply time"; A11Y-11, A11Y-15): the
// variants that can't take a bulk price change, as one role="alert" box (error icon + text). Before apply
// (kind "preview", from the preview rows) or after a refused apply (kind "refused", from the server's rows). Each
// problem is an in-page link to its row; activating it moves focus to that row's "Include {SKU}" checkbox.
import type { MouseEvent, Ref } from 'react';
import { AlertIcon } from '@/components/ui/icons';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import type { BulkRowCode } from '@/server/http/errors';

const t = messages.adminCatalogue.bulkPrice;

export type BatchProblem = { variantId: string; sku: string; code: BulkRowCode; newPricePaise: number; newMrpPaise: number };

export const includeId = (variantId: string) => `include-${variantId}`;

/** Part B §8.3 reason sentence for a row code (same text in the box and in the row's result). */
export function problemText(p: Pick<BatchProblem, 'sku' | 'code' | 'newPricePaise' | 'newMrpPaise'>): string {
  const e = t.rowErrors;
  switch (p.code) {
    case 'PRICE_ABOVE_MRP':
      return e.PRICE_ABOVE_MRP(p.sku, formatPaise(p.newPricePaise), formatPaise(p.newMrpPaise));
    case 'PRICE_TOO_HIGH':
      return e.PRICE_TOO_HIGH(p.sku);
    case 'MRP_TOO_HIGH':
      return e.MRP_TOO_HIGH(p.sku);
    default:
      return e.PRICE_NOT_POSITIVE(p.sku);
  }
}

export type BatchProblemsProps = {
  kind: 'preview' | 'refused';
  problems: BatchProblem[];
  /** The box's heading (tabIndex -1), so the caller can move focus into the box. */
  headingRef?: Ref<HTMLHeadingElement>;
};

export function BatchProblems({ kind, problems, headingRef }: BatchProblemsProps) {
  if (problems.length === 0) return null;

  function focusRow(e: MouseEvent<HTMLAnchorElement>, variantId: string) {
    const target = document.getElementById(includeId(variantId));
    if (!target) return;
    e.preventDefault();
    target.scrollIntoView?.({ block: 'center' });
    target.focus();
  }

  return (
    <div role="alert" className="flex items-start gap-2 rounded-card border-2 border-error bg-error-bg p-4 text-ink-900">
      <AlertIcon width={20} height={20} className="mt-0.5 shrink-0 text-error" />
      <div className="flex min-w-0 flex-col gap-2">
        <h3 ref={headingRef} tabIndex={-1} className="font-semibold text-error focus:outline-none">
          {kind === 'preview' ? t.preview.problemsTitle(problems.length) : t.refusals.noPricesChanged}
        </h3>
        {kind === 'refused' ? <p>{t.refusals.invalidText(problems.length)}</p> : null}
        <ul className="flex list-disc flex-col gap-1 pl-6">
          {problems.map((p) => (
            <li key={p.variantId}>
              <a
                href={`#${includeId(p.variantId)}`}
                onClick={(e) => focusRow(e, p.variantId)}
                className="text-maroon-700 underline underline-offset-2 [overflow-wrap:anywhere]"
              >
                {problemText(p)}
              </a>
            </li>
          ))}
        </ul>
        <p>{t.preview.problemsFooter}</p>
      </div>
    </div>
  );
}
