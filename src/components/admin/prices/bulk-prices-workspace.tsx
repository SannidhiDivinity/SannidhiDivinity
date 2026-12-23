'use client';
// The three sections of /admin/catalogue/prices (03b spec Part B §8; Part A AC-17, FR-4; A11Y-12, A11Y-16).
// Step 1 selection (GET form, result line from the page's one read), step 2 the rule
// (PriceRuleForm), step 3 "Preview" (PricePreview, or the preview-time state). Holds the client-only state the
// sections share: `stale` (any step 1 or step 2 field edited after the preview was built, Part B §8.3) and whether
// the preview was applied (the result replaces step 2). With JavaScript both GET forms navigate client-side in a
// transition (no full reload, so the unsaved-preview guard's beforeunload prompt never fires for a new preview) and
// show the rule form's busy label meanwhile; without it they are plain GET forms. The page keys this component by the URL
// state, so every new selection or rule starts fresh and the conflict refresh (router.refresh) keeps ticks.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState, useTransition } from 'react';
import { filterFormHref } from '@/components/admin/catalogue/busy-region';
import { FormAlert } from '@/components/auth/form-alert';
import { Button, buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { AlertIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { BulkPriceFilter, BulkPriceRule } from '@/lib/validation/admin-stock';
import type { BulkPreviewRow } from '@/server/services/admin-pricing';
import { PricePreview } from './price-preview';
import { PriceRuleForm, RULE_FORM_ID } from './price-rule-form';

const t = messages.adminCatalogue.bulkPrice;
const sel = t.selection;
const SELECTION_FORM_ID = 'bulk-price-selection';

export type SelectionState =
  | { kind: 'none' }
  | { kind: 'ok'; count: number; names: string[] }
  | { kind: 'tooMany'; count: number }
  | { kind: 'empty' }
  | { kind: 'error' };

export type PreviewState =
  | { kind: 'none' }
  | { kind: 'ok'; rows: BulkPreviewRow[]; rule: BulkPriceRule; idempotencyKey: string }
  | { kind: 'tooMany'; count: number }
  | { kind: 'empty' }
  | { kind: 'error' };

export type BulkPricesWorkspaceProps = {
  filter: BulkPriceFilter;
  raw: { mode?: string; direction?: string; value?: string; mrp?: string };
  ruleErrors: Partial<Record<'mode' | 'direction' | 'value' | 'applyToMrp', string>>;
  categories: { id: string; label: string }[];
  selection: SelectionState;
  preview: PreviewState;
};

function StepHeading({ id, step, title }: { id: string; step: number; title: string }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-small text-ink-600">{t.steps.stepOf(step)}</p>
      <h2 id={id} className="font-serif text-h2 font-bold text-ink-900 lg:text-h2-lg">
        {title}
      </h2>
    </div>
  );
}

function SelectionResult({ selection }: { selection: SelectionState }) {
  switch (selection.kind) {
    case 'ok':
      return (
        <div role="status" className="flex flex-col gap-1 text-ink-900">
          <p className="font-semibold">{sel.matches(selection.count)}</p>
          {selection.names.length > 0 ? <p className="[overflow-wrap:anywhere]">{sel.including(selection.names.join(', '))}</p> : null}
        </div>
      );
    case 'tooMany':
      return (
        <div role="status" className="flex flex-col gap-1 text-ink-900">
          <p className="font-semibold">{sel.matches(selection.count)}</p>
          <p className="flex items-start gap-2">
            <AlertIcon width={18} height={18} className="mt-0.5 shrink-0 text-error" />
            <span>{sel.over500}</span>
          </p>
        </div>
      );
    case 'empty':
      return (
        <EmptyState
          headingLevel={3}
          title={sel.noMatchTitle}
          text={sel.noMatchText}
          className="items-start text-left"
          action={
            <Link href="/admin/catalogue/prices" className={cn(buttonBase, buttonVariants.secondary)}>
              {sel.clearSearch}
            </Link>
          }
        />
      );
    case 'error':
      return <FormAlert message={t.errors.previewFailed} />;
    default:
      return null;
  }
}

export function BulkPricesWorkspace({ filter, raw, ruleErrors, categories, selection, preview }: BulkPricesWorkspaceProps) {
  const router = useRouter();
  const base = useId();
  const [stale, setStale] = useState(false);
  const [applied, setApplied] = useState(false);
  const [busy, startTransition] = useTransition();
  const hasPreview = preview.kind === 'ok';

  // Both GET forms: navigate client-side unless a submit handler (rule validation) already prevented it.
  useEffect(() => {
    const forms = [SELECTION_FORM_ID, RULE_FORM_ID].map((id) => document.getElementById(id)).filter((f): f is HTMLFormElement => f instanceof HTMLFormElement);
    const onSubmit = (e: Event) => {
      const form = e.currentTarget;
      if (e.defaultPrevented || !(form instanceof HTMLFormElement)) return;
      e.preventDefault();
      const href = filterFormHref(form);
      startTransition(() => router.push(href, { scroll: false }));
    };
    for (const form of forms) form.addEventListener('submit', onSubmit);
    return () => {
      for (const form of forms) form.removeEventListener('submit', onSubmit);
    };
  }, [router, applied]);

  const markStale = () => {
    if (hasPreview) setStale(true);
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-8 lg:grid lg:grid-cols-2 lg:items-start lg:gap-10">
        <section aria-labelledby={`${base}-s1`} className="flex flex-col gap-4">
          <StepHeading id={`${base}-s1`} step={1} title={t.steps.chooseVariants} />
          <form
            id={SELECTION_FORM_ID}
            method="get"
            action="/admin/catalogue/prices"
            role="search"
            aria-label={sel.formLabel}
            onChange={markStale}
            className="flex flex-col gap-4"
          >
            <Input type="search" name="q" label={sel.search} helper={sel.searchHelper} defaultValue={filter.q ?? ''} enterKeyHint="search" maxLength={100} />
            <Select name="category" label={sel.category} helper={sel.includesSub} defaultValue={filter.category ?? ''}>
              <option value="">{sel.allCategories}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
            <Select name="status" label={sel.variantStatus} defaultValue={filter.status ?? ''}>
              <option value="">{sel.allVariants}</option>
              <option value="active">{sel.activeOnly}</option>
              <option value="inactive">{sel.inactiveOnly}</option>
            </Select>
            <Button type="submit" variant="secondary" className="max-sm:w-full sm:self-start">
              {sel.findVariants}
            </Button>
          </form>
          <SelectionResult selection={selection} />
        </section>

        {applied ? null : (
          <section aria-labelledby={`${base}-s2`} className="flex flex-col gap-4">
            <StepHeading id={`${base}-s2`} step={2} title={t.steps.chooseChange} />
            <PriceRuleForm filter={filter} raw={raw} errors={ruleErrors} onEdit={markStale} busy={busy} />
          </section>
        )}
      </div>

      {preview.kind === 'ok' ? (
        <section aria-label={t.steps.preview} aria-busy={busy ? 'true' : undefined} className="flex flex-col gap-2">
          {applied ? null : <p className="text-small text-ink-600">{t.steps.stepOf(3)}</p>}
          {/* Busy: aria-busy, a static 2 px gold bar and "Loading"; never opacity on text (contrast kept, A11Y-1). */}
          {busy ? <div aria-hidden="true" className="h-0.5 w-full rounded-full bg-gold-400" /> : null}
          {busy ? <p className="font-semibold text-ink-900">{messages.common.loading}</p> : null}
          <PricePreview
            rows={preview.rows}
            rule={preview.rule}
            filter={filter}
            idempotencyKey={preview.idempotencyKey}
            stale={stale}
            onApplied={() => setApplied(true)}
          />
        </section>
      ) : preview.kind === 'tooMany' ? (
        <FormAlert message={sel.overLimit(preview.count)} />
      ) : preview.kind === 'empty' ? (
        <FormAlert message={t.errors.noMatch} />
      ) : preview.kind === 'error' ? (
        <FormAlert message={t.errors.previewFailed} />
      ) : null}
    </div>
  );
}
