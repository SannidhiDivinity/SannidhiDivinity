// 03a step 14 — ActivationPanel (spec Part A AC-8, AC-36, D6; Part B §7; A11Y-10; Part C row AC-36).
// Contract ('@/components/admin/catalogue/activation-panel'), a client component on the product Details page:
//   export function ActivationPanel(props: {
//     productId: string; productName: string; isActive: boolean; updatedAt: string;
//     readiness: ProductReadiness;              // from getProductAdmin (step 10): activeVariantCount, activeImageCount,
//                                               //   categoryActive, parentActive, availableUnits
//     visibility: ProductVisibility;            // 'live' | 'product_inactive' | 'no_active_variant' | 'category_inactive'
//     category: { id: string; name: string; parent: { id: string; name: string } | null };
//     canEdit: boolean;                         // store_admin; false for inventory_operator (FR-9, presentation only)
//   })
//   - h2 "Shop status", StatusBadge, VisibilityLine, then <ul aria-label="Ready to go live"> with four items, each an
//     icon (svg aria-hidden) plus text (never colour alone):
//       variant  met "1 or more active variants" · not met "Needs an active variant with a price" + link "Go to variants"
//                (/admin/catalogue/products/<id>/variants)
//       image    met "1 or more images" · not met "No images: the shop will show 'Image coming soon'" + link "Add an image"
//                (/admin/catalogue/products/<id>/images)
//       category met "Category '<name>' is active" · not met "Category '<name>' is inactive: the product stays hidden
//                until it's activated" + a link to /admin/catalogue/categories/<categoryId>; an inactive parent instead
//                shows "Parent category '<parent>' is inactive: the product stays hidden until it's activated"
//       stock    met "In stock" (availableUnits > 0) · not met "No stock yet: the shop will show 'Out of stock'"
//   - canEdit && !isActive: "Activate product" button, always ENABLED (never disabled / aria-disabled). With
//     activeVariantCount 0 the click shows an inline role="alert" "Add and activate a variant first, then activate
//     the product.", opens NO dialog, calls no action, and moves focus to "Go to variants" (the ONE blocker, D6).
//     Otherwise the click opens ConfirmDialog "Activate <name>?" with "It will appear on the shop within a minute."
//     and one line per warning ("No images yet." / "Its category is inactive, so it stays hidden." / "No stock yet.");
//     confirm button "Activate", cancel "Cancel". The action (setProductActiveAction from
//     '@/app/admin/catalogue/actions') runs only after confirm.
//   - canEdit && isActive: "Deactivate product" → ConfirmDialog "Deactivate <name>?" with "It disappears from the shop
//     within a minute. Nothing is deleted, and you can activate it again."
//   - !canEdit: status and checklist only, no buttons at all.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivationPanel } from '@/components/admin/catalogue/activation-panel';
import { ACTIVATION, STATUS, VISIBILITY } from '../../../fixtures/admin-catalogue-copy';
import { catalogueActionMocks } from '../../../fixtures/admin-actions-mock';

vi.mock('@/app/admin/catalogue/actions', async () => (await import('../../../fixtures/admin-actions-mock')).catalogueActionMocks);

beforeAll(() => {
  const proto = HTMLDialogElement.prototype;
  proto.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  proto.close = vi.fn(function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  });
});
beforeEach(() => {
  vi.clearAllMocks();
});

const PROD = '30000000-0000-4000-8000-000000000001';
const CAT = '20000000-0000-4000-8000-000000000001';
const PARENT = '20000000-0000-4000-8000-000000000002';
const NAME = 'Brass kuthu vilakku';

type Props = Parameters<typeof ActivationPanel>[0];
const READY = { activeVariantCount: 2, activeImageCount: 1, categoryActive: true, parentActive: true, availableUnits: 34 };
function props(over: Partial<Props> = {}): Props {
  return {
    productId: PROD,
    productName: NAME,
    isActive: false,
    updatedAt: '2026-12-22T10:00:01.000123+00:00',
    readiness: READY,
    visibility: 'product_inactive',
    category: { id: CAT, name: 'Lamps', parent: { id: PARENT, name: 'Pooja items' } },
    canEdit: true,
    ...over,
  } as Props;
}
const openDialog = () => document.querySelector('dialog[open]') as HTMLElement | null;
const checklist = () => screen.getByRole('list', { name: ACTIVATION.checklist });
const noActionCalled = () => expect(Object.values(catalogueActionMocks).every((f) => f.mock.calls.length === 0)).toBe(true);

