// 04a steps 18–19 — TierEditor, the whole tier editor form (spec Part A AC-4, AC-5, AC-7, AC-8, AC-9, FR-4, FR-5, FR-6;
// Part B §10.1–§10.5, §15; A11Y-8 no-JS, A11Y-11 copy, A11Y-13 refusal, A11Y-14 stale edit, A11Y-15, A11Y-18;
// plan steps 18 (details, contents, price, save, no-JS, ?copy=) and 19 (conflicts, PRICES_CHANGED); P8).
// Contract ('@/components/admin/kits/tier-editor', 'use client'):
//   export type TierEditorProps = {
//     kit: { id: string; name: string; slug: string };
//     tier: AdminTier | null;            // null = /tiers/new
//     lines: AdminTierLine[];            // edit: the tier's lines; new with ?copy=: the source tier's lines; else []
//     tiers: AdminTier[];                // every tier of the kit, display order (the edited one included)
//     copiedFrom: { id: string; name: string } | null;   // the ?copy= source (new tier only)
//     limitBp: number;                   // getKitDiscountLimit().limitBp
//     idempotencyKey: string;            // fresh per page render (the page's randomUUID); kept for every retry
//   };
//   export function TierEditor(props: TierEditorProps)
//   Layout, one <form> (the save form) holding, in order:
//   * <h2>"Tier details"</h2>: Input "Tier name" (name="name", required, maxLength 40, description "What customers
//     choose, like Basic, Standard or Complete."); Input "Tamil name (optional)" (name="nameTa", lang="ta"); 03a SlugInput
//     label "Web address name" (name="slug", pathPrefix "/kits/{kit.slug}?tier=", following the name until edited on a
//     new tier); Input "Short description (optional)" (name="description", maxLength 80, its helper); checkbox "Show the
//     'Popular' label" (name="isPopular", value "true", checked = tier.isPopular; when ANOTHER tier of `tiers` is popular
//     its description is "Only one tier can carry it. Ticking this removes it from {that tier}."); 03a SortOrderInput
//     "Display order" (name="sortOrder"; edit: tier.sortOrder; new: max(sortOrder of tiers, 0) + 10 [tester]).
//   * <h2>"Contents"</h2>: new tier only, first: Select "Start with the contents of" (name="copy"; options "Nothing (empty
//     tier)" value "" then "{name} ({includedCount + optionalCount} items)" value id for each of `tiers`; selected =
//     copiedFrom?.id ?? ""; description "Copies the items and quantities, not the price.") and a submit button "Copy" —
//     both belong to a SEPARATE <form method="get"> (HTML `form` attribute or placement), never to the save form, so
//     they work without JS (?copy=<id>). Then the RecipeEditor (lines = props.lines via recipeLineFromAdmin;
//     copiedFrom → its copiedFrom { name }).
//     Without JS (server HTML, before hydration): instead of the RecipeEditor, a read-only list of the lines
//     ("{productName}, {label}" and "Qty {n}" per line) with the note "Changing the contents needs JavaScript." and, in
//     the save form, hidden inputs lineVariantId / lineRole / lineQuantity / lineSeenPrice / lineSeenMrp per line, so a
//     no-JS save keeps the recipe. After hydration the RecipeEditor replaces it (no note).
//   * PricingFields (value = pricingDraftFromTier(tier), its own h2 "Price").
//   * PriceCheckPanel (tierId = tier?.id ?? null, the live pricing and lines, limitBp, initialQuote = the tier's
//     quote fields or null; its own h2 "Price check").
//   * Save bar: when the draft differs from the saved state, "Not saved: {parts}" (tests/fixtures/admin-kits-editor.ts
//     EDITOR.unsaved; parts in order: "{n} item(s) added", "{n} removed", "quantities changed", "price changed",
//     "details changed", each only when it applies; lines compared by variant + role); submit "Create tier" (new) /
//     "Save tier" (edit); ghost link "Cancel" → /admin/kits/{kit.id}. The 03a UnsavedGuard while dirty.
//   * Hidden inputs kitId, tierId (tier?.id ?? ""), expectedUpdatedAt (tier?.updatedAt ?? "", then each saved
//     updatedAt), idempotencyKey.
//   Save (button or Enter outside the item search):
//   * Browser checks first, nothing sent when any fails; messages on their fields (aria-invalid + description); 2+
//     problems → ErrorSummary role="alert" "Fix {n} problems to save"; focus on the first invalid control in form order:
//     blank name → "Enter a tier name."; no mode → "Choose fixed or calculated pricing." (Pricing radios); fixed price not
//     whole rupees ≥ 1 → "Enter the kit price in whole rupees, like 1499."; calculated without a discount type →
//     "Choose a discount type."; percent not 0.1–90 (one decimal) → "Enter a percentage from 0.1 to 90."; amount not
//     whole rupees → "Enter whole rupees, like 100."; a line quantity not 1–999 → "Enter a whole number from 1 to 999."
//     on that "Quantity for {SKU}".
//   * Then ONE saveTierAction(null, fd); while it is pending a second Save sends nothing. fd = exactly the save form's
//     fields: kitId, tierId, name, nameTa, slug, description, sortOrder, isPopular (only when ticked), pricingMode,
//     fixedPrice (fixed) / discountType (+ discountValue for percent and amount) (calculated), lineVariantId, lineRole,
//     lineQuantity, lineSeenPrice, lineSeenMrp (included lines in order, then optional), expectedUpdatedAt,
//     idempotencyKey. Never a `copy` field.
//   * Success, new tier → toast "Tier {name} created. It's inactive. Activate it when the contents and price are right."
//     and router.push('/admin/kits/{kit.id}/tiers/{data.tierId}').
//   * Success, edit → toast "Tier {name} saved.", router.refresh(), the link "Add another tier copying {name}" →
//     /admin/kits/{kit.id}/tiers/new?copy={tier.id} in the save bar, focus stays on "Save tier", no "Not saved", the
//     next save sends expectedUpdatedAt = data.updatedAt.
//   * { error } with fieldErrors → each mapped control aria-invalid with the message, focus on the first (form order);
//     fieldErrors.lines → the RecipeEditor linesError alert. Values kept; the retry sends the same idempotencyKey.
//   * A throw or INTERNAL → role="alert" "We couldn't save the tier. Please try again."; values and key kept.
//   * CONFLICT with details.variantIds (PRICES_CHANGED, AC-8) → role="alert" EDITOR.pricesChanged(SKUs of those
//     variants in line order); then, for each, ONE searchKitVariantsAction(null, fd{q: SKU}) and the hit with that
//     variantId updates the seen price and MRP of every line of that variant (nothing else changes); the next Save sends
//     them. No refresh.
//   * CONFLICT otherwise (KIT_TIER_CHANGED, AC-5, A11Y-14) → router.refresh() and the 03a ConflictAlert in edit mode,
//     heading EDITOR.conflictHeading focused, text adminKits TIER.conflictSaved(EDITOR.someone, {IST time of
//     details.updatedAt}). The draft is kept; the props that arrive after the refresh are "theirs": difference lines
//     "Contents — theirs: {n} items · yours: {m} items" (when the recipes differ) and "Kit price — theirs: {props
//     tier.pricePaise} · yours: {the latest settled preview price}" (when both are known and differ). "Load their
//     version" → the draft becomes the new props (alert gone, nothing sent). "Save my version" → ONE saveTierAction with
//     the draft and expectedUpdatedAt = the new props' tier.updatedAt.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { ComponentType, ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminTier, AdminTierLine } from '@/server/services/admin-kits';
import { ToastProvider } from '@/components/ui/toast';
import { ERROR_SUMMARY } from '../../../fixtures/admin-catalogue-copy';
import { TIER } from '../../../fixtures/admin-kits-copy';
import {
  adminLine,
  adminTier,
  EDITOR,
  ITEMS,
  KEY,
  KIT_ID,
  KIT_REF,
  rupees,
  T_TIER,
  T_TIER2,
  TIER_BASIC,
  TIER_STANDARD,
  tierQuote,
  variantHit,
  V_CAM,
  V_LMP,
  V_WCK,
} from '../../../fixtures/admin-kits-editor';
import { calledActions, fields, formDataOf, kitsActionMocks } from '../../../fixtures/kits-actions-mock';
import { loadExport } from '../../../fixtures/load-component';

