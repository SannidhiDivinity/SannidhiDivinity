// 03a step 21 — receive stock (AC-21, AC-22, AC-23, AC-39 exact-SKU case, A11Y-17; C7; Part B §11).
// @writes: seeds and submits on the ephemeral stack only. Receipts go to scenario variants under the inactive root
// category, so the storefront is unaffected. Supplier references are invented (INV-TEST-…).
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, SCENARIO, type AdminScenario, type SeedVariant } from '../../tests/fixtures/admin-catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { captureAction, movementsOf, paths, replayAction, seedScenario, setActionField, sql } from '../helpers/admin-catalogue';

const W = { tag: ['@writes'] };

let s: AdminScenario;
test.beforeEach(async () => {
  s = await seedScenario();
});

const onHand = async (variantId: string) =>
  (await sql<{ on_hand: number }>('select on_hand from public.inventory_levels where variant_id = $1', [variantId]))[0].on_hand;
const drift = () => sql('select * from public.stock_ledger_drift()');
const ioId = async () => (await sql<{ id: string }>("select id from public.profiles where lower(email) = 'e2e-inventory@sannidhi.test'"))[0].id;

async function fillReceive(page: Page, qty: string, note: string, reference?: string) {
  await page.getByLabel(COPY.quantity, { exact: true }).fill(qty);
  await page.getByLabel(COPY.note, { exact: true }).fill(note);
  if (reference !== undefined) await page.getByLabel(COPY.reference, { exact: true }).fill(reference);
}

