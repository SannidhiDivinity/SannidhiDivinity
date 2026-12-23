// 03b step 19 — adjust stock page (spec Part A AC-1–AC-7, FR-5, FR-6; Part B §4, §10; A11Y-7, A11Y-10; D1, D2).
// @writes only: every test seeds a fresh scenario (tests/fixtures/admin-stock.ts, inactive category, invented data)
// and/or submits the adjust form, so it runs on ephemeral stacks only (zero growth; never hosted). The hosted-safe
// view of the page (titles, 403/404, no s-maxage) lives in inventory-stock-access.spec.ts.
// Builder contract (also in plan.md, tester entry "steps 19–20 tests"):
//   * /admin/inventory/variants/<id>/adjust renders AdjustForm (tests/unit/components/admin-stock/AdjustForm.test.tsx)
//     after the header (VariantSummary + VariantStockFigures, the FIRST <dl> inside <main>) and the variant stock nav.
//   * The form posts without JS too (Part B §4): native radios `direction` / `reasonCode` (all seven reasons in the
//     server HTML), `quantity`, `note`, hidden `variantId`, `expectedOnHand`, `idempotencyKey`. A no-JS submit of a
//     wrong pair re-renders the page with "'{Reason}' can only be used when {adding|removing} stock." on the Reason
//     group (the server must tell the page which reason/direction failed, e.g. VALIDATION_FAILED details
//     { reasonCode, direction }; the action's other behaviour is pinned by stock-ops-actions.test.ts).
//   * After a success the header figures show the server's figures (the action revalidates this page); after an
//     ADJUST_BELOW_RESERVED / CONFLICT refusal they show the refusal's figures (nothing is revalidated then, so the
//     page refreshes them itself, e.g. router.refresh(), or the form passes them up).
// Pitfalls handled (03a lessons): React 19 server-action fields are `_<n>_<field>` (helpers accept the prefix);
// alerts are always filtered by text (Next's route announcer is also role="alert"); DB reads are polled.
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { ADJUST, ADJUST_TEXT, H1, LINKS, REASONS, REASONS_ALL, STOCK_NAV, TITLES } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath } from '../../tests/fixtures/users';
import {
  captureAction,
  drift,
  ledgerOf,
  levelsOf,
  MISSING_ID,
  paths,
  receiveViaSql,
  replayAction,
  reserveViaSql,
  seedStockScenario,
  setActionField,
  sql,
  type LedgerRow,
  type StockScenario,
} from '../helpers/admin-catalogue';

const W = { tag: ['@writes'] };
type Code = keyof typeof REASONS;
type Dir = 'down' | 'up';

let s: StockScenario;
test.beforeEach(async () => {
  s = await seedStockScenario({ bulk: false }); // no bulk rows used here (fixture "Category tree hygiene")
});
test.afterAll(async () => {
  // AC-7: every @writes stock spec leaves the ledger consistent
  expect(await drift()).toEqual([]);
});

const IO_EMAIL = 'e2e-inventory@sannidhi.test';
const profileId = async (email: string) => (await sql<{ id: string }>('select id from public.profiles where lower(email) = lower($1)', [email]))[0].id;
const adjusts = async (variantId: string): Promise<LedgerRow[]> => (await ledgerOf(variantId)).filter((r) => r.movement_type === 'adjust');

const main = (page: Page) => page.getByRole('main');
const changeGroup = (page: Page) => main(page).getByRole('group', { name: ADJUST.change, exact: true });
const reasonGroup = (page: Page) => main(page).getByRole('group', { name: ADJUST.reason, exact: true });
const quantity = (page: Page) => main(page).getByLabel(ADJUST.quantity, { exact: true });
const noteBox = (page: Page) => main(page).getByRole('textbox', { name: /^Note/ });
const keyField = (page: Page) => page.locator('input[type="hidden"][name="idempotencyKey"]');
const alertWith = (page: Page, text: string) => page.getByRole('alert').filter({ hasText: text });
const resultBox = (page: Page) => page.getByRole('status').filter({ has: page.getByRole('heading', { name: ADJUST.stockAdjusted }) });

async function fillAdjust(page: Page, dir: Dir, qty: string, code: Code, note?: string) {
  await changeGroup(page)
    .getByRole('radio', { name: dir === 'down' ? ADJUST.remove : ADJUST.add, exact: true })
    .check();
  await quantity(page).fill(qty);
  await reasonGroup(page).getByRole('radio', { name: REASONS[code], exact: true }).check();
  if (note !== undefined) await noteBox(page).fill(note);
}

