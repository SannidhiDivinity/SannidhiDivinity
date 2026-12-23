'use client';
// Pooja "Shop status" (04a spec Part A AC-2; Part B §12 ActivationPanel-lite, §15): StatusBadge and the activate /
// deactivate button through a ConfirmDialog. No prerequisite: a pooja without kits is still listed on the shop (with its no-kits line).
// The kit counts come from the page's admin read (null when they could not be read).
import { useEffect, useRef, useState, useTransition } from 'react';
import { setPoojaActiveAction } from '@/app/admin/kits/actions';
import type { ActionError } from '@/app/admin/_shared/action-result';
import { useRefresh } from '@/components/admin/catalogue/client-hooks';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AlertIcon } from '@/components/ui/icons';
import { useOptionalToast } from '@/components/ui/toast';
import { messages } from '@/lib/i18n/messages/en';

const p = messages.adminKits.pooja;
const k = messages.adminKits.kit;
const c = messages.adminCatalogue;

export type PoojaStatusPanelProps = {
  id: string;
  name: string;
  isActive: boolean;
  updatedAt: string;
  /** Active kits linked to the pooja; null when the count could not be read. */
  activeKitCount: number | null;
};

export function PoojaStatusPanel({ id, name, isActive, updatedAt, activeKitCount }: PoojaStatusPanelProps) {
  const [dialog, setDialog] = useState<'activate' | 'deactivate' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [focusTick, setFocusTick] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const toast = useOptionalToast();
  const refresh = useRefresh();

  useEffect(() => {
    if (focusTick > 0) heading.current?.focus();
  }, [focusTick]);

  function confirm(active: boolean) {
    const fd = new FormData();
    fd.set('id', id);
    fd.set('active', String(active));
    fd.set('expectedUpdatedAt', updatedAt);
    setError(null);
    startTransition(async () => {
      let res: { ok?: boolean; error?: ActionError };
      try {
        res = await setPoojaActiveAction(null, fd);
      } catch {
        setDialog(null);
        setError(c.errors.saveFailed);
        return;
      }
      setDialog(null);
      if (res.error) {
        setError(res.error.code === 'CONFLICT' ? c.conflict.reload : res.error.code === 'FORBIDDEN' ? k.forbidden : res.error.message);
        if (res.error.code === 'CONFLICT') refresh();
        return;
      }
      refresh();
      toast?.show({ message: active ? messages.adminKits.toasts.poojaActivated(name) : messages.adminKits.toasts.poojaDeactivated(name) });
      setFocusTick((n) => n + 1);
    });
  }

  return (
    <section aria-labelledby="pooja-status-heading" className="flex flex-col gap-3 rounded-card border border-line-soft bg-white p-4">
      <h2 ref={heading} id="pooja-status-heading" tabIndex={-1} className="font-serif text-h3 font-bold text-maroon-700 focus:outline-none">
        {k.shopStatus}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge active={isActive} />
      </div>
      {error ? (
        <p role="alert" className="flex items-start gap-2 font-medium text-error">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
          {error}
        </p>
      ) : null}
      <Button variant={isActive ? 'secondary' : 'primary'} className="self-start max-sm:w-full" onClick={() => setDialog(isActive ? 'deactivate' : 'activate')}>
        {isActive ? p.deactivatePooja : p.activatePooja}
      </Button>
      <ConfirmDialog
        open={dialog === 'activate'}
        title={p.activateTitle(name)}
        description={k.activateBody}
        confirmLabel={k.confirmActivate}
        cancelLabel={k.cancel}
        confirmLoading={pending}
        confirmLoadingText={c.saving}
        onConfirm={() => confirm(true)}
        onCancel={() => setDialog(null)}
      >
        {activeKitCount === 0 ? <p className="font-medium text-ink-900">{p.activateNoKits}</p> : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === 'deactivate'}
        title={p.deactivateTitle(name)}
        description={k.deactivateBody}
        confirmLabel={k.confirmDeactivate}
        cancelLabel={k.cancel}
        destructive
        confirmLoading={pending}
        confirmLoadingText={c.saving}
        onConfirm={() => confirm(false)}
        onCancel={() => setDialog(null)}
      >
        {activeKitCount !== null && activeKitCount > 0 ? <p className="font-semibold text-ink-900">{p.deactivateKits(activeKitCount)}</p> : null}
      </ConfirmDialog>
    </section>
  );
}
