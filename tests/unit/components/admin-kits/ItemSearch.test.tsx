// 04a step 18 — ItemSearch, "Find items to add" in the tier editor (spec Part B §10.2 ItemSearch, §15 "Item search
// settles"; A11Y-10 "type an SKU and press Enter"; A11Y-15 item-named Add buttons; A11Y-19 Tamil names; plan step 18,
// P8: timers cancelled on unmount, state set after the await).
// Contract ('@/components/admin/kits/item-search', 'use client'):
//   export function ItemSearch(props: { inTier: ReadonlySet<string>; onAdd(hit: KitVariantHit): void })
//     inTier = variant ids already in the tier (either role).
//   * <div role="search" aria-label="Find items to add"> — NOT a <form> (it sits inside the tier form; Enter never
//     submits the tier). Inside: Input type="search" labelled "Find an item", accessible description "Product name,
//     Tamil name or SKU".
//   * Typing: q = the trimmed value. q shorter than 2 characters → no call and no results. Otherwise ONE
//     searchKitVariantsAction(null, fd) with fd field q = the trimmed value, 300 ms after the last keystroke (each
//     keystroke restarts the wait). Enter (preventDefault) runs the search at once (pending wait cancelled).
//   * Results: { ok: true, data: KitVariantHit[] } → a <ul> under the field, one <li> per hit in the given order (≤ 10):
//     "{productName}, {label}" (product Tamil name below with lang="ta" when present), "SKU: {sku}", the price
//     (formatPaise), the staff StockBadge text, "Inactive" when the variant or the product is inactive (still
//     addable), and a button "Add" whose accessible name is "Add {productName}, {label} ({sku})" — or, when
//     inTier.has(variantId), the text "In this tier" and no button.
//   * Summary (role="status" inside the search region; polite; set once per settled search): "{n} items found", or
//     "No items match '{q}'. Check the spelling or try the SKU." when the list is empty. A refused search ({ error })
//     shows its message there; no results.
//   * Exact SKU: Enter, when the hits for the current q (already shown, or returned by the search Enter started)
//     contain a hit whose sku equals q (case-insensitive) and that is not in the tier → onAdd(that hit) directly.
//   * After any add (button or Enter): onAdd(hit) once; focus returns to "Find an item" with its whole text selected.
//   * A response for an older q is ignored (only the latest search's answer is shown).
//   * Unmount cancels a pending wait: no call after unmount.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KitVariantHit } from '@/server/services/admin-kits';
import { TIER } from '../../../fixtures/admin-kits-copy';
import { ITEMS, rupees, variantHit, V_CAM, V_WCK } from '../../../fixtures/admin-kits-editor';
import { fields, formDataOf, kitsActionMocks } from '../../../fixtures/kits-actions-mock';
import { loadExport } from '../../../fixtures/load-component';

vi.mock('@/app/admin/kits/actions', async () => (await import('../../../fixtures/kits-actions-mock')).kitsActionMocks);

type Props = { inTier: ReadonlySet<string>; onAdd(hit: KitVariantHit): void };
let ItemSearch: ComponentType<Props>;
beforeAll(async () => {
  ItemSearch = await loadExport<ComponentType<Props>>('@/components/admin/kits/item-search', 'ItemSearch');
});

const search = vi.mocked(kitsActionMocks.searchKitVariantsAction);
const HITS = [variantHit('CAM'), variantHit('WCK', { variantIsActive: false, stockStatus: 'out_of_stock' })];

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  search.mockImplementation(async () => ({ ok: true, data: HITS }));
});
afterEach(() => {
  vi.useRealTimers();
});

const field = () => screen.getByRole('searchbox', { name: TIER.findAnItem });
const region = () => screen.getByRole('search', { name: TIER.findItems });
const type = (value: string) => fireEvent.change(field(), { target: { value } });
async function settle(ms = 300) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
function mount(inTier: string[] = [], onAdd = vi.fn()) {
  const view = render(<ItemSearch inTier={new Set(inTier)} onAdd={onAdd} />);
  return { onAdd, ...view };
}

