'use client';
// Kit create / edit form (04a spec Part A AC-3, FR-3, FR-4, FR-5; Part B §9 create form, "Kit details", states, §15).
// Built like the 03a CategoryForm on the shared useAdminForm. On edit it also sets "Shown first" (defaultTierId),
// listing the kit's active tiers only; the database checks the choice (KIT_DEFAULT_TIER_INVALID).
import Link from 'next/link';
import { useId, useState } from 'react';
import { createKitAction, updateKitAction } from '@/app/admin/kits/actions';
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

const k = messages.adminKits.kit;
const c = messages.adminCatalogue;

export type KitValues = {
  poojaId: string | null;
  name: string;
  nameTa: string | null;
  slug: string;
  description: string | null;
  sortOrder: number;
  defaultTierId: string | null;
};
type PoojaOption = { id: string; name: string; isActive: boolean };
type TierOption = { id: string; name: string };

export type KitFormProps =
  | { mode: 'create'; idempotencyKey: string; poojas: PoojaOption[] }
  | { mode: 'edit'; id: string; updatedAt: string; isActive: boolean; values: KitValues; poojas: PoojaOption[]; activeTiers: TierOption[] };

const EMPTY: KitValues = { poojaId: null, name: '', nameTa: null, slug: '', description: null, sortOrder: 0, defaultTierId: null };

type Saved = { kit: { id: string; updatedAt: string }; replayed: boolean };

export function KitForm(props: KitFormProps) {
  const notify = useNotify();
  const push = usePush();
  const focusWhenReady = useFocusWhenReady();
  const ids = useId();
  const editing = props.mode === 'edit';
  const { bindForm, ...form } = useAdminForm<KitValues, Saved>({
    token: editing ? props.updatedAt : undefined,
    defaults: editing ? props.values : EMPTY,
    submit: (fd) => {
      if (props.mode === 'edit') {
        fd.set('id', props.id);
        return updateKitAction(null, fd);
      }
      fd.set('idempotencyKey', props.idempotencyKey);
      return createKitAction(null, fd);
    },
    onSuccess: (data) => {
      if (!data?.kit) return;
      if (props.mode === 'create') {
        notify(k.created);
        const path = `/admin/kits/${data.kit.id}`;
        push(path);
        // Part B §9: after create, focus the "Add tier" control on the new kit page.
        focusWhenReady('[data-add-tier]', path);
        return;
      }
      notify(c.changesSaved);
      focusWhenReady('[data-save-button]');
      return data.kit.updatedAt;
    },
    clientCheck: (fd) => (String(fd.get('name') ?? '').trim() === '' ? { name: k.enterName } : null),
  });
  const values = form.defaults;
  const [name, setName] = useState(values.name);
  const [poojaId, setPoojaId] = useState(values.poojaId ?? '');
  const e = form.fieldErrors;
  const chosenPooja = props.poojas.find((p) => p.id === poojaId);

  const differences = (): ConflictDifference[] => {
    if (!form.conflict) return [];
    const mine = form.lastValues;
    const theirs = form.conflict.current;
    const out: ConflictDifference[] = [];
    const yourName = String(mine?.get('name') ?? '');
    if (theirs.name !== yourName) out.push({ label: k.kitName, theirs: theirs.name, yours: yourName });
    const yourSlug = String(mine?.get('slug') ?? '');
    if (theirs.slug !== yourSlug) out.push({ label: k.slug, theirs: theirs.slug, yours: yourSlug });
    return out;
  };

  const summary = Object.entries(e).map(([field, message]) => ({ fieldId: `${ids}-${field}`, message }));

  return (
    <div className="flex max-w-[640px] flex-col gap-4">
      <UnsavedGuard dirty={form.dirty} />
      {form.conflict ? (
        <ConflictAlert
          entity="kit"
          updatedBy={form.conflict.updatedBy ?? null}
          updatedAt={form.conflict.updatedAt}
          differences={differences()}
          onLoadTheirs={() => {
            if (form.conflict) {
              setName(form.conflict.current.name);
              setPoojaId(form.conflict.current.poojaId ?? '');
            }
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
          label={k.kitName}
          required
          maxLength={120}
          value={name}
          onChange={(ev) => setName(ev.target.value)}
          error={e.name}
        />
        <Input id={`${ids}-nameTa`} name="nameTa" label={k.tamilName} helper={c.tamilHelper} lang="ta" maxLength={120} defaultValue={values.nameTa ?? ''} error={e.nameTa} />
        <SlugInput
          id={`${ids}-slug`}
          label={k.slug}
          pathPrefix="/kits/"
          source={name}
          defaultValue={values.slug || undefined}
          showLiveWarning={editing && props.isActive}
          error={e.slug}
        />
        <Select
          id={`${ids}-poojaId`}
          name="poojaId"
          label={k.poojaOptional}
          value={poojaId}
          onChange={(ev) => setPoojaId(ev.target.value)}
          helper={chosenPooja && !chosenPooja.isActive ? k.inactivePoojaHelper : undefined}
          error={e.poojaId}
        >
          <option value="">{k.none}</option>
          {props.poojas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.isActive ? p.name : messages.adminKits.list.inactiveOption(p.name)}
            </option>
          ))}
        </Select>
        <Textarea
          id={`${ids}-description`}
          name="description"
          label={k.description}
          helper={k.descriptionHelper}
          maxLength={2000}
          rows={4}
          defaultValue={values.description ?? ''}
          error={e.description ? k.descriptionLong : undefined}
        />
        <SortOrderInput defaultValue={values.sortOrder} error={e.sortOrder} />
        {props.mode === 'edit' && props.activeTiers.length > 0 ? (
          <Select
            id={`${ids}-defaultTierId`}
            name="defaultTierId"
            label={k.shownFirst}
            helper={k.shownFirstHelper}
            defaultValue={values.defaultTierId ?? props.activeTiers[0]?.id ?? ''}
            error={e.defaultTierId}
          >
            {props.activeTiers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        ) : null}
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button data-save-button="" type="submit" loading={form.pending} loadingText={c.saving} className="max-sm:w-full">
            {editing ? k.saveChanges : k.createKit}
          </Button>
          <Link href="/admin/kits" className={cn(buttonBase, buttonVariants.ghost, 'max-sm:w-full')}>
            {k.cancel}
          </Link>
        </div>
      </form>
    </div>
  );
}
