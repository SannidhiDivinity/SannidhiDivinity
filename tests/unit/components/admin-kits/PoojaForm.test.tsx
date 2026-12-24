// 04a step 16 — PoojaForm, create and edit a pooja (spec Part A AC-2, FR-3, FR-4, FR-5; Part B §12, §9 states, §15;
// A11Y-15 label "Pooja type (optional)", A11Y-19 Tamil field lang="ta"; plan step 16).
// Contract ('@/components/admin/kits/pooja-form', 'use client'; built like the 03a CategoryForm):
//   export type PoojaValues = { poojaTypeId: string | null; name: string; nameTa: string | null; slug: string;
//     description: string | null; sortOrder: number };
//   export type PoojaFormProps =
//     | { mode: 'create'; idempotencyKey: string; types: { id: string; name: string; isActive: boolean }[] }
//     | { mode: 'edit'; id: string; updatedAt: string; values: PoojaValues; types: { id: string; name: string; isActive: boolean }[] };
//   export function PoojaForm(props: PoojaFormProps)
//   * One <form> with, in order: Input "Pooja name" (name="name", required); Input "Tamil name (optional)" (name="nameTa",
//     lang="ta"); 03a SlugInput label "Web address name", pathPrefix "/poojas/" (helper "Used in the web address:
//     /poojas/{slug}"), following the name on create until edited, fixed on edit; Select "Pooja type (optional)"
//     (name="poojaTypeId") with "None" (value "") first, then `types` in the given order, an inactive one labelled
//     "{name} (inactive)"; a link "Manage pooja types" → /admin/kits/types; Textarea "Description (optional)"
//     (name="description"); 03a SortOrderInput "Display order" (name="sortOrder"); submit "Create pooja" (create) /
//     "Save changes" (edit).
//   * Create → ONE createPoojaAction(null, fd) with exactly: name, nameTa, slug, poojaTypeId, description, sortOrder,
//     idempotencyKey (= the prop, kept for every retry after a refusal). Success ({ ok, data: { pooja } }) →
//     router.push('/admin/kits/poojas/<data.pooja.id>') (toast "Pooja created. It's inactive." on the next page).
//   * Edit → ONE updatePoojaAction(null, fd) with exactly: id, name, nameTa, slug, poojaTypeId, description, sortOrder,
//     expectedUpdatedAt (= the prop). Success → no navigation; the "Save changes" button keeps focus.
//   * A blank name is refused in the browser: no action call, "Pooja name" aria-invalid="true".
//   * { error } with fieldErrors.<field> (SLUG_TAKEN → slug) → that control aria-invalid="true", the message linked by
//     aria-describedby, typed values kept, no navigation.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { ComponentType, ReactNode } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { KIT, KIT_LIST, POOJA } from '../../../fixtures/admin-kits-copy';
import { calledActions, fields, formDataOf, kitsActionMocks } from '../../../fixtures/kits-actions-mock';
import { loadExport } from '../../../fixtures/load-component';

vi.mock('@/app/admin/kits/actions', async () => (await import('../../../fixtures/kits-actions-mock')).kitsActionMocks);
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/kits/poojas/new',
  useSearchParams: () => new URLSearchParams(),
}));

type PoojaValues = { poojaTypeId: string | null; name: string; nameTa: string | null; slug: string; description: string | null; sortOrder: number };
type TypeOption = { id: string; name: string; isActive: boolean };
type Props =
  | { mode: 'create'; idempotencyKey: string; types: TypeOption[] }
  | { mode: 'edit'; id: string; updatedAt: string; values: PoojaValues; types: TypeOption[] };
let PoojaForm: ComponentType<Props>;

beforeAll(async () => {
  PoojaForm = await loadExport<ComponentType<Props>>('@/components/admin/kits/pooja-form', 'PoojaForm');
});
beforeEach(() => {
  vi.clearAllMocks();
  for (const f of Object.values(kitsActionMocks)) f.mockImplementation(async () => ({ ok: true, data: null }));
});

