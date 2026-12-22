// 03a step 17 — edit conflicts (AC-34, D7, C22; Part B §9; A11Y-12). Two store_admin browser contexts edit the
// same row; the first save is made through the UI so `updatedBy` resolves to the fixture SA's email (Part C §5).
// @writes: seeds and submits (ephemeral only).
import { expect, test, type Browser, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, SA_EMAIL, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { actionErrorCode, auditCount, captureAction, contextAs, paths, replayAction, seedScenario, setActionField, sql } from '../helpers/admin-catalogue';
import { rupees } from '../helpers/catalogue';

const W = { tag: ['@writes'] };
const c = messages.adminCatalogue;

let s: AdminScenario;
test.beforeEach(async () => {
  s = await seedScenario();
});

async function twoAdmins(browser: Browser, url: string): Promise<[Page, Page, () => Promise<void>]> {
  const a = await contextAs(browser, 'store_admin');
  const b = await contextAs(browser, 'store_admin');
  const pa = await a.newPage();
  const pb = await b.newPage();
  await pa.goto(url);
  await pb.goto(url);
  return [
    pa,
    pb,
    async () => {
      await Promise.all([a.close(), b.close()]);
    },
  ];
}

const priceOf = async (variantId: string) =>
  Number((await sql<{ p: string }>('select price_paise::text as p from public.product_variants where id = $1', [variantId]))[0].p);

test('AC-34 / A11Y-12 B saves after A: ConflictAlert with theirs/yours, B keeps its value, nothing written', W, async ({ browser }) => {
  const v = s.variants.one;
  const [pa, pb, close] = await twoAdmins(browser, paths.variant(v.productId, v.id));
  try {
    await pa.getByLabel(COPY.price, { exact: true }).fill('320');
    await pa.getByLabel(COPY.mrp, { exact: true }).fill('320');
    await pa.getByRole('button', { name: COPY.saveChanges }).click();
    await expect(pa.getByText(COPY.variantSaved(v.sku))).toBeVisible();
    expect(await priceOf(v.id)).toBe(32000);
    const audits = await auditCount(v.id);

    await pb.getByLabel(COPY.price, { exact: true }).fill('310');
    await pb.getByLabel(COPY.mrp, { exact: true }).fill('320');
    await pb.getByRole('button', { name: COPY.saveChanges }).click();
    const alert = pb.getByRole('alert').filter({ hasText: c.conflict.heading('variant') });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole('heading', { name: c.conflict.heading('variant') })).toBeFocused();
    await expect(alert).toContainText(SA_EMAIL);
    await expect(alert).toContainText(c.conflict.difference('Price', rupees(32000), rupees(31000)));
    await expect(pb.getByLabel(COPY.price, { exact: true })).toHaveValue('310');
    expect(await priceOf(v.id)).toBe(32000);
    expect(await auditCount(v.id)).toBe(audits);

    // "Save my version" overwrites deliberately and is audited like any edit (one more entry)
    await alert.getByRole('button', { name: c.conflict.saveMine }).click();
    await expect(pb.getByText(COPY.variantSaved(v.sku))).toBeVisible();
    expect(await priceOf(v.id)).toBe(31000);
    expect(await auditCount(v.id)).toBe(audits + 1);
  } finally {
    await close();
  }
});

test('A11Y-12 "Load their version" discards B\'s edits and shows A\'s values', W, async ({ browser }) => {
  const v = s.variants.one;
  const [pa, pb, close] = await twoAdmins(browser, paths.variant(v.productId, v.id));
  try {
    await pa.getByLabel(COPY.variantLabel, { exact: true }).fill('Large');
    await pa.getByRole('button', { name: COPY.saveChanges }).click();
    await expect(pa.getByText(COPY.variantSaved(v.sku))).toBeVisible();

    await pb.getByLabel(COPY.variantLabel, { exact: true }).fill('Small');
    await pb.getByRole('button', { name: COPY.saveChanges }).click();
    const alert = pb.getByRole('alert').filter({ hasText: c.conflict.heading('variant') });
    await expect(alert).toBeVisible();
    await alert.getByRole('button', { name: c.conflict.loadTheirs }).click();
    await expect(pb.getByLabel(COPY.variantLabel, { exact: true })).toHaveValue('Large');
    await expect(pb.getByRole('heading', { level: 1 })).toBeFocused();
    expect((await sql<{ label: string }>('select label from public.product_variants where id = $1', [v.id]))[0].label).toBe('Large');
  } finally {
    await close();
  }
});