vi.mock('@/app/admin/kits/actions', async () => (await import('../../../fixtures/kits-actions-mock')).kitsActionMocks);
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/kits/a4a00000-0000-4000-8000-000000000001/tiers/new',
  useSearchParams: () => new URLSearchParams(),
}));

type Props = {
  kit: { id: string; name: string; slug: string };
  tier: AdminTier | null;
  lines: AdminTierLine[];
  tiers: AdminTier[];
  copiedFrom: { id: string; name: string } | null;
  limitBp: number;
  idempotencyKey: string;
};
let TierEditor: ComponentType<Props>;
beforeAll(async () => {
  TierEditor = await loadExport<ComponentType<Props>>('@/components/admin/kits/tier-editor', 'TierEditor');
});

const save = vi.mocked(kitsActionMocks.saveTierAction);
const preview = vi.mocked(kitsActionMocks.previewTierAction);
const search = vi.mocked(kitsActionMocks.searchKitVariantsAction);
const NEW_TIER = 'a4b00000-0000-4000-8000-0000000000ff';

beforeEach(() => {
  vi.clearAllMocks();
  for (const f of Object.values(kitsActionMocks)) f.mockImplementation(async () => ({ ok: true, data: null }));
  preview.mockImplementation(async () => ({ ok: true, data: tierQuote({ pricePaise: 10000, itemsTotalPaise: 11000, mrpTotalPaise: 14000 }) }));
  save.mockImplementation(async () => ({
    ok: true,
    data: { tierId: NEW_TIER, updatedAt: T_TIER2, pricePaise: 10000, itemsTotalPaise: 11000, mrpTotalPaise: 14000, priceCheck: 'ok', replayed: false },
    replayed: false,
  }));
});

