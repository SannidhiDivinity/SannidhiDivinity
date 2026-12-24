// 04a step 17 — KitActivationPanel, the "Shop status" panel of the kit page (spec Part A AC-10 (a)–(c), FR-3; Part B §9
// activation checklist, Activate / Deactivate, §15 focus, §18 UQ1 "Also activate n tiers"; plan step 17, P5;
// A11Y-17 icon + text). The database is the control (kits_guard, kit_tiers_guard); this panel explains and asks.
// Contract ('@/components/admin/kits/kit-activation-panel', 'use client'):
//   export function KitActivationPanel(props: {
//     kit: AdminKit;                    // getKitAdmin(...).kit (fields used: id, name, isActive, imagePath, updatedAt)
//     tiers: AdminTier[];               // getKitAdmin(...).tiers, display order (fields used: id, name, isActive,
//                                       //   includedCount, pricePaise, priceCheck, stockStatus, updatedAt)
//     pooja: { name: string; isActive: boolean } | null;   // the linked pooja, null when none
//   })
//   * <h2 tabIndex={-1}>"Shop status"</h2>, StatusBadge ("Active" / "Inactive"), visibility line: active kit → "Live on
//     the shop"; inactive kit → "Hidden: kit is inactive".
//   * <ul aria-label="Ready to go live">, one <li> per check, each an <svg aria-hidden="true"> + text, in this order:
//       tier  (required) met iff some tier isActive && includedCount > 0: "1 or more active tiers with included items";
//             else "Needs an active tier with at least one included item" + link "Add tier" → /admin/kits/<id>/tiers/new
//             when the kit has no tier, else link "Go to tiers" → #tiers (the Tiers h2 on the kit page has id="tiers").
//       price (warning) n = active tiers whose priceCheck is not 'ok' and not null: 0 → "Every active tier passes the
//             price check"; else "{n} active tier(s) need(s) a price check" + link "See price check" → /admin/kits/price-check.
//       stock (warning) met iff some ACTIVE tier has stockStatus !== 'out_of_stock': "At least one tier is in stock";
//             else "Every tier is out of stock: the shop will show 'Out of stock'".
//       image (warning) kit.imagePath !== null: "Has an image" / "No image: the shop will show 'Image coming soon'".
//       pooja (warning, only when pooja !== null): "Pooja '{name}' is active" / "Pooja '{name}' is inactive: the kit
//             shows without it".
//   * Inactive kit → button "Activate kit", ALWAYS enabled (never disabled / aria-disabled). "Eligible" tiers =
//     !isActive && includedCount > 0 && pricePaise >= 100 && priceCheck !== 'above_mrp_total' (those the guard would
//     accept), in display order.
//       - tier check NOT met and no eligible tier → inline role="alert" "Activate a tier with at least one included
//         item first.", NO dialog, NO action, focus moves to the tier check's link.
//       - otherwise ConfirmDialog titled "Activate {kit}?" with "It will appear on the shop within a minute.", then one
//         line per NOT-met warning (the checklist text verbatim), then — only when eligible tiers exist — a checkbox
//         "Also activate {n} tiers that have included items and a price", ticked by default. Confirm "Activate",
//         cancel "Cancel". Nothing is sent before confirm.
//       - confirm → ONE activateKitAction(null, fd): id, expectedUpdatedAt = kit.updatedAt, and for each eligible
//         tier IN DISPLAY ORDER (only when the box is ticked) a repeated tierId and tierUpdatedAt (= that tier's
//         updatedAt as read by the page). Unticked → no tier fields at all.
//       - success → dialog closes, router.refresh(), toast "{kit} is active. It will show on the shop within a
//         minute.", focus on the "Shop status" heading.
//       - { error } with details.tierId (review 2026-12-24): router.refresh() in every case, so a tier that was refused
//         drops out of the eligible list and the next try carries fresh tokens; focus inside a role="alert" box that
//         holds, by code:
//           CONFLICT  exactly "{tier name} was changed after you opened this page, so the kit was not activated.
//                     We've loaded the latest version. Check it, then try again." (adminKits copy, KIT.tierChanged)
//                     and nothing else (not the server message, not the "couldn't be activated" line);
//           any other "{tier name} couldn't be activated, so the kit was not activated." and the error's message.
//         Without details.tierId → the same box with the error's message only.
//   * Active kit → button "Deactivate kit" → ConfirmDialog "Deactivate {kit}?" with "It disappears from the shop within
//     a minute. Nothing is deleted, and you can activate it again." plus, when pooja !== null && pooja.isActive,
//     "It is also removed from the home page and the {pooja} page."; confirm "Deactivate" → ONE
//     setKitActiveAction(null, fd): id, active = 'false', expectedUpdatedAt = kit.updatedAt.
//   * The panel renders inside the app router (useRefresh / useRouter); a ToastProvider may be absent (no-op).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { ComponentType, ReactNode } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { STATUS as STATUS_LABELS } from '../../../fixtures/admin-catalogue-copy';
import { KIT } from '../../../fixtures/admin-kits-copy';
import { calledActions, fields, formDataOf, kitsActionMocks } from '../../../fixtures/kits-actions-mock';
import { loadExport } from '../../../fixtures/load-component';

