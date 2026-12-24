// 04a step 21 — "used in kits" on the 03a screens (spec Part A AC-16; Part B §14; A11Y-20; plan step 21). Advisory
// only: never blocks a dialog or a save. The pages' reads are pinned in tests/unit/admin/catalogue-kit-usage-pages.test.tsx.
// Contract ('@/components/admin/catalogue/kit-usage-notice'):
//   export type KitUsageState = { status: 'ok'; uses: KitUsage[] } | { status: 'error' };
//     uses = admin_kit_usage rows (kitUsage() values) for the variant(s) concerned, in the read's order.
//   Grouping rule (everywhere): a kit = distinct kitId, in order of first appearance; its tiers = distinct tier names
//   in order of first appearance; "{Kit} ({Tier}, {Tier})" per kit; at most 5 kits, then ", and {n} more"
//   (USAGE.andMore(n)); kits joined with ", ".
//   export function KitUsageWarning(props: { usage: KitUsageState })      (inside the 03a deactivate dialogs)
//     ok → up to two <p>: USAGE.productIncluded(n, list) over rows with role 'included' AND kitIsActive AND
//       tierIsActive (only when n > 0); USAGE.extraIn(k) with k = distinct kits over rows with role 'optional' AND
//       kitIsActive AND tierIsActive (only when k > 0); nothing at all when neither applies.
//     error → one <p> USAGE.failed ("We couldn't check which kits use this.").
//   export function KitUsageNotice(props: { usage: KitUsageState })       (variant edit form, under Price)
//     ok with rows → <p role="note"> (info icon <svg aria-hidden="true">) USAGE.usedIn(n, list) over ALL rows (any role,
//       active or not) and a link "See price check" → /admin/kits/price-check; ok with no rows → renders nothing;
//     error → <p role="note"> USAGE.failed.
//   export function kitUsageKitCount(uses: KitUsage[]): number          distinct kits over all rows (variants list
//     "In {n} kits").
//   03a components gain an OPTIONAL prop `kitUsage?: KitUsageState` (absent → exactly as before, IO screens unchanged):
//     VariantToggle — the deactivate dialog (an active variant) renders <KitUsageWarning usage={kitUsage} /> under its
//       body; the dialog stays confirmable (Deactivate still sends setVariantActiveAction).
//     ActivationPanel — the same in the "Deactivate {product}?" dialog.
//     VariantForm (edit mode) — <KitUsageNotice usage={kitUsage} /> right after the Price field.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { ComponentType, ReactNode } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KitUsage } from '@/server/services/admin-kits';
import { KIT, USAGE } from '../../../fixtures/admin-kits-copy';
import { kitUse } from '../../../fixtures/admin-kits-editor';
import { loadExport } from '../../../fixtures/load-component';

const catalogueActions = vi.hoisted(() => ({ setVariantActiveAction: vi.fn(async () => ({ ok: true, data: null })), setProductActiveAction: vi.fn(async () => ({ ok: true, data: null })) }));
vi.mock('@/app/admin/catalogue/actions', () => catalogueActions);
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/catalogue/products/30000000-0000-4000-8000-000000000021/variants',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('server-only', () => ({}));

type KitUsageState = { status: 'ok'; uses: KitUsage[] } | { status: 'error' };
let KitUsageWarning: ComponentType<{ usage: KitUsageState }>;
let KitUsageNotice: ComponentType<{ usage: KitUsageState }>;
let kitUsageKitCount: (uses: KitUsage[]) => number;
let VariantToggle: ComponentType<Record<string, unknown>>;
const MOD = '@/components/admin/catalogue/kit-usage-notice';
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
  KitUsageWarning = await loadExport<ComponentType<{ usage: KitUsageState }>>(MOD, 'KitUsageWarning');
  KitUsageNotice = await loadExport<ComponentType<{ usage: KitUsageState }>>(MOD, 'KitUsageNotice');
  kitUsageKitCount = await loadExport<(u: KitUsage[]) => number>(MOD, 'kitUsageKitCount');
  VariantToggle = await loadExport<ComponentType<Record<string, unknown>>>('@/components/admin/catalogue/variant-toggle', 'VariantToggle');
});
beforeEach(() => vi.clearAllMocks());

const KA = 'a4a00000-0000-4000-8000-00000000000a';
const KB = 'a4a00000-0000-4000-8000-00000000000b';
const KC = 'a4a00000-0000-4000-8000-00000000000c';
const k = (id: string, name: string, tierName: string, over: Partial<KitUsage> = {}) =>
  kitUse({ kitId: id, kitName: name, tierId: `${id.slice(0, 30)}${tierName.length.toString().padStart(6, '0')}`, tierName, ...over });

// The A11Y-20 shape: SAM-CAMPHOR-10G in kit A (Basic, Standard, Complete) and kit B (Standard), all included.
const FIXTURE_LIKE: KitUsage[] = [
  k(KA, 'Ganapathy Homam Kit', 'Basic'),
  k(KA, 'Ganapathy Homam Kit', 'Standard'),
  k(KA, 'Ganapathy Homam Kit', 'Complete'),
  k(KB, 'Navagraha Shanti Kit', 'Standard'),
];
const LIST = 'Ganapathy Homam Kit (Basic, Standard, Complete), Navagraha Shanti Kit (Standard)';

