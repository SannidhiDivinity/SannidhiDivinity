// 03a step 18 — variants screens (AC-10, AC-11, AC-12, AC-13, AC-35, AC-37(b); D1, D8, D9; Part B §5; A11Y-18
// money input). @writes: seeds and submits on the local stack only. The scenario's product rows sit under an
// inactive root category, so nothing here reaches the storefront.
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { actionErrorCode, auditRows, captureAction, paths, replayAction, seedScenario, sql } from '../helpers/admin-catalogue';
import { rupees } from '../helpers/catalogue';

const W = { tag: ['@writes'] };

test.use({ storageState: storageStatePath('store_admin') });

let s: AdminScenario;
test.beforeEach(async () => {
  s = await seedScenario();
});

type VariantRow = { sku: string; label: string; price_paise: string; mrp_paise: string; is_active: boolean; updated_at: string; updated_by: string | null };
const variantRow = async (id: string) =>
  (
    await sql<VariantRow>('select sku, label, price_paise::text, mrp_paise::text, is_active, updated_at::text, updated_by from public.product_variants where id = $1', [
      id,
    ])
  )[0];

async function fillVariant(page: Page, v: { sku?: string; label?: string; price?: string; mrp?: string }) {
  if (v.sku !== undefined) await page.getByLabel(COPY.sku, { exact: true }).fill(v.sku);
  if (v.label !== undefined) await page.getByLabel(COPY.variantLabel, { exact: true }).fill(v.label);
  if (v.price !== undefined) await page.getByLabel(COPY.price, { exact: true }).fill(v.price);
  if (v.mrp !== undefined) await page.getByLabel(COPY.mrp, { exact: true }).fill(v.mrp);
}