async function review(page: Page, dir: Dir, qty: number, sku: string): Promise<Locator> {
  await main(page).getByRole('button', { name: ADJUST.review, exact: true }).click();
  const title = dir === 'down' ? ADJUST_TEXT.confirmRemoveTitle(qty, sku) : ADJUST_TEXT.confirmAddTitle(qty, sku);
  const dialog = page.getByRole('dialog', { name: title });
  await expect(dialog).toBeVisible();
  return dialog;
}
const confirmButton = (dialog: Locator, dir: Dir) =>
  dialog.getByRole('button', { name: dir === 'down' ? ADJUST_TEXT.confirmRemove : ADJUST_TEXT.confirmAdd, exact: true });

/** The header figures (VariantStockFigures: the first <dl> in <main>). */
async function figures(page: Page): Promise<{ onHand: number; reserved: number; available: number }> {
  const dl = main(page).locator('dl').first();
  const value = async (name: string) =>
    Number((await dl.locator('div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${name}$`) }) }).locator('dd').first().innerText()).trim());
  return { onHand: await value('On hand'), reserved: await value('Reserved'), available: await value('Available') };
}

async function openAdjust(page: Page, variantId: string, search = '') {
  const res = await page.goto(`${paths.adjust(variantId)}${search}`);
  expect(res?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.adjust);
}

test.describe('as store_admin', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('AC-1 remove 5 "Expired or spoiled": dialog, server figures in the ResultBox and header, one adjust movement', W, async ({ page }) => {
    const v = s.variants.grl; // 12 / 0, alert 5
    await openAdjust(page, v.id);
    await expect(page).toHaveTitle(TITLES.adjust(v.sku));
    await expect(page.getByRole('navigation', { name: STOCK_NAV.label(v.sku) }).getByRole('link', { name: STOCK_NAV.adjust, exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await figures(page)).toEqual({ onHand: 12, reserved: 0, available: 12 });
    const key = await keyField(page).inputValue();
    await fillAdjust(page, 'down', '5', 'expired');
    const dialog = await review(page, 'down', 5, v.sku);
    await expect(dialog).toContainText(ADJUST_TEXT.confirmBody(s.products.main.name, v.label, REASONS.expired));
    await expect(dialog).not.toContainText(ADJUST_TEXT.warnLow(v.sku));
    await expect(dialog).not.toContainText(ADJUST_TEXT.warnOut(v.sku));
    await confirmButton(dialog, 'down').click();

    await expect(resultBox(page)).toContainText(ADJUST_TEXT.removedText(5, v.sku, REASONS.expired, 7, 7));
    await expect(page.getByRole('heading', { level: 2, name: ADJUST.stockAdjusted })).toBeFocused();
    await expect.poll(() => figures(page)).toEqual({ onHand: 7, reserved: 0, available: 7 });

    expect(await levelsOf(v.id)).toEqual({ on_hand: 7, reserved: 0 });
    const rows = await adjusts(v.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      movement_type: 'adjust',
      quantity: 5,
      on_hand_delta: -5,
      reserved_delta: 0,
      on_hand_after: 7,
      reserved_after: 0,
      reason_code: 'expired',
      reason: null,
      reference: null,
      actor_id: s.saId,
      idempotency_key: `admin-adjust:${key}`,
    });
  });

  test('AC-1 add 2 "Found" to an out-of-stock variant; the note is stored trimmed', W, async ({ page }) => {
    const v = s.variants.out; // 0 / 0
    await openAdjust(page, v.id);
    await fillAdjust(page, 'up', '2', 'found', '  E2E behind the shelf  ');
    const dialog = await review(page, 'up', 2, v.sku);
    await expect(dialog).toContainText(ADJUST_TEXT.confirmBody(s.products.main.name, v.label, REASONS.found));
    await confirmButton(dialog, 'up').click();
    await expect(resultBox(page)).toContainText(ADJUST_TEXT.addedText(2, v.sku, REASONS.found, 2, 2));
    const rows = await adjusts(v.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ quantity: 2, on_hand_delta: 2, reason_code: 'found', reason: 'E2E behind the shelf', actor_id: s.saId });
  });

  test('AC-1 an inactive variant can be adjusted (counts before launch)', W, async ({ page }) => {
    const v = s.variants.inactiveVariant; // 1 on hand, inactive
    await openAdjust(page, v.id);
    await fillAdjust(page, 'down', '1', 'count_correction');
    await confirmButton(await review(page, 'down', 1, v.sku), 'down').click();
    await expect(resultBox(page)).toContainText(ADJUST_TEXT.removedText(1, v.sku, REASONS.count_correction, 0, 0));
    expect(await adjusts(v.id)).toHaveLength(1);
  });

  test('AC-1 / D1 dialog warnings never block; "Go back" → Quantity, Escape → Review; nothing is written', W, async ({ page }) => {
    const v = s.variants.grl; // 12 / 0, alert 5
    await openAdjust(page, v.id);
    const cases: [Dir, string, string][] = [
      ['down', '7', ADJUST_TEXT.warnLow(v.sku)],
      ['down', '12', ADJUST_TEXT.warnOut(v.sku)],
      ['up', '1500', ADJUST.largeQuantity],
    ];
    for (const [dir, qty, warning] of cases) {
      await fillAdjust(page, dir, qty, 'count_correction');
      const dialog = await review(page, dir, Number(qty), v.sku);
      await expect(dialog).toContainText(warning);
      await expect(confirmButton(dialog, dir)).toBeEnabled();
      await dialog.getByRole('button', { name: ADJUST.goBack, exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(quantity(page)).toBeFocused();
    }
    await fillAdjust(page, 'down', '1', 'damaged');
    const dialog = await review(page, 'down', 1, v.sku);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(main(page).getByRole('button', { name: ADJUST.review, exact: true })).toBeFocused();
    expect(await adjusts(v.id)).toEqual([]);
    expect(await levelsOf(v.id)).toEqual({ on_hand: 12, reserved: 0 });
  });

  test('AC-2 no-JS: all seven reasons are offered; "Add" + "Damaged" is refused on Reason by the server; nothing written', W, async ({ browser }) => {
    const v = s.variants.grl;
    const ctx = await noJsContext(browser);
    try {
      const page = await ctx.newPage();
      await openAdjust(page, v.id);
      const radios = reasonGroup(page).getByRole('radio');
      await expect(radios).toHaveCount(REASONS_ALL.length);
      for (const code of REASONS_ALL) await expect(reasonGroup(page).getByRole('radio', { name: REASONS[code], exact: true })).toBeVisible();
      await fillAdjust(page, 'up', '2', 'damaged');
      await Promise.all([page.waitForLoadState('load'), main(page).getByRole('button', { name: ADJUST.review, exact: true }).click()]);
      await expect(reasonGroup(page)).toContainText(ADJUST_TEXT.reasonWrongDirection(REASONS.damaged, 'down'));
      expect(await adjusts(v.id)).toEqual([]);
      expect(await levelsOf(v.id)).toEqual({ on_hand: 12, reserved: 0 });
    } finally {
      await ctx.close();
    }
  });

  test('AC-3 / A11Y-7 more than available: the numbers on Quantity before any dialog; a later reservation → server refusal with 10 / 9 / 1', W, async ({ page }) => {
    const v = s.variants.res; // 10 on hand, 8 reserved
    await openAdjust(page, v.id);
    expect(await figures(page)).toEqual({ onHand: 10, reserved: 8, available: 2 });
    await fillAdjust(page, 'down', '5', 'damaged');
    await main(page).getByRole('button', { name: ADJUST.review, exact: true }).click();
    await expect(quantity(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(main(page)).toContainText(ADJUST_TEXT.moreThanAvailable(2, v.sku, 10, 8));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(quantity(page)).toHaveValue('5');
    expect(await adjusts(v.id)).toEqual([]);

    // another session reserves 1 more after the page loaded: the screen still believes 2 are available
    await reserveViaSql(v.id, 1);
    const key = await keyField(page).inputValue();
    await quantity(page).fill('2');
    await confirmButton(await review(page, 'down', 2, v.sku), 'down').click();
    const alert = alertWith(page, ADJUST.nothingRemoved);
    await expect(alert).toContainText(ADJUST_TEXT.belowReservedText(v.sku, 10, 9, 1));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => alert.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await expect.poll(() => figures(page)).toEqual({ onHand: 10, reserved: 9, available: 1 });
    await expect(quantity(page)).toHaveValue('2');
    await expect(quantity(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(main(page)).toContainText(ADJUST_TEXT.removeUpTo(1));
    await expect(changeGroup(page).getByRole('radio', { name: ADJUST.remove, exact: true })).toBeChecked();
    await expect(reasonGroup(page).getByRole('radio', { name: REASONS.damaged, exact: true })).toBeChecked();
    await expect(keyField(page)).toHaveValue(key);
    expect(await adjusts(v.id)).toEqual([]);
    expect(await levelsOf(v.id)).toEqual({ on_hand: 10, reserved: 9 });

    // AC-3 down to exactly the reserved amount works (available 0), never clamped; same key, not a replay
    await quantity(page).fill('1');
    const dialog = await review(page, 'down', 1, v.sku);
    await expect(dialog).toContainText(ADJUST_TEXT.warnOut(v.sku));
    await confirmButton(dialog, 'down').click();
    await expect(resultBox(page)).toContainText(ADJUST_TEXT.removedText(1, v.sku, REASONS.damaged, 9, 0));
    await expect(resultBox(page)).not.toContainText(ADJUST.replayed);
    const rows = await adjusts(v.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ on_hand_delta: -1, on_hand_after: 9, reserved_after: 9, idempotency_key: `admin-adjust:${key}` });
  });

  test('AC-4 / A11Y-10 confirm double-clicked: exactly one movement', W, async ({ page }) => {
    const v = s.variants.grl;
    await openAdjust(page, v.id);
    await fillAdjust(page, 'down', '1', 'damaged');
    await confirmButton(await review(page, 'down', 1, v.sku), 'down').dblclick();
    await expect(resultBox(page)).toBeVisible();
    expect(await adjusts(v.id)).toHaveLength(1);
    expect(await levelsOf(v.id)).toEqual({ on_hand: 11, reserved: 0 });
  });

  test('AC-4 / A11Y-10 lost response: "We couldn\'t confirm…", "Try again" re-sends the same key → "already recorded", one movement', W, async ({ page }) => {
    const v = s.variants.grl;
    await openAdjust(page, v.id);
    await fillAdjust(page, 'down', '3', 'lost');
    // the first submission reaches the server, but the browser never sees the answer
    let dropped = false;
    await page.route('**/*', async (route) => {
      const req = route.request();
      if (!dropped && req.method() === 'POST' && req.headers()['next-action'] && (req.postData() ?? '').includes('reasonCode')) {
        dropped = true;
        await route.fetch();
        return route.abort('failed');
      }
      return route.continue();
    });
    await confirmButton(await review(page, 'down', 3, v.sku), 'down').click();
    await expect(page.getByText(ADJUST.unconfirmed)).toBeVisible();
    await expect.poll(async () => (await adjusts(v.id)).length).toBe(1);
    await main(page).getByRole('button', { name: ADJUST.tryAgain, exact: true }).click();
    await expect(resultBox(page)).toContainText(ADJUST.replayed);
    await expect(resultBox(page)).toContainText(ADJUST_TEXT.removedText(3, v.sku, REASONS.lost, 9, 9));
    expect(await adjusts(v.id)).toHaveLength(1);
    expect(await levelsOf(v.id)).toEqual({ on_hand: 9, reserved: 0 });
  });

  test('AC-4 Back + resubmit (the same request sent again) is a replay; the same key with another quantity → IDEMPOTENCY_CONFLICT', W, async ({ page }) => {
    const v = s.variants.grl;
    await openAdjust(page, v.id);
    await fillAdjust(page, 'down', '1', 'damaged');
    const dialog = await review(page, 'down', 1, v.sku);
    const first = await captureAction(page, () => confirmButton(dialog, 'down').click(), { match: 'reasonCode' });
    await expect(resultBox(page)).toBeVisible();
    const again = await replayAction(page.request, first);
    expect(again.text).toContain('"replayed":true');
    const conflict = await replayAction(page.request, first, (body) => setActionField(body, 'quantity', '2', '1'));
    expect(conflict.text).toContain('IDEMPOTENCY_CONFLICT');
    expect(await adjusts(v.id)).toHaveLength(1);
    expect(await levelsOf(v.id)).toEqual({ on_hand: 11, reserved: 0 });
  });

  test('AC-5 / D2 stale count: a receipt after the page loaded → "Nothing was changed" with 16 / 0 / 16, then the re-review succeeds', W, async ({ page }) => {
    const v = s.variants.grl; // page shows 12
    await openAdjust(page, v.id);
    const key = await keyField(page).inputValue();
    await receiveViaSql(v.id, 4); // another operator's receipt: on hand 16
    await fillAdjust(page, 'down', '1', 'damaged');
    await confirmButton(await review(page, 'down', 1, v.sku), 'down').click();
    const alert = alertWith(page, ADJUST.nothingChanged);
    await expect(alert).toContainText(ADJUST_TEXT.stockChangedText(v.sku, 16, 0, 16));
    await expect.poll(() => alert.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await expect.poll(() => figures(page)).toEqual({ onHand: 16, reserved: 0, available: 16 });
    await expect(quantity(page)).toHaveValue('1');
    await expect(keyField(page)).toHaveValue(key);
    expect(await adjusts(v.id)).toEqual([]);

    await confirmButton(await review(page, 'down', 1, v.sku), 'down').click();
    await expect(resultBox(page)).toContainText(ADJUST_TEXT.removedText(1, v.sku, REASONS.damaged, 15, 15));
    const rows = await adjusts(v.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ on_hand_after: 15, idempotency_key: `admin-adjust:${key}` });
  });

  test('AC-6 inline copy per field (Part B §4); nothing is written', W, async ({ page }) => {
    const v = s.variants.grl;
    const cases: { dir: Dir; qty: string; code: Code; note?: string; field: () => Locator; message: string }[] = [
      { dir: 'down', qty: '', code: 'damaged', field: () => quantity(page), message: ADJUST.qtyRemove },
      { dir: 'up', qty: '', code: 'found', field: () => quantity(page), message: ADJUST.qtyAdd },
      { dir: 'down', qty: '0', code: 'damaged', field: () => quantity(page), message: ADJUST.qtyRange },
      { dir: 'up', qty: '100001', code: 'found', field: () => quantity(page), message: ADJUST.qtyRange },
      { dir: 'up', qty: '1.5', code: 'found', field: () => quantity(page), message: ADJUST.qtyRange },
      { dir: 'down', qty: '1', code: 'other', field: () => noteBox(page), message: ADJUST.otherNote },
      { dir: 'down', qty: '1', code: 'damaged', note: 'ab', field: () => noteBox(page), message: ADJUST.noteShort },
    ];
    for (const c of cases) {
      await openAdjust(page, v.id);
      await fillAdjust(page, c.dir, c.qty, c.code, c.note);
      await main(page).getByRole('button', { name: ADJUST.review, exact: true }).click();
      await expect(c.field()).toHaveAttribute('aria-invalid', 'true');
      await expect(main(page)).toContainText(c.message);
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    // "Other" makes the note required, visibly
    await openAdjust(page, v.id);
    await fillAdjust(page, 'down', '1', 'other');
    await expect(main(page).getByRole('textbox', { name: ADJUST.noteRequired, exact: true })).toHaveAttribute('aria-required', 'true');
    // empty Review: three problems, focus on the first "Change" radio
    await openAdjust(page, v.id);
    await main(page).getByRole('button', { name: ADJUST.review, exact: true }).click();
    await expect(alertWith(page, ADJUST_TEXT.errorSummary(3))).toBeVisible();
    await expect(changeGroup(page).getByRole('radio').first()).toBeFocused();
    expect(await adjusts(v.id)).toEqual([]);
  });

  test('AC-6 crafted submissions are refused by the server: quantity, key, unknown variant; nothing written', W, async ({ page }) => {
    const v = s.variants.grl;
    await openAdjust(page, v.id);
    await fillAdjust(page, 'down', '2', 'damaged');
    const dialog = await review(page, 'down', 2, v.sku);
    const action = await captureAction(page, () => confirmButton(dialog, 'down').click(), { abort: true, match: 'reasonCode' });
    const tooMany = await replayAction(page.request, action, (b) => setActionField(b, 'quantity', '100001', '2'));
    expect(tooMany.text).toContain('VALIDATION_FAILED');
    expect(tooMany.text).toContain('"quantity"');
    const noKey = await replayAction(page.request, action, (b) => setActionField(b, 'idempotencyKey', ''));
    expect(noKey.text).toContain('VALIDATION_FAILED');
    expect(noKey.text).toContain('"idempotencyKey"');
    const unknown = await replayAction(page.request, action, (b) => setActionField(b, 'variantId', MISSING_ID, v.id));
    expect(unknown.text).toContain('VARIANT_UNAVAILABLE');
    expect(await adjusts(v.id)).toEqual([]);
    expect(await levelsOf(v.id)).toEqual({ on_hand: 12, reserved: 0 });
  });

  test('FR-5 "Adjust again" gives a fresh form and key (focus on the first Change radio); a second adjust is a second movement', W, async ({ page }) => {
    const v = s.variants.grl;
    await openAdjust(page, v.id);
    const key1 = await keyField(page).inputValue();
    await fillAdjust(page, 'down', '1', 'damaged');
    await confirmButton(await review(page, 'down', 1, v.sku), 'down').click();
    await resultBox(page).getByRole('link', { name: ADJUST.adjustAgain, exact: true }).click();
    await expect(changeGroup(page).getByRole('radio').first()).toBeFocused();
    const key2 = await keyField(page).inputValue();
    expect(key2).toBeTruthy();
    expect(key2).not.toBe(key1);
    await expect(quantity(page)).toHaveValue('');
    await fillAdjust(page, 'up', '3', 'found');
    await confirmButton(await review(page, 'up', 3, v.sku), 'up').click();
    await expect(resultBox(page)).toContainText(ADJUST_TEXT.addedText(3, v.sku, REASONS.found, 14, 14));
    const rows = await adjusts(v.id);
    expect(rows.map((r) => r.idempotency_key)).toEqual([`admin-adjust:${key1}`, `admin-adjust:${key2}`]);
  });

  test('Part B §1 / §4 from=low-stock: back link, "View stock history" and "Back to Low stock" keep the origin', W, async ({ page }) => {
    const v = s.variants.grl;
    await openAdjust(page, v.id, '?from=low-stock');
    await expect(main(page).getByRole('link', { name: /Low stock/ }).first()).toHaveAttribute('href', paths.lowStock);
    await fillAdjust(page, 'down', '1', 'damaged');
    await confirmButton(await review(page, 'down', 1, v.sku), 'down').click();
    const box = resultBox(page);
    await expect(box.getByRole('link', { name: ADJUST.viewHistory, exact: true })).toHaveAttribute('href', `${paths.stockHistory(v.id)}?from=low-stock`);
    await expect(box.getByRole('link', { name: ADJUST_TEXT.backTo('Low stock'), exact: true })).toHaveAttribute('href', paths.lowStock);
  });

  test('Part B §4 entry: the inventory row link "Adjust stock for {SKU}" opens this page (default back link "Inventory")', W, async ({ page }) => {
    const v = s.variants.grl;
    await page.goto(`${paths.inventory}?q=${encodeURIComponent(v.sku)}`);
    await main(page).getByRole('link', { name: LINKS.adjustName(v.sku), exact: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`${paths.adjust(v.id)}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.adjust);
    await fillAdjust(page, 'down', '1', 'damaged');
    await confirmButton(await review(page, 'down', 1, v.sku), 'down').click();
    await expect(resultBox(page).getByRole('link', { name: ADJUST_TEXT.backTo('Inventory'), exact: true })).toHaveAttribute('href', paths.inventory);
  });
});

test.describe('as inventory_operator', () => {
  test.use({ storageState: storageStatePath('inventory_operator') });

  test('AC-1 IO removes 5 "Expired or spoiled" and adds 2 "Found"; the movements record the IO as actor', W, async ({ page }) => {
    const io = await profileId(IO_EMAIL);
    const v = s.variants.grl;
    await openAdjust(page, v.id);
    await fillAdjust(page, 'down', '5', 'expired');
    await confirmButton(await review(page, 'down', 5, v.sku), 'down').click();
    await expect(resultBox(page)).toContainText(ADJUST_TEXT.removedText(5, v.sku, REASONS.expired, 7, 7));

    const out = s.variants.out;
    await openAdjust(page, out.id);
    await fillAdjust(page, 'up', '2', 'found');
    await confirmButton(await review(page, 'up', 2, out.sku), 'up').click();
    await expect(resultBox(page)).toContainText(ADJUST_TEXT.addedText(2, out.sku, REASONS.found, 2, 2));

    const [down] = await adjusts(v.id);
    const [up] = await adjusts(out.id);
    expect(down).toMatchObject({ on_hand_delta: -5, reason_code: 'expired', actor_id: io });
    expect(up).toMatchObject({ on_hand_delta: 2, reason_code: 'found', actor_id: io });
    expect(io).not.toBe(s.saId);
  });
});

// --------------------------------------------------------------------------------------------- step 23: 03a touch-ups
// Part B §9 (variants list, receive page), §3 row-link layout, §1 back links / variant stock nav; P6; AC-37.
// Builder contract (unit: tests/unit/admin/stock-touchups-pages.test.tsx): every row of the 03a variants list holds
// "Receive stock for {SKU}" (unchanged), "Adjust stock for {SKU}" and "Stock history for {SKU}", all with
// ?from=product; SA's "Edit" and toggle stay above them on mobile. The receive page shows the variant stock nav
// "Stock actions for {SKU}" with "Receive" current and its back link follows `from` (P6). Rows are located by this
// run's SKUs only, so rows other parallel tests add never match.
const productOf = (variant: { productId: string }) => Object.values(s.products).find((p) => p.id === variant.productId)!;
const stockNav = (page: Page, sku: string) => main(page).getByRole('navigation', { name: STOCK_NAV.label(sku), exact: true });
const withFrom = (path: string, from?: string) => `${path}${from ? `?from=${from}` : ''}`;
const box = async (l: Locator) => (await l.boundingBox())!;

test.describe('step 23 variants list and receive page (Part B §9, P6, AC-37)', () => {
  test.describe('as store_admin', () => {
    test.use({ storageState: storageStatePath('store_admin') });

    test('Part B §9 variants list "Adjust stock for {SKU}" → adjust page with from=product; back link and ResultBox return to the product', W, async ({ page }) => {
      const v = s.variants.grl;
      const product = productOf(v);
      const res = await page.goto(paths.variants(product.id));
      expect(res?.status()).toBe(200);
      const rows = main(page).locator('tbody > tr');
      const n = await rows.count();
      expect(n).toBeGreaterThan(1);
      // AC-37: one receive link per variant; the new names never match the 03a counter
      await expect(main(page).getByRole('link', { name: /^Receive stock for / })).toHaveCount(n);
      await expect(main(page).getByRole('link', { name: /^Adjust stock for / })).toHaveCount(n);
      await expect(main(page).getByRole('link', { name: /^Stock history for / })).toHaveCount(n);
      await expect(main(page).getByRole('link', { name: LINKS.receiveName(v.sku), exact: true })).toHaveAttribute('href', withFrom(paths.receive(v.id), 'product'));
      await expect(main(page).getByRole('link', { name: LINKS.historyName(v.sku), exact: true })).toHaveAttribute('href', withFrom(paths.stockHistory(v.id), 'product'));
      const adjustLink = main(page).getByRole('link', { name: LINKS.adjustName(v.sku), exact: true });
      await expect(adjustLink).toHaveAttribute('href', withFrom(paths.adjust(v.id), 'product'));

      await adjustLink.click();
      await page.waitForURL((u) => u.pathname === paths.adjust(v.id) && u.searchParams.get('from') === 'product');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.adjust);
      await expect(page).toHaveTitle(TITLES.adjust(v.sku));
      await expect(main(page).getByRole('link', { name: product.name }).first()).toHaveAttribute('href', paths.variants(product.id));
      await expect(stockNav(page, v.sku).getByRole('link', { name: STOCK_NAV.adjust, exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(stockNav(page, v.sku).getByRole('link', { name: STOCK_NAV.receive, exact: true })).toHaveAttribute('href', withFrom(paths.receive(v.id), 'product'));

      await fillAdjust(page, 'down', '1', 'damaged');
      await confirmButton(await review(page, 'down', 1, v.sku), 'down').click();
      const result = resultBox(page);
      await expect(result).toContainText(ADJUST.stockAdjusted);
      await expect(result.getByRole('link', { name: ADJUST.viewHistory, exact: true })).toHaveAttribute('href', withFrom(paths.stockHistory(v.id), 'product'));
      await expect(result.getByRole('link', { name: ADJUST_TEXT.backTo(product.name), exact: true })).toHaveAttribute('href', paths.variants(product.id));
      await expect.poll(async () => (await adjusts(v.id)).length).toBe(1);
    });

    test('Part B §9 / §3 at 360 px: Edit and the toggle above; Receive full width, then Adjust + History side by side (each half the line minus the 8 px gap, ≥ 44 × 48), no sideways scroll', W, async ({ page }) => {
      const v = s.variants.grl;
      const product = productOf(v);
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto(paths.variants(product.id));
      const row = main(page).locator('tbody > tr').filter({ has: page.getByRole('link', { name: LINKS.receiveName(v.sku), exact: true }) });
      await expect(row).toHaveCount(1);
      const receive = await box(row.getByRole('link', { name: LINKS.receiveName(v.sku), exact: true }));
      const adjust = await box(row.getByRole('link', { name: LINKS.adjustName(v.sku), exact: true }));
      const history = await box(row.getByRole('link', { name: LINKS.historyName(v.sku), exact: true }));
      const edit = await box(row.getByRole('link', { name: /^Edit\b/ }).first());
      expect(edit.y + edit.height, 'Edit above the stock links').toBeLessThanOrEqual(receive.y + 1);
      expect(adjust.y, 'Adjust below Receive').toBeGreaterThanOrEqual(receive.y + receive.height - 1);
      expect(Math.abs(adjust.y - history.y), 'Adjust and History on one line').toBeLessThanOrEqual(2);
      expect(history.x).toBeGreaterThan(adjust.x);
      // Part B §3 as amended (review, 2026-12-22): each link is half of the action line minus the 8 px gap (143 px
      // inside the 03a variants card at 360), the two within 1 px of each other, never below A11Y-14's 44 × 48.
      // The Receive link spans the full action line, so (Receive − 8) / 2 is the half; 1 px allows sub-pixel rounding.
      for (const [name, b] of [['Adjust', adjust], ['History', history]] as const) {
        expect(b.width, `${name} is half the line minus the gap`).toBeGreaterThanOrEqual((receive.width - 8) / 2 - 1);
        expect(b.width, `${name} width (A11Y-14)`).toBeGreaterThanOrEqual(44);
        expect(b.height, `${name} height`).toBeGreaterThanOrEqual(48);
      }
      expect(Math.abs(adjust.width - history.width), 'Adjust and History share the line equally').toBeLessThanOrEqual(1);
      expect(receive.height).toBeGreaterThanOrEqual(48);
      expect(receive.width, 'Receive spans both half-width links').toBeGreaterThanOrEqual(history.x + history.width - adjust.x - 2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    });

    test('Part B §9 / P6 receive page: stock nav with "Receive" current, `from` carried; back link per from; 03a title and h1 unchanged', W, async ({ page }) => {
      const v = s.variants.grl;
      const product = productOf(v);
      // default (from inventory)
      let res = await page.goto(paths.receive(v.id));
      expect(res?.status()).toBe(200);
      await expect(page).toHaveTitle('Receive stock · Admin · Sannidhi');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Receive stock');
      let nav = stockNav(page, v.sku);
      await expect(nav.getByRole('link')).toHaveCount(3);
      await expect(nav.getByRole('link', { name: STOCK_NAV.receive, exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(nav.getByRole('link', { name: STOCK_NAV.adjust, exact: true })).toHaveAttribute('href', paths.adjust(v.id));
      await expect(nav.getByRole('link', { name: STOCK_NAV.history, exact: true })).toHaveAttribute('href', paths.stockHistory(v.id));
      await expect(main(page).getByRole('link', { name: 'Inventory' }).first()).toHaveAttribute('href', paths.inventory);
      await expect(main(page).getByRole('link', { name: /^Receive stock for / })).toHaveCount(0);

      // from=product: the 03a entry point; the nav keeps the origin through to the adjust page
      res = await page.goto(withFrom(paths.receive(v.id), 'product'));
      expect(res?.status()).toBe(200);
      await expect(main(page).getByRole('link', { name: product.name }).first()).toHaveAttribute('href', paths.variants(product.id));
      nav = stockNav(page, v.sku);
      await expect(nav.getByRole('link', { name: STOCK_NAV.receive, exact: true })).toHaveAttribute('aria-current', 'page');
      await nav.getByRole('link', { name: STOCK_NAV.adjust, exact: true }).click();
      await page.waitForURL((u) => u.pathname === paths.adjust(v.id) && u.searchParams.get('from') === 'product');
      await expect(stockNav(page, v.sku).getByRole('link', { name: STOCK_NAV.adjust, exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(main(page).getByRole('link', { name: product.name }).first()).toHaveAttribute('href', paths.variants(product.id));

      // from=low-stock (P6): "‹ Low stock"
      await page.goto(withFrom(paths.receive(v.id), 'low-stock'));
      await expect(main(page).getByRole('link', { name: /Low stock/ }).first()).toHaveAttribute('href', paths.lowStock);
      await expect(stockNav(page, v.sku).getByRole('link', { name: STOCK_NAV.history, exact: true })).toHaveAttribute('href', withFrom(paths.stockHistory(v.id), 'low-stock'));
    });
  });

  test.describe('as inventory_operator', () => {
    test.use({ storageState: storageStatePath('inventory_operator') });

    test('Part B §9 IO sees the stock links on the variants list (no Edit); "Stock history for {SKU}" opens history with from=product', W, async ({ page }) => {
      const v = s.variants.grl;
      const product = productOf(v);
      await page.goto(paths.variants(product.id));
      await expect(main(page).getByRole('link', { name: /^Edit\b/ })).toHaveCount(0);
      await expect(main(page).getByRole('link', { name: LINKS.adjustName(v.sku), exact: true })).toHaveAttribute('href', withFrom(paths.adjust(v.id), 'product'));
      await main(page).getByRole('link', { name: LINKS.historyName(v.sku), exact: true }).click();
      await page.waitForURL((u) => u.pathname === paths.stockHistory(v.id) && u.searchParams.get('from') === 'product');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.history);
      await expect(stockNav(page, v.sku).getByRole('link', { name: STOCK_NAV.history, exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(main(page).getByRole('link', { name: product.name }).first()).toHaveAttribute('href', paths.variants(product.id));
    });
  });
});

async function noJsContext(browser: Browser) {
  return browser.newContext({ storageState: storageStatePath('store_admin'), javaScriptEnabled: false });
}