const BASIC = adminTier({ id: TIER_BASIC, name: 'Basic', slug: 'basic', sortOrder: 10, includedCount: 2, optionalCount: 0 });
const STANDARD = adminTier({
  id: TIER_STANDARD,
  name: 'Standard',
  slug: 'standard',
  sortOrder: 20,
  isPopular: true,
  pricingMode: 'calculated',
  fixedPricePaise: null,
  discountType: 'percent',
  discountValue: 1000,
  includedCount: 2,
  optionalCount: 1,
});
const BASIC_LINES = [adminLine('CAM'), adminLine('WCK', { quantity: 2, sortOrder: 20 })];

function Wrap({ children }: { children: ReactNode }) {
  return (
    <AppRouterContext.Provider value={router as never}>
      <ToastProvider>{children}</ToastProvider>
    </AppRouterContext.Provider>
  );
}
const NEW_PROPS: Props = { kit: KIT_REF, tier: null, lines: [], tiers: [BASIC, STANDARD], copiedFrom: null, limitBp: 1500, idempotencyKey: KEY };
const EDIT_PROPS: Props = { kit: KIT_REF, tier: BASIC, lines: BASIC_LINES, tiers: [BASIC, STANDARD], copiedFrom: null, limitBp: 1500, idempotencyKey: KEY };
const mount = (p: Partial<Props> = {}) => render(<TierEditor {...NEW_PROPS} {...p} />, { wrapper: Wrap });
const mountEdit = (p: Partial<Props> = {}) => render(<TierEditor {...EDIT_PROPS} {...p} />, { wrapper: Wrap });

const saveButton = (name: string = TIER.saveTier) => screen.getByRole('button', { name });
const nameField = () => screen.getByRole('textbox', { name: TIER.tierName });
const kitPrice = () => screen.getByLabelText(TIER.kitPrice);
const alertWith = (text: string) => expect(screen.getAllByRole('alert').some((a) => (a.textContent ?? '').includes(text))).toBe(true);
const sent = (i = 0) => fields(formDataOf(save.mock.calls[i]));
async function click(el: HTMLElement) {
  await act(async () => {
    fireEvent.click(el);
  });
}
async function addBySearch(code: 'LMP' | 'CAM' | 'WCK') {
  search.mockImplementationOnce(async () => ({ ok: true, data: [variantHit(code)] }));
  const f = screen.getByRole('searchbox', { name: TIER.findAnItem });
  fireEvent.change(f, { target: { value: ITEMS[code].sku } });
  fireEvent.keyDown(f, { key: 'Enter', code: 'Enter' });
  await waitFor(() => expect(within(screen.getByRole('list', { name: TIER.includedHeading })).getByText(TIER.skuLine(ITEMS[code].sku))).toBeInTheDocument());
}

// ------------------------------------------------------------------------------------------------ layout (step 18)

