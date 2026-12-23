// 04a step 18 — RecipeEditor, the "Contents" editor of a tier (spec Part A AC-4 (40 lines, quantity 1–999, a variant
// at most once per role, included + optional of one variant allowed), FR-6; Part B §10.2, §15 focus and announcements;
// A11Y-10 keyboard journey, A11Y-11 copy announcement, A11Y-15 item-named controls, A11Y-19 Tamil; plan step 18).
// Contract ('@/components/admin/kits/recipe-editor', 'use client'):
//   export type RecipeLine = { variantId: string; sku: string; productName: string; productNameTa: string | null;
//     label: string; role: 'included' | 'optional'; quantity: string; pricePaise: number; mrpPaise: number;
//     isActive: boolean; stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock' };
//     quantity is the input text (a blank or bad value stays as typed; the tier editor refuses it on Save);
//     pricePaise / mrpPaise are the values the admin saw (sent as lineSeenPrice / lineSeenMrp, AC-8).
//   export function recipeLineFromAdmin(l: AdminTierLine): RecipeLine   label = variantLabel, quantity = String(quantity),
//     isActive = variantIsActive && productIsActive, stockStatus = lineStatus, role / prices / names as given.
//   export function recipeLineFromHit(h: KitVariantHit): RecipeLine     role 'included', quantity '1', label = h.label,
//     isActive = variantIsActive && productIsActive, stockStatus = h.stockStatus.
//   export const KIT_LINES_LIMIT = 40;
//   export function RecipeEditor(props: {
//     lines: RecipeLine[];                         // controlled; display = included lines in array order, then optional
//     onLinesChange(next: RecipeLine[]): void;      // the whole next array (rules below)
//     quantityErrors?: Record<string, string>;      // key `${variantId}:${role}` → message on that quantity input
//     linesError?: string | null;                   // server lines error (KIT_LINES_INVALID / KIT_TIER_NEEDS_ITEM):
//                                                   //   role="alert" box at the top of the editor
//     copiedFrom?: { name: string } | null;         // set on a ?copy= page: on mount announce
//                                                   //   "Copied {n} items from {tier}." (n = lines.length) and focus
//                                                   //   the counter line
//   })
//   Renders (no heading of its own above the counter; the tier editor owns h2 "Contents"):
//   * the counter line <p tabIndex={-1}>"{i} included · {e} optional extras · {total} of 40 lines"</p>;
//   * fewer than 40 lines → ItemSearch (inTier = every variantId in lines); 40 lines → no ItemSearch, the text "This tier
//     has 40 lines, the most allowed. Remove one to add another." instead;
//   * <h3>"Included in the kit price"</h3> and <ul aria-labelledby=that h3> (always rendered, maybe empty);
//     <h3>"Optional extras, not in the price"</h3> and its <ul> likewise;
//   * one <li> per line: "{productName}" and "{label}", product Tamil name with lang="ta" when present, "SKU: {sku}",
//     "{price} each · {price × quantity} for {quantity}" when quantity is a whole number 1–999 (display only), else
//     "{price} each"; "Inactive" when !isActive and "Out of stock" when stockStatus is out_of_stock, each as text with
//     an <svg aria-hidden="true">; Input labelled "Quantity for {SKU}" (inputmode="numeric", value = quantity) between
//     buttons "Decrease quantity of {SKU}" / "Increase quantity of {SKU}"; a move button (included: visible text
//     "Make optional", name "Make {SKU} an optional extra"; optional: "Make included", name "Include {SKU} in the kit
//     price") — NOT rendered when the other list already holds the same variant (no duplicate per role, AC-4); and
//     "Remove" (name "Remove {SKU} from this tier");
//   * ONE polite announcer <p role="status" data-announcer="recipe"> (outside the search region).
//   onLinesChange rules: Add → the hit appended as recipeLineFromHit(hit); quantity typing → that line's quantity set to
//   the typed text in place; Decrease → max(1, q − 1) and Increase → min(999, q + 1) (blank or bad → "1"); Make
//   optional / included → the line removed from its place and appended at the END with the other role; Remove → the line
//   removed. Focus and announcements per Part B §15: Add → "Added {item}. {n} included items." (n after the add) and
//   ItemSearch keeps focus; move → "{item} moved to optional extras." / "{item} moved to included items." and focus on
//   that line's (renamed) move button; Remove → "Removed {item}. Not saved yet." and focus on the next line's Remove
//   (display order: included then optional), else the previous line's, else "Find an item". {item} = "{productName},
//   {label}".
//   No total, price check or saving is computed here (Part B §0); "× quantity" in a line's own text is display only.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ComponentType } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminTierLine, KitVariantHit } from '@/server/services/admin-kits';
import { TIER } from '../../../fixtures/admin-kits-copy';
import { adminLine, EDITOR, itemName, ITEMS, rupees, variantHit, V_CAM, V_LMP, V_WCK, type ItemCode } from '../../../fixtures/admin-kits-editor';
import { fields, formDataOf, kitsActionMocks } from '../../../fixtures/kits-actions-mock';
import { loadExport } from '../../../fixtures/load-component';

