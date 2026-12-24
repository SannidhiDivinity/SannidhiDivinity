// 04a step 16 — PoojaTypeList, the list on /admin/kits/types with inline edit (spec Part A AC-1, FR-3, FR-5; Part B §13,
// §15 focus; A11Y-15 repeated controls name their item, A11Y-19 Tamil with lang="ta"; plan step 16).
// Contract ('@/components/admin/kits/pooja-type-list', 'use client'):
//   export function PoojaTypeList(props: { types: (AdminPoojaType & { poojaCount: number })[] })
//     AdminPoojaType = { id, slug, name, nameTa, sortOrder, isActive, updatedAt }   (listPoojaTypesAdmin rows, in order)
//   * No types → the text "No pooja types yet. Add one to start grouping poojas." and no table.
//   * Otherwise ONE <table> with caption "Pooja types" (cards below 1024 px by CSS, 03a list pattern), one row per type
//     in the given order showing: name, Tamil name in an element with lang="ta" (when set), "{n} poojas" ("1 pooja"),
//     StatusBadge ("Active" / "Inactive"), and two buttons named by item:
//       "Edit" (accessible name "Edit type {name}") and "Activate" / "Deactivate" (names "Activate type {name}" /
//       "Deactivate type {name}"; visible text "Activate" / "Deactivate").
//   * Edit → that row turns into an inline <form aria-label="Edit type {name}"> with inputs "Type name", "Tamil name
//     (optional)", "Web address name" (03a SlugInput with defaultValue, so it never follows the name), "Display order",
//     prefilled from the row, and buttons "Save" and "Cancel"; focus moves to "Type name". One row edits at a time.
//       Cancel → back to the row, NO action, focus on that row's "Edit type {name}" button.
//       Save → ONE updatePoojaTypeAction(null, fd) with exactly: id, name, nameTa ('' when blank), slug, sortOrder,
//       expectedUpdatedAt (= the row's updatedAt). Success ({ ok, data: { poojaType } }) → back to the row showing
//       data.poojaType's values, router.refresh(), focus on "Edit type {new name}".
//       { error } with fieldErrors.<field> → that input aria-invalid="true" with the message linked by
//       aria-describedby; the form stays open with the typed values. CONFLICT → a role="alert" box inside the form
//       (03a ConflictAlert, entity "pooja type"); the typed values stay.
//   * Activate → ConfirmDialog "Activate {name}?" (confirm "Activate"); Deactivate → ConfirmDialog
//     "Deactivate {name}?" with body "Its chip disappears from the Poojas page. Its {n} poojas stay on the shop under
//     All." (confirm "Deactivate"). Confirm → ONE setPoojaTypeActiveAction(null, fd): id, active ('true' | 'false'),
//     expectedUpdatedAt. Nothing is sent before confirm; Cancel sends nothing.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { ComponentType, ReactNode } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { STATUS } from '../../../fixtures/admin-catalogue-copy';
import { KIT, TYPES } from '../../../fixtures/admin-kits-copy';
import { calledActions, fields, formDataOf, kitsActionMocks } from '../../../fixtures/kits-actions-mock';
import { loadExport } from '../../../fixtures/load-component';

vi.mock('@/app/admin/kits/actions', async () => (await import('../../../fixtures/kits-actions-mock')).kitsActionMocks);
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/kits/types',
  useSearchParams: () => new URLSearchParams(),
}));

type TypeRow = { id: string; slug: string; name: string; nameTa: string | null; sortOrder: number; isActive: boolean; updatedAt: string; poojaCount: number };
type Props = { types: TypeRow[] };
let PoojaTypeList: ComponentType<Props>;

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
  PoojaTypeList = await loadExport<ComponentType<Props>>('@/components/admin/kits/pooja-type-list', 'PoojaTypeList');
});
beforeEach(() => {
  vi.clearAllMocks();
  for (const f of Object.values(kitsActionMocks)) f.mockImplementation(async () => ({ ok: true, data: null }));
});

const HOMAM: TypeRow = {
  id: 'a4f00000-0000-4000-8000-000000000001',
  slug: 'homam',
  name: 'Homam',
  nameTa: 'ஹோமம்',
  sortOrder: 10,
  isActive: true,
  updatedAt: '2026-12-23T10:00:01.000123+00:00',
  poojaCount: 4,
};
const HOUSE: TypeRow = {
  id: 'a4f00000-0000-4000-8000-000000000002',
  slug: 'house-pooja',
  name: 'House pooja',
  nameTa: null,
  sortOrder: 20,
  isActive: false,
  updatedAt: '2026-12-23T10:00:02.5+00:00',
  poojaCount: 1,
};

