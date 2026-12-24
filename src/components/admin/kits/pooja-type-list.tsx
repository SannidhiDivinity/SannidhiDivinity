'use client';
// PoojaTypeList, the list on /admin/kits/types with inline edit (04a spec Part A AC-1, FR-3, FR-5; Part B §13, §15;
// A11Y-15 repeated controls name their item, A11Y-19 Tamil with lang="ta"). A table at ≥ 1024 px, cards below (CSS).
// One row edits at a time; activation goes through a ConfirmDialog. The database decides every write.
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from 'react';
import { setPoojaTypeActiveAction, updatePoojaTypeAction } from '@/app/admin/kits/actions';
import type { ActionError } from '@/app/admin/_shared/action-result';
import { useOptionalToast } from '@/components/ui/toast';
import { useRefresh } from '@/components/admin/catalogue/client-hooks';
import { SlugInput } from '@/components/admin/catalogue/slug-input';
import { SortOrderInput } from '@/components/admin/catalogue/sort-order-input';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { FormAlert } from '@/components/auth/form-alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ConflictAlert } from '@/components/ui/conflict-alert';
import { AlertIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { AdminPoojaType } from '@/server/services/admin-kits';

const t = messages.adminKits.types;
const k = messages.adminKits.kit;
const c = messages.adminCatalogue;

export type PoojaTypeRow = AdminPoojaType & { poojaCount: number };

type Conflict = { updatedAt: string; updatedBy: { email: string } | null };

const cell = 'px-3 py-3 align-top max-lg:p-0';

function EditRow({
  row,
  onCancel,
  onSaved,
}: {
  row: PoojaTypeRow;
  onCancel: () => void;
  onSaved: (saved: AdminPoojaType | null) => void;
}) {
  const ids = useId();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const form = new FormData(e.currentTarget);
    if (String(form.get('name') ?? '').trim() === '') {
      setErrors({ name: c.fields.name });
      requestAnimationFrame(() => nameRef.current?.focus());
      return;
    }
    const fd = new FormData();
    fd.set('id', row.id);
    for (const key of ['name', 'nameTa', 'slug', 'sortOrder']) fd.set(key, String(form.get(key) ?? ''));
    fd.set('expectedUpdatedAt', row.updatedAt);
    setErrors({});
    setFormError(null);
    setConflict(null);
    startTransition(async () => {
      let res: { ok?: boolean; data?: unknown; error?: ActionError };
      try {
        res = await updatePoojaTypeAction(null, fd);
      } catch {
        setFormError(c.errors.saveFailed);
        return;
      }
      if (!res.error) {
        const data = res.data as { poojaType?: AdminPoojaType } | null | undefined;
        onSaved(data?.poojaType ?? null);
        return;
      }
      const error = res.error;
      if (error.code === 'CONFLICT') {
        const d = (error.details ?? {}) as { updatedAt?: unknown; updatedBy?: { email: string } | null };
        setConflict({ updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : row.updatedAt, updatedBy: d.updatedBy ?? null });
        return;
      }
      if (error.fieldErrors && Object.keys(error.fieldErrors).length > 0) {
        const next: Record<string, string> = {};
        for (const [key, v] of Object.entries(error.fieldErrors)) if (v[0]) next[key] = v[0];
        setErrors(next);
        requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
        return;
      }
      setFormError(error.code === 'FORBIDDEN' ? k.forbidden : error.message || c.errors.saveFailed);
    });
  }

  return (
    <tr className="border-b border-line-soft max-lg:flex max-lg:flex-col max-lg:rounded-card max-lg:border-0 max-lg:bg-ivory-100 max-lg:p-4">
      <td colSpan={4} className={cell}>
        <form ref={formRef} aria-label={t.editType(row.name)} noValidate onSubmit={submit} className="flex max-w-[640px] flex-col gap-4">
          {conflict ? <ConflictAlert entity="pooja type" updatedBy={conflict.updatedBy} updatedAt={conflict.updatedAt} /> : null}
          {formError ? <FormAlert message={formError} /> : null}
          <Input ref={nameRef} id={`${ids}-name`} name="name" label={t.typeName} required maxLength={40} defaultValue={row.name} error={errors.name} />
          <Input id={`${ids}-nameTa`} name="nameTa" label={k.tamilName} lang="ta" maxLength={40} defaultValue={row.nameTa ?? ''} error={errors.nameTa} />
          <SlugInput id={`${ids}-slug`} label={k.slug} pathPrefix="/poojas?type=" defaultValue={row.slug} error={errors.slug} />
          <SortOrderInput defaultValue={row.sortOrder} error={errors.sortOrder} />
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button type="submit" loading={pending} loadingText={c.saving} className="max-sm:w-full">
              {t.save}
            </Button>
            <Button type="button" variant="ghost" className="max-sm:w-full" onClick={onCancel}>
              {k.cancel}
            </Button>
          </div>
        </form>
      </td>
    </tr>
  );
}

