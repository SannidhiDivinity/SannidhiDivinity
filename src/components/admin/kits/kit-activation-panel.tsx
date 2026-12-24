'use client';
// KitActivationPanel, the "Shop status" panel of the kit page (04a spec Part A AC-10 (a)–(c), FR-3; Part B §9
// activation checklist, Activate / Deactivate, §15 focus, §18 UQ1; plan step 17, P5; A11Y-17 icon + text).
// The database is the control (kits_guard, kit_tiers_guard); this panel explains and asks. One blocker (no active
// tier with an included item and none that could be activated with the kit); every other check is a warning shown
// in the dialog. The button is never disabled. All figures come from the page's admin read.
import Link from 'next/link';
import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from 'react';
import { activateKitAction, setKitActiveAction } from '@/app/admin/kits/actions';
import type { ActionError } from '@/app/admin/_shared/action-result';
import { useRefresh } from '@/components/admin/catalogue/client-hooks';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AlertIcon, CheckCircleIcon, EyeIcon, EyeOffIcon } from '@/components/ui/icons';
import { useOptionalToast } from '@/components/ui/toast';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { AdminKit, AdminTier } from '@/server/services/admin-kits';

const k = messages.adminKits.kit;
const c = messages.adminCatalogue;
const linkClass = 'inline-flex min-h-11 items-center self-start font-semibold text-maroon-700 underline underline-offset-2';

export type KitActivationPanelProps = {
  kit: AdminKit;
  tiers: AdminTier[];
  pooja: { name: string; isActive: boolean } | null;
};

function Check({ met, children }: { met: boolean; children: ReactNode }) {
  const Icon = met ? CheckCircleIcon : AlertIcon;
  return (
    <li className="flex items-start gap-2">
      <Icon width={20} height={20} aria-hidden="true" className={cn('mt-0.5 shrink-0', met ? 'text-success' : 'text-gold-700')} />
      <span className="flex flex-col">{children}</span>
    </li>
  );
}

/** P5: tiers the guard would accept when activated with the kit, in display order. */
function eligibleTiers(tiers: AdminTier[]): AdminTier[] {
  return tiers.filter((t) => !t.isActive && t.includedCount > 0 && t.pricePaise !== null && t.pricePaise >= 100 && t.priceCheck !== 'above_mrp_total');
}

type Failure = { lines: string[] };

