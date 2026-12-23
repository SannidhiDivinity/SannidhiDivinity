'use client';
// Pooja create / edit form (04a spec Part A AC-2, FR-3, FR-4, FR-5; Part B §12, §9 states, §15; A11Y-15, A11Y-19).
// Built like the 03a CategoryForm on the shared useAdminForm (token, conflict, field errors, key kept on refusal).
import Link from 'next/link';
import { useId, useState } from 'react';
import { createPoojaAction, updatePoojaAction } from '@/app/admin/kits/actions';
import { useFocusWhenReady, useNotify, usePush } from '@/components/admin/catalogue/client-hooks';
import { SlugInput } from '@/components/admin/catalogue/slug-input';
import { SortOrderInput } from '@/components/admin/catalogue/sort-order-input';
import { UnsavedGuard } from '@/components/admin/catalogue/unsaved-guard';
import { useAdminForm } from '@/components/admin/catalogue/use-admin-form';
import { FormAlert } from '@/components/auth/form-alert';
import { Button, buttonBase, buttonVariants } from '@/components/ui/button';
import { ConflictAlert, type ConflictDifference } from '@/components/ui/conflict-alert';
import { ErrorSummary } from '@/components/ui/error-summary';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

const k = messages.adminKits;
const c = messages.adminCatalogue;

export type PoojaValues = { poojaTypeId: string | null; name: string; nameTa: string | null; slug: string; description: string | null; sortOrder: number };
type TypeOption = { id: string; name: string; isActive: boolean };

export type PoojaFormProps =
  | { mode: 'create'; idempotencyKey: string; types: TypeOption[] }
  | { mode: 'edit'; id: string; updatedAt: string; values: PoojaValues; types: TypeOption[] };

const EMPTY: PoojaValues = { poojaTypeId: null, name: '', nameTa: null, slug: '', description: null, sortOrder: 0 };

type Saved = { pooja: { id: string; updatedAt: string }; replayed: boolean };

export function PoojaForm(props: PoojaFormProps) {
  const notify = useNotify();
  const push = usePush();
  const focusWhenReady = useFocusWhenReady();
  const ids = useId();
  const editing = props.mode === 'edit';
  const { bindForm, ...form } = useAdminForm<PoojaValues, Saved>({
    token: editing ? props.updatedAt : undefined,
    defaults: editing ? props.values : EMPTY,
    submit: (fd) => {
      if (props.mode === 'edit') {
        fd.set('id', props.id);
        return updatePoojaAction(null, fd);
      }
      fd.set('idempotencyKey', props.idempotencyKey);
      return createPoojaAction(null, fd);
    },
    onSuccess: (data) => {
      if (props.mode === 'create') {
        if (!data?.pooja) return;
        notify(k.pooja.created);
        const path = `/admin/kits/poojas/${data.pooja.id}`;
        push(path);
        focusWhenReady('[data-page-heading]', path);
        return;
      }
      notify(c.changesSaved);
      focusWhenReady('[data-save-button]');
      return data?.pooja?.updatedAt;
    },
    clientCheck: (fd) => (String(fd.get('name') ?? '').trim() === '' ? { name: c.fields.name } : null),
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
    if (theirs.name !== yourName) out.push({ label: k.pooja.poojaName, theirs: theirs.name, yours: yourName });
    const yourSlug = String(mine?.get('slug') ?? '');
    if (theirs.slug !== yourSlug) out.push({ label: k.kit.slug, theirs: theirs.slug, yours: yourSlug });
    return out;
  };

  const summary = Object.entries(e).map(([field, message]) => ({ fieldId: `${ids}-${field}`, message }));

  return (
    <div className="flex max-w-[640px] flex-col gap-4">
      <UnsavedGuard dirty={form.dirty} />
      {form.conflict ? (
        <ConflictAlert
          entity="pooja"
          updatedBy={form.conflict.updatedBy ?? null}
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
      <form key={form.formKey} ref={bindForm} noValidate onSubmit={form.onSubmit} onChange={form.markDirty} className="flex flex-col gap-4">
        <Input
          id={`${ids}-name`}
          name="name"
          label={k.pooja.poojaName}
          required
          maxLength={120}
          value={name}
          onChange={(ev) => setName(ev.target.value)}
          error={e.name}
        />
        <Input id={`${ids}-nameTa`} name="nameTa" label={k.kit.tamilName} helper={c.tamilHelper} lang="ta" maxLength={120} defaultValue={values.nameTa ?? ''} error={e.nameTa} />
        <SlugInput id={`${ids}-slug`} label={k.kit.slug} pathPrefix="/poojas/" source={name} defaultValue={values.slug || undefined} error={e.slug} />
        <div className="flex flex-col gap-2">
          <Select id={`${ids}-poojaTypeId`} name="poojaTypeId" label={k.pooja.poojaType} defaultValue={values.poojaTypeId ?? ''} error={e.poojaTypeId}>
            <option value="">{k.kit.none}</option>
            {props.types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.isActive ? t.name : k.list.inactiveOption(t.name)}
              </option>
            ))}
          </Select>
          <Link href="/admin/kits/types" className="inline-flex min-h-11 items-center self-start font-medium text-maroon-700 underline underline-offset-2">
            {k.pooja.manageTypes}
          </Link>
        </div>
        <Textarea
          id={`${ids}-description`}
          name="description"
          label={k.kit.description}
          maxLength={2000}
          rows={4}
          defaultValue={values.description ?? ''}
          error={e.description ? k.kit.descriptionLong : undefined}
        />
        <SortOrderInput defaultValue={values.sortOrder} error={e.sortOrder} />
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button data-save-button="" type="submit" loading={form.pending} loadingText={c.saving} className="max-sm:w-full">
            {editing ? k.kit.saveChanges : k.pooja.createPooja}
          </Button>
          <Link href="/admin/kits/poojas" className={cn(buttonBase, buttonVariants.ghost, 'max-sm:w-full')}>
            {k.kit.cancel}
          </Link>
        </div>
      </form>
    </div>
  );
}