vi.mock('@/app/admin/kits/actions', async () => (await import('../../../fixtures/kits-actions-mock')).kitsActionMocks);

type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';
type PriceCheck = 'ok' | 'above_mrp_total' | 'above_items_total' | 'discount_over_limit' | null;
type AdminKit = {
  id: string;
  poojaId: string | null;
  slug: string;
  name: string;
  nameTa: string | null;
  description: string | null;
  imagePath: string | null;
  sortOrder: number;
  isActive: boolean;
  defaultTierId: string | null;
  popularTierId: string | null;
  updatedAt: string;
};
type AdminTier = {
  id: string;
  slug: string;
  name: string;
  nameTa: string | null;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  isDefault: boolean;
  isPopular: boolean;
  pricingMode: 'fixed' | 'calculated';
  fixedPricePaise: number | null;
  discountType: 'none' | 'percent' | 'amount';
  discountValue: number;
  includedCount: number;
  optionalCount: number;
  itemsTotalPaise: number;
  mrpTotalPaise: number;
  pricePaise: number;
  savingPaise: number;
  discountBp: number | null;
  priceCheck: PriceCheck;
  availableKits: number;
  limitingSku: string | null;
  stockStatus: StockStatus;
  updatedAt: string;
};
type Props = { kit: AdminKit; tiers: AdminTier[]; pooja: { name: string; isActive: boolean } | null };
let Panel: ComponentType<Props>;

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/kits/a4a00000-0000-4000-8000-000000000001',
  useSearchParams: () => new URLSearchParams(),
}));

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
  Panel = await loadExport<ComponentType<Props>>('@/components/admin/kits/kit-activation-panel', 'KitActivationPanel');
});
beforeEach(() => {
  vi.clearAllMocks();
  for (const f of Object.values(kitsActionMocks)) f.mockImplementation(async () => ({ ok: true, data: null }));
});

const KIT_ID = 'a4a00000-0000-4000-8000-000000000001';
const T1 = 'a4b00000-0000-4000-8000-000000000001';
const T2 = 'a4b00000-0000-4000-8000-000000000002';
const T3 = 'a4b00000-0000-4000-8000-000000000003';
const KIT_T = '2026-12-23T10:00:01.000123+00:00';
const NAME = 'Ganapathy Homam Kit';

const kit = (over: Partial<AdminKit> = {}): AdminKit => ({
  id: KIT_ID,
  poojaId: 'a4c00000-0000-4000-8000-000000000001',
  slug: 'ganapathy-homam-kit',
  name: NAME,
  nameTa: null,
  description: null,
  imagePath: 'kits/a4a00000-0000-4000-8000-000000000001/a4900000-0000-4000-8000-000000000001.png',
  sortOrder: 10,
  isActive: false,
  defaultTierId: T1,
  popularTierId: null,
  updatedAt: KIT_T,
  ...over,
});
const tier = (id: string, name: string, over: Partial<AdminTier> = {}): AdminTier => ({
  id,
  slug: name.toLowerCase(),
  name,
  nameTa: null,
  description: null,
  sortOrder: 10,
  isActive: true,
  isDefault: false,
  isPopular: false,
  pricingMode: 'fixed',
  fixedPricePaise: 49900,
  discountType: 'none',
  discountValue: 0,
  includedCount: 3,
  optionalCount: 0,
  itemsTotalPaise: 52000,
  mrpTotalPaise: 60000,
  pricePaise: 49900,
  savingPaise: 2100,
  discountBp: 403,
  priceCheck: 'ok',
  availableKits: 4,
  limitingSku: 'SAM-CAMPHOR-10G',
  stockStatus: 'in_stock',
  updatedAt: `2026-12-23T09:00:0${id.slice(-1)}.5+00:00`,
  ...over,
});
const POOJA = { name: 'Ganapathy Homam', isActive: true };