const KEY = '6f1c2b9e-4a5d-4c3b-9e7f-0a1b2c3d4e5f';
const HOMAM = { id: 'a4f00000-0000-4000-8000-000000000001', name: 'Homam', isActive: true };
const HOUSE = { id: 'a4f00000-0000-4000-8000-000000000002', name: 'House pooja', isActive: false };
const POOJA_ID = 'a4c00000-0000-4000-8000-000000000001';
const T = '2026-12-23T10:00:01.000123+00:00';
const VALUES: PoojaValues = {
  poojaTypeId: HOMAM.id,
  name: 'Ganapathy Homam',
  nameTa: 'கணபதி ஹோமம்',
  slug: 'ganapathy-homam',
  description: 'Invented description.',
  sortOrder: 10,
};

function Wrap({ children }: { children: ReactNode }) {
  return <AppRouterContext.Provider value={router as never}>{children}</AppRouterContext.Provider>;
}
const create = () => render(<PoojaForm mode="create" idempotencyKey={KEY} types={[HOMAM, HOUSE]} />, { wrapper: Wrap });
const edit = () => render(<PoojaForm mode="edit" id={POOJA_ID} updatedAt={T} values={VALUES} types={[HOMAM, HOUSE]} />, { wrapper: Wrap });
const byLabel = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const describedText = (el: HTMLElement) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');

describe('Part B §12 PoojaForm fields', () => {
  it('A11Y-15 labelled controls; Tamil field lang="ta"; type select "None" first, inactive labelled', () => {
    create();
    expect(byLabel(POOJA.poojaName)).toHaveAttribute('name', 'name');
    expect(byLabel(KIT.tamilName)).toHaveAttribute('lang', 'ta');
    const select = screen.getByLabelText(POOJA.poojaType) as HTMLSelectElement;
    expect(select).toHaveAttribute('name', 'poojaTypeId');
    expect([...select.options].map((o) => [o.value, o.textContent?.trim()])).toEqual([
      ['', KIT.none],
      [HOMAM.id, HOMAM.name],
      [HOUSE.id, KIT_LIST.inactiveOption(HOUSE.name)],
    ]);
    expect(screen.getByRole('link', { name: POOJA.manageTypes })).toHaveAttribute('href', '/admin/kits/types');
    expect(byLabel(KIT.description)).toHaveAttribute('name', 'description');
    expect(byLabel(KIT.displayOrder)).toHaveAttribute('name', 'sortOrder');
    expect(screen.getByRole('button', { name: POOJA.createPooja })).toBeInTheDocument();
  });

  it('Part B §12 create: the web address follows the name, helper "/poojas/{slug}"', () => {
    create();
    fireEvent.change(byLabel(POOJA.poojaName), { target: { value: 'Ganapathy Homam' } });
    const slug = byLabel(KIT.slug);
    expect(slug.value).toBe('ganapathy-homam');
    expect(describedText(slug)).toContain(POOJA.slugHelper('ganapathy-homam'));
  });

  it('Part B §12 edit: prefilled, the slug stays when the name changes, "Save changes"', () => {
    edit();
    expect(byLabel(POOJA.poojaName).value).toBe(VALUES.name);
    expect(byLabel(KIT.tamilName).value).toBe(VALUES.nameTa);
    expect((screen.getByLabelText(POOJA.poojaType) as HTMLSelectElement).value).toBe(HOMAM.id);
    expect(byLabel(KIT.description).value).toBe(VALUES.description);
    fireEvent.change(byLabel(POOJA.poojaName), { target: { value: 'Maha Ganapathy Homam' } });
    expect(byLabel(KIT.slug).value).toBe(VALUES.slug);
    expect(screen.getByRole('button', { name: KIT.saveChanges })).toBeInTheDocument();
  });
});

