'use client';
// Category "Shop status" panel (03a spec Part A AC-4, AC-34, AC-37(a); Part B §7, §12; D8). Activation never blocks;
// the dialogs state the effect. The live-product figure is read on the server when the page loads (never by an
// action), so opening and cancelling a dialog changes nothing.
import { useEffect, useRef, useState, useTransition } from 'react';
import { setCategoryActiveAction } from '@/app/admin/catalogue/actions';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AlertIcon } from '@/components/ui/icons';
import { useOptionalToast } from '@/components/ui/toast';
import { messages } from '@/lib/i18n/messages/en';
import { StatusBadge } from './status-badge';
import { useRefresh } from './client-hooks';

const t = messages.adminCatalogue;

export type CategoryStatusPanelProps = {
  id: string;
  name: string;
  isActive: boolean;
  updatedAt: string;
  parent: { name: string; isActive: boolean } | null;
  /** Live products a deactivation would hide; null when the figure could not be read. */
  liveProducts: number | null;
  canEdit: boolean;
};

export function CategoryStatusPanel({ id, name, isActive, updatedAt, parent, liveProducts, canEdit }: CategoryStatusPanelProps) {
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

  const hiddenByParent = parent !== null && !parent.isActive;

  function confirm(active: boolean) {
    const fd = new FormData();
    fd.set('id', id);
    fd.set('active', String(active));
    fd.set('expectedUpdatedAt', updatedAt);
    setError(null);
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof setCategoryActiveAction>>;
      try {
        res = await setCategoryActiveAction(null, fd);
      } catch {
        setDialog(null);
        setError(t.errors.saveFailed);
        return;
      }
      setDialog(null);
      if ('error' in res && res.error) {
        setError(res.error.code === 'CONFLICT' ? t.conflict.reload : res.error.code === 'FORBIDDEN' ? t.forbidden : res.error.message);
        if (res.error.code === 'CONFLICT') refresh();
        return;
      }
      toast?.show({ message: active ? t.category.activated(name) : t.category.deactivated(name) });
      setFocusTick((n) => n + 1);
    });
  }

  return (
    <section aria-labelledby="category-status-heading" className="flex flex-col gap-3 rounded-card border border-line-soft bg-white p-4">
      <h2 ref={heading} id="category-status-heading" tabIndex={-1} className="font-serif text-h3 font-bold text-maroon-700 focus:outline-none">
        {t.activation.heading}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge active={isActive} />
        {isActive && hiddenByParent ? <span className="text-small font-medium text-ink-900">{t.visibility.parentInactive}</span> : null}
      </div>
      {error ? (
        <p role="alert" className="flex items-start gap-2 font-medium text-error">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
          {error}
        </p>
      ) : null}
      {canEdit ? (
        <>
          <Button variant={isActive ? 'secondary' : 'primary'} className="self-start max-sm:w-full" onClick={() => setDialog(isActive ? 'deactivate' : 'activate')}>
            {isActive ? t.category.deactivate : t.category.activate}
          </Button>
          <ConfirmDialog
            open={dialog === 'activate'}
            title={t.category.activateTitle(name)}
            description={t.category.activateBody}
            confirmLabel={t.category.confirmActivate}
            cancelLabel={t.cancel}
            confirmLoading={pending}
            confirmLoadingText={t.saving}
            onConfirm={() => confirm(true)}
            onCancel={() => setDialog(null)}
          >
            {hiddenByParent && parent ? <p className="font-medium text-ink-900">{t.category.warnParent(parent.name)}</p> : null}
          </ConfirmDialog>
          <ConfirmDialog
            open={dialog === 'deactivate'}
            title={t.category.deactivateTitle(name)}
            description={t.category.deactivateBody}
            confirmLabel={t.category.confirmDeactivate}
            cancelLabel={t.cancel}
            destructive
            confirmLoading={pending}
            confirmLoadingText={t.saving}
            onConfirm={() => confirm(false)}
            onCancel={() => setDialog(null)}
          >
            {liveProducts === null ? (
              <p className="text-ink-900">{t.category.impactUnknown}</p>
            ) : liveProducts > 0 ? (
              <p className="font-semibold text-ink-900">{t.category.liveProductsHidden(liveProducts)}</p>
            ) : null}
          </ConfirmDialog>
        </>
      ) : null}
    </section>
  );
}
