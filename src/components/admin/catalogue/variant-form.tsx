'use client';
// Variant create / edit form (03a spec Part A AC-10, AC-11, AC-12, AC-34, AC-35; Part B §5, §9; A11Y-5, A11Y-18;
// D9 SKU lock). Money is typed in rupees; the server converts to paise. A locked SKU is shown as text and still
// posted (hidden) so the database decides (SKU_LOCKED).
import Link from 'next/link';
import { useActionState, useId, useState } from 'react';
import { createVariantAction, updateVariantAction } from '@/app/admin/catalogue/actions';
import type { ActionError } from '@/app/admin/_shared/action-result';
import { FormAlert } from '@/components/auth/form-alert';
import { Button, buttonBase, buttonVariants } from '@/components/ui/button';
import { ConflictAlert, type ConflictDifference } from '@/components/ui/conflict-alert';
import { ErrorSummary } from '@/components/ui/error-summary';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { discountPercent, formatPaise } from '@/lib/catalogue/money';
import { rupeesToPaise } from '@/lib/catalogue/rupees';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { AdminVariant } from '@/server/services/admin-catalogue';
import { useFocusWhenReady, useNotify, usePush } from './client-hooks';
import { SortOrderInput } from './sort-order-input';
import { UnsavedGuard } from './unsaved-guard';
import { KitUsageNotice, type KitUsageState } from './kit-usage-notice';
import { formMessage, useAdminForm } from './use-admin-form';

const t = messages.adminCatalogue;
const RUPEES = /^\d{1,7}(\.\d{1,2})?$/;

export type VariantValues = {
  sku: string;
  label: string;
  labelTa: string | null;
  price: string;
  mrp: string;
  weightGrams: number | null;
  lowStockThreshold: number;
  sortOrder: number;
};

export type VariantFormProps =
  | { mode: 'create'; productId: string; idempotencyKey: string }
  | {
      mode: 'edit';
      productId: string;
      id: string;
      updatedAt: string;
      values: VariantValues;
      skuLocked: boolean;
      /** 04a AC-16 (store_admin only): kits using this variant, as a note under the price. */
      kitUsage?: KitUsageState;
    };

const EMPTY: VariantValues = { sku: '', label: '', labelTa: null, price: '', mrp: '', weightGrams: null, lowStockThreshold: 5, sortOrder: 0 };

const paiseOf = (raw: FormDataEntryValue | string | null): number | null => {
  const s = String(raw ?? '').trim().replaceAll(',', '');
  return RUPEES.test(s) ? rupeesToPaise(s) : null;
};

