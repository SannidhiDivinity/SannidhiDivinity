'use client';
// "Add a type" card on /admin/kits/types (04a spec Part A AC-1, FR-4; Part B §13). New types start inactive (the
// database rule). The page's idempotency key is kept for every retry of one attempt and replaced after a success, so
// a double click creates one row; a synchronous guard also stops a second submit while one is in flight.
import { useId, useRef, useState, useTransition, type FormEvent } from 'react';
import { createPoojaTypeAction } from '@/app/admin/kits/actions';
import type { ActionError } from '@/app/admin/_shared/action-result';
import { freshKey, useRefresh } from '@/components/admin/catalogue/client-hooks';
import { SlugInput } from '@/components/admin/catalogue/slug-input';
import { SortOrderInput } from '@/components/admin/catalogue/sort-order-input';
import { FormAlert } from '@/components/auth/form-alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useOptionalToast } from '@/components/ui/toast';
import { messages } from '@/lib/i18n/messages/en';

const t = messages.adminKits.types;
const k = messages.adminKits.kit;
const c = messages.adminCatalogue;

export function AddTypeForm({ idempotencyKey }: { idempotencyKey: string }) {
  const ids = useId();
  const headingId = `${ids}-heading`;
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [formKey, setFormKey] = useState(0);
  const key = useRef(idempotencyKey);
  const busy = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const toast = useOptionalToast();
  const refresh = useRefresh();

  function focusFirstInvalid() {
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy.current) return;
    const fd = new FormData(e.currentTarget);
    const typed = String(fd.get('name') ?? '').trim();
    if (typed === '') {
      setErrors({ name: c.fields.name });
      focusFirstInvalid();
      return;
    }
    fd.set('idempotencyKey', key.current);
    busy.current = true;
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      let res: { ok?: boolean; error?: ActionError };
      try {
        res = await createPoojaTypeAction(null, fd);
      } catch {
        busy.current = false;
        setFormError(c.errors.saveFailed);
        return;
      }
      busy.current = false;
      if (res.error) {
        const error = res.error;
        if (error.fieldErrors && Object.keys(error.fieldErrors).length > 0) {
          const next: Record<string, string> = {};
          for (const [f, v] of Object.entries(error.fieldErrors)) if (v[0]) next[f] = v[0];
          setErrors(next);
          focusFirstInvalid();
          return;
        }
        setFormError(error.code === 'FORBIDDEN' ? k.forbidden : error.message || c.errors.saveFailed);
        return;
      }
      toast?.show({ message: t.typeAdded(typed) });
      key.current = freshKey();
      setName('');
      setFormKey((n) => n + 1);
      refresh();
    });
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 rounded-card border border-line-soft bg-white p-4">
      <h2 id={headingId} className="font-serif text-h3 font-bold text-maroon-700">
        {t.addAType}
      </h2>
      {formError ? <FormAlert message={formError} /> : null}
      <form key={formKey} ref={formRef} aria-labelledby={headingId} noValidate onSubmit={submit} className="flex max-w-[640px] flex-col gap-4">
        <Input id={`${ids}-name`} name="name" label={t.typeName} required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} error={errors.name} />
        <Input id={`${ids}-nameTa`} name="nameTa" label={k.tamilName} lang="ta" maxLength={40} error={errors.nameTa} />
        <SlugInput id={`${ids}-slug`} label={k.slug} pathPrefix="/poojas?type=" source={name} error={errors.slug} />
        <SortOrderInput error={errors.sortOrder} />
        <Button type="submit" loading={pending} loadingText={c.saving} className="self-start max-sm:w-full">
          {t.addType}
        </Button>
      </form>
    </section>
  );
}
