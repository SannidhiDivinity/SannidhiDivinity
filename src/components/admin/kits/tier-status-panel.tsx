'use client';
// TierStatusPanel, "Shop status" of one tier on the tier page (04a spec Part A AC-7 D2, AC-10 (a)–(d), FR-3; Part B
// §10.5, §15; A11Y-17; plan step 19). The database decides (set_kit_tier_active, kit_tiers_guard); this panel explains
// and asks. The button is never disabled; every figure is the page's admin read as it is.
import { useEffect, useRef, useState, useTransition } from 'react';
import { setTierActiveAction } from '@/app/admin/kits/actions';
import { useRefresh } from '@/components/admin/catalogue/client-hooks';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AlertIcon } from '@/components/ui/icons';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import type { AdminTier } from '@/server/services/admin-kits';
import { PriceCheckStatus } from './price-check-status';

const t = messages.adminKits.tier;
const k = messages.adminKits.kit;
const c = messages.adminCatalogue;

export type TierStatusPanelProps = { kitId: string; tier: AdminTier; tiers: AdminTier[] };

export function TierStatusPanel({ kitId, tier, tiers }: TierStatusPanelProps) {
  const [dialog, setDialog] = useState<'activate' | 'deactivate' | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [focusTick, setFocusTick] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const refresh = useRefresh();

  // Part B §15: after a change focus moves to "Shop status". Parent effects run after the dialog's close effect.
  useEffect(() => {
    if (focusTick > 0) heading.current?.focus();
  }, [focusTick]);

  const othersActive = tiers.filter((x) => x.id !== tier.id && x.isActive);

  function onActivate() {
    if (tier.includedCount === 0 || tier.pricePaise === null || tier.pricePaise < 100) {
      setAlert(messages.adminKits.errors.tierNeedsItem);
      return;
    }
    if (tier.priceCheck === 'above_mrp_total') {
      setAlert(t.tierAboveMrp(formatPaise(tier.mrpTotalPaise ?? 0)));
      return;
    }
    setAlert(null);
    setDialog('activate');
  }

  function confirm(active: boolean) {
    const fd = new FormData();
    fd.set('kitId', kitId);
    fd.set('tierId', tier.id);
    fd.set('active', active ? 'true' : 'false');
    fd.set('expectedUpdatedAt', tier.updatedAt);
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof setTierActiveAction>> | null;
      try {
        res = await setTierActiveAction(null, fd);
      } catch {
        res = null;
      }
      setDialog(null);
      if (!res || !('ok' in res) || !res.ok) {
        const error = res && 'error' in res ? res.error : null;
        setAlert(error ? (error.code === 'FORBIDDEN' ? k.forbidden : error.message || c.errors.saveFailed) : c.errors.saveFailed);
        if (error?.code === 'CONFLICT') refresh();
        return;
      }
      setAlert(null);
      refresh();
      setFocusTick((n) => n + 1);
    });
  }

  const showsWarning = tier.priceCheck !== null && tier.priceCheck !== 'ok';

  return (
    <section aria-labelledby="tier-shop-status" className="flex flex-col gap-3 rounded-card border border-line-soft bg-white p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="tier-shop-status" ref={heading} tabIndex={-1} className="font-serif text-h3 font-bold text-maroon-700 focus:outline-none">
          {k.shopStatus}
        </h2>
        <StatusBadge active={tier.isActive} />
      </div>
      {alert ? (
        <p role="alert" className="flex items-start gap-2 font-medium text-error">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
          <span>{alert}</span>
        </p>
      ) : null}
      {tier.isActive ? (
        <Button variant="secondary" className="self-start max-sm:w-full" onClick={() => {
          setAlert(null);
          setDialog('deactivate');
        }}>
          {t.deactivateTier}
        </Button>
      ) : (
        <Button className="self-start max-sm:w-full" onClick={onActivate}>
          {t.activateTier}
        </Button>
      )}
      <ConfirmDialog
        open={dialog === 'activate'}
        title={t.activateTierTitle(tier.name)}
        description={t.activateTierBody}
        confirmLabel={k.confirmActivate}
        cancelLabel={c.cancel}
        confirmLoading={pending}
        confirmLoadingText={c.saving}
        onConfirm={() => confirm(true)}
        onCancel={() => setDialog(null)}
      >
        {showsWarning ? <PriceCheckStatus status={tier.priceCheck} limitBp={null} /> : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === 'deactivate'}
        title={t.deactivateTierTitle(tier.name)}
        description={t.deactivateTierBody}
        confirmLabel={k.confirmDeactivate}
        cancelLabel={c.cancel}
        destructive
        confirmLoading={pending}
        confirmLoadingText={c.saving}
        onConfirm={() => confirm(false)}
        onCancel={() => setDialog(null)}
      >
        {othersActive.length === 0 ? (
          <p className="font-bold text-ink-900">{t.lastActiveTier}</p>
        ) : tier.isDefault ? (
          <p className="font-bold text-ink-900">{t.handOver(othersActive[0]?.name ?? '')}</p>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}