vi.mock('@/app/admin/kits/actions', async () => (await import('../../../fixtures/kits-actions-mock')).kitsActionMocks);

type RecipeLine = {
  variantId: string;
  sku: string;
  productName: string;
  productNameTa: string | null;
  label: string;
  role: 'included' | 'optional';
  quantity: string;
  pricePaise: number;
  mrpPaise: number;
  isActive: boolean;
  stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
};
type Props = {
  lines: RecipeLine[];
  onLinesChange(next: RecipeLine[]): void;
  quantityErrors?: Record<string, string>;
  linesError?: string | null;
  copiedFrom?: { name: string } | null;
};
let RecipeEditor: ComponentType<Props>;
let fromAdmin: (l: AdminTierLine) => RecipeLine;
let fromHit: (h: KitVariantHit) => RecipeLine;
let LIMIT: number;
const MOD = '@/components/admin/kits/recipe-editor';
beforeAll(async () => {
  RecipeEditor = await loadExport<ComponentType<Props>>(MOD, 'RecipeEditor');
  fromAdmin = await loadExport<(l: AdminTierLine) => RecipeLine>(MOD, 'recipeLineFromAdmin');
  fromHit = await loadExport<(h: KitVariantHit) => RecipeLine>(MOD, 'recipeLineFromHit');
  LIMIT = await loadExport<number>(MOD, 'KIT_LINES_LIMIT');
});

const search = vi.mocked(kitsActionMocks.searchKitVariantsAction);
beforeEach(() => {
  vi.clearAllMocks();
  search.mockImplementation(async () => ({ ok: true, data: [variantHit('LMP'), variantHit('CAM')] }));
});

const line = (code: ItemCode, over: Partial<RecipeLine> = {}): RecipeLine => ({
  variantId: ITEMS[code].variantId,
  sku: ITEMS[code].sku,
  productName: ITEMS[code].product,
  productNameTa: 'productNameTa' in ITEMS[code] ? (ITEMS[code] as { productNameTa: string }).productNameTa : null,
  label: ITEMS[code].label,
  role: 'included',
  quantity: '1',
  pricePaise: ITEMS[code].pricePaise,
  mrpPaise: ITEMS[code].mrpPaise,
  isActive: true,
  stockStatus: 'in_stock',
  ...over,
});

/** A stateful host like TierEditor; `history` records every onLinesChange. */
function mount(initial: RecipeLine[], extra: Partial<Props> = {}) {
  const history: RecipeLine[][] = [];
  function Host() {
    const [lines, setLines] = useState(initial);
    return (
      <RecipeEditor
        {...extra}
        lines={lines}
        onLinesChange={(next) => {
          history.push(next);
          setLines(next);
        }}
      />
    );
  }
  render(<Host />);
  return { history, last: () => history.at(-1) as RecipeLine[] };
}
const announcer = () => document.querySelector('[data-announcer="recipe"]') as HTMLElement;
const includedList = () => screen.getByRole('list', { name: TIER.includedHeading });
const optionalList = () => screen.getByRole('list', { name: TIER.optionalHeading });
const findField = () => screen.getByRole('searchbox', { name: TIER.findAnItem });