export function PoojaTypeList({ types }: { types: PoojaTypeRow[] }) {
  // Saved values shown until the server refresh brings the row back with another token (never compared as times).
  const [saved, setSaved] = useState<Record<string, { base: string; value: AdminPoojaType }>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ row: PoojaTypeRow; active: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [focusEdit, setFocusEdit] = useState<{ id: string; n: number } | null>(null);
  const refresh = useRefresh();
  const toast = useOptionalToast();

  // Part B §15: after Save or Cancel, focus returns to the row's "Edit" button (named with the saved name).
  useEffect(() => {
    if (focusEdit) document.querySelector<HTMLElement>(`[data-edit-type="${focusEdit.id}"]`)?.focus();
  }, [focusEdit]);

  // A server refresh brings newer rows: drop local copies the server has caught up with.
  const rows = types.map((row) => {
    const local = saved[row.id];
    return local && local.base === row.updatedAt ? { ...row, ...local.value } : row;
  });

  if (rows.length === 0) return <p className="text-ink-600">{t.empty}</p>;

  function confirmActive() {
    if (!confirming) return;
    const { row, active } = confirming;
    const fd = new FormData();
    fd.set('id', row.id);
    fd.set('active', String(active));
    fd.set('expectedUpdatedAt', row.updatedAt);
    setError(null);
    startTransition(async () => {
      let res: { ok?: boolean; data?: unknown; error?: ActionError };
      try {
        res = await setPoojaTypeActiveAction(null, fd);
      } catch {
        setConfirming(null);
        setError(c.errors.saveFailed);
        return;
      }
      setConfirming(null);
      if (res.error) {
        setError(res.error.code === 'CONFLICT' ? c.conflict.reload : res.error.code === 'FORBIDDEN' ? k.forbidden : res.error.message);
        refresh();
        return;
      }
      const data = res.data as { poojaType?: AdminPoojaType } | null | undefined;
      const value = data?.poojaType;
      if (value) setSaved((s) => ({ ...s, [row.id]: { base: row.updatedAt, value } }));
      toast?.show({ message: active ? messages.adminKits.toasts.typeActivated(row.name) : messages.adminKits.toasts.typeDeactivated(row.name) });
      refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <p role="alert" className="flex items-start gap-2 font-medium text-error">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
          {error}
        </p>
      ) : null}
      <h2 className="sr-only">{t.caption}</h2>
      <table className="w-full border-collapse text-left max-lg:contents">
        <caption className="sr-only">{t.caption}</caption>
        <thead className="max-lg:sr-only">
          <tr className="border-b border-line-strong">
            <th scope="col" className="px-3 py-2 font-semibold">
              {t.typeName}
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              {messages.adminKits.subnav.poojas}
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              {messages.adminKits.list.status}
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              <span className="sr-only">{c.variant.columns.actions}</span>
            </th>
          </tr>
        </thead>
        <tbody className="max-lg:flex max-lg:flex-col max-lg:gap-3">
          {rows.map((row) =>
            editing === row.id ? (
              <EditRow
                key={row.id}
                row={row}
                onCancel={() => {
                  setEditing(null);
                  setFocusEdit({ id: row.id, n: Date.now() });
                }}
                onSaved={(poojaType) => {
                  if (poojaType) setSaved((s) => ({ ...s, [row.id]: { base: row.updatedAt, value: poojaType } }));
                  setEditing(null);
                  setFocusEdit({ id: row.id, n: Date.now() });
                  toast?.show({ message: c.changesSaved });
                  refresh();
                }}
              />
            ) : (
              <tr
                key={row.id}
                className="border-b border-line-soft max-lg:flex max-lg:flex-col max-lg:gap-2 max-lg:rounded-card max-lg:border-0 max-lg:bg-ivory-100 max-lg:p-4"
              >
                <td className={cn(cell, '[overflow-wrap:anywhere]')}>
                  {/* A11Y-2: the type name is the card's h3 below 1024 px and the name cell in the table. */}
                  <h3 className="block font-sans text-body font-semibold max-lg:font-serif max-lg:text-h3 text-ink-900">{row.name}</h3>
                  {row.nameTa ? (
                    <span lang="ta" className="block text-small text-ink-600">
                      {row.nameTa}
                    </span>
                  ) : null}
                </td>
                <td className={cn(cell, 'text-ink-900')}>{t.poojasCount(row.poojaCount)}</td>
                <td className={cell}>
                  <StatusBadge active={row.isActive} />
                </td>
                <td className={cell}>
                  <span className="flex flex-col gap-2 sm:flex-row lg:justify-end">
                    <Button
                      data-edit-type={row.id}
                      variant="secondary"
                      aria-label={t.editType(row.name)}
                      className="max-sm:w-full"
                      onClick={() => {
                        setError(null);
                        setEditing(row.id);
                      }}
                    >
                      {t.edit}
                    </Button>
                    <Button
                      variant="ghost"
                      aria-label={row.isActive ? t.deactivateType(row.name) : t.activateType(row.name)}
                      className="max-sm:w-full"
                      onClick={() => setConfirming({ row, active: !row.isActive })}
                    >
                      {row.isActive ? k.confirmDeactivate : k.confirmActivate}
                    </Button>
                  </span>
                </td>
              </tr>
            ),
          )}
        </tbody>
      </table>
      <ConfirmDialog
        open={confirming !== null && confirming.active}
        title={confirming ? t.activateTitle(confirming.row.name) : ''}
        confirmLabel={k.confirmActivate}
        cancelLabel={k.cancel}
        confirmLoading={pending}
        confirmLoadingText={c.saving}
        onConfirm={confirmActive}
        onCancel={() => setConfirming(null)}
      />
      <ConfirmDialog
        open={confirming !== null && !confirming.active}
        title={confirming ? t.deactivateTitle(confirming.row.name) : ''}
        description={confirming ? t.deactivateBody(confirming.row.poojaCount) : undefined}
        confirmLabel={k.confirmDeactivate}
        cancelLabel={k.cancel}
        destructive
        confirmLoading={pending}
        confirmLoadingText={c.saving}
        onConfirm={confirmActive}
        onCancel={() => setConfirming(null)}
      />
    </div>
  );
}
