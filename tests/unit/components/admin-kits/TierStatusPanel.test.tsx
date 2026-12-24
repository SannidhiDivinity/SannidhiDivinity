// 04a step 19 — TierStatusPanel, "Shop status" of one tier on the tier editor page (spec Part A AC-10 (a)–(d), AC-7
// D2, FR-3; Part B §10.5 tier status panel, §15 "Activate / deactivate → Shop status heading"; A11Y-17 text not colour;
// plan step 19 "activation"). The database decides (set_kit_tier_active, kit_tiers_guard); this panel explains and asks.
// Contract ('@/components/admin/kits/tier-status-panel', 'use client'):
//   export function TierStatusPanel(props: { kitId: string; tier: AdminTier; tiers: AdminTier[] })
//     tiers = every tier of the kit in display order (tier included). Rendered by the tier page only for a saved tier.
//   * <h2 tabIndex={-1}>"Shop status"</h2> and the 03a StatusBadge ("Active" / "Inactive").
//   * Inactive tier → button "Activate tier" (never disabled):
//       - includedCount === 0 or pricePaise null / < 100 → inline role="alert" "Add at least one included item and a
//         price first." (adminKits.errors.tierNeedsItem), no dialog, no action;
//       - priceCheck 'above_mrp_total' → inline role="alert" "The kit price is above the MRP total of its items ({MRP
//         total}). Lower the price or change the items first." (formatPaise(mrpTotalPaise)), no dialog, no action;
//       - else ConfirmDialog titled "Activate {tier}?" with "Customers can choose it once the kit is live." and, when
//         priceCheck is not 'ok' (and not null), the PriceCheckStatus label of that status; confirm "Activate".
//   * Active tier → button "Deactivate tier" → ConfirmDialog "Deactivate {tier}?" with "Customers can't choose it any
//     more." plus "This is the kit's last active tier. The kit will disappear from the shop." when no other tier of
//     `tiers` is active, else, when tier.isDefault, "It is shown first; {next} will be shown first instead." (next = the
//     first OTHER active tier in display order); confirm "Deactivate".
//   * Confirm → ONE setTierActiveAction(null, fd) with exactly kitId, tierId, active ('true' | 'false'),
//     expectedUpdatedAt (= tier.updatedAt). Success → dialog closed, router.refresh(), focus on "Shop status".
//     { error } → dialog closed, role="alert" with the error's message; CONFLICT also router.refresh().
import { act, fireEvent, render, screen } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { ComponentType, ReactNode } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminTier } from '@/server/services/admin-kits';
import { PRICE_CHECK_STATUS, TIER } from '../../../fixtures/admin-kits-copy';
import { adminTier, KIT_ID, rupees, T_TIER, TIER_BASIC, TIER_COMPLETE, TIER_STANDARD } from '../../../fixtures/admin-kits-editor';
import { calledActions, fields, formDataOf, kitsActionMocks } from '../../../fixtures/kits-actions-mock';
import { loadExport } from '../../../fixtures/load-component';

vi.mock('@/app/admin/kits/actions', async () => (await import('../../../fixtures/kits-actions-mock')).kitsActionMocks);
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/kits/a4a00000-0000-4000-8000-000000000001/tiers/a4b00000-0000-4000-8000-000000000001',
  useSearchParams: () => new URLSearchParams(),
}));

type Props = { kitId: string; tier: AdminTier; tiers: AdminTier[] };
let Panel: ComponentType<Props>;
beforeAll(async () => {
  const proto = HTMLDialogElement.prototype;
  proto.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  proto.close = vi.fn(function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  });
  Panel = await loadExport<ComponentType<Props>>('@/components/admin/kits/tier-status-panel', 'TierStatusPanel');
});
const setActive = vi.mocked(kitsActionMocks.setTierActiveAction);
beforeEach(() => {
  vi.clearAllMocks();
  for (const f of Object.values(kitsActionMocks)) f.mockImplementation(async () => ({ ok: true, data: null }));
});

function Wrap({ children }: { children: ReactNode }) {
  return <AppRouterContext.Provider value={router as never}>{children}</AppRouterContext.Provider>;
}
const BASIC = adminTier({ id: TIER_BASIC, name: 'Basic', isActive: false });
const STANDARD = adminTier({ id: TIER_STANDARD, name: 'Standard', sortOrder: 20, isActive: true, isDefault: true });
const COMPLETE = adminTier({ id: TIER_COMPLETE, name: 'Complete', sortOrder: 30, isActive: true });
const mount = (tier: AdminTier, tiers: AdminTier[]) => render(<Panel kitId={KIT_ID} tier={tier} tiers={tiers} />, { wrapper: Wrap });
const dialog = () => document.querySelector('dialog[open]') as HTMLElement | null;
const heading = () => screen.getByRole('heading', { level: 2, name: 'Shop status' });
async function click(el: HTMLElement) {
  await act(async () => {
    fireEvent.click(el);
  });
}