function Wrap({ children }: { children: ReactNode }) {
  return <AppRouterContext.Provider value={router as never}>{children}</AppRouterContext.Provider>;
}
const mount = (p: Partial<Props> = {}) => render(<Panel kit={kit()} tiers={[tier(T1, 'Basic')]} pooja={POOJA} {...p} />, { wrapper: Wrap });
const checklist = () => screen.getByRole('list', { name: KIT.checklist });
const openDialog = () => document.querySelector('dialog[open]') as HTMLElement | null;
const heading = () => screen.getByRole('heading', { level: 2, name: KIT.shopStatus });

describe('Part B §9 KitActivationPanel status and checklist', () => {
  it('AC-10 heading, status, visibility, and five checks (all met) each with an icon', () => {
    mount();
    expect(heading()).toBeInTheDocument();
    expect(screen.getByText(STATUS_LABELS.inactive, { exact: true })).toBeInTheDocument();
    expect(screen.getByText(KIT.hiddenInactive)).toBeInTheDocument();
    const items = within(checklist()).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    expect(items.map((li) => li.textContent?.trim())).toEqual([KIT.tierMet, KIT.priceMet, KIT.stockMet, KIT.imageMet, KIT.poojaMet(POOJA.name)]);
    for (const li of items) expect(li.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('Part B §9 an active kit shows "Active" and "Live on the shop"', () => {
    mount({ kit: kit({ isActive: true }) });
    expect(screen.getByText(STATUS_LABELS.active, { exact: true })).toBeInTheDocument();
    expect(screen.getByText(KIT.live)).toBeInTheDocument();
  });

  it('Part B §9 no pooja linked → four checks (no pooja line)', () => {
    mount({ pooja: null });
    expect(within(checklist()).getAllByRole('listitem')).toHaveLength(4);
    expect(checklist().textContent).not.toMatch(/Pooja '/);
  });

  it('Part B §9 nothing met: each not-met text, "Go to tiers" → #tiers and "See price check"', () => {
    mount({
      kit: kit({ imagePath: null }),
      tiers: [tier(T1, 'Basic', { isActive: false }), tier(T2, 'Standard', { isActive: true, includedCount: 0, priceCheck: null, stockStatus: 'out_of_stock' })],
      pooja: { name: 'Varalakshmi Vratam', isActive: false },
    });
    const text = checklist().textContent ?? '';
    for (const s of [KIT.tierNotMet, KIT.priceMet, KIT.stockNotMet, KIT.imageNotMet, KIT.poojaNotMet('Varalakshmi Vratam')]) expect(text).toContain(s);
    expect(within(checklist()).getByRole('link', { name: KIT.goToTiers })).toHaveAttribute('href', '#tiers');
  });

  it('Part B §9 a kit with no tier at all → "Add tier" → /admin/kits/<id>/tiers/new', () => {
    mount({ tiers: [] });
    expect(within(checklist()).getByRole('link', { name: KIT.addTier })).toHaveAttribute('href', `/admin/kits/${KIT_ID}/tiers/new`);
    expect(within(checklist()).queryByRole('link', { name: KIT.goToTiers })).toBeNull();
  });

  it.each([
    [[tier(T1, 'Basic'), tier(T2, 'Standard', { priceCheck: 'discount_over_limit' })], KIT.priceNotMet(1)],
    [[tier(T1, 'Basic', { priceCheck: 'above_items_total' }), tier(T2, 'Standard', { priceCheck: 'above_mrp_total' })], KIT.priceNotMet(2)],
  ])('AC-13 price check warning counts active tiers that are not ok (%#)', (tiers, text) => {
    mount({ tiers });
    expect(checklist().textContent).toContain(text);
    expect(within(checklist()).getByRole('link', { name: KIT.seePriceCheck })).toHaveAttribute('href', '/admin/kits/price-check');
  });

  it('AC-13 inactive tiers and tiers with status null never count for the price check', () => {
    mount({
      tiers: [tier(T1, 'Basic'), tier(T2, 'Draft', { isActive: false, priceCheck: 'above_mrp_total' }), tier(T3, 'Empty', { includedCount: 0, priceCheck: null })],
    });
    expect(checklist().textContent).toContain(KIT.priceMet);
  });

  it('AC-17 stock is met when any ACTIVE tier is in or low on stock; inactive in-stock tiers do not count', () => {
    mount({ tiers: [tier(T1, 'Basic', { stockStatus: 'out_of_stock' }), tier(T2, 'Standard', { isActive: false, stockStatus: 'in_stock' })] });
    expect(checklist().textContent).toContain(KIT.stockNotMet);
  });
});

describe('AC-10 / P5 activation: one blocker, warnings in the dialog, "Also activate n tiers"', () => {
  it('AC-10 "Activate kit" is enabled even when blocked', () => {
    mount({ tiers: [tier(T1, 'Draft', { isActive: false, includedCount: 0, priceCheck: null })] });
    const btn = screen.getByRole('button', { name: KIT.activateKit });
    expect(btn).toBeEnabled();
    expect(btn).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('AC-10 no active tier with items and none eligible → inline alert, no dialog, no action, focus to "Go to tiers"', () => {
    mount({
      tiers: [tier(T1, 'Draft', { isActive: false, includedCount: 0, priceCheck: null }), tier(T2, 'Over MRP', { isActive: false, priceCheck: 'above_mrp_total' })],
    });
    fireEvent.click(screen.getByRole('button', { name: KIT.activateKit }));
    expect(screen.getByRole('alert')).toHaveTextContent(KIT.blocker);
    expect(openDialog()).toBeNull();
    expect(screen.getByRole('link', { name: KIT.goToTiers })).toHaveFocus();
    expect(calledActions()).toEqual([]);
  });

  it('AC-10 no tier at all → the same alert, focus to "Add tier"', () => {
    mount({ tiers: [] });
    fireEvent.click(screen.getByRole('button', { name: KIT.activateKit }));
    expect(screen.getByRole('alert')).toHaveTextContent(KIT.blocker);
    expect(within(checklist()).getByRole('link', { name: KIT.addTier })).toHaveFocus();
    expect(calledActions()).toEqual([]);
  });

  it('AC-10 ready kit, nothing eligible → dialog with title and body, no warning lines, no checkbox; nothing sent before confirm', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: KIT.activateKit }));
    const dialog = openDialog()!;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain(KIT.activateTitle(NAME));
    expect(dialog.textContent).toContain(KIT.activateBody);
    for (const s of [KIT.stockNotMet, KIT.imageNotMet, KIT.priceNotMet(1)]) expect(dialog.textContent).not.toContain(s);
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(calledActions()).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: KIT.cancel }));
    expect(openDialog()).toBeNull();
    expect(calledActions()).toEqual([]);
  });

  it('Part B §9 the dialog lists every not-met warning (checklist text verbatim)', () => {
    mount({
      kit: kit({ imagePath: null }),
      tiers: [tier(T1, 'Basic', { priceCheck: 'above_items_total', stockStatus: 'out_of_stock' })],
      pooja: { name: 'Varalakshmi Vratam', isActive: false },
    });
    fireEvent.click(screen.getByRole('button', { name: KIT.activateKit }));
    const text = openDialog()?.textContent ?? '';
    for (const s of [KIT.priceNotMet(1), KIT.stockNotMet, KIT.imageNotMet, KIT.poojaNotMet('Varalakshmi Vratam')]) expect(text).toContain(s);
  });

  it('P5 eligible inactive tiers → ticked "Also activate 2 tiers…"; confirm sends id, token and the pairs in display order', async () => {
    const tiers = [
      tier(T1, 'Basic', { sortOrder: 10 }),
      tier(T2, 'Standard', { sortOrder: 20, isActive: false }),
      tier(T3, 'Complete', { sortOrder: 30, isActive: false, pricingMode: 'calculated', fixedPricePaise: null }),
    ];
    kitsActionMocks.activateKitAction.mockResolvedValue({ ok: true, data: { isActive: true, updatedAt: '2026-12-23T11:00:00+00:00', tiers: [] } });
    mount({ tiers });
    fireEvent.click(screen.getByRole('button', { name: KIT.activateKit }));
    const dialog = openDialog()!;
    const box = within(dialog).getByRole('checkbox', { name: KIT.alsoActivate(2) });
    expect(box).toBeChecked();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: KIT.confirmActivate }));
    });
    expect(kitsActionMocks.activateKitAction).toHaveBeenCalledTimes(1);
    const f = fields(formDataOf(kitsActionMocks.activateKitAction.mock.calls[0]));
    expect(f.id).toEqual([KIT_ID]);
    expect(f.expectedUpdatedAt).toEqual([KIT_T]);
    expect(f.tierId).toEqual([T2, T3]);
    expect(f.tierUpdatedAt).toEqual([tiers[1].updatedAt, tiers[2].updatedAt]);
    expect(kitsActionMocks.setKitActiveAction).not.toHaveBeenCalled();
    expect(kitsActionMocks.setTierActiveAction).not.toHaveBeenCalled();
  });

  it('P5 eligible = inactive, ≥ 1 included item, price ≥ ₹1 and not above the MRP total (singular copy for one)', () => {
    mount({
      tiers: [
        tier(T1, 'Basic'),
        tier(T2, 'Empty', { isActive: false, includedCount: 0, priceCheck: null }),
        tier(T3, 'Over MRP', { isActive: false, priceCheck: 'above_mrp_total' }),
        tier('a4b00000-0000-4000-8000-000000000004', 'Cheap', { isActive: false, pricePaise: 0 }),
        tier('a4b00000-0000-4000-8000-000000000005', 'Ready', { isActive: false }),
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: KIT.activateKit }));
    expect(within(openDialog()!).getByRole('checkbox', { name: KIT.alsoActivate(1) })).toBeChecked();
  });

  it('UQ1 no active tier but eligible ones → the dialog opens (no blocker alert) and offers them', () => {
    mount({ kit: kit({ defaultTierId: null }), tiers: [tier(T1, 'Basic', { isActive: false }), tier(T2, 'Standard', { isActive: false })] });
    fireEvent.click(screen.getByRole('button', { name: KIT.activateKit }));
    expect(screen.queryByText(KIT.blocker)).toBeNull();
    expect(within(openDialog()!).getByRole('checkbox', { name: KIT.alsoActivate(2) })).toBeChecked();
  });

  it('P5 unticked → activateKitAction with no tier fields', async () => {
    mount({ tiers: [tier(T1, 'Basic'), tier(T2, 'Standard', { isActive: false })] });
    fireEvent.click(screen.getByRole('button', { name: KIT.activateKit }));
    const dialog = openDialog()!;
    fireEvent.click(within(dialog).getByRole('checkbox', { name: KIT.alsoActivate(1) }));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: KIT.confirmActivate }));
    });
    const f = fields(formDataOf(kitsActionMocks.activateKitAction.mock.calls[0]));
    expect(f.id).toEqual([KIT_ID]);
    expect(f.tierId).toBeUndefined();
    expect(f.tierUpdatedAt).toBeUndefined();
  });

  it('Part B §15 success → dialog closed, router.refresh(), focus on "Shop status"', async () => {
    kitsActionMocks.activateKitAction.mockResolvedValue({ ok: true, data: { isActive: true, updatedAt: '2026-12-23T11:00:00+00:00', tiers: [] } });
    mount();
    fireEvent.click(screen.getByRole('button', { name: KIT.activateKit }));
    await act(async () => {
      fireEvent.click(within(openDialog()!).getByRole('button', { name: KIT.confirmActivate }));
    });
    await waitFor(() => expect(openDialog()).toBeNull());
    expect(router.refresh).toHaveBeenCalled();
    await waitFor(() => expect(heading()).toHaveFocus());
  });

  it('P5 a tier CONFLICT → alert reads exactly "{tier} was changed after you opened this page, …"; focus inside; page refreshed', async () => {
    kitsActionMocks.activateKitAction.mockResolvedValue({
      error: { code: 'CONFLICT', message: 'Someone else changed this tier.', details: { updatedAt: '2026-12-23T11:00:00+00:00', tierId: T2, activatedTierIds: [] } },
    });
    mount({ tiers: [tier(T1, 'Basic'), tier(T2, 'Standard', { isActive: false })] });
    fireEvent.click(screen.getByRole('button', { name: KIT.activateKit }));
    await act(async () => {
      fireEvent.click(within(openDialog()!).getByRole('button', { name: KIT.confirmActivate }));
    });
    const alert = await screen.findByRole('alert');
    expect((alert.textContent ?? '').replace(/\s+/g, ' ').trim()).toBe(KIT.tierChanged('Standard'));
    expect(alert.textContent).not.toContain('Someone else changed this tier.');
    expect(alert.textContent).not.toContain("couldn't be activated");
    await waitFor(() => expect(alert.contains(document.activeElement)).toBe(true));
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('P5 any other tier refusal → "{tier} couldn\'t be activated, …" plus the server message; page refreshed so the tier leaves the eligible list', async () => {
    kitsActionMocks.activateKitAction.mockResolvedValue({
      error: { code: 'KIT_TIER_NEEDS_ITEM', message: 'Add at least one included item and a price first.', details: { tierId: T2, activatedTierIds: [] } },
    });
    mount({ tiers: [tier(T1, 'Basic'), tier(T2, 'Standard', { isActive: false })] });
    fireEvent.click(screen.getByRole('button', { name: KIT.activateKit }));
    await act(async () => {
      fireEvent.click(within(openDialog()!).getByRole('button', { name: KIT.confirmActivate }));
    });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(KIT.tierRefused('Standard'));
    expect(alert).toHaveTextContent('Add at least one included item and a price first.');
    expect(alert.textContent).not.toContain('was changed after you opened this page');
    await waitFor(() => expect(alert.contains(document.activeElement)).toBe(true));
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('AC-10 (c) the kit refused (no tierId) → alert with the server message only', async () => {
    kitsActionMocks.activateKitAction.mockResolvedValue({
      error: { code: 'KIT_NEEDS_ACTIVE_TIER', message: KIT.blocker, details: { activatedTierIds: [] } },
    });
    mount({ kit: kit({ defaultTierId: null }), tiers: [tier(T1, 'Basic', { isActive: false })] });
    fireEvent.click(screen.getByRole('button', { name: KIT.activateKit }));
    const dialog = openDialog()!;
    fireEvent.click(within(dialog).getByRole('checkbox', { name: KIT.alsoActivate(1) }));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: KIT.confirmActivate }));
    });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(KIT.blocker);
    expect(alert.textContent).not.toContain("couldn't be activated");
  });
});