async function review(page: Page, v: SeedVariant, qty: number) {
  await page.getByRole('button', { name: COPY.review }).click();
  const dialog = page.getByRole('dialog', { name: COPY.receiveTitle(qty, v.sku) });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe('as store_admin', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('AC-21 receive 10 with a reference: dialog, success box from the server row, one movement', W, async ({ page }) => {
    const v = s.variants.out;
    const product = s.products.threeVariant;
    await page.goto(paths.receive(v.id));
    await fillReceive(page, '10', 'E2E invoice check', SCENARIO.supplierReference);
    const dialog = await review(page, v, 10);
    await expect(dialog).toContainText(COPY.receiveBody(product.name, v.label, 0, 10));
    await expect(dialog).not.toContainText(COPY.largeQuantity);
    await dialog.getByRole('button', { name: COPY.addToStock }).click();
    const box = page.getByRole('status').filter({ hasText: COPY.stockReceived });
    await expect(box).toContainText(COPY.receivedText(10, v.sku, 10));
    await expect(page.getByRole('heading', { name: COPY.stockReceived })).toBeFocused();
    await expect(box.getByRole('link', { name: COPY.receiveMore })).toBeVisible();
    await expect(box.getByRole('link', { name: COPY.findAnother })).toHaveAttribute('href', /^\/admin\/inventory/);
    expect(await onHand(v.id)).toBe(10);
    const moves = await movementsOf(v.id);
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ movement_type: 'receive', quantity: 10, reference: `receipt:${SCENARIO.supplierReference}`, actor_id: s.saId, reason: 'E2E invoice check' });
    expect(moves[0].idempotency_key).toMatch(/^admin-receive:.+/);
    expect(await drift()).toEqual([]);
  });

  test('AC-21 without a reference the movement has reference null', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.receive(v.id));
    await fillReceive(page, '2', 'E2E no reference');
    const dialog = await review(page, v, 2);
    await dialog.getByRole('button', { name: COPY.addToStock }).click();
    await expect(page.getByRole('heading', { name: COPY.stockReceived })).toBeVisible();
    expect((await movementsOf(v.id))[0].reference).toBeNull();
  });

  test('AC-21 an inactive variant can be received (stock up before going live)', W, async ({ page }) => {
    const v = s.variants.off;
    await page.goto(paths.receive(v.id));
    await fillReceive(page, '5', 'E2E pre-launch stock');
    const dialog = await review(page, v, 5);
    await expect(dialog).toContainText(COPY.receiveBody(s.products.threeVariant.name, v.label, v.onHand, v.onHand + 5));
    await dialog.getByRole('button', { name: COPY.addToStock }).click();
    await expect(page.getByRole('status').filter({ hasText: COPY.stockReceived })).toContainText(COPY.receivedText(5, v.sku, v.onHand + 5));
  });

  test('Part B §11 a quantity over 1,000 adds the large-quantity warning; "Go back" returns to Quantity', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.receive(v.id));
    await fillReceive(page, '1500', 'E2E big delivery');
    const dialog = await review(page, v, 1500);
    await expect(dialog).toContainText(COPY.largeQuantity);
    await dialog.getByRole('button', { name: COPY.goBack }).click();
    await expect(page.getByLabel(COPY.quantity, { exact: true })).toBeFocused();
    expect(await movementsOf(v.id)).toEqual([]);
  });

  test('AC-22 / A11Y-17 "Add to stock" double-clicked: exactly one movement', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.receive(v.id));
    await fillReceive(page, '4', 'E2E double click');
    const dialog = await review(page, v, 4);
    await dialog.getByRole('button', { name: COPY.addToStock }).dblclick();
    await expect(page.getByRole('heading', { name: COPY.stockReceived })).toBeVisible();
    expect(await movementsOf(v.id)).toHaveLength(1);
    expect(await onHand(v.id)).toBe(4);
  });

  test('AC-22 / A11Y-17 lost response: the retry re-sends the same key → replayed, "already recorded", one movement', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.receive(v.id));
    await fillReceive(page, '6', 'E2E lost response');
    // the first receipt reaches the server, but the browser never sees the answer
    let dropped = false;
    await page.route('**/*', async (route) => {
      const req = route.request();
      if (!dropped && req.method() === 'POST' && req.headers()['next-action'] && (req.postData() ?? '').includes('quantity')) {
        dropped = true;
        await route.fetch();
        return route.abort('failed');
      }
      return route.continue();
    });
    const dialog = await review(page, v, 6);
    await dialog.getByRole('button', { name: COPY.addToStock }).click();
    await expect(page.getByText(COPY.receiveUnconfirmed)).toBeVisible();
    expect(await movementsOf(v.id)).toHaveLength(1);
    await page.getByRole('button', { name: COPY.tryAgain }).click();
    const box = page.getByRole('status').filter({ hasText: COPY.stockReceived });
    await expect(box).toContainText(COPY.receiveReplay);
    await expect(box).toContainText(COPY.receivedText(6, v.sku, 6));
    expect(await movementsOf(v.id)).toHaveLength(1);
    expect(await onHand(v.id)).toBe(6);
  });

  test('AC-22 the same key with a different quantity → IDEMPOTENCY_CONFLICT; nothing new written', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.receive(v.id));
    await fillReceive(page, '3', 'E2E key reuse');
    const dialog = await review(page, v, 3);
    const first = await captureAction(page, () => dialog.getByRole('button', { name: COPY.addToStock }).click());
    await expect(page.getByRole('heading', { name: COPY.stockReceived })).toBeVisible();
    const res = await replayAction(page.request, first, (body) => setActionField(body, 'quantity', '7', '3'));
    expect(res.text).toContain('IDEMPOTENCY_CONFLICT');
    expect(await movementsOf(v.id)).toHaveLength(1);
    expect(await onHand(v.id)).toBe(3);
    expect(await drift()).toEqual([]);
  });

  test('Part B §11 "Receive more for this variant" gives a fresh form and key; a second receipt is a second movement', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.receive(v.id));
    const key1 = await page.locator('input[type=hidden][name="idempotencyKey"]').getAttribute('value');
    await fillReceive(page, '1', 'E2E first');
    await (await review(page, v, 1)).getByRole('button', { name: COPY.addToStock }).click();
    await page.getByRole('link', { name: COPY.receiveMore }).click();
    await expect(page.getByLabel(COPY.quantity, { exact: true })).toBeFocused();
    const key2 = await page.locator('input[type=hidden][name="idempotencyKey"]').getAttribute('value');
    expect(key2).toBeTruthy();
    expect(key2).not.toBe(key1);
    await fillReceive(page, '2', 'E2E second');
    await (await review(page, v, 2)).getByRole('button', { name: COPY.addToStock }).click();
    await expect(page.getByRole('status').filter({ hasText: COPY.stockReceived })).toContainText(COPY.receivedText(2, v.sku, 3));
    expect(await movementsOf(v.id)).toHaveLength(2);
  });

  test('AC-23 validation per field (Part B §11 copy); nothing is written', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.receive(v.id));
    const cases: [string, string, string | undefined, string, string][] = [
      ['', 'E2E note', undefined, COPY.quantity, COPY.qtyMissing],
      ['0', 'E2E note', undefined, COPY.quantity, COPY.qtyRange],
      ['100001', 'E2E note', undefined, COPY.quantity, COPY.qtyRange],
      ['5', 'ab', undefined, COPY.note, COPY.noteShort],
      ['5', 'x'.repeat(201), undefined, COPY.note, COPY.noteLong],
      ['5', 'E2E note', 'INV TEST/1', COPY.reference, COPY.referenceInvalid],
    ];
    for (const [qty, note, ref, label, message] of cases) {
      await page.goto(paths.receive(v.id));
      await fillReceive(page, qty, note, ref);
      await page.getByRole('button', { name: COPY.review }).click();
      await expect(page.getByLabel(label, { exact: true })).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByText(message)).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    expect(await movementsOf(v.id)).toEqual([]);
  });

  test('AC-23 a server INVALID_QUANTITY (client checks skipped) maps to the Quantity field', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.receive(v.id));
    await fillReceive(page, '5', 'E2E crafted');
    const dialog = await review(page, v, 5);
    const action = await captureAction(page, () => dialog.getByRole('button', { name: COPY.addToStock }).click(), { abort: true });
    const res = await replayAction(page.request, action, (body) => setActionField(body, 'quantity', '100001', '5'));
    expect(res.text).toMatch(/"quantity"/);
    expect(res.text).toMatch(/VALIDATION_FAILED|INVALID_QUANTITY/);
    expect(await movementsOf(v.id)).toEqual([]);
  });

  test('AC-39 exact SKU first: searching the shorter SKU lists it before its out-of-stock prefix sibling', W, async ({ page }) => {
    await page.goto(`${paths.inventory}?q=${s.variants.px.sku.toLowerCase()}`);
    const links = page.getByRole('main').getByRole('link', { name: /^Receive stock for / });
    await expect(links.first()).toHaveAccessibleName(COPY.receiveFor(s.variants.px.sku));
    await expect(page.getByRole('main').getByRole('link', { name: COPY.receiveFor(s.variants.px1.sku) })).toHaveCount(1);
  });

  test('AC-21 inactive products and variants are listed with "Variant inactive"', W, async ({ page }) => {
    await page.goto(`${paths.inventory}?q=${s.variants.off.sku}`);
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: COPY.receiveFor(s.variants.off.sku), exact: true })).toBeVisible();
    await expect(main).toContainText(messages.adminCatalogue.status.variantInactive);
  });
});

test.describe('as inventory_operator', () => {
  test.use({ storageState: storageStatePath('inventory_operator') });

  test('AC-21 / D3 inventory_operator receives stock; the movement records the IO as actor', W, async ({ page }) => {
    const v = s.variants.out;
    await page.goto(paths.receive(v.id));
    await fillReceive(page, '7', 'E2E IO receipt');
    const dialog = await review(page, v, 7);
    await dialog.getByRole('button', { name: COPY.addToStock }).click();
    await expect(page.getByRole('status').filter({ hasText: COPY.stockReceived })).toContainText(COPY.receivedText(7, v.sku, 7));
    const moves = await movementsOf(v.id);
    expect(moves).toHaveLength(1);
    expect(moves[0].actor_id).toBe(await ioId());
    expect(moves[0].actor_id).not.toBe(s.saId);
  });
});