describe('AC-2 create and edit', () => {
  it('AC-2 create → one createPoojaAction with exactly the fields and the page key; success → /admin/kits/poojas/<id>', async () => {
    kitsActionMocks.createPoojaAction.mockResolvedValue({ ok: true, data: { pooja: { id: POOJA_ID, ...VALUES, imagePath: null, isActive: false, updatedAt: T }, replayed: false } });
    create();
    fireEvent.change(byLabel(POOJA.poojaName), { target: { value: 'Ganapathy Homam' } });
    fireEvent.change(screen.getByLabelText(POOJA.poojaType), { target: { value: HOMAM.id } });
    fireEvent.change(byLabel(KIT.displayOrder), { target: { value: '10' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: POOJA.createPooja }));
    });
    expect(kitsActionMocks.createPoojaAction).toHaveBeenCalledTimes(1);
    const f = fields(formDataOf(kitsActionMocks.createPoojaAction.mock.calls[0]));
    expect(Object.keys(f).sort()).toEqual(['description', 'idempotencyKey', 'name', 'nameTa', 'poojaTypeId', 'slug', 'sortOrder']);
    expect(f).toMatchObject({ name: ['Ganapathy Homam'], slug: ['ganapathy-homam'], poojaTypeId: [HOMAM.id], sortOrder: ['10'], idempotencyKey: [KEY] });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/admin/kits/poojas/${POOJA_ID}`));
  });

  it('AC-2 "None" sends poojaTypeId ""', async () => {
    kitsActionMocks.createPoojaAction.mockResolvedValue({ ok: true, data: { pooja: { id: POOJA_ID }, replayed: false } });
    create();
    fireEvent.change(byLabel(POOJA.poojaName), { target: { value: 'Griha Pravesam' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: POOJA.createPooja }));
    });
    expect(fields(formDataOf(kitsActionMocks.createPoojaAction.mock.calls[0])).poojaTypeId).toEqual(['']);
  });

  it('AC-2 a blank name is refused in the browser: no action, "Pooja name" aria-invalid', async () => {
    create();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: POOJA.createPooja }));
    });
    expect(calledActions()).toEqual([]);
    expect(byLabel(POOJA.poojaName)).toHaveAttribute('aria-invalid', 'true');
  });

  it('AC-2 SLUG_TAKEN → slug aria-invalid with the message, values kept, no navigation; the retry reuses the key (FR-4)', async () => {
    kitsActionMocks.createPoojaAction.mockResolvedValueOnce({
      error: { code: 'SLUG_TAKEN', message: POOJA.slugTaken, fieldErrors: { slug: [POOJA.slugTaken] } },
    });
    create();
    fireEvent.change(byLabel(POOJA.poojaName), { target: { value: 'Ganapathy Homam' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: POOJA.createPooja }));
    });
    const slug = byLabel(KIT.slug);
    expect(slug).toHaveAttribute('aria-invalid', 'true');
    expect(describedText(slug)).toContain(POOJA.slugTaken);
    expect(byLabel(POOJA.poojaName).value).toBe('Ganapathy Homam');
    expect(router.push).not.toHaveBeenCalled();
    fireEvent.change(slug, { target: { value: 'ganapathy-homam-2' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: POOJA.createPooja }));
    });
    const calls = kitsActionMocks.createPoojaAction.mock.calls;
    expect(calls).toHaveLength(2);
    expect(fields(formDataOf(calls[1])).idempotencyKey).toEqual([KEY]);
    expect(fields(formDataOf(calls[1])).slug).toEqual(['ganapathy-homam-2']);
  });

  it('AC-2 / FR-5 edit → one updatePoojaAction with id, the fields and the token; no navigation', async () => {
    kitsActionMocks.updatePoojaAction.mockResolvedValue({ ok: true, data: { pooja: { id: POOJA_ID, ...VALUES, updatedAt: '2026-12-23T11:00:00+00:00' }, replayed: false } });
    edit();
    fireEvent.change(byLabel(POOJA.poojaName), { target: { value: 'Maha Ganapathy Homam' } });
    fireEvent.change(screen.getByLabelText(POOJA.poojaType), { target: { value: '' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: KIT.saveChanges }));
    });
    expect(kitsActionMocks.updatePoojaAction).toHaveBeenCalledTimes(1);
    const f = fields(formDataOf(kitsActionMocks.updatePoojaAction.mock.calls[0]));
    expect(Object.keys(f).sort()).toEqual(['description', 'expectedUpdatedAt', 'id', 'name', 'nameTa', 'poojaTypeId', 'slug', 'sortOrder']);
    expect(f).toMatchObject({
      id: [POOJA_ID],
      name: ['Maha Ganapathy Homam'],
      nameTa: [VALUES.nameTa],
      slug: [VALUES.slug],
      poojaTypeId: [''],
      description: [VALUES.description],
      sortOrder: ['10'],
      expectedUpdatedAt: [T],
    });
    expect(router.push).not.toHaveBeenCalled();
    expect(within(document.body).queryByRole('alert')).toBeNull();
  });
});
