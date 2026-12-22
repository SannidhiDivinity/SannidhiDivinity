'use client';
// Product create / edit form (03a spec Part A AC-6, AC-7, AC-34; Part B §4, §9; A11Y-4, A11Y-5, A11Y-6, A11Y-19).
import Link from 'next/link';
import { useId, useState } from 'react';
import { createProductAction, updateProductAction } from '@/app/admin/catalogue/actions';
import { FormAlert } from '@/components/auth/form-alert';
import { Button, buttonBase, buttonVariants } from '@/components/ui/button';
import { ConflictAlert, type ConflictDifference } from '@/components/ui/conflict-alert';
import { ErrorSummary } from '@/components/ui/error-summary';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { AdminProduct } from '@/server/services/admin-catalogue';
import { useFocusWhenReady, useNotify, usePush } from './client-hooks';
import { SlugInput } from './slug-input';
import { SortOrderInput } from './sort-order-input';
import { SpecListEditor } from './spec-list-editor';
import { UnsavedGuard } from './unsaved-guard';
import { useAdminForm } from './use-admin-form';

const t = messages.adminCatalogue;

export type ProductValues = {
  categoryId: string;
  name: string;
  nameTa: string | null;
  slug: string;
  description: string | null;
  specifications: { label: string; value: string }[];
  sortOrder: number;
};

/** A category choice: `hidden` = it or its parent is inactive (the product would stay off the shop). */
export type CategoryChoice = { id: string; label: string; hidden: boolean };

export type ProductFormProps =
  | { mode: 'create'; idempotencyKey: string; categories: CategoryChoice[] }
  | { mode: 'edit'; id: string; updatedAt: string; values: ProductValues; isActive: boolean; categories: CategoryChoice[] };

const EMPTY: ProductValues = { categoryId: '', name: '', nameTa: null, slug: '', description: null, specifications: [], sortOrder: 0 };

export function ProductForm(props: ProductFormProps) {
  const notify = useNotify();
  const push = usePush();
  const focusWhenReady = useFocusWhenReady();
  const ids = useId();
  const editing = props.mode === 'edit';
  const { bindForm, ...form } = useAdminForm<ProductValues, { product: AdminProduct; replayed: boolean }>({
    token: editing ? props.updatedAt : undefined,
    defaults: editing ? props.values : EMPTY,
    submit: (fd) => {
      if (props.mode === 'edit') {
        fd.set('id', props.id);
        return updateProductAction(null, fd);
      }
      fd.set('idempotencyKey', props.idempotencyKey);
      return createProductAction(null, fd);
    },
    onSuccess: (data) => {
      if (props.mode === 'create') {
        notify(t.product.created);
        const path = `/admin/catalogue/products/${data.product.id}/variants`;
        push(path);
        focusWhenReady('[data-page-heading]', path);
        return;
      }
      notify(t.changesSaved);
      focusWhenReady('[data-save-button]');
      return data.product.updatedAt;
    },
    clientCheck: (fd) => {
      const errors: Record<string, string> = {};
      if (String(fd.get('name') ?? '').trim() === '') errors.name = t.fields.name;
      if (String(fd.get('categoryId') ?? '') === '') errors.categoryId = t.fields.categoryId;
      return errors;
    },
  });
  const values = form.defaults;
  const [name, setName] = useState(values.name);
  const [categoryId, setCategoryId] = useState(values.categoryId);
  const e = form.fieldErrors;
  const chosen = props.categories.find((c) => c.id === categoryId);

  const differences = (): ConflictDifference[] => {
    if (!form.conflict) return [];
    const mine = form.lastValues;
    const theirs = form.conflict.current;
    const out: ConflictDifference[] = [];
    const pairs: [string, string, string][] = [
      [t.product.nameLabel, theirs.name, String(mine?.get('name') ?? '')],
      [t.slugLabel, theirs.slug, String(mine?.get('slug') ?? '')],
      [t.product.descriptionLabel, theirs.description ?? '', String(mine?.get('description') ?? '')],
    ];
    for (const [label, a, b] of pairs) if (a !== b) out.push({ label, theirs: a, yours: b });
    return out;
  };

  const summary = Object.entries(e).map(([field, message]) => ({ fieldId: `${ids}-${field}`, message }));

  return (
    <div className="flex max-w-[640px] flex-col gap-4">
      <UnsavedGuard dirty={form.dirty} />
      {form.conflict ? (
        <ConflictAlert
          entity="product"
          updatedBy={form.conflict.updatedBy}
          updatedAt={form.conflict.updatedAt}
          differences={differences()}
          onLoadTheirs={() => {
            if (form.conflict) {
              setName(form.conflict.current.name);
              setCategoryId(form.conflict.current.categoryId);
            }
            form.loadTheirs(() => document.querySelector<HTMLElement>('[data-page-heading]')?.focus());
          }}
          onSaveMine={form.saveMine}
        />
      ) : null}
      {form.formError ? <FormAlert message={form.formError} /> : null}
      <ErrorSummary errors={summary} />
      <form key={form.formKey} ref={bindForm} noValidate onSubmit={form.onSubmit} onChange={form.markDirty} className="flex flex-col gap-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <Input
            id={`${ids}-name`}
            name="name"
            label={t.product.nameLabel}
            required
            maxLength={120}
            value={name}
            onChange={(ev) => setName(ev.target.value)}
            error={e.name}
          />
          <Input id={`${ids}-nameTa`} name="nameTa" label={t.product.nameTaLabel} helper={t.tamilHelper} lang="ta" maxLength={120} defaultValue={values.nameTa ?? ''} error={e.nameTa} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <SlugInput
            id={`${ids}-slug`}
            label={t.slugLabel}
            pathPrefix="/products/"
            source={name}
            defaultValue={values.slug || undefined}
            showLiveWarning={props.mode === 'edit' && props.isActive}
            error={e.slug}
          />
          <Select
            id={`${ids}-categoryId`}
            name="categoryId"
            label={t.product.categoryLabel}
            required
            value={categoryId}
            onChange={(ev) => setCategoryId(ev.target.value)}
            helper={chosen?.hidden ? t.product.inactiveCategoryWarning : undefined}
            error={e.categoryId}
          >
            <option value="">{t.product.chooseCategory}</option>
            {props.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </div>
        <Textarea
          id={`${ids}-description`}
          name="description"
          label={t.product.descriptionLabel}
          helper={t.product.descriptionHelper}
          rows={6}
          maxLength={5000}
          defaultValue={values.description ?? ''}
          error={e.description}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="text-body font-medium text-ink-900">{t.product.specificationsLabel}</legend>
          <p className="text-small text-ink-600">{t.product.specificationsHelper}</p>
          <SpecListEditor defaultValue={values.specifications} error={e.specifications} />
        </fieldset>
        <SortOrderInput defaultValue={values.sortOrder} error={e.sortOrder} />
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button data-save-button="" type="submit" loading={form.pending} loadingText={t.saving} className="max-sm:w-full">
            {editing ? t.saveChanges : t.product.create}
          </Button>
          <Link href={editing ? `/admin/catalogue/products/${props.id}` : '/admin/catalogue'} className={cn(buttonBase, buttonVariants.ghost, 'max-sm:w-full')}>
            {t.cancel}
          </Link>
        </div>
      </form>
    </div>
  );
}