export function KitActivationPanel({ kit, tiers, pooja }: KitActivationPanelProps) {
  const [dialog, setDialog] = useState<'activate' | 'deactivate' | null>(null);
  const [alsoActivate, setAlsoActivate] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, startTransition] = useTransition();
  const [focusTick, setFocusTick] = useState<{ target: 'heading' | 'failure'; n: number }>({ target: 'heading', n: 0 });
  const heading = useRef<HTMLHeadingElement>(null);
  const failureText = useRef<HTMLParagraphElement>(null);
  const tierLink = useRef<HTMLAnchorElement>(null);
  const toast = useOptionalToast();
  const refresh = useRefresh();
  const checkboxId = useId();

  // Part B §15: after a change focus moves to "Shop status" (or into the refusal box). Parent effects run after the
  // dialog's own close effect (which returns focus to its trigger), so this one wins.
  useEffect(() => {
    if (focusTick.n === 0) return;
    (focusTick.target === 'heading' ? heading.current : failureText.current)?.focus();
  }, [focusTick]);

  const tierMet = tiers.some((t) => t.isActive && t.includedCount > 0);
  const activeTiers = tiers.filter((t) => t.isActive);
  const priceProblems = activeTiers.filter((t) => t.priceCheck !== null && t.priceCheck !== 'ok').length;
  const stockMet = activeTiers.some((t) => t.stockStatus !== null && t.stockStatus !== 'out_of_stock');
  const imageMet = kit.imagePath !== null;
  const eligible = eligibleTiers(tiers);

  const warnings: string[] = [];
  if (priceProblems > 0) warnings.push(k.priceNotMet(priceProblems));
  if (!stockMet) warnings.push(k.stockNotMet);
  if (!imageMet) warnings.push(k.imageNotMet);
  if (pooja && !pooja.isActive) warnings.push(k.poojaNotMet(pooja.name));

  function onActivate() {
    setFailure(null);
    if (!tierMet && eligible.length === 0) {
      setBlocked(true);
      tierLink.current?.focus();
      return;
    }
    setBlocked(false);
    setAlsoActivate(true);
    setDialog('activate');
  }

  function onDeactivate() {
    setFailure(null);
    setBlocked(false);
    setDialog('deactivate');
  }

  function fail(error: ActionError) {
    const details = (error.details ?? {}) as { tierId?: unknown };
    const tier = typeof details.tierId === 'string' ? tiers.find((t) => t.id === details.tierId) : undefined;
    const message = error.code === 'FORBIDDEN' ? k.forbidden : error.code === 'CONFLICT' && !tier ? c.conflict.reload : error.message;
    // A refused tier (review 2026-12-24): a stale tier token reads as "changed"; any other refusal names the tier and
    // carries the server message. Either way the page reloads so the next try has fresh tokens.
    const lines = !tier ? [message] : error.code === 'CONFLICT' ? [k.tierChanged(tier.name)] : [k.tierRefused(tier.name), message];
    setFailure({ lines });
    setFocusTick((f) => ({ target: 'failure', n: f.n + 1 }));
    if (typeof details.tierId === 'string' || error.code === 'CONFLICT') refresh();
  }

  function confirm(active: boolean) {
    const fd = new FormData();
    fd.set('id', kit.id);
    fd.set('expectedUpdatedAt', kit.updatedAt);
    if (active && alsoActivate) {
      for (const t of eligible) {
        fd.append('tierId', t.id);
        fd.append('tierUpdatedAt', t.updatedAt);
      }
    }
    if (!active) fd.set('active', 'false');
    startTransition(async () => {
      let res: { ok?: boolean; error?: ActionError };
      try {
        res = active ? await activateKitAction(null, fd) : await setKitActiveAction(null, fd);
      } catch {
        setDialog(null);
        fail({ code: 'INTERNAL', message: c.errors.saveFailed });
        return;
      }
      setDialog(null);
      if (res.error) {
        fail(res.error);
        return;
      }
      refresh();
      toast?.show({ message: active ? k.activated(kit.name) : messages.adminKits.toasts.kitDeactivated(kit.name) });
      setFocusTick((f) => ({ target: 'heading', n: f.n + 1 }));
    });
  }

  const tierCheck = tierMet ? (
    k.tierMet
  ) : (
    <>
      {k.tierNotMet}
      {tiers.length === 0 ? (
        <Link ref={tierLink} href={`/admin/kits/${kit.id}/tiers/new`} className={linkClass}>
          {k.addTier}
        </Link>
      ) : (
        <a ref={tierLink} href="#tiers" className={linkClass}>
          {k.goToTiers}
        </a>
      )}
    </>
  );

  return (
    <section aria-labelledby="kit-status-heading" className="flex flex-col gap-3 rounded-card border border-line-soft bg-white p-4">
      <h2 ref={heading} tabIndex={-1} id="kit-status-heading" className="font-serif text-h3 font-bold text-maroon-700 focus:outline-none">
        {k.shopStatus}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge active={kit.isActive} />
        <p className={cn('flex items-center gap-1.5 text-small font-medium', kit.isActive ? 'text-success' : 'text-ink-600')}>
          {kit.isActive ? <EyeIcon width={18} height={18} className="shrink-0" /> : <EyeOffIcon width={18} height={18} className="shrink-0" />}
          <span>{kit.isActive ? k.live : k.hiddenInactive}</span>
        </p>
      </div>
      <ul aria-label={k.checklist} className="flex flex-col gap-2">
        <Check met={tierMet}>{tierCheck}</Check>
        <Check met={priceProblems === 0}>
          {priceProblems === 0 ? (
            k.priceMet
          ) : (
            <>
              {k.priceNotMet(priceProblems)}
              <Link href="/admin/kits/price-check" className={linkClass}>
                {k.seePriceCheck}
              </Link>
            </>
          )}
        </Check>
        <Check met={stockMet}>{stockMet ? k.stockMet : k.stockNotMet}</Check>
        <Check met={imageMet}>{imageMet ? k.imageMet : k.imageNotMet}</Check>
        {pooja ? <Check met={pooja.isActive}>{pooja.isActive ? k.poojaMet(pooja.name) : k.poojaNotMet(pooja.name)}</Check> : null}
      </ul>
      {blocked ? (
        <p role="alert" className="flex items-start gap-2 font-medium text-error">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
          {k.blocker}
        </p>
      ) : null}
      {failure ? (
        <div role="alert" className="flex items-start gap-2 rounded-control border-2 border-error bg-error-bg p-3 font-medium text-ink-900">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0 text-error" />
          <p ref={failureText} tabIndex={-1} className="flex flex-col gap-1 focus:outline-none">
            {failure.lines.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </p>
        </div>
      ) : null}
      {kit.isActive ? (
        <Button variant="secondary" className="self-start max-sm:w-full" onClick={onDeactivate}>
          {k.deactivateKit}
        </Button>
      ) : (
        <Button className="self-start max-sm:w-full" onClick={onActivate}>
          {k.activateKit}
        </Button>
      )}
      <ConfirmDialog
        open={dialog === 'activate'}
        title={k.activateTitle(kit.name)}
        description={k.activateBody}
        confirmLabel={k.confirmActivate}
        cancelLabel={k.cancel}
        confirmLoading={pending}
        confirmLoadingText={c.saving}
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
        {eligible.length > 0 ? (
          <div className="flex items-start gap-3">
            <input
              id={checkboxId}
              type="checkbox"
              checked={alsoActivate}
              onChange={(ev) => setAlsoActivate(ev.target.checked)}
              className="mt-0.5 size-6 shrink-0 accent-maroon-700"
            />
            <label htmlFor={checkboxId} className="font-medium text-ink-900">
              {k.alsoActivate(eligible.length)}
            </label>
          </div>
        ) : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === 'deactivate'}
        title={k.deactivateTitle(kit.name)}
        description={k.deactivateBody}
        confirmLabel={k.confirmDeactivate}
        cancelLabel={k.cancel}
        destructive
        confirmLoading={pending}
        confirmLoadingText={c.saving}
        onConfirm={() => confirm(false)}
        onCancel={() => setDialog(null)}
      >
        {pooja && pooja.isActive ? <p className="text-ink-900">{k.deactivateAlso(pooja.name)}</p> : null}
      </ConfirmDialog>
    </section>
  );
}