test.describe('AC-10 add variant', () => {
  test('AC-10 a valid variant: SKU upper-cased, "1,799.50" → 179950 paise, inactive, stock 0/0, one created entry', W, async ({ page }) => {
    const p = s.products.upload;
    const sku = `${s.skuPrefix}NEW`;
    await page.goto(paths.variantNew(p.id));
    await fillVariant(page, { sku: sku.toLowerCase(), label: '12 inch', price: '1,799.50', mrp: '2,199' });
    await page.getByLabel(COPY.tamilLabel, { exact: true }).fill('பன்னிரண்டு அங்குலம்');
    await page.getByRole('button', { name: COPY.createVariant }).click();
    await expect(page).toHaveURL(new RegExp(`${paths.variants(p.id)}$`));
    await expect(page.getByText(COPY.variantCreated(sku))).toBeVisible();
    await expect(page.getByRole('button', { name: COPY.activateVariant(sku) })).toBeFocused();
    const [row] = await sql<{ id: string; price_paise: string; mrp_paise: string; is_active: boolean; updated_by: string; on_hand: number; reserved: number }>(
      `select v.id, v.price_paise::text, v.mrp_paise::text, v.is_active, v.updated_by, l.on_hand, l.reserved
         from public.product_variants v join public.inventory_levels l on l.variant_id = v.id where v.sku = $1`,
      [sku],
    );
    expect(row).toMatchObject({ price_paise: '179950', mrp_paise: '219900', is_active: false, updated_by: s.saId, on_hand: 0, reserved: 0 });
    const created = (await auditRows(row.id)).filter((r) => r.action === 'product_variant.created');
    expect(created).toHaveLength(1);
    expect(created[0].details.changes).toEqual({
      price_paise: { old: null, new: 179950 },
      mrp_paise: { old: null, new: 219900 },
      is_active: { old: null, new: false },
    });
  });

  test('AC-10 a duplicate SKU → SKU_TAKEN on the SKU field, nothing written', W, async ({ page }) => {
    const p = s.products.upload;
    await page.goto(paths.variantNew(p.id));
    await fillVariant(page, { sku: s.variants.low.sku, label: 'Copy', price: '10', mrp: '10' });
    await page.getByRole('button', { name: COPY.createVariant }).click();
    await expect(page.getByLabel(COPY.sku, { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(COPY.skuTaken(s.variants.low.sku))).toBeVisible();
    expect(await sql('select 1 from public.product_variants where product_id = $1', [p.id])).toEqual([]);
  });

  test('A11Y-18 "17.999" and "abc" show the rupee format error on Price; nothing written', W, async ({ page }) => {
    const p = s.products.upload;
    for (const bad of ['17.999', 'abc']) {
      await page.goto(paths.variantNew(p.id));
      await fillVariant(page, { sku: `${s.skuPrefix}BAD`, label: 'Bad', price: bad, mrp: '20' });
      await page.getByRole('button', { name: COPY.createVariant }).click();
      await expect(page.getByLabel(COPY.price, { exact: true })).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByText(COPY.pricePattern)).toBeVisible();
    }
    expect(await sql('select 1 from public.product_variants where product_id = $1', [p.id])).toEqual([]);
  });

  test('Part B §5 the MRP preview line reads "Customers see ₹1,799, MRP ₹2,199 (18% off)."', W, async ({ page }) => {
    await page.goto(paths.variantNew(s.products.upload.id));
    await fillVariant(page, { price: '1799', mrp: '2199' });
    await page.getByLabel(COPY.mrp, { exact: true }).blur();
    await expect(page.getByText(COPY.pricePreview(rupees(179900), rupees(219900), 18))).toBeVisible();
    await expect(page.getByText(COPY.auditNote)).toBeVisible();
  });
});

test.describe('AC-11 / AC-12 edits', () => {
  test('AC-11 a price edit writes exactly one product_variant.updated with only price_paise', W, async ({ page }) => {
    const v = s.variants.out;
    const before = await auditRows(v.id);
    await page.goto(paths.variant(v.productId, v.id));
    await fillVariant(page, { price: '95' });
    await page.getByRole('button', { name: COPY.saveChanges }).click();
    await expect(page.getByText(COPY.variantSaved(v.sku))).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${paths.variants(v.productId)}$`));
    await expect(page.getByRole('link', { name: COPY.editVariant(v.sku) })).toBeFocused();
    const after = await auditRows(v.id);
    const added = after.slice(before.length);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ action: 'product_variant.updated', actor_id: s.saId });
    expect(added[0].details.changes).toEqual({ price_paise: { old: v.pricePaise, new: 9500 } });
  });

  test('AC-11 / A11Y-5 price above MRP → error on Price, both fields aria-invalid, nothing changes', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.variant(v.productId, v.id));
    await fillVariant(page, { price: '500', mrp: '400' });
    await page.getByRole('button', { name: COPY.saveChanges }).click();
    await expect(page.getByText(COPY.priceAboveMrp)).toBeVisible();
    await expect(page.getByLabel(COPY.price, { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel(COPY.mrp, { exact: true })).toHaveAttribute('aria-invalid', 'true');
    expect(await variantRow(v.id)).toMatchObject({ price_paise: String(v.pricePaise), mrp_paise: String(v.mrpPaise) });
  });

  test('AC-12 a label-only edit writes no audit entry but moves updated_at / updated_by', W, async ({ page }) => {
    const v = s.variants.out;
    const before = await variantRow(v.id);
    const audits = (await auditRows(v.id)).length;
    await page.goto(paths.variant(v.productId, v.id));
    await fillVariant(page, { label: '250 g' });
    await page.getByRole('button', { name: COPY.saveChanges }).click();
    await expect(page.getByText(COPY.variantSaved(v.sku))).toBeVisible();
    const after = await variantRow(v.id);
    expect(after.label).toBe('250 g');
    expect(after.updated_at).not.toBe(before.updated_at);
    expect(after.updated_by).toBe(s.saId);
    expect((await auditRows(v.id)).length).toBe(audits);
  });

  test('AC-12 / AC-35 a SKU without stock movements is editable (no audit entry)', W, async ({ page }) => {
    const v = s.variants.out;
    const audits = (await auditRows(v.id)).length;
    await page.goto(paths.variant(v.productId, v.id));
    await fillVariant(page, { sku: `${v.sku}X` });
    await page.getByRole('button', { name: COPY.saveChanges }).click();
    await expect(page.getByText(COPY.variantSaved(`${v.sku}X`))).toBeVisible();
    expect((await variantRow(v.id)).sku).toBe(`${v.sku}X`);
    expect((await auditRows(v.id)).length).toBe(audits);
  });
});

test.describe('AC-35 SKU lock (D9)', () => {
  test('AC-35 after a receipt the SKU shows as locked text with the note; other fields stay editable', W, async ({ page }) => {
    const v = s.variants.low;
    await page.goto(paths.variant(v.productId, v.id));
    await expect(page.getByRole('textbox', { name: COPY.sku, exact: true })).toHaveCount(0);
    await expect(page.getByRole('main')).toContainText(v.sku);
    await expect(page.getByText(COPY.skuLockedNote)).toBeVisible();
    await fillVariant(page, { label: '120 g' });
    await page.getByRole('button', { name: COPY.saveChanges }).click();
    await expect(page.getByText(COPY.variantSaved(v.sku))).toBeVisible();
    expect(await variantRow(v.id)).toMatchObject({ sku: v.sku, label: '120 g' });
  });

  test('AC-35 a crafted save that changes a locked SKU is refused with SKU_LOCKED; the SKU is unchanged', W, async ({ page }) => {
    const v = s.variants.low;
    await page.goto(paths.variant(v.productId, v.id));
    // capture the real save (aborted, so the token stays fresh), then post it with another SKU
    const save = await captureAction(page, () => page.getByRole('button', { name: COPY.saveChanges }).click(), { abort: true });
    const res = await replayAction(page.request, save, (body) => body.split(v.sku).join(`${v.sku}Z`));
    expect(actionErrorCode(res.text)).toBe('SKU_LOCKED');
    expect((await variantRow(v.id)).sku).toBe(v.sku);
  });
});

test.describe('AC-13 / AC-37(b) toggles (D8)', () => {
  test('AC-13 activating an inactive variant: dialog, one is_active entry, focus back on the same row toggle', W, async ({ page }) => {
    const v = s.variants.off;
    await page.goto(paths.variants(v.productId));
    await page.getByRole('button', { name: COPY.activateVariant(v.sku) }).click();
    const dialog = page.getByRole('dialog', { name: COPY.activateVariantTitle(v.sku) });
    await dialog.getByRole('button', { name: /^Activate$/ }).click();
    await expect(page.getByRole('button', { name: COPY.deactivateVariant(v.sku) })).toBeFocused();
    expect((await variantRow(v.id)).is_active).toBe(true);
    const updated = (await auditRows(v.id)).filter((r) => r.action === 'product_variant.updated');
    expect(updated.map((r) => r.details.changes)).toEqual([{ is_active: { old: false, new: true } }]);
  });

  test('AC-37(b) deactivating one of two active variants: no last-variant warning', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.variants(v.productId));
    await page.getByRole('button', { name: COPY.deactivateVariant(v.sku) }).click();
    const dialog = page.getByRole('dialog', { name: COPY.deactivateVariantTitle(v.sku) });
    await expect(dialog).toContainText(COPY.deactivateVariantBody);
    await expect(dialog).not.toContainText(COPY.lastVariantWarning);
    await dialog.getByRole('button', { name: /^Deactivate$/ }).click();
    await expect.poll(async () => (await variantRow(v.id)).is_active).toBe(false);
  });

  test('AC-13 / AC-37(b) the last active variant of an active product: warning, allowed, product stays active', W, async ({ page }) => {
    const v = s.variants.one;
    await page.goto(paths.variants(v.productId));
    await page.getByRole('button', { name: COPY.deactivateVariant(v.sku) }).click();
    const dialog = page.getByRole('dialog', { name: COPY.deactivateVariantTitle(v.sku) });
    await expect(dialog).toContainText(COPY.lastVariantWarning);
    await dialog.getByRole('button', { name: /^Deactivate$/ }).click();
    await expect.poll(async () => (await variantRow(v.id)).is_active).toBe(false);
    expect((await sql<{ a: boolean }>('select is_active as a from public.products where id = $1', [v.productId]))[0].a).toBe(true);
  });
});

test.describe('Part B §5 variants list', () => {
  test('Part B §5 each card: SKU, price, figures, low-stock line, status and named actions', W, async ({ page }) => {
    await page.goto(paths.variants(s.products.threeVariant.id));
    const main = page.getByRole('main');
    for (const v of [s.variants.low, s.variants.out, s.variants.off]) {
      await expect(main).toContainText(v.sku);
      await expect(main.getByRole('link', { name: COPY.editVariant(v.sku) })).toHaveAttribute('href', paths.variant(v.productId, v.id));
      await expect(main.getByRole('link', { name: COPY.receiveFor(v.sku) })).toHaveAttribute('href', new RegExp(`^${paths.receive(v.id)}`));
    }
    await expect(main.getByRole('button', { name: COPY.activateVariant(s.variants.off.sku) })).toBeVisible();
    await expect(main.locator('[lang="ta"]').filter({ hasText: s.variants.low.labelTa! })).toHaveCount(1);
    await expect(main).toContainText(messages.catalogue.stock.low_stock);
    await expect(main).toContainText(messages.catalogue.stock.out_of_stock);
    await expect(main.getByRole('link', { name: COPY.addVariant })).toHaveAttribute('href', paths.variantNew(s.products.threeVariant.id));
  });
});