function Wrap({ children }: { children: ReactNode }) {
  return <AppRouterContext.Provider value={router as never}>{children}</AppRouterContext.Provider>;
}
const mount = (types: TypeRow[] = [HOMAM, HOUSE]) => render(<PoojaTypeList types={types} />, { wrapper: Wrap });
const table = () => screen.getByRole('table', { name: TYPES.caption });
const rowOf = (name: string) => within(table()).getAllByRole('row').find((r) => within(r).queryByRole('button', { name: TYPES.editType(name) }))!;
const openDialog = () => document.querySelector('dialog[open]') as HTMLElement | null;
const editForm = (name: string) => screen.getByRole('form', { name: TYPES.editType(name) });

describe('Part B §13 PoojaTypeList rows', () => {
  it('AC-1 empty → the empty text and no table', () => {
    mount([]);
    expect(screen.getByText(TYPES.empty)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('Part B §13 one row per type in order: name, Tamil (lang="ta"), pooja count, status, item-named buttons', () => {
    mount();
    const rows = within(table()).getAllByRole('row').filter((r) => within(r).queryAllByRole('button').length > 0);
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Homam');
    expect(rows[1].textContent).toContain('House pooja');
    const homam = rowOf('Homam');
    expect(within(homam).getByText(HOMAM.nameTa!)).toHaveAttribute('lang', 'ta');
    expect(homam.textContent).toContain(TYPES.poojasCount(4));
    expect(within(homam).getByText(STATUS.active, { exact: true })).toBeInTheDocument();
    expect(within(homam).getByRole('button', { name: TYPES.deactivateType('Homam') })).toHaveTextContent(/^Deactivate$/);
    const house = rowOf('House pooja');
    expect(house.textContent).toContain(TYPES.poojasCount(1));
    expect(within(house).getByText(STATUS.inactive, { exact: true })).toBeInTheDocument();
    expect(within(house).getByRole('button', { name: TYPES.activateType('House pooja') })).toHaveTextContent(/^Activate$/);
    expect(within(house).getByRole('button', { name: TYPES.editType('House pooja') })).toHaveTextContent(/^Edit$/);
  });
});

describe('AC-1 inline edit (Part B §13, §15)', () => {
  it('Part B §13 Edit opens a prefilled inline form; focus on "Type name"; the slug does not follow the name', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: TYPES.editType('Homam') }));
    const form = editForm('Homam');
    const name = within(form).getByLabelText(TYPES.typeName) as HTMLInputElement;
    expect(name.value).toBe('Homam');
    expect(name).toHaveFocus();
    expect((within(form).getByLabelText(KIT.tamilName) as HTMLInputElement).value).toBe(HOMAM.nameTa);
    expect((within(form).getByLabelText(KIT.slug) as HTMLInputElement).value).toBe('homam');
    expect((within(form).getByLabelText(KIT.displayOrder) as HTMLInputElement).value).toBe('10');
    fireEvent.change(name, { target: { value: 'Homam Rituals' } });
    expect((within(form).getByLabelText(KIT.slug) as HTMLInputElement).value).toBe('homam');
    expect(calledActions()).toEqual([]);
  });

  it('Part B §15 Cancel → back to the row, no action, focus returns to "Edit type {name}"', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: TYPES.editType('Homam') }));
    fireEvent.change(within(editForm('Homam')).getByLabelText(TYPES.typeName), { target: { value: 'Changed' } });
    fireEvent.click(within(editForm('Homam')).getByRole('button', { name: KIT.cancel }));
    expect(screen.queryByRole('form', { name: TYPES.editType('Homam') })).toBeNull();
    expect(screen.getByRole('button', { name: TYPES.editType('Homam') })).toHaveFocus();
    expect(calledActions()).toEqual([]);
  });

  it('AC-1 Save → one updatePoojaTypeAction with exactly the row id, the fields and the token', async () => {
    kitsActionMocks.updatePoojaTypeAction.mockResolvedValue({
      ok: true,
      data: { poojaType: { ...HOMAM, name: 'Homam Rituals', nameTa: null, sortOrder: 15, updatedAt: '2026-12-23T11:00:00+00:00' }, replayed: false },
    });
    mount();
    fireEvent.click(screen.getByRole('button', { name: TYPES.editType('Homam') }));
    const form = editForm('Homam');
    fireEvent.change(within(form).getByLabelText(TYPES.typeName), { target: { value: 'Homam Rituals' } });
    fireEvent.change(within(form).getByLabelText(KIT.tamilName), { target: { value: '' } });
    fireEvent.change(within(form).getByLabelText(KIT.displayOrder), { target: { value: '15' } });
    await act(async () => {
      fireEvent.click(within(form).getByRole('button', { name: TYPES.save }));
    });
    expect(kitsActionMocks.updatePoojaTypeAction).toHaveBeenCalledTimes(1);
    const f = fields(formDataOf(kitsActionMocks.updatePoojaTypeAction.mock.calls[0]));
    expect(Object.keys(f).sort()).toEqual(['expectedUpdatedAt', 'id', 'name', 'nameTa', 'slug', 'sortOrder']);
    expect(f).toEqual({
      id: [HOMAM.id],
      name: ['Homam Rituals'],
      nameTa: [''],
      slug: ['homam'],
      sortOrder: ['15'],
      expectedUpdatedAt: [HOMAM.updatedAt],
    });
  });

  it('Part B §15 success → the row shows the saved name, router.refresh(), focus on "Edit type {new name}"', async () => {
    kitsActionMocks.updatePoojaTypeAction.mockResolvedValue({
      ok: true,
      data: { poojaType: { ...HOMAM, name: 'Homam Rituals', updatedAt: '2026-12-23T11:00:00+00:00' }, replayed: false },
    });
    mount();
    fireEvent.click(screen.getByRole('button', { name: TYPES.editType('Homam') }));
    fireEvent.change(within(editForm('Homam')).getByLabelText(TYPES.typeName), { target: { value: 'Homam Rituals' } });
    await act(async () => {
      fireEvent.click(within(editForm('Homam')).getByRole('button', { name: TYPES.save }));
    });
    await waitFor(() => expect(screen.getByRole('button', { name: TYPES.editType('Homam Rituals') })).toHaveFocus());
    expect(screen.queryByRole('form')).toBeNull();
    expect(router.refresh).toHaveBeenCalled();
  });

  it('AC-1 a field error keeps the form open, marks the field and keeps the typed values', async () => {
    kitsActionMocks.updatePoojaTypeAction.mockResolvedValue({
      error: { code: 'SLUG_TAKEN', message: 'taken', fieldErrors: { slug: ['This web address is taken.'] } },
    });
    mount();
    fireEvent.click(screen.getByRole('button', { name: TYPES.editType('Homam') }));
    const form = editForm('Homam');
    fireEvent.change(within(form).getByLabelText(KIT.slug), { target: { value: 'vratam' } });
    await act(async () => {
      fireEvent.click(within(form).getByRole('button', { name: TYPES.save }));
    });
    const slug = within(editForm('Homam')).getByLabelText(KIT.slug) as HTMLInputElement;
    expect(slug).toHaveAttribute('aria-invalid', 'true');
    expect(slug.value).toBe('vratam');
    const describedBy = (slug.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    expect(describedBy.map((id) => document.getElementById(id)?.textContent ?? '').join(' ')).toContain('This web address is taken.');
  });

  it('FR-5 CONFLICT → an alert inside the form; the typed values stay', async () => {
    kitsActionMocks.updatePoojaTypeAction.mockResolvedValue({
      error: {
        code: 'CONFLICT',
        message: 'Someone else changed this pooja type.',
        details: { updatedAt: '2026-12-23T11:30:00+00:00', current: { name: 'Homa', nameTa: null, slug: 'homam', sortOrder: 10, isActive: true } },
      },
    });
    mount();
    fireEvent.click(screen.getByRole('button', { name: TYPES.editType('Homam') }));
    fireEvent.change(within(editForm('Homam')).getByLabelText(TYPES.typeName), { target: { value: 'Homam Rituals' } });
    await act(async () => {
      fireEvent.click(within(editForm('Homam')).getByRole('button', { name: TYPES.save }));
    });
    expect(within(editForm('Homam')).getByRole('alert')).toBeInTheDocument();
    expect((within(editForm('Homam')).getByLabelText(TYPES.typeName) as HTMLInputElement).value).toBe('Homam Rituals');
  });
});