describe('Part B §10.2 recipe line mapping', () => {
  it('AC-4 recipeLineFromAdmin keeps the seen prices and the quantity as text; inactive product → not active', () => {
    expect(fromAdmin(adminLine('CAM', { quantity: 2, role: 'optional', lineStatus: 'low_stock', productIsActive: false }))).toEqual({
      variantId: V_CAM,
      sku: ITEMS.CAM.sku,
      productName: ITEMS.CAM.product,
      productNameTa: ITEMS.CAM.productNameTa,
      label: ITEMS.CAM.label,
      role: 'optional',
      quantity: '2',
      pricePaise: ITEMS.CAM.pricePaise,
      mrpPaise: ITEMS.CAM.mrpPaise,
      isActive: false,
      stockStatus: 'low_stock',
    });
  });
  it('AC-4 recipeLineFromHit: included, quantity "1"', () => {
    expect(fromHit(variantHit('WCK', { variantIsActive: false, stockStatus: 'out_of_stock' }))).toEqual(
      line('WCK', { isActive: false, stockStatus: 'out_of_stock' }),
    );
  });
  it('S6 the limit is 40 lines', () => {
    expect(LIMIT).toBe(40);
  });
});

describe('Part B §10.2 RecipeEditor display', () => {
  it('A11Y-15 / A11Y-19 counter, two labelled lists, a line card with item-named controls and Tamil', () => {
    mount([line('CAM', { quantity: '2' }), line('WCK', { role: 'optional' })]);
    expect(screen.getByText(TIER.counter(1, 1, 2))).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('heading', { level: 3, name: TIER.includedHeading })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: TIER.optionalHeading })).toBeInTheDocument();
    const cam = within(includedList()).getByRole('listitem');
    const c = within(cam);
    expect(c.getByText(ITEMS.CAM.product, { exact: false })).toBeInTheDocument();
    expect(cam.querySelector('[lang="ta"]')).toHaveTextContent(ITEMS.CAM.productNameTa);
    expect(c.getByText(TIER.skuLine(ITEMS.CAM.sku))).toBeInTheDocument();
    expect(c.getByText(TIER.each(rupees(5000), rupees(10000), 2))).toBeInTheDocument();
    const qty = c.getByRole('textbox', { name: TIER.quantityFor(ITEMS.CAM.sku) });
    expect(qty).toHaveValue('2');
    expect(qty).toHaveAttribute('inputmode', 'numeric');
    expect(c.getByRole('button', { name: TIER.decrease(ITEMS.CAM.sku) })).toBeInTheDocument();
    expect(c.getByRole('button', { name: TIER.increase(ITEMS.CAM.sku) })).toBeInTheDocument();
    expect(c.getByRole('button', { name: TIER.makeOptionalName(ITEMS.CAM.sku) })).toHaveTextContent(TIER.makeOptional);
    expect(c.getByRole('button', { name: TIER.removeName(ITEMS.CAM.sku) })).toHaveTextContent(TIER.remove);
    const wck = within(within(optionalList()).getByRole('listitem'));
    expect(wck.getByRole('button', { name: TIER.includeName(ITEMS.WCK.sku) })).toHaveTextContent(TIER.makeIncluded);
    expect(screen.getByRole('search', { name: TIER.findItems })).toBeInTheDocument();
  });

  it('Part B §10.2 flags as text + icon: "Inactive", "Out of stock"; a bad quantity shows the unit price only', () => {
    mount([line('OFF', { isActive: false, stockStatus: 'out_of_stock', quantity: '' })]);
    const li = within(includedList()).getByRole('listitem');
    for (const text of ['Inactive', TIER.outOfStock]) {
      const el = within(li).getByText(text, { exact: true });
      expect(el.querySelector('svg[aria-hidden="true"]') ?? el.parentElement?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    }
    expect(within(li).getByText(EDITOR.eachOnly(rupees(ITEMS.OFF.pricePaise)))).toBeInTheDocument();
  });

  it('AC-4 the same variant included AND optional: both lines, but neither offers the move that would duplicate it', () => {
    mount([line('CAM'), line('CAM', { role: 'optional' })]);
    expect(within(includedList()).getAllByRole('listitem')).toHaveLength(1);
    expect(within(optionalList()).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: TIER.makeOptionalName(ITEMS.CAM.sku) })).toBeNull();
    expect(screen.queryByRole('button', { name: TIER.includeName(ITEMS.CAM.sku) })).toBeNull();
  });

  it('S6 / AC-4 at 40 lines the search is replaced by the limit text; at 39 it is there', () => {
    const forty = Array.from({ length: 40 }, (_, i) =>
      line('CAM', { variantId: `f4c00000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, sku: `TST-L${String(i + 1).padStart(2, '0')}` }),
    );
    const { unmount } = render(<RecipeEditor lines={forty} onLinesChange={vi.fn()} />);
    expect(screen.queryByRole('search')).toBeNull();
    expect(screen.getByText(TIER.atLimit)).toBeInTheDocument();
    expect(screen.getByText(TIER.counter(40, 0, 40))).toBeInTheDocument();
    unmount();
    render(<RecipeEditor lines={forty.slice(1)} onLinesChange={vi.fn()} />);
    expect(screen.getByRole('search', { name: TIER.findItems })).toBeInTheDocument();
    expect(screen.queryByText(TIER.atLimit)).toBeNull();
  });

  it('Part B §10.2 a server lines error is an alert at the top; quantity errors mark their input', () => {
    mount([line('CAM', { quantity: '' })], {
      linesError: 'Add at least one included item and a price first.',
      quantityErrors: { [`${V_CAM}:included`]: TIER.quantityRange },
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Add at least one included item and a price first.');
    const qty = screen.getByRole('textbox', { name: TIER.quantityFor(ITEMS.CAM.sku) });
    expect(qty).toHaveAttribute('aria-invalid', 'true');
    expect(qty).toHaveAccessibleDescription(expect.stringContaining(TIER.quantityRange));
  });
});

describe('Part B §10.2 / §15 RecipeEditor changes, focus and announcements', () => {
  it('§15 Add from the search: appended as included qty 1; "Added {item}. {n} included items."; search keeps focus', async () => {
    const r = mount([line('CAM')]);
    fireEvent.change(findField(), { target: { value: 'lamp' } });
    fireEvent.keyDown(findField(), { key: 'Enter', code: 'Enter' });
    const add = await screen.findByRole('button', { name: TIER.addItem(ITEMS.LMP.product, ITEMS.LMP.label, ITEMS.LMP.sku) });
    expect(fields(formDataOf(search.mock.calls[0]))).toEqual({ q: ['lamp'] });
    fireEvent.click(add);
    expect(r.last().map((l) => [l.variantId, l.role, l.quantity])).toEqual([
      [V_CAM, 'included', '1'],
      [V_LMP, 'included', '1'],
    ]);
    expect(announcer()).toHaveTextContent(TIER.added(itemName('LMP'), 2));
    expect(findField()).toHaveFocus();
    expect(screen.getByText(TIER.counter(2, 0, 2))).toBeInTheDocument();
    // CAM is now "In this tier" in the still-shown results; LMP too
    expect(screen.queryByRole('button', { name: TIER.addItem(ITEMS.CAM.product, ITEMS.CAM.label, ITEMS.CAM.sku) })).toBeNull();
  });

  it('AC-4 quantity: typing keeps the text in place; − / + step within 1–999; blank + → "1"', () => {
    const r = mount([line('CAM', { quantity: '1' }), line('WCK', { quantity: '999' })]);
    const cam = ITEMS.CAM.sku;
    fireEvent.click(screen.getByRole('button', { name: TIER.decrease(cam) }));
    expect(screen.getByRole('textbox', { name: TIER.quantityFor(cam) })).toHaveValue('1');
    fireEvent.click(screen.getByRole('button', { name: TIER.increase(cam) }));
    expect(r.last()[0]?.quantity).toBe('2');
    fireEvent.click(screen.getByRole('button', { name: TIER.increase(ITEMS.WCK.sku) }));
    expect(screen.getByRole('textbox', { name: TIER.quantityFor(ITEMS.WCK.sku) })).toHaveValue('999');
    fireEvent.change(screen.getByRole('textbox', { name: TIER.quantityFor(cam) }), { target: { value: '' } });
    expect(r.last()[0]?.quantity).toBe('');
    expect(r.last().map((l) => l.variantId)).toEqual([V_CAM, V_WCK]);
    fireEvent.click(screen.getByRole('button', { name: TIER.increase(cam) }));
    expect(r.last()[0]?.quantity).toBe('1');
  });

  it('§15 Make optional: moved to the end of the extras; focus on its renamed button; announced', () => {
    const r = mount([line('CAM'), line('WCK'), line('LMP', { role: 'optional' })]);
    fireEvent.click(screen.getByRole('button', { name: TIER.makeOptionalName(ITEMS.CAM.sku) }));
    expect(r.last().map((l) => [l.variantId, l.role])).toEqual([
      [V_WCK, 'included'],
      [V_LMP, 'optional'],
      [V_CAM, 'optional'],
    ]);
    const extras = within(optionalList()).getAllByRole('listitem');
    expect(extras[1]).toHaveTextContent(ITEMS.CAM.sku);
    expect(screen.getByRole('button', { name: TIER.includeName(ITEMS.CAM.sku) })).toHaveFocus();
    expect(announcer()).toHaveTextContent(TIER.movedToOptional(itemName('CAM')));
    fireEvent.click(screen.getByRole('button', { name: TIER.includeName(ITEMS.CAM.sku) }));
    expect(r.last().at(-1)).toMatchObject({ variantId: V_CAM, role: 'included' });
    expect(screen.getByRole('button', { name: TIER.makeOptionalName(ITEMS.CAM.sku) })).toHaveFocus();
    expect(announcer()).toHaveTextContent(TIER.movedToIncluded(itemName('CAM')));
  });

  it('§15 Remove: focus on the next line\'s Remove (included → extras), else the previous, else "Find an item"', () => {
    const r = mount([line('CAM'), line('WCK'), line('LMP', { role: 'optional' })]);
    fireEvent.click(screen.getByRole('button', { name: TIER.removeName(ITEMS.WCK.sku) }));
    expect(r.last().map((l) => l.variantId)).toEqual([V_CAM, V_LMP]);
    expect(screen.getByRole('button', { name: TIER.removeName(ITEMS.LMP.sku) })).toHaveFocus();
    expect(announcer()).toHaveTextContent(TIER.removed(itemName('WCK')));
    fireEvent.click(screen.getByRole('button', { name: TIER.removeName(ITEMS.LMP.sku) }));
    expect(screen.getByRole('button', { name: TIER.removeName(ITEMS.CAM.sku) })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: TIER.removeName(ITEMS.CAM.sku) }));
    expect(r.last()).toEqual([]);
    expect(findField()).toHaveFocus();
    expect(screen.getByText(TIER.counter(0, 0, 0))).toBeInTheDocument();
  });

  it('A11Y-11 copied lines: "Copied {n} items from {tier}." announced once after mount, focus on the counter', async () => {
    mount([line('CAM'), line('WCK', { quantity: '2' })], { copiedFrom: { name: 'Basic' } });
    await waitFor(() => expect(announcer()).toHaveTextContent(TIER.copied(2, 'Basic')));
    expect(screen.getByText(TIER.counter(2, 0, 2))).toHaveFocus();
  });

  it('A11Y-11 without copiedFrom nothing is announced on mount', async () => {
    mount([line('CAM')]);
    await act(async () => {});
    expect(announcer().textContent?.trim() ?? '').toBe('');
  });

  it('Part B §10.2 the announcer is outside the search region (one region for contents changes)', () => {
    mount([line('CAM')]);
    expect(announcer()).toHaveAttribute('role', 'status');
    expect(screen.getByRole('search').contains(announcer())).toBe(false);
  });

  it('AC-4 the editor never offers a second copy of a variant in the same role', async () => {
    search.mockImplementation(async () => ({ ok: true, data: [variantHit('WCK')] }));
    mount([line('WCK', { role: 'optional' })]);
    fireEvent.change(findField(), { target: { value: 'wicks' } });
    fireEvent.keyDown(findField(), { key: 'Enter', code: 'Enter' });
    const rows = await within(screen.getByRole('search')).findAllByRole('listitem');
    expect(within(rows[0] as HTMLElement).getByText(TIER.inThisTier)).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).queryByRole('button')).toBeNull();
  });
});