describe('Part B §10.5 TierStatusPanel', () => {
  it('A11Y-17 heading, "Inactive" badge as text, "Activate tier" enabled', () => {
    mount(BASIC, [BASIC, STANDARD]);
    expect(heading()).toHaveAttribute('tabindex', '-1');
    expect(screen.getByText('Inactive', { exact: true })).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: TIER.activateTier });
    expect(btn).toBeEnabled();
    expect(btn).not.toHaveAttribute('aria-disabled', 'true');
  });

  it.each([
    ['no included item', { includedCount: 0 }],
    ['no price', { pricePaise: null }],
    ['a price under ₹1', { pricePaise: 50 }],
  ] as const)('AC-10 (a) %s → inline alert, no dialog, no action', async (_l, over) => {
    mount(adminTier({ ...BASIC, ...over }), [BASIC]);
    await click(screen.getByRole('button', { name: TIER.activateTier }));
    expect(screen.getByRole('alert')).toHaveTextContent('Add at least one included item and a price first.');
    expect(dialog()).toBeNull();
    expect(calledActions()).toEqual([]);
  });

  it('AC-7 / D2 above the MRP total → inline alert naming the MRP total, no dialog', async () => {
    mount(adminTier({ ...BASIC, priceCheck: 'above_mrp_total', pricePaise: 30000, mrpTotalPaise: 24900 }), [BASIC]);
    await click(screen.getByRole('button', { name: TIER.activateTier }));
    expect(screen.getByRole('alert')).toHaveTextContent(TIER.tierAboveMrp(rupees(24900)));
    expect(dialog()).toBeNull();
    expect(calledActions()).toEqual([]);
  });

  it('AC-10 activate: dialog with body and the price-check warning; confirm → ONE action; refresh; focus "Shop status"', async () => {
    mount(adminTier({ ...BASIC, priceCheck: 'above_items_total' }), [BASIC, STANDARD]);
    await click(screen.getByRole('button', { name: TIER.activateTier }));
    const d = dialog() as HTMLElement;
    expect(d).toHaveTextContent(TIER.activateTierTitle('Basic'));
    expect(d).toHaveTextContent(TIER.activateTierBody);
    expect(d).toHaveTextContent(PRICE_CHECK_STATUS.above_items_total);
    expect(calledActions()).toEqual([]);
    await click(screen.getByRole('button', { name: 'Activate' }));
    expect(setActive).toHaveBeenCalledTimes(1);
    expect(fields(formDataOf(setActive.mock.calls[0]))).toEqual({ kitId: [KIT_ID], tierId: [TIER_BASIC], active: ['true'], expectedUpdatedAt: [T_TIER] });
    expect(dialog()).toBeNull();
    expect(router.refresh).toHaveBeenCalled();
    expect(heading()).toHaveFocus();
  });

  it('AC-10 an ok tier: no price-check warning in the dialog', async () => {
    mount(BASIC, [BASIC]);
    await click(screen.getByRole('button', { name: TIER.activateTier }));
    expect(dialog()).not.toHaveTextContent(PRICE_CHECK_STATUS.ok);
    expect(dialog()).not.toHaveTextContent(PRICE_CHECK_STATUS.above_items_total);
  });

  it('AC-10 (d) deactivating the default with another active tier → the hand-over line', async () => {
    mount(STANDARD, [BASIC, STANDARD, COMPLETE]);
    await click(screen.getByRole('button', { name: TIER.deactivateTier }));
    const d = dialog() as HTMLElement;
    expect(d).toHaveTextContent(TIER.deactivateTierTitle('Standard'));
    expect(d).toHaveTextContent(TIER.deactivateTierBody);
    expect(d).toHaveTextContent(TIER.handOver('Complete'));
    expect(d).not.toHaveTextContent(TIER.lastActiveTier);
    await click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(fields(formDataOf(setActive.mock.calls[0]))).toEqual({ kitId: [KIT_ID], tierId: [TIER_STANDARD], active: ['false'], expectedUpdatedAt: [T_TIER] });
  });

  it('AC-10 (d) the last active tier → "the kit will disappear from the shop"', async () => {
    mount(STANDARD, [BASIC, STANDARD]);
    await click(screen.getByRole('button', { name: TIER.deactivateTier }));
    expect(dialog()).toHaveTextContent(TIER.lastActiveTier);
    expect(dialog()).not.toHaveTextContent('will be shown first instead');
  });

  it('AC-10 a non-default active tier with others active: neither extra line', async () => {
    mount(COMPLETE, [BASIC, STANDARD, COMPLETE]);
    await click(screen.getByRole('button', { name: TIER.deactivateTier }));
    expect(dialog()).not.toHaveTextContent(TIER.lastActiveTier);
    expect(dialog()).not.toHaveTextContent('will be shown first instead');
  });

  it('FR-5 a refusal: dialog closed, the message as an alert; CONFLICT also refreshes', async () => {
    setActive.mockImplementationOnce(async () => ({ error: { code: 'CONFLICT', message: "We've loaded the latest version. Check it, then try again." } }));
    mount(BASIC, [BASIC]);
    await click(screen.getByRole('button', { name: TIER.activateTier }));
    await click(screen.getByRole('button', { name: 'Activate' }));
    expect(dialog()).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent("We've loaded the latest version. Check it, then try again.");
    expect(router.refresh).toHaveBeenCalled();
  });
});