export function VariantForm(props: VariantFormProps) {
  const notify = useNotify();
  const push = usePush();
  const focusWhenReady = useFocusWhenReady();
  const ids = useId();
  const editing = props.mode === 'edit';
  const listPath = `/admin/catalogue/products/${props.productId}/variants`;
  const { bindForm, ...form } = useAdminForm<VariantValues, { variant: AdminVariant; replayed: boolean }>({
    token: editing ? props.updatedAt : undefined,
    defaults: editing ? props.values : EMPTY,
    submit: (fd) => {
      fd.set('productId', props.productId);
      if (props.mode === 'edit') {
        fd.set('id', props.id);
        return updateVariantAction(null, fd);
      }
      fd.set('idempotencyKey', props.idempotencyKey);
      return createVariantAction(null, fd);
    },
    onSuccess: (data) => {
      const v = data.variant;
      notify(props.mode === 'create' ? t.variant.created(v.sku) : t.variant.saved(v.sku));
      push(listPath);
      focusWhenReady(props.mode === 'create' ? `[data-variant-toggle="${v.id}"]` : `[data-variant-edit="${v.id}"]`, listPath);
      return v.updatedAt;
    },
    clientCheck: (fd) => {
      const errors: Record<string, string> = {};
      if (String(fd.get('label') ?? '').trim() === '') errors.label = t.fields.label;
      const price = paiseOf(fd.get('price'));
      const mrp = paiseOf(fd.get('mrp'));
      if (price !== null && mrp !== null && price > mrp) {
        errors.price = t.errors.priceAboveMrp;
        errors.mrp = '';
      }
      return errors;
    },
    fieldMessages: (error: ActionError, fd): Record<string, string> =>
      error.code === 'SKU_TAKEN' ? { sku: t.variant.skuTaken(String(fd.get('sku') ?? '').trim().toUpperCase()) } : {},
  });
  // A11Y-18 / C14 without JavaScript: the same server action as a plain form post (React progressive
  // enhancement). With JavaScript, onSubmit prevents the default, so this action is never dispatched.
  const [noJs, noJsAction] = useActionState(props.mode === 'edit' ? updateVariantAction : createVariantAction, null);
  const noJsErrors: Record<string, string> =
    noJs && !noJs.ok && noJs.error.fieldErrors
      ? Object.fromEntries(Object.entries(noJs.error.fieldErrors).map(([k, v]) => [k, v[0] ?? '']))
      : {};
  const noJsFormError = noJs && !noJs.ok && Object.keys(noJsErrors).length === 0 ? formMessage(noJs.error) : null;
  const values = form.defaults;
  const [sku, setSku] = useState(values.sku);
  const [preview, setPreview] = useState('');
  const e = Object.keys(form.fieldErrors).length > 0 ? form.fieldErrors : noJsErrors;
  const skuLocked = props.mode === 'edit' && props.skuLocked;

  function updatePreview(ev: { currentTarget: { form: HTMLFormElement | null } }) {
    const formEl = ev.currentTarget.form;
    if (!formEl) return;
    const fd = new FormData(formEl);
    const price = paiseOf(fd.get('price'));
    const mrp = paiseOf(fd.get('mrp'));
    if (price === null || mrp === null || price <= 0) {
      setPreview('');
      return;
    }
    const pct = discountPercent(price, mrp);
    setPreview(pct ? t.variant.preview(formatPaise(price), formatPaise(mrp), pct) : t.variant.previewNoDiscount(formatPaise(price)));
  }

  const differences = (): ConflictDifference[] => {
    if (!form.conflict) return [];
    const mine = form.lastValues;
    const theirs = form.conflict.current;
    const out: ConflictDifference[] = [];
    const money = (s: string) => {
      const p = paiseOf(s);
      return p === null ? s : formatPaise(p);
    };
    const pairs: [string, string, string][] = [
      [t.variant.priceLabel.replace(/\s*\(₹\)$/, ''), money(theirs.price), money(String(mine?.get('price') ?? ''))],
      [t.variant.mrpLabel.replace(/\s*\(₹\)$/, ''), money(theirs.mrp), money(String(mine?.get('mrp') ?? ''))],
      [t.variant.labelLabel, theirs.label, String(mine?.get('label') ?? '')],
      [t.variant.skuLabel, theirs.sku, String(mine?.get('sku') ?? '')],
    ];
    for (const [label, a, b] of pairs) if (a !== b) out.push({ label, theirs: a, yours: b });
    return out;
  };

  const summary = Object.entries(e)
    .filter(([, message]) => message)
    .map(([field, message]) => ({ fieldId: `${ids}-${field}`, message }));

  return (
    <div className="flex max-w-[640px] flex-col gap-4">
      <UnsavedGuard dirty={form.dirty} />
      {form.conflict ? (
        <ConflictAlert
          entity="variant"
          updatedBy={form.conflict.updatedBy}
          updatedAt={form.conflict.updatedAt}
          differences={differences()}
          onLoadTheirs={() => {
            if (form.conflict) setSku(form.conflict.current.sku);
            form.loadTheirs(() => document.querySelector<HTMLElement>('[data-page-heading]')?.focus());
          }}
          onSaveMine={form.saveMine}
        />
      ) : null}
      {form.formError || noJsFormError ? <FormAlert message={(form.formError ?? noJsFormError) as string} /> : null}
      {noJs?.ok ? (
        <p role="status" className="text-body font-semibold text-success">
          {editing ? t.variant.saved(noJs.data.variant.sku) : t.variant.created(noJs.data.variant.sku)}{' '}
          <Link href={listPath} className="text-maroon-700 underline underline-offset-2">
            {t.nav.variants}
          </Link>
        </p>
      ) : null}
      <ErrorSummary errors={summary} />
      <form
        key={form.formKey}
        ref={bindForm}
        noValidate
        action={noJsAction}
        onSubmit={form.onSubmit}
        onChange={form.markDirty}
        className="flex flex-col gap-4"
      >
        <input type="hidden" name="productId" value={props.productId} />
        {props.mode === 'edit' ? (
          <>
            <input type="hidden" name="id" value={props.id} />
            <input type="hidden" name="expectedUpdatedAt" value={props.updatedAt} />
          </>
        ) : (
          <input type="hidden" name="idempotencyKey" value={props.idempotencyKey} />
        )}
        {skuLocked ? (
          <div className="flex flex-col gap-1">
            <p className="text-body font-medium text-ink-900">{t.variant.skuLabel}</p>
            <p className="font-mono text-ink-900">{values.sku}</p>
            <p className="text-small text-ink-600">{t.errors.skuLocked}</p>
            <input type="hidden" name="sku" value={values.sku} />
            {e.sku ? (
              <p role="alert" className="text-small font-medium text-error">
                {e.sku}
              </p>
            ) : null}
          </div>
        ) : (
          <Input
            id={`${ids}-sku`}
            name="sku"
            label={t.variant.skuLabel}
            helper={t.variant.skuHelper}
            required
            maxLength={40}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            value={sku}
            onChange={(ev) => setSku(ev.target.value.toUpperCase())}
            error={e.sku}
          />
        )}
        <Input id={`${ids}-label`} name="label" label={t.variant.labelLabel} helper={t.variant.labelHelper} required maxLength={60} defaultValue={values.label} error={e.label} />
        <Input id={`${ids}-labelTa`} name="labelTa" label={t.variant.labelTaLabel} helper={t.tamilHelper} lang="ta" maxLength={60} defaultValue={values.labelTa ?? ''} error={e.labelTa} />
        <MoneyInput
          id={`${ids}-price`}
          name="price"
          label={t.variant.priceLabel}
          helper={t.variant.priceHelper}
          required
          defaultValue={values.price}
          error={e.price || undefined}
          aria-invalid={e.price !== undefined ? true : undefined}
          onBlur={updatePreview}
        />
        {props.mode === 'edit' && props.kitUsage ? <KitUsageNotice usage={props.kitUsage} /> : null}
        <MoneyInput
          id={`${ids}-mrp`}
          name="mrp"
          label={t.variant.mrpLabel}
          helper={t.variant.mrpHelper}
          required
          defaultValue={values.mrp}
          error={e.mrp || undefined}
          aria-invalid={e.mrp !== undefined ? true : undefined}
          onBlur={updatePreview}
        />
        <p aria-live="polite" className="text-small text-ink-900">
          {preview}
        </p>
        <Input
          id={`${ids}-weightGrams`}
          name="weightGrams"
          label={t.variant.weightLabel}
          inputMode="numeric"
          defaultValue={values.weightGrams === null ? '' : String(values.weightGrams)}
          error={e.weightGrams}
        />
        <Input
          id={`${ids}-lowStockThreshold`}
          name="lowStockThreshold"
          label={t.variant.lowStockLabel}
          helper={t.variant.lowStockHelper}
          inputMode="numeric"
          defaultValue={String(values.lowStockThreshold)}
          error={e.lowStockThreshold}
        />
        <SortOrderInput defaultValue={values.sortOrder} error={e.sortOrder} />
        <p className="text-small text-ink-600">{t.variant.auditNote}</p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button data-save-button="" type="submit" loading={form.pending} loadingText={t.saving} className="max-sm:w-full">
            {editing ? t.saveChanges : t.variant.create}
          </Button>
          <Link href={listPath} className={cn(buttonBase, buttonVariants.ghost, 'max-sm:w-full')}>
            {t.cancel}
          </Link>
        </div>
      </form>
    </div>
  );
}
