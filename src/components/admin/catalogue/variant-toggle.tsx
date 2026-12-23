'use client';
// Variant Activate / Deactivate (03a spec Part A AC-13, AC-34, AC-37(b); Part B §5, §9; D8). The dialog names the
// SKU; deactivating the last active variant of an active product adds the warning (advisory, never blocking).
import { useEffect, useRef, useState, useTransition } from 'react';
import { setVariantActiveAction } from '@/app/admin/catalogue/actions';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AlertIcon } from '@/components/ui/icons';
import { useOptionalToast } from '@/components/ui/toast';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { useRefresh } from './client-hooks';
import { KitUsageWarning, type KitUsageState } from './kit-usage-notice';

const t = messages.adminCatalogue;

export type VariantToggleProps = {
  productId: string;
  variantId: string;
  sku: string;
  isActive: boolean;
  updatedAt: string;
  isLastActiveVariant: boolean;
  /** 04a AC-16 (store_admin only): kits using this variant, shown in the deactivate dialog; absent → as before. */
  kitUsage?: KitUsageState;
};

export function VariantToggle({ productId, variantId, sku, isActive, updatedAt, isLastActiveVariant, kitUsage }: VariantToggleProps) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [focusTick, setFocusTick] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const toast = useOptionalToast();
  const refresh = useRefresh();

  useEffect(() => {
    if (focusTick > 0) button.current?.focus();
  }, [focusTick]);

  function confirm() {
    const fd = new FormData();
    fd.set('id', variantId);
    fd.set('productId', productId);
    fd.set('active', String(!isActive));
    fd.set('expectedUpdatedAt', updatedAt);
    setError(null);
    const activating = !isActive;
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof setVariantActiveAction>>;
      try {
        res = await setVariantActiveAction(null, fd);
      } catch {
        setOpen(false);
        setError(t.errors.saveFailed);
        return;
      }
      setOpen(false);
      if ('error' in res && res.error) {
        // Part B §9: a stale toggle reloads the latest version; there is no save-mine option.
        setError(res.error.code === 'CONFLICT' ? t.conflict.reload : res.error.code === 'FORBIDDEN' ? t.forbidden : res.error.message);
        refresh();
        return;
      }
      toast?.show({ message: activating ? t.variant.activatedToast(sku) : t.variant.deactivatedToast(sku) });
      setFocusTick((n) => n + 1);
    });
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        data-variant-toggle={variantId}
        aria-label={isActive ? t.variant.deactivateName(sku) : t.variant.activateName(sku)}
        className={cn(buttonBase, isActive ? buttonVariants.secondary : buttonVariants.primary, 'max-sm:w-full')}
        onClick={() => setOpen(true)}
      >
        {isActive ? t.variant.deactivate : t.variant.activate}
      </button>
      {error ? (
        <p role="alert" className="flex basis-full items-start gap-2 font-medium text-error">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
          {error}
        </p>
      ) : null}
      <ConfirmDialog
        open={open}
        title={isActive ? t.variant.deactivateTitle(sku) : t.variant.activateTitle(sku)}
        description={isActive ? t.variant.deactivateBody : t.variant.activateBody}
        confirmLabel={isActive ? t.variant.deactivate : t.variant.activate}
        cancelLabel={t.cancel}
        destructive={isActive}
        confirmLoading={pending}
        confirmLoadingText={t.saving}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      >
        {isActive && isLastActiveVariant ? <p className="font-bold text-ink-900">{t.variant.lastVariantWarning}</p> : null}
        {isActive && kitUsage ? <KitUsageWarning usage={kitUsage} /> : null}
      </ConfirmDialog>
    </>
  );
}