describe('AC-36 ActivationPanel checklist', () => {
  it('AC-36 heading, status, visibility and a four-item checklist (all met)', () => {
    render(<ActivationPanel {...props()} />);
    expect(screen.getByRole('heading', { level: 2, name: ACTIVATION.heading })).toBeInTheDocument();
    expect(screen.getByText(STATUS.inactive)).toBeInTheDocument();
    expect(screen.getByText(VISIBILITY.product_inactive)).toBeInTheDocument();
    const items = within(checklist()).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    const text = checklist().textContent ?? '';
    for (const s of [ACTIVATION.variantMet, ACTIVATION.imageMet, ACTIVATION.categoryMet('Lamps'), ACTIVATION.stockMet]) expect(text).toContain(s);
    for (const li of items) expect(li.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('AC-36 nothing met: each not-met text with its link', () => {
    render(
      <ActivationPanel
        {...props({
          readiness: { activeVariantCount: 0, activeImageCount: 0, categoryActive: false, parentActive: true, availableUnits: 0 },
          visibility: 'product_inactive',
        })}
      />,
    );
    const list = checklist();
    const text = list.textContent ?? '';
    for (const s of [ACTIVATION.variantNotMet, ACTIVATION.imageNotMet, ACTIVATION.categoryNotMet('Lamps'), ACTIVATION.stockNotMet]) expect(text).toContain(s);
    expect(within(list).getByRole('link', { name: ACTIVATION.goToVariants })).toHaveAttribute('href', `/admin/catalogue/products/${PROD}/variants`);
    expect(within(list).getByRole('link', { name: ACTIVATION.addImage })).toHaveAttribute('href', `/admin/catalogue/products/${PROD}/images`);
    expect(within(list).getAllByRole('link').some((a) => a.getAttribute('href') === `/admin/catalogue/categories/${CAT}`)).toBe(true);
  });

  it('AC-36 an inactive parent category shows the parent line', () => {
    render(<ActivationPanel {...props({ readiness: { ...READY, parentActive: false }, visibility: 'category_inactive' })} />);
    expect(checklist().textContent).toContain(ACTIVATION.parentNotMet('Pooja items'));
    expect(screen.getByText(VISIBILITY.category_inactive)).toBeInTheDocument();
  });
});

describe('AC-8 / AC-36 activation: one blocker, the rest are warnings (D6)', () => {
  it('AC-36 "Activate product" is enabled even when blocked (never a silent disabled button)', () => {
    render(<ActivationPanel {...props({ readiness: { ...READY, activeVariantCount: 0 } })} />);
    const btn = screen.getByRole('button', { name: ACTIVATION.activate });
    expect(btn).toBeEnabled();
    expect(btn).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('AC-8 no active variant → inline alert, no dialog, no action, focus to "Go to variants"', () => {
    render(<ActivationPanel {...props({ readiness: { ...READY, activeVariantCount: 0 } })} />);
    fireEvent.click(screen.getByRole('button', { name: ACTIVATION.activate }));
    expect(screen.getByRole('alert')).toHaveTextContent(ACTIVATION.blocker);
    expect(openDialog()).toBeNull();
    expect(screen.getByRole('link', { name: ACTIVATION.goToVariants })).toHaveFocus();
    noActionCalled();
  });

  it('AC-36 warnings only (no image, inactive category, no stock) → confirm dialog lists them; nothing sent before confirm', () => {
    render(
      <ActivationPanel
        {...props({ readiness: { activeVariantCount: 1, activeImageCount: 0, categoryActive: false, parentActive: true, availableUnits: 0 } })}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: ACTIVATION.activate }));
    const dialog = openDialog();
    expect(dialog).not.toBeNull();
    const text = dialog?.textContent ?? '';
    for (const s of [ACTIVATION.activateTitle(NAME), ACTIVATION.activateBody, ACTIVATION.warnNoImage, ACTIVATION.warnCategory, ACTIVATION.warnNoStock]) {
      expect(text).toContain(s);
    }
    expect(within(dialog as HTMLElement).getByRole('button', { name: ACTIVATION.confirmActivate })).toBeInTheDocument();
    expect(screen.queryByText(ACTIVATION.blocker)).toBeNull();
    noActionCalled();
    fireEvent.click(within(dialog as HTMLElement).getByRole('button', { name: ACTIVATION.cancel }));
    expect(openDialog()).toBeNull();
    noActionCalled();
  });

  it('AC-36 ready product → dialog with no warning lines', () => {
    render(<ActivationPanel {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: ACTIVATION.activate }));
    const text = openDialog()?.textContent ?? '';
    expect(text).toContain(ACTIVATION.activateTitle(NAME));
    for (const s of [ACTIVATION.warnNoImage, ACTIVATION.warnCategory, ACTIVATION.warnNoStock]) expect(text).not.toContain(s);
  });

  it('AC-9 active product → "Deactivate product" opens the deactivate dialog', () => {
    render(<ActivationPanel {...props({ isActive: true, visibility: 'live' })} />);
    expect(screen.queryByRole('button', { name: ACTIVATION.activate })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: ACTIVATION.deactivate }));
    const text = openDialog()?.textContent ?? '';
    expect(text).toContain(ACTIVATION.deactivateTitle(NAME));
    expect(text).toContain(ACTIVATION.deactivateBody);
    noActionCalled();
  });

  it('FR-9 read-only (inventory_operator): status and checklist, no buttons', () => {
    render(<ActivationPanel {...props({ canEdit: false, readiness: { ...READY, activeVariantCount: 0 } })} />);
    expect(screen.getByRole('heading', { name: ACTIVATION.heading })).toBeInTheDocument();
    expect(within(checklist()).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.queryAllByRole('button')).toEqual([]);
  });
});