describe('Part B §10 TierEditor layout', () => {
  it('A11Y-18 h2s in order: Tier details, Contents, Price, Price check; "Create tier" and Cancel', () => {
    mount();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent?.trim())).toEqual([TIER.tierDetails, TIER.contents, TIER.price, TIER.priceCheck]);
    expect(saveButton(TIER.createTier)).toHaveAttribute('type', 'submit');
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', `/admin/kits/${KIT_ID}`);
  });

  it('A11Y-15 / A11Y-19 tier details: labels, names, helpers, Tamil lang, default display order max + 10', () => {
    mount();
    expect(nameField()).toHaveAttribute('name', 'name');
    expect(nameField()).toHaveAttribute('maxlength', '40');
    expect(nameField()).toHaveAccessibleDescription(expect.stringContaining(TIER.tierNameHelper));
    expect(screen.getByRole('textbox', { name: 'Tamil name (optional)' })).toHaveAttribute('lang', 'ta');
    const desc = screen.getByRole('textbox', { name: TIER.shortDescription });
    expect(desc).toHaveAttribute('maxlength', '80');
    expect(desc).toHaveAccessibleDescription(expect.stringContaining(TIER.shortDescriptionHelper));
    fireEvent.change(nameField(), { target: { value: 'Grand Set' } });
    const slug = screen.getByRole('textbox', { name: 'Web address name' });
    expect(slug).toHaveValue('grand-set');
    expect(slug).toHaveAccessibleDescription(expect.stringContaining(TIER.slugHelper(KIT_REF.slug, 'grand-set')));
    expect(screen.getByRole('spinbutton', { name: 'Display order' })).toHaveValue(30);
  });

  it('AC-9 Popular: the checkbox names the tier that holds it now; unticked by default on a new tier', () => {
    mount();
    const box = screen.getByRole('checkbox', { name: TIER.popularCheckbox });
    expect(box).not.toBeChecked();
    expect(box).toHaveAttribute('name', 'isPopular');
    expect(box).toHaveAttribute('value', 'true');
    expect(box).toHaveAccessibleDescription(expect.stringContaining(TIER.popularHelper('Standard')));
  });

  it('AC-9 the popular tier itself: ticked, no "removes it from" helper', () => {
    mountEdit({ tier: STANDARD, lines: [] });
    const box = screen.getByRole('checkbox', { name: TIER.popularCheckbox });
    expect(box).toBeChecked();
    expect(box).not.toHaveAccessibleDescription(expect.stringContaining('removes it from'));
  });

  it('A11Y-8 / A11Y-11 new tier: "Start with the contents of" (Nothing, then each tier with its item count) in its own GET form', () => {
    mount();
    const select = screen.getByRole('combobox', { name: TIER.startWith }) as HTMLSelectElement;
    expect(select).toHaveAttribute('name', 'copy');
    expect([...select.options].map((o) => [o.value, o.textContent?.trim()])).toEqual([
      ['', TIER.nothing],
      [TIER_BASIC, TIER.copyOption('Basic', 2)],
      [TIER_STANDARD, TIER.copyOption('Standard', 3)],
    ]);
    expect(select).toHaveAccessibleDescription(expect.stringContaining(TIER.copyHelper));
    const copy = screen.getByRole('button', { name: TIER.copy }) as HTMLButtonElement;
    expect(copy.form).not.toBeNull();
    expect(copy.form).toBe(select.form);
    expect(copy.form?.method).toBe('get');
    expect((nameField() as HTMLInputElement).form).not.toBeNull();
    expect((nameField() as HTMLInputElement).form).not.toBe(copy.form);
    expect((saveButton(TIER.createTier) as HTMLButtonElement).form).toBe((nameField() as HTMLInputElement).form);
  });

  it('A11Y-11 ?copy=: the source lines fill the editor, the select shows the source, "Copied 2 items from Basic." announced', async () => {
    mount({ lines: BASIC_LINES, copiedFrom: { id: TIER_BASIC, name: 'Basic' } });
    expect((screen.getByRole('combobox', { name: TIER.startWith }) as HTMLSelectElement).value).toBe(TIER_BASIC);
    expect(screen.getByText(TIER.counter(2, 0, 2))).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('[data-announcer="recipe"]')).toHaveTextContent(TIER.copied(2, 'Basic')));
  });

  it('Part B §10.2 an existing tier has no "Start with" control; its own values are loaded', () => {
    mountEdit();
    expect(screen.queryByRole('combobox', { name: TIER.startWith })).toBeNull();
    expect(nameField()).toHaveValue('Basic');
    expect(saveButton()).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: TIER.fixedPrice })).toBeChecked();
    expect(kitPrice()).toHaveValue('100');
    expect(screen.getByText(TIER.counter(2, 0, 2))).toBeInTheDocument();
  });

  it('A11Y-8 server HTML (no JS): read-only lines with the note and hidden line inputs inside the save form; the live editor after hydration', () => {
    const html = renderToString(
      <AppRouterContext.Provider value={router as never}>
        <TierEditor {...EDIT_PROPS} />
      </AppRouterContext.Provider>,
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.body.textContent).toContain(TIER.needsJs);
    expect(doc.body.textContent).toContain(`${ITEMS.CAM.product}, ${ITEMS.CAM.label}`);
    expect(doc.body.textContent).toContain('Qty 2');
    const hidden = (n: string) => [...doc.querySelectorAll<HTMLInputElement>(`form input[type="hidden"][name="${n}"]`)].map((i) => i.value);
    expect(hidden('lineVariantId')).toEqual([V_CAM, V_WCK]);
    expect(hidden('lineRole')).toEqual(['included', 'included']);
    expect(hidden('lineQuantity')).toEqual(['1', '2']);
    expect(hidden('lineSeenPrice')).toEqual([String(ITEMS.CAM.pricePaise), String(ITEMS.WCK.pricePaise)]);
    expect(hidden('lineSeenMrp')).toEqual([String(ITEMS.CAM.mrpPaise), String(ITEMS.WCK.mrpPaise)]);
    expect(doc.querySelector('input[name="fixedPrice"]')?.getAttribute('value')).toBe('100');
    mountEdit();
    expect(screen.queryByText(TIER.needsJs)).toBeNull();
    expect(screen.getByRole('searchbox', { name: TIER.findAnItem })).toBeInTheDocument();
  });
});