test('AC-34 product edit conflict: same alert for a product, row unchanged', W, async ({ browser }) => {
  const p = s.products.upload;
  const [pa, pb, close] = await twoAdmins(browser, paths.product(p.id));
  try {
    await pa.getByLabel(COPY.productName, { exact: true }).fill(`${p.name} A`);
    await pa.getByRole('button', { name: COPY.saveChanges }).click();
    await expect(pa.getByText(COPY.changesSaved)).toBeVisible();
    await pb.getByLabel(COPY.productName, { exact: true }).fill(`${p.name} B`);
    await pb.getByRole('button', { name: COPY.saveChanges }).click();
    await expect(pb.getByRole('alert').filter({ hasText: c.conflict.heading('product') })).toBeVisible();
    await expect(pb.getByLabel(COPY.productName, { exact: true })).toHaveValue(`${p.name} B`);
    expect((await sql<{ name: string }>('select name from public.products where id = $1', [p.id]))[0].name).toBe(`${p.name} A`);
  } finally {
    await close();
  }
});

test('AC-34 a stale toggle: reload alert, no "Save my version", the row keeps its state', W, async ({ browser }) => {
  const v = s.variants.one;
  const [pa, pb, close] = await twoAdmins(browser, paths.variants(v.productId));
  try {
    // A changes the variant (moves updated_at) through its edit page
    await pa.goto(paths.variant(v.productId, v.id));
    await pa.getByLabel(COPY.lowStockAt, { exact: true }).fill('7');
    await pa.getByRole('button', { name: COPY.saveChanges }).click();
    await expect(pa.getByText(COPY.variantSaved(v.sku))).toBeVisible();

    // B still holds the old token on the list and deactivates
    await pb.getByRole('button', { name: COPY.deactivateVariant(v.sku) }).click();
    await pb.getByRole('dialog').getByRole('button', { name: /^Deactivate$/ }).click();
    const alert = pb.getByRole('alert').filter({ hasText: c.conflict.reload });
    await expect(alert).toBeVisible();
    await expect(pb.getByRole('button', { name: c.conflict.saveMine })).toHaveCount(0);
    expect((await sql<{ is_active: boolean }>('select is_active from public.product_variants where id = $1', [v.id]))[0].is_active).toBe(true);
  } finally {
    await close();
  }
});

test('AC-34 C22 the page token round-trips: a re-post of the same save with its old token is replayed, never CONFLICT', W, async ({ browser }) => {
  const v = s.variants.one;
  const ctx = await contextAs(browser, 'store_admin');
  const p = await ctx.newPage();
  try {
    await p.goto(paths.variant(v.productId, v.id));
    await p.getByLabel(COPY.price, { exact: true }).fill('289.50'); // ≤ MRP ₹299 (fixture) and ≠ the seeded ₹299, so the client check lets it through
    // let the real save through, keeping a copy of its request (token = the page's updated_at, verbatim)
    const saved = await captureAction(p, async () => {
      await p.getByRole('button', { name: COPY.saveChanges }).click();
    });
    await expect(p.getByText(COPY.variantSaved(v.sku))).toBeVisible();
    expect(await priceOf(v.id)).toBe(28950);
    const audits = await auditCount(v.id);
    // re-post (double submit / Back + resubmit): row already holds every submitted value → replayed
    const again = await replayAction(p.request, saved);
    expect(again.status).toBe(200);
    expect(actionErrorCode(again.text)).toBeNull();
    expect(again.text).toMatch(/"replayed":true/);
    expect(await auditCount(v.id)).toBe(audits);
  } finally {
    await ctx.close();
  }
});

test('AC-34 a malformed expectedUpdatedAt is VALIDATION_FAILED and changes nothing', W, async ({ browser }) => {
  const v = s.variants.one;
  const ctx = await contextAs(browser, 'store_admin');
  const p = await ctx.newPage();
  try {
    await p.goto(paths.variant(v.productId, v.id));
    await p.getByLabel(COPY.price, { exact: true }).fill('250');
    const captured = await captureAction(p, () => p.getByRole('button', { name: COPY.saveChanges }).click(), { abort: true });
    const res = await replayAction(p.request, captured, (body) =>
      setActionField(body, 'expectedUpdatedAt', 'not-a-time'),
    );
    expect(actionErrorCode(res.text)).toBe('VALIDATION_FAILED');
    expect(await priceOf(v.id)).toBe(v.pricePaise);
  } finally {
    await ctx.close();
  }
});

test('Part B §9 a toggle replayed after it already applied reports success (replayed), not a conflict', W, async ({ browser }) => {
  const v = s.variants.out;
  const ctx = await contextAs(browser, 'store_admin');
  const p = await ctx.newPage();
  try {
    await p.goto(paths.variants(v.productId));
    await p.getByRole('button', { name: COPY.deactivateVariant(v.sku) }).click();
    const toggle = await captureAction(p, () => p.getByRole('dialog').getByRole('button', { name: /^Deactivate$/ }).click());
    await expect.poll(async () => (await sql<{ a: boolean }>('select is_active as a from public.product_variants where id = $1', [v.id]))[0].a).toBe(false);
    const audits = await auditCount(v.id);
    const again = await replayAction(p.request, toggle);
    expect(actionErrorCode(again.text)).toBeNull();
    expect(again.text).toMatch(/"replayed":true/);
    expect(await auditCount(v.id)).toBe(audits);
    await expect(p.getByText(COPY.staleToken)).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});