describe('AC-10 deactivation', () => {
  it('Part B §9 active kit → "Deactivate kit" dialog; linked active pooja adds the home/pooja sentence', async () => {
    mount({ kit: kit({ isActive: true }) });
    expect(screen.queryByRole('button', { name: KIT.activateKit })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: KIT.deactivateKit }));
    const dialog = openDialog()!;
    expect(dialog.textContent).toContain(KIT.deactivateTitle(NAME));
    expect(dialog.textContent).toContain(KIT.deactivateBody);
    expect(dialog.textContent).toContain(KIT.deactivateAlso(POOJA.name));
    expect(calledActions()).toEqual([]);
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: KIT.confirmDeactivate }));
    });
    expect(kitsActionMocks.setKitActiveAction).toHaveBeenCalledTimes(1);
    const f = fields(formDataOf(kitsActionMocks.setKitActiveAction.mock.calls[0]));
    expect(f).toMatchObject({ id: [KIT_ID], active: ['false'], expectedUpdatedAt: [KIT_T] });
    expect(kitsActionMocks.activateKitAction).not.toHaveBeenCalled();
  });

  it.each([
    ['no pooja', null],
    ['an inactive pooja', { name: 'Ganapathy Homam', isActive: false }],
  ])('Part B §9 %s → no home/pooja sentence', (_label, pooja) => {
    mount({ kit: kit({ isActive: true }), pooja });
    fireEvent.click(screen.getByRole('button', { name: KIT.deactivateKit }));
    expect(openDialog()?.textContent).not.toContain('It is also removed from the home page');
  });
});
