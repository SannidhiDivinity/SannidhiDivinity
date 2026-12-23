'use client';
// ActivationPanel (03a spec Part A AC-8, AC-9, AC-36, D6; Part B §7; A11Y-10). Shop status, the readiness
// checklist and the Activate / Deactivate button. One blocker (no active variant, also enforced by the
// database); everything else is a warning listed in the confirm dialog. The button is never disabled.
import Link from 'next/link';
import { useEffect, useRef, useState, useTransition } from 'react';
import { setProductActiveAction } from '@/app/admin/catalogue/actions';
import type { ActionError } from '@/app/admin/_shared/action-result';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AlertIcon, CheckCircleIcon } from '@/components/ui/icons';
import { useOptionalToast } from '@/components/ui/toast';
import type { ProductReadiness, ProductVisibility } from '@/server/services/admin-catalogue';
import { useRefresh } from './client-hooks';
import { KitUsageWarning, type KitUsageState } from './kit-usage-notice';
import { StatusBadge } from './status-badge';
import { VisibilityLine } from './visibility-line';

const t = messages.adminCatalogue.activation;
const linkClass = 'inline-flex min-h-11 items-center font-semibold text-maroon-700 underline underline-offset-2';

export type ActivationPanelProps = {
  productId: string;
  productName: string;
  isActive: boolean;
  updatedAt: string;
  readiness: ProductReadiness;
  visibility: ProductVisibility;
  category: { id: string; name: string; parent: { id: string; name: string } | null };
  canEdit: boolean;
  /** 04a AC-16 (store_admin only): kits using the product's variants, shown in the deactivate dialog. */
  kitUsage?: KitUsageState;
};

function Check({ met, children }: { met: boolean; children: React.ReactNode }) {
  const Icon = met ? CheckCircleIcon : AlertIcon;
  return (
    <li className="flex items-start gap-2">
      <Icon width={20} height={20} className={cn('mt-0.5 shrink-0', met ? 'text-success' : 'text-gold-700')} />
      <span className="flex flex-col">{children}</span>
    </li>
  );
}