describe('AC-1 activate / deactivate', () => {
  it('Part B §13 Deactivate → dialog with the chip body; confirm sends id, active=false and the token', async () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: TYPES.deactivateType('Homam') }));
    const dialog = openDialog()!;
    expect(dialog.textContent).toContain(TYPES.deactivateTitle('Homam'));
    expect(dialog.textContent).toContain(TYPES.deactivateBody(4));
    expect(calledActions()).toEqual([]);
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: KIT.confirmDeactivate }));
    });
    expect(kitsActionMocks.setPoojaTypeActiveAction).toHaveBeenCalledTimes(1);
    expect(fields(formDataOf(kitsActionMocks.setPoojaTypeActiveAction.mock.calls[0]))).toEqual({
      id: [HOMAM.id],
      active: ['false'],
      expectedUpdatedAt: [HOMAM.updatedAt],
    });
  });

  it('Part B §13 Activate → dialog "Activate {name}?"; Cancel sends nothing; confirm sends active=true', async () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: TYPES.activateType('House pooja') }));
    expect(openDialog()?.textContent).toContain(TYPES.activateTitle('House pooja'));
    fireEvent.click(within(openDialog()!).getByRole('button', { name: KIT.cancel }));
    expect(openDialog()).toBeNull();
    expect(calledActions()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: TYPES.activateType('House pooja') }));
    await act(async () => {
      fireEvent.click(within(openDialog()!).getByRole('button', { name: KIT.confirmActivate }));
    });
    expect(fields(formDataOf(kitsActionMocks.setPoojaTypeActiveAction.mock.calls[0]))).toEqual({
      id: [HOUSE.id],
      active: ['true'],
      expectedUpdatedAt: [HOUSE.updatedAt],
    });
  });
});