// ------------------------------------------------------------------------------------------------ save (step 18)

describe('Part B §10.5 TierEditor save', () => {
  it('AC-4 create: ONE saveTierAction with exactly the form fields (copied lines, fixed price), never `copy`', async () => {
    mount({ lines: BASIC_LINES, copiedFrom: { id: TIER_BASIC, name: 'Basic' } });
    fireEvent.change(nameField(), { target: { value: 'Grand Set' } });
    await click(screen.getByRole('radio', { name: TIER.fixedPrice }));
    fireEvent.change(kitPrice(), { target: { value: '1,499' } });
    await click(saveButton(TIER.createTier));
    expect(save).toHaveBeenCalledTimes(1);
    expect(sent()).toEqual({
      kitId: [KIT_ID],
      tierId: [''],
      name: ['Grand Set'],
      nameTa: [''],
      slug: ['grand-set'],
      description: [''],
      sortOrder: ['30'],
      pricingMode: ['fixed'],
      fixedPrice: ['1,499'],
      lineVariantId: [V_CAM, V_WCK],
      lineRole: ['included', 'included'],
      lineQuantity: ['1', '2'],
      lineSeenPrice: [String(ITEMS.CAM.pricePaise), String(ITEMS.WCK.pricePaise)],
      lineSeenMrp: [String(ITEMS.CAM.mrpPaise), String(ITEMS.WCK.mrpPaise)],
      expectedUpdatedAt: [''],
      idempotencyKey: [KEY],
    });
  });

  it('AC-4 create success: toast "Tier {name} created…" and router.push to the new tier page', async () => {
    mount({ lines: BASIC_LINES });
    fireEvent.change(nameField(), { target: { value: 'Grand Set' } });
    await click(screen.getByRole('radio', { name: TIER.fixedPrice }));
    fireEvent.change(kitPrice(), { target: { value: '100' } });
    await click(saveButton(TIER.createTier));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/admin/kits/${KIT_ID}/tiers/${NEW_TIER}`));
    expect(screen.getByText(TIER.tierCreated('Grand Set'))).toBeInTheDocument();
  });

  it('AC-9 / AC-6 calculated percent and Popular ticked: isPopular "true", discountType + discountValue, no fixedPrice', async () => {
    mountEdit({ tier: STANDARD, lines: [adminLine('CAM'), adminLine('WCK', { role: 'optional' })] });
    fireEvent.change(screen.getByLabelText(TIER.discountPercent), { target: { value: '12.5' } });
    await click(saveButton());
    const f = sent();
    expect(f.isPopular).toEqual(['true']);
    expect(f.pricingMode).toEqual(['calculated']);
    expect(f.discountType).toEqual(['percent']);
    expect(f.discountValue).toEqual(['12.5']);
    expect(f.fixedPrice).toBeUndefined();
    expect(f.lineRole).toEqual(['included', 'optional']);
    expect(f.tierId).toEqual([TIER_STANDARD]);
    expect(f.expectedUpdatedAt).toEqual([T_TIER]);
  });

  it('AC-6 calculated with no discount: no discountValue field', async () => {
    mountEdit({ tier: adminTier({ pricingMode: 'calculated', fixedPricePaise: null, discountType: 'none' }) });
    await click(saveButton());
    expect(sent().discountType).toEqual(['none']);
    expect(sent().discountValue).toBeUndefined();
  });

  it('AC-4 edit success: toast "Tier {name} saved.", refresh, "Add another tier copying", focus on Save, next save uses the new token', async () => {
    save.mockImplementation(async () => ({ ok: true, data: { tierId: TIER_BASIC, updatedAt: T_TIER2, pricePaise: 10500, itemsTotalPaise: 11000, mrpTotalPaise: 14000, priceCheck: 'ok', replayed: false } }));
    mountEdit();
    fireEvent.change(kitPrice(), { target: { value: '105' } });
    saveButton().focus();
    await click(saveButton());
    await waitFor(() => expect(screen.getByText(TIER.tierSaved('Basic'))).toBeInTheDocument());
    expect(router.refresh).toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: TIER.addAnotherCopying('Basic') })).toHaveAttribute('href', `/admin/kits/${KIT_ID}/tiers/new?copy=${TIER_BASIC}`);
    expect(saveButton()).toHaveFocus();
    expect(screen.queryByText(/^Not saved:/)).toBeNull();
    fireEvent.change(kitPrice(), { target: { value: '106' } });
    await click(saveButton());
    expect(sent(1).expectedUpdatedAt).toEqual([T_TIER2]);
  });

  it('AC-5 a second Save while the first is pending sends nothing', async () => {
    let release: (v: unknown) => void = () => {};
    save.mockImplementationOnce(() => new Promise((res) => (release = res)));
    mountEdit();
    await click(saveButton());
    await click(saveButton());
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => release({ ok: true, data: { tierId: TIER_BASIC, updatedAt: T_TIER2, pricePaise: 10000, itemsTotalPaise: 11000, mrpTotalPaise: 14000, priceCheck: 'ok', replayed: false } }));
  });

  it('Part B §10.5 two problems: no call, ErrorSummary "Fix 2 problems to save", focus on Tier name', async () => {
    mount();
    await click(saveButton(TIER.createTier));
    expect(save).not.toHaveBeenCalled();
    alertWith(ERROR_SUMMARY.title(2));
    expect(nameField()).toHaveAttribute('aria-invalid', 'true');
    expect(nameField()).toHaveAccessibleDescription(expect.stringContaining(TIER.enterTierName));
    expect(screen.getByText(TIER.choosePricing)).toBeInTheDocument();
    expect(nameField()).toHaveFocus();
  });

  it.each([
    ['fixed price with paise', { mode: 'fixed', value: '49.50' }, TIER.kitPrice, TIER.enterKitPrice],
    ['percent 95', { mode: 'percent', value: '95' }, TIER.discountPercent, TIER.percentRange],
    ['percent 1.25', { mode: 'percent', value: '1.25' }, TIER.discountPercent, TIER.percentRange],
    ['rupees 1.5', { mode: 'amount', value: '1.5' }, TIER.discountRupees, TIER.wholeRupees],
  ] as const)('Part B §10.5 one problem (%s): no call, no summary, that field invalid and focused', async (_l, how, label, msg) => {
    mountEdit();
    if (how.mode !== 'fixed') {
      await click(screen.getByRole('radio', { name: TIER.calculated }));
      await click(screen.getByRole('radio', { name: how.mode === 'percent' ? TIER.percentOff : TIER.rupeesOff }));
    }
    fireEvent.change(screen.getByLabelText(label), { target: { value: how.value } });
    await click(saveButton());
    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByText(ERROR_SUMMARY.title(2))).toBeNull();
    const el = screen.getByLabelText(label);
    expect(el).toHaveAttribute('aria-invalid', 'true');
    expect(el).toHaveAccessibleDescription(expect.stringContaining(msg));
    expect(el).toHaveFocus();
  });

  it('Part B §10.5 calculated without a discount type → "Choose a discount type."', async () => {
    mountEdit();
    await click(screen.getByRole('radio', { name: TIER.calculated }));
    await click(saveButton());
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText(TIER.chooseDiscount)).toBeInTheDocument();
  });

  it('AC-4 a blank quantity is refused in the browser on that line\'s input', async () => {
    mountEdit();
    const qty = screen.getByRole('textbox', { name: TIER.quantityFor(ITEMS.WCK.sku) });
    fireEvent.change(qty, { target: { value: '' } });
    await click(saveButton());
    expect(save).not.toHaveBeenCalled();
    expect(qty).toHaveAttribute('aria-invalid', 'true');
    expect(qty).toHaveAccessibleDescription(expect.stringContaining(TIER.quantityRange));
    expect(qty).toHaveFocus();
  });

  it('AC-7 / A11Y-13 refused above MRP: "Kit price (₹)" invalid with the server message, focused; values and key kept', async () => {
    const msg = "The kit price can't be more than the MRP total of its included items (₹140). Lower the price or change the items.";
    save.mockImplementationOnce(async () => ({ error: { code: 'KIT_PRICE_ABOVE_MRP', message: msg, fieldErrors: { fixedPrice: [msg] }, details: { pricePaise: 15000, mrpTotalPaise: 14000 } } }));
    mountEdit();
    fireEvent.change(kitPrice(), { target: { value: '150' } });
    await click(saveButton());
    await waitFor(() => expect(kitPrice()).toHaveAttribute('aria-invalid', 'true'));
    expect(kitPrice()).toHaveAccessibleDescription(expect.stringContaining(msg));
    expect(kitPrice()).toHaveFocus();
    expect(kitPrice()).toHaveValue('150');
    expect(router.push).not.toHaveBeenCalled();
    await click(saveButton());
    expect(save.mock.calls.map((c) => fields(formDataOf(c)).idempotencyKey)).toEqual([[KEY], [KEY]]);
  });

  it('AC-4 a server lines error shows as the contents alert', async () => {
    save.mockImplementationOnce(async () => ({ error: { code: 'KIT_TIER_NEEDS_ITEM', message: 'Add at least one included item and a price first.', fieldErrors: { lines: ['Add at least one included item and a price first.'] } } }));
    mountEdit();
    await click(saveButton());
    await waitFor(() => alertWith('Add at least one included item and a price first.'));
  });

  it('FR-5 a lost response (throw): "We couldn\'t save the tier. Please try again."; the retry sends the same key', async () => {
    save.mockImplementationOnce(async () => {
      throw new Error('network reset');
    });
    mount({ lines: BASIC_LINES });
    fireEvent.change(nameField(), { target: { value: 'Grand Set' } });
    await click(screen.getByRole('radio', { name: TIER.fixedPrice }));
    fireEvent.change(kitPrice(), { target: { value: '100' } });
    await click(saveButton(TIER.createTier));
    await waitFor(() => alertWith(TIER.saveFailed));
    expect(nameField()).toHaveValue('Grand Set');
    await click(saveButton(TIER.createTier));
    expect(save.mock.calls.map((c) => fields(formDataOf(c)).idempotencyKey)).toEqual([[KEY], [KEY]]);
  });

  it('Part B §10.5 "Not saved: …" only when dirty: added, removed, price changed', async () => {
    mountEdit();
    expect(screen.queryByText(/^Not saved:/)).toBeNull();
    await addBySearch('LMP');
    fireEvent.click(screen.getByRole('button', { name: TIER.removeName(ITEMS.WCK.sku) }));
    fireEvent.change(kitPrice(), { target: { value: '180' } });
    expect(screen.getByText(EDITOR.unsaved([EDITOR.addedPart(1), EDITOR.removedPart(1), EDITOR.pricePart]))).toBeInTheDocument();
    fireEvent.change(kitPrice(), { target: { value: '100' } });
    expect(screen.getByText(EDITOR.unsaved([EDITOR.addedPart(1), EDITOR.removedPart(1)]))).toBeInTheDocument();
  });

  it('Part B §10.5 "Not saved": quantities changed, details changed', () => {
    mountEdit();
    fireEvent.click(screen.getByRole('button', { name: TIER.increase(ITEMS.CAM.sku) }));
    fireEvent.change(nameField(), { target: { value: 'Basic Plus' } });
    expect(screen.getByText(EDITOR.unsaved([EDITOR.quantitiesPart, EDITOR.detailsPart]))).toBeInTheDocument();
  });

  it('AC-4 the added line is sent after the kept ones, as included qty 1 with its seen price', async () => {
    mountEdit();
    await addBySearch('LMP');
    await click(saveButton());
    expect(sent().lineVariantId).toEqual([V_CAM, V_WCK, V_LMP]);
    expect(sent().lineQuantity).toEqual(['1', '2', '1']);
    expect(sent().lineSeenPrice?.at(-1)).toBe(String(ITEMS.LMP.pricePaise));
  });
});

// ------------------------------------------------------------------------------------------------ conflicts (step 19)

describe('Part B §10.5 TierEditor conflicts (step 19)', () => {
  it('AC-8 PRICES_CHANGED: alert naming the SKU, the new price fetched by SKU, the next save sends it; no refresh', async () => {
    save.mockImplementationOnce(async () => ({ error: { code: 'CONFLICT', message: 'x', details: { variantIds: [V_CAM] } } }));
    search.mockImplementation(async () => ({ ok: true, data: [variantHit('CAM', { pricePaise: 5500, mrpPaise: 6500 })] }));
    mountEdit();
    await click(saveButton());
    await waitFor(() => alertWith(EDITOR.pricesChanged(ITEMS.CAM.sku)));
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    expect(fields(formDataOf(search.mock.calls[0]))).toEqual({ q: [ITEMS.CAM.sku] });
    expect(router.refresh).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(TIER.each(rupees(5500), rupees(5500), 1))).toBeInTheDocument());
    await click(saveButton());
    expect(sent(1).lineSeenPrice).toEqual(['5500', String(ITEMS.WCK.pricePaise)]);
    expect(sent(1).lineSeenMrp).toEqual(['6500', String(ITEMS.WCK.mrpPaise)]);
  });

  it('AC-5 / A11Y-14 stale edit: refresh, ConflictAlert focused; theirs vs yours after the refresh; "Save my version" uses their token', async () => {
    save.mockImplementationOnce(async () => ({ error: { code: 'CONFLICT', message: 'Someone else changed this tier after you opened it. Check their version before you save.', details: { updatedAt: T_TIER2 } } }));
    preview.mockImplementation(async () => ({ ok: true, data: tierQuote({ pricePaise: 13900, itemsTotalPaise: 16000, mrpTotalPaise: 20000 }) }));
    const view = mountEdit();
    fireEvent.change(kitPrice(), { target: { value: '139' } });
    await waitFor(() => expect(preview).toHaveBeenCalled(), { timeout: 2000 });
    await waitFor(() => expect(screen.getAllByText(rupees(13900)).length).toBeGreaterThan(0));
    await click(saveButton());
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    const heading = await screen.findByRole('heading', { name: EDITOR.conflictHeading });
    expect(heading).toHaveFocus();
    const alert = heading.closest('[role="alert"]') as HTMLElement;
    expect(alert.textContent).toMatch(new RegExp(`^.*${EDITOR.someone} saved this tier at .+, after you opened it\\. Your changes are not saved yet\\.`));
    const theirs = adminTier({ updatedAt: T_TIER2, pricePaise: 14900, fixedPricePaise: 14900 });
    view.rerender(<TierEditor {...EDIT_PROPS} tier={theirs} tiers={[theirs, STANDARD]} lines={[...BASIC_LINES, adminLine('LMP')]} />);
    await waitFor(() => expect(alert).toHaveTextContent(`${TIER.contents} — theirs: ${EDITOR.itemsCount(3)} · yours: ${EDITOR.itemsCount(2)}`));
    expect(alert).toHaveTextContent(`${TIER.kitPriceLabel} — theirs: ${rupees(14900)} · yours: ${rupees(13900)}`);
    expect(kitPrice()).toHaveValue('139');
    await click(within(alert).getByRole('button', { name: 'Save my version' }));
    expect(save).toHaveBeenCalledTimes(2);
    expect(sent(1).expectedUpdatedAt).toEqual([T_TIER2]);
    expect(sent(1).fixedPrice).toEqual(['139']);
    expect(sent(1).lineVariantId).toEqual([V_CAM, V_WCK]);
  });

  it('A11Y-14 "Load their version": the draft becomes theirs, the alert goes, nothing is sent', async () => {
    save.mockImplementationOnce(async () => ({ error: { code: 'CONFLICT', message: 'x', details: { updatedAt: T_TIER2 } } }));
    const view = mountEdit();
    fireEvent.change(kitPrice(), { target: { value: '139' } });
    await click(saveButton());
    const heading = await screen.findByRole('heading', { name: EDITOR.conflictHeading });
    const theirs = adminTier({ updatedAt: T_TIER2, pricePaise: 14900, fixedPricePaise: 14900 });
    view.rerender(<TierEditor {...EDIT_PROPS} tier={theirs} tiers={[theirs, STANDARD]} lines={[...BASIC_LINES, adminLine('LMP')]} />);
    const alert = heading.closest('[role="alert"]') as HTMLElement;
    await click(within(alert).getByRole('button', { name: 'Load their version' }));
    expect(screen.queryByRole('heading', { name: EDITOR.conflictHeading })).toBeNull();
    expect(kitPrice()).toHaveValue('149');
    expect(screen.getByText(TIER.counter(3, 0, 3))).toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
    expect(calledActions()).not.toContain('setTierActiveAction');
  });
});