export function ActivationPanel({ productId, productName, isActive, updatedAt, readiness, visibility, category, canEdit, kitUsage }: ActivationPanelProps) {
  const [dialog, setDialog] = useState<'activate' | 'deactivate' | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [pending, startTransition] = useTransition();
  const variantsLink = useRef<HTMLAnchorElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [focusTick, setFocusTick] = useState(0);
  const toast = useOptionalToast();
  const refresh = useRefresh();

  // A11Y-6: after a confirmed change focus moves to "Shop status". Parent effects run after the dialog's own
  // close effect (which returns focus to its trigger), so this one wins.
  useEffect(() => {
    if (focusTick > 0) heading.current?.focus();
  }, [focusTick]);

  const productBase = `/admin/catalogue/products/${productId}`;
  const hasVariant = readiness.activeVariantCount > 0;
  const hasImage = readiness.activeImageCount > 0;
  const hasStock = readiness.availableUnits > 0;
  const parentInactive = category.parent !== null && !readiness.parentActive;
  const categoryOk = readiness.categoryActive && !parentInactive;

  const warnings: string[] = [];
  if (!hasImage) warnings.push(t.warnNoImage);
  if (!categoryOk) warnings.push(t.warnCategory);
  if (!hasStock) warnings.push(t.warnNoStock);

  function onActivate() {
    setError(null);
    if (!hasVariant) {
      setBlocked(true);
      variantsLink.current?.focus();
      return;
    }
    setBlocked(false);
    setDialog('activate');
  }

  function confirm(active: boolean) {
    const fd = new FormData();
    fd.set('id', productId);
    fd.set('active', String(active));
    fd.set('expectedUpdatedAt', updatedAt);
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof setProductActiveAction>>;
      try {
        res = await setProductActiveAction(null, fd);
      } catch {
        setDialog(null);
        setError({ code: 'INTERNAL', message: messages.adminCatalogue.errors.saveFailed });
        return;
      }
      setDialog(null);
      if ('error' in res && res.error) {
        if (res.error.code === 'PRODUCT_NEEDS_ACTIVE_VARIANT') {
          setBlocked(true);
          variantsLink.current?.focus();
          return;
        }
        if (res.error.code === 'CONFLICT') {
          // Part B §7 / §9: toggles reload to the latest version; nothing to merge.
          setError({ code: 'CONFLICT', message: messages.adminCatalogue.conflict.reload });
          refresh();
          return;
        }
        setError(res.error);
        return;
      }
      toast?.show({ message: active ? messages.adminCatalogue.product.activated(productName) : messages.adminCatalogue.product.deactivated(productName) });
      setFocusTick((n) => n + 1);
    });
  }

  let categoryLine: React.ReactNode;
  if (!readiness.categoryActive) {
    categoryLine = (
      <>
        {t.categoryNotMet(category.name)}
        <Link href={`/admin/catalogue/categories/${category.id}`} className={linkClass}>
          {t.goToCategory(category.name)}
        </Link>
      </>
    );
  } else if (parentInactive && category.parent) {
    categoryLine = (
      <>
        {t.parentNotMet(category.parent.name)}
        <Link href={`/admin/catalogue/categories/${category.parent.id}`} className={linkClass}>
          {t.goToCategory(category.parent.name)}
        </Link>
      </>
    );
  } else {
    categoryLine = t.categoryMet(category.name);
  }

  return (
    <section aria-labelledby="shop-status-heading" className="flex flex-col gap-3 rounded-card border border-line-soft bg-white p-4">
      <h2 ref={heading} tabIndex={-1} id="shop-status-heading" className="font-serif text-h3 font-bold text-maroon-700 focus:outline-none">
        {t.heading}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge active={isActive} />
        <VisibilityLine visibility={visibility} />
      </div>
      <ul aria-label={t.checklist} className="flex flex-col gap-2">
        <Check met={hasVariant}>
          {hasVariant ? (
            t.variantMet
          ) : (
            <>
              {t.variantNotMet}
              <Link ref={variantsLink} href={`${productBase}/variants`} className={linkClass}>
                {t.goToVariants}
              </Link>
            </>
          )}
        </Check>
        <Check met={hasImage}>
          {hasImage ? (
            t.imageMet
          ) : (
            <>
              {t.imageNotMet}
              {canEdit ? (
                <Link href={`${productBase}/images`} className={linkClass}>
                  {t.addImage}
                </Link>
              ) : null}
            </>
          )}
        </Check>
        <Check met={categoryOk}>{categoryLine}</Check>
        <Check met={hasStock}>{hasStock ? t.stockMet : t.stockNotMet}</Check>
      </ul>
      {blocked ? (
        <p role="alert" className="flex items-start gap-2 font-medium text-error">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
          {t.blocker}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="flex items-start gap-2 font-medium text-error">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
          {error.message}
        </p>
      ) : null}
      {canEdit ? (
        <>
          {isActive ? (
            <Button variant="secondary" className="self-start" onClick={() => setDialog('deactivate')}>
              {t.deactivate}
            </Button>
          ) : (
            <Button className="self-start" onClick={onActivate}>
              {t.activate}
            </Button>
          )}
          <ConfirmDialog
            open={dialog === 'activate'}
            title={t.activateTitle(productName)}
            description={t.activateBody}
            confirmLabel={t.confirmActivate}
            cancelLabel={t.cancel}
            confirmLoading={pending}
            confirmLoadingText={t.saving}
            onConfirm={() => confirm(true)}
            onCancel={() => setDialog(null)}
          >
            {warnings.length > 0 ? (
              <ul className="flex list-disc flex-col gap-1 pl-6">
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            ) : null}
          </ConfirmDialog>
          <ConfirmDialog
            open={dialog === 'deactivate'}
            title={t.deactivateTitle(productName)}
            description={t.deactivateBody}
            confirmLabel={t.confirmDeactivate}
            cancelLabel={t.cancel}
            destructive
            confirmLoading={pending}
            confirmLoadingText={t.saving}
            onConfirm={() => confirm(false)}
            onCancel={() => setDialog(null)}
          >
            {kitUsage ? <KitUsageWarning usage={kitUsage} /> : null}
          </ConfirmDialog>
        </>
      ) : null}
    </section>
  );
}