describe('Part B §10.2 ItemSearch', () => {
  it('A11Y-15 a search landmark "Find items to add" with "Find an item" (described), and no form of its own', () => {
    mount();
    expect(region()).toBeInTheDocument();
    expect(field()).toHaveAccessibleDescription(expect.stringContaining(TIER.findHelper));
    expect(region().closest('form')).toBeNull();
    expect(region().querySelector('form')).toBeNull();
  });

  it('Part B §10.2 under 2 characters → no call; 2+ → ONE call 300 ms after the last keystroke, with the trimmed q', async () => {
    mount();
    type('c');
    await settle(1000);
    expect(search).not.toHaveBeenCalled();
    type('ca');
    await settle(200);
    type(' camp ');
    await settle(299);
    expect(search).not.toHaveBeenCalled();
    await settle(1);
    expect(search).toHaveBeenCalledTimes(1);
    expect(fields(formDataOf(search.mock.calls[0]))).toEqual({ q: ['camp'] });
  });

  it('Part B §10.2 Enter searches at once (no 300 ms wait) and never submits a form', async () => {
    const submit = vi.fn((e: Event) => e.preventDefault());
    const form = document.createElement('form');
    form.addEventListener('submit', submit);
    document.body.appendChild(form);
    render(<ItemSearch inTier={new Set()} onAdd={vi.fn()} />, { container: form });
    type('camphor');
    const notPrevented = fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    expect(notPrevented).toBe(false);
    await settle(0);
    expect(search).toHaveBeenCalledTimes(1);
    await settle(1000);
    expect(search).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
    form.remove();
  });

  it('Part B §10.2 results: name, Tamil (lang="ta"), SKU, price, stock text, "Inactive", item-named Add; "{n} items found"', async () => {
    mount();
    type('camphor');
    await settle();
    const rows = within(region()).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    const cam = within(rows[0] as HTMLElement);
    expect(cam.getByText(`${ITEMS.CAM.product}, ${ITEMS.CAM.label}`, { exact: false })).toBeInTheDocument();
    expect((rows[0] as HTMLElement).querySelector('[lang="ta"]')).toHaveTextContent(ITEMS.CAM.productNameTa);
    expect(cam.getByText(TIER.skuLine(ITEMS.CAM.sku))).toBeInTheDocument();
    expect(cam.getByText(rupees(ITEMS.CAM.pricePaise))).toBeInTheDocument();
    expect(cam.getByText('In stock')).toBeInTheDocument();
    expect(cam.getByRole('button', { name: TIER.addItem(ITEMS.CAM.product, ITEMS.CAM.label, ITEMS.CAM.sku) })).toHaveTextContent(TIER.add);
    const wck = within(rows[1] as HTMLElement);
    expect(wck.getByText('Inactive', { exact: true })).toBeInTheDocument();
    expect(wck.getByText('Out of stock')).toBeInTheDocument();
    expect(wck.getByRole('button', { name: TIER.addItem(ITEMS.WCK.product, ITEMS.WCK.label, ITEMS.WCK.sku) })).toBeInTheDocument();
    expect(within(region()).getByRole('status')).toHaveTextContent(TIER.itemsFound(2));
  });

  it('Part B §10.2 a variant already in the tier says "In this tier" and has no Add button', async () => {
    mount([V_CAM]);
    type('camphor');
    await settle();
    const rows = within(region()).getAllByRole('listitem');
    expect(within(rows[0] as HTMLElement).getByText(TIER.inThisTier)).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).queryByRole('button')).toBeNull();
    expect(within(rows[1] as HTMLElement).getByRole('button', { name: /^Add / })).toBeInTheDocument();
  });

  it('Part B §10.2 no match → the "No items match" summary, no list items', async () => {
    search.mockImplementation(async () => ({ ok: true, data: [] }));
    mount();
    type('zzzz');
    await settle();
    expect(within(region()).queryAllByRole('listitem')).toHaveLength(0);
    expect(within(region()).getByRole('status')).toHaveTextContent(TIER.noItemsMatch('zzzz'));
  });

  it('Part B §10.2 a refused search shows its message in the summary', async () => {
    search.mockImplementation(async () => ({ error: { code: 'FORBIDDEN', message: "You don't have permission to change kits." } }));
    mount();
    type('camphor');
    await settle();
    expect(within(region()).getByRole('status')).toHaveTextContent("You don't have permission to change kits.");
    expect(within(region()).queryAllByRole('listitem')).toHaveLength(0);
  });

  it('§15 Add: onAdd(hit) once; focus back on "Find an item" with its text selected', async () => {
    const { onAdd } = mount();
    type('camphor');
    await settle();
    fireEvent.click(screen.getByRole('button', { name: TIER.addItem(ITEMS.CAM.product, ITEMS.CAM.label, ITEMS.CAM.sku) }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith(HITS[0]);
    const input = field() as HTMLInputElement;
    expect(input).toHaveFocus();
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 'camphor'.length]);
  });

  it('A11Y-10 exact SKU + Enter (results not yet loaded) adds that variant directly once the search returns', async () => {
    search.mockImplementation(async () => ({ ok: true, data: [variantHit('WCK'), variantHit('CAM')] }));
    const { onAdd } = mount();
    type('tst-cam');
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    await settle(0);
    expect(search).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect((onAdd.mock.calls[0]?.[0] as KitVariantHit).variantId).toBe(V_CAM);
    expect(field()).toHaveFocus();
  });

  it('A11Y-10 exact SKU + Enter when the results are already shown: added with no second search', async () => {
    const { onAdd } = mount();
    type('TST-WCK');
    await settle();
    expect(search).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    await settle(0);
    expect(search).toHaveBeenCalledTimes(1);
    expect((onAdd.mock.calls[0]?.[0] as KitVariantHit).variantId).toBe(V_WCK);
  });

  it('Part B §10.2 exact SKU of a variant already in the tier: Enter adds nothing', async () => {
    const { onAdd } = mount([V_CAM]);
    type('TST-CAM');
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    await settle(0);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('P8 a late answer for an older q never replaces the latest results', async () => {
    let releaseOld: (v: unknown) => void = () => {};
    search
      .mockImplementationOnce(() => new Promise((res) => (releaseOld = res)))
      .mockImplementationOnce(async () => ({ ok: true, data: [variantHit('LMP')] }));
    mount();
    type('camphor');
    await settle();
    type('lamp');
    await settle();
    await act(async () => {
      releaseOld({ ok: true, data: HITS });
      await vi.advanceTimersByTimeAsync(0);
    });
    const rows = within(region()).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent(ITEMS.LMP.sku);
  });

  it('P8 unmount cancels the pending wait: no call afterwards', async () => {
    const { unmount } = mount();
    type('camphor');
    unmount();
    await settle(1000);
    expect(search).not.toHaveBeenCalled();
  });
});