describe('Part B §14 KitUsageWarning (dialogs)', () => {
  it('A11Y-20 two active kits, included: names both kits and tiers and says they will show "Out of stock"', () => {
    const { container } = render(<KitUsageWarning usage={{ status: 'ok', uses: FIXTURE_LIKE }} />);
    expect(container).toHaveTextContent(USAGE.productIncluded(2, LIST));
    expect(container).not.toHaveTextContent('optional extra');
  });

  it('Part B §14 inactive kits and inactive tiers do not count as "will show Out of stock"; extras get their own line', () => {
    const uses = [
      k(KA, 'Kit A', 'Basic'),
      k(KA, 'Kit A', 'Draft', { tierIsActive: false }),
      k(KB, 'Kit B', 'Main', { kitIsActive: false }),
      k(KC, 'Kit C', 'Main', { role: 'optional' }),
    ];
    const { container } = render(<KitUsageWarning usage={{ status: 'ok', uses }} />);
    expect(container).toHaveTextContent(USAGE.productIncluded(1, 'Kit A (Basic)'));
    expect(container).toHaveTextContent(USAGE.extraIn(1));
    expect(container.querySelectorAll('p')).toHaveLength(2);
  });

  it('Part B §14 at most 5 kits named, then "and {n} more"', () => {
    const uses = Array.from({ length: 7 }, (_, i) => k(`a4a00000-0000-4000-8000-00000000010${i}`, `Kit ${i + 1}`, 'Main'));
    const { container } = render(<KitUsageWarning usage={{ status: 'ok', uses }} />);
    expect(container).toHaveTextContent(USAGE.productIncluded(7, `Kit 1 (Main), Kit 2 (Main), Kit 3 (Main), Kit 4 (Main), Kit 5 (Main), ${USAGE.andMore(2)}`));
  });

  it('Part B §14 nothing to say → nothing rendered', () => {
    const { container } = render(<KitUsageWarning usage={{ status: 'ok', uses: [k(KA, 'Kit A', 'Basic', { kitIsActive: false })] }} />);
    expect(container.textContent).toBe('');
  });

  it('Part B §14 / 03a D8 a failed read → "We couldn\'t check which kits use this."', () => {
    const { container } = render(<KitUsageWarning usage={{ status: 'error' }} />);
    expect(container).toHaveTextContent(USAGE.failed);
  });
});

describe('Part B §14 KitUsageNotice (variant edit form)', () => {
  it('Part B §14 "Used in {n} kits: …" over every row (any role, active or not), as a note with an icon and the price-check link', () => {
    const uses = [...FIXTURE_LIKE, k(KC, 'Fixture Inactive Kit', 'Draft', { kitIsActive: false, role: 'optional' })];
    render(<KitUsageNotice usage={{ status: 'ok', uses }} />);
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent(USAGE.usedIn(3, `${LIST}, Fixture Inactive Kit (Draft)`));
    expect(note.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByRole('link', { name: KIT.seePriceCheck })).toHaveAttribute('href', '/admin/kits/price-check');
  });

  it('Part B §14 unused → nothing', () => {
    const { container } = render(<KitUsageNotice usage={{ status: 'ok', uses: [] }} />);
    expect(container.textContent).toBe('');
  });

  it('Part B §14 failed read → the note says so', () => {
    render(<KitUsageNotice usage={{ status: 'error' }} />);
    expect(screen.getByRole('note')).toHaveTextContent(USAGE.failed);
  });

  it('Part B §14 kitUsageKitCount counts distinct kits over all rows', () => {
    expect(kitUsageKitCount(FIXTURE_LIKE)).toBe(2);
    expect(kitUsageKitCount([])).toBe(0);
  });
});

describe('Part B §14 the 03a variant deactivate dialog carries the warning and stays confirmable', () => {
  function Wrap({ children }: { children: ReactNode }) {
    return <AppRouterContext.Provider value={router as never}>{children}</AppRouterContext.Provider>;
  }
  const base = {
    productId: '30000000-0000-4000-8000-000000000021',
    variantId: '40000000-0000-4000-8000-000000000211',
    sku: 'SAM-CAMPHOR-10G',
    isActive: true,
    updatedAt: '2026-12-23T10:00:00.000000+00:00',
    isLastActiveVariant: false,
  };

  it('A11Y-20 the dialog names both kits; "Deactivate" still sends the 03a action once', async () => {
    render(<VariantToggle {...base} kitUsage={{ status: 'ok', uses: FIXTURE_LIKE }} />, { wrapper: Wrap });
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate variant SAM-CAMPHOR-10G' }));
    const dialog = document.querySelector('dialog[open]') as HTMLElement;
    expect(dialog).toHaveTextContent(USAGE.productIncluded(2, LIST));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    });
    expect(catalogueActions.setVariantActiveAction).toHaveBeenCalledTimes(1);
  });

  it('A11Y-20 a failed read: the dialog says so and still confirms', async () => {
    render(<VariantToggle {...base} kitUsage={{ status: 'error' }} />, { wrapper: Wrap });
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate variant SAM-CAMPHOR-10G' }));
    const dialog = document.querySelector('dialog[open]') as HTMLElement;
    expect(dialog).toHaveTextContent(USAGE.failed);
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    });
    expect(catalogueActions.setVariantActiveAction).toHaveBeenCalledTimes(1);
  });

  it('03a unchanged: without kitUsage the dialog has no kit text (IO screens, activation dialog)', () => {
    render(<VariantToggle {...base} />, { wrapper: Wrap });
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate variant SAM-CAMPHOR-10G' }));
    const dialog = document.querySelector('dialog[open]') as HTMLElement;
    expect(dialog).not.toHaveTextContent(/kits?\b/);
  });
});
