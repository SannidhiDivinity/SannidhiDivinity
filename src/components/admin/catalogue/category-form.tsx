'use client';
// Category create / edit form (03a spec Part A AC-2, AC-3, AC-34; Part B §12, §9; A11Y-4, A11Y-5).
import Link from 'next/link';
import { useId, useState } from 'react';
import { createCategoryAction, updateCategoryAction } from '@/app/admin/catalogue/actions';
import { FormAlert } from '@/components/auth/form-alert';
import { Button, buttonBase, buttonVariants } from '@/components/ui/button';
import { ConflictAlert, type ConflictDifference } from '@/components/ui/conflict-alert';
import { ErrorSummary } from '@/components/ui/error-summary';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { AdminCategory } from '@/server/services/admin-catalogue';
import { useFocusWhenReady, useNotify, usePush } from './client-hooks';
import { SlugInput } from './slug-input';
import { SortOrderInput } from './sort-order-input';
import { UnsavedGuard } from './unsaved-guard';
import { useAdminForm } from './use-admin-form';

const t = messages.adminCatalogue;

export type CategoryValues = { name: string; nameTa: string | null; slug: string; parentId: string | null; sortOrder: number };

export type CategoryFormProps =
  | { mode: 'create'; idempotencyKey: string; parents: { id: string; name: string }[] }
  | {
      mode: 'edit';
      id: string;
      updatedAt: string;
      values: CategoryValues;
      parents: { id: string; name: string }[];
      hasChildren: boolean;
    };

const EMPTY: CategoryValues = { name: '', nameTa: null, slug: '', parentId: null, sortOrder: 0 };

export function CategoryForm(props: CategoryFormProps) {
  const notify = useNotify();
  const push = usePush();
  const focusWhenReady = useFocusWhenReady();
  const ids = useId();
  const editing = props.mode === 'edit';
  const { bindForm, ...form } = useAdminForm<CategoryValues, { category: AdminCategory; replayed: boolean }>({
    token: editing ? props.updatedAt : undefined,
    defaults: editing ? props.values : EMPTY,
    submit: (fd) => {
      if (props.mode === 'edit') {
        fd.set('id', props.id);
        return updateCategoryAction(null, fd);
      }
      fd.set('idempotencyKey', props.idempotencyKey);
      return createCategoryAction(null, fd);
    },
    onSuccess: (data) => {
      if (props.mode === 'create') {
        notify(t.category.created);
        const path = `/admin/catalogue/categories/${data.category.id}`;
        push(path);
        focusWhenReady('[data-page-heading]', path);
        return;
      }
      notify(t.changesSaved);
      focusWhenReady('[data-save-button]');
      return data.category.updatedAt;
    },
    clientCheck: (fd) => (String(fd.get('name') ?? '').trim() === '' ? { name: t.fields.name } : null),
  });
  const [name, setName] = useState(form.defaults.name);
  const e = form.fieldErrors;
  const values = form.defaults;

  const differences = (): ConflictDifference[] => {
    if (!form.conflict) return [];
    const mine = form.lastValues;
    const theirs = form.conflict.current;
    const out: ConflictDifference[] = [];
    const yourName = String(mine?.get('name') ?? '');
    if (theirs.name !== yourName) out.push({ label: t.category.nameLabel, theirs: theirs.name, yours: yourName });
    const yourSlug = String(mine?.get('slug') ?? '');
    if (theirs.slug !== yourSlug) out.push({ label: t.slugLabel, theirs: theirs.slug, yours: yourSlug });
    return out;
  };

  const summary = Object.entries(e).map(([field, message]) => ({ fieldId: `${ids}-${field}`, message }));

  return (
    <div className="flex max-w-[640px] flex-col gap-4">
      <UnsavedGuard dirty={form.dirty} />
      {form.conflict ? (
        <ConflictAlert
          entity="category"
          updatedBy={form.conflict.updatedBy}
          updatedAt={form.conflict.updatedAt}
          differences={differences()}
          onLoadTheirs={() => {
            if (form.conflict) setName(form.conflict.current.name);
            form.loadTheirs(() => document.querySelector<HTMLElement>('[data-page-heading]')?.focus());
          }}
          onSaveMine={form.saveMine}
        />
      ) : null}
      {form.formError ? <FormAlert message={form.formError} /> : null}
      <ErrorSummary errors={summary} />
      <form
        key={form.formKey}
        ref={bindForm}
        noValidate
        onSubmit={form.onSubmit}
        onChange={form.markDirty}
        className="flex flex-col gap-4"
      >
        <Input
          id={`${ids}-name`}
          name="name"
          label={t.category.nameLabel}
          required
          maxLength={80}
          value={name}
          onChange={(ev) => setName(ev.target.value)}
          error={e.name}
        />
        <Input id={`${ids}-nameTa`} name="nameTa" label={t.category.nameTaLabel} helper={t.tamilHelper} lang="ta" maxLength={80} defaultValue={values.nameTa ?? ''} error={e.nameTa} />
        <SlugInput id={`${ids}-slug`} label={t.slugLabel} pathPrefix="/shop/" source={name} defaultValue={values.slug || undefined} error={e.slug} />
        <Select
          id={`${ids}-parentId`}
          name="parentId"
          label={t.category.parentLabel}
          defaultValue={values.parentId ?? ''}
          disabled={editing && props.hasChildren}
          helper={editing && props.hasChildren ? t.category.hasChildren : undefined}
          error={e.parentId}
        >
          <option value="">{t.category.noParent}</option>
          {props.parents.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <SortOrderInput defaultValue={values.sortOrder} error={e.sortOrder} />
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button data-save-button="" type="submit" loading={form.pending} loadingText={t.saving} className="max-sm:w-full">
            {editing ? t.saveChanges : t.category.create}
          </Button>
          <Link href="/admin/catalogue/categories" className={cn(buttonBase, buttonVariants.ghost, 'max-sm:w-full')}>
            {t.cancel}
          </Link>
        </div>
      </form>
    </div>
  );
}
