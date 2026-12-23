// 03b step 22 — server-side refusal of the 03b writes over HTTP (spec Part A AC-28, AC-16, NFR-S1; Part B A11Y-13;
// Part C §5 capture-and-replay; 03a catalogue-forbidden-writes.spec.ts pattern). A store_admin's real adjust and
// bulk-apply server-action requests are captured with page.route and ABORTED (so they never run), then replayed with
// the cookies of the other principals. adjustStockAction (write.stock) must refuse FO, PC, PR and customer;
// applyBulkPricesAction (write.catalogue) must also refuse IO. Anon is stopped earlier by the 01 proxy (307 →
// /sign-in). Either way nothing is written. @writes: seeds and posts on the ephemeral stack only.
import { expect, test, type Page } from '@playwright/test';
import { BULK_VARIANTS } from '../../tests/fixtures/admin-stock';
import { ADJUST, ADJUST_TEXT, BULK, BULK_TEXT, REASONS } from '../../tests/fixtures/admin-stock-copy';
import { storageStatePath, type Principal } from '../../tests/fixtures/users';
import {
  actionErrorCode,
  captureAction,
  drift,
  ledgerOf,
  levelsOf,
  paths,
  replayAction,
  requestAs,
  seedStockScenario,
  sql,
  type CapturedAction,
  type StockScenario,
} from '../helpers/admin-catalogue';

const W = { tag: ['@writes'] };
const SIGN_IN = 'REDIRECT_TO_SIGN_IN';

test.use({ storageState: storageStatePath('store_admin') });

let s: StockScenario;
test.beforeEach(async () => {
  s = await seedStockScenario();
});
test.afterAll(async () => {
  expect(await drift()).toEqual([]);
});

async function expectRefused(baseURL: string | undefined, action: CapturedAction, who: [Principal, string][]) {
  for (const [principal, code] of who) {
    const ctx = await requestAs(principal, baseURL);
    try {
      const res = await replayAction(ctx, action);
      if (code === SIGN_IN) {
        expect(res.status, `${principal}: status`).toBe(307);
        expect(new URL(res.location ?? '', 'http://placeholder.test').pathname, `${principal}: redirect`).toBe('/sign-in');
      } else {
        expect(actionErrorCode(res.text), `${principal}: ${res.status}`).toBe(code);
      }
    } finally {
      await ctx.dispose();
    }
  }
}

async function captureAdjust(page: Page): Promise<CapturedAction> {
  const v = s.variants.grl;
  await page.goto(paths.adjust(v.id));
  const main = page.getByRole('main');
  await main.getByRole('group', { name: ADJUST.change, exact: true }).getByRole('radio', { name: ADJUST.remove, exact: true }).check();
  await main.getByLabel(ADJUST.quantity, { exact: true }).fill('5');
  await main.getByRole('group', { name: ADJUST.reason, exact: true }).getByRole('radio', { name: REASONS.expired, exact: true }).check();
  await main.getByRole('button', { name: ADJUST.review, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: ADJUST_TEXT.confirmRemoveTitle(5, v.sku) });
  await expect(dialog).toBeVisible();
  return captureAction(page, () => dialog.getByRole('button', { name: ADJUST_TEXT.confirmRemove, exact: true }).click(), { abort: true });
}

async function captureApply(page: Page): Promise<CapturedAction> {
  const ba1 = s.bulk.all[BULK_VARIANTS.findIndex((b) => b.code === 'BA1')];
  await page.goto(`${paths.prices}?category=${s.bulkCategory.id}&mode=percent&direction=up&value=10`);
  const main = page.getByRole('main');
  await main.getByRole('checkbox', { name: BULK_TEXT.includeName(ba1.sku), exact: true }).uncheck();
  await main.getByRole('button', { name: BULK_TEXT.apply(11), exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: BULK_TEXT.confirmTitle(11) });
  await expect(dialog).toBeVisible();
  return captureAction(page, () => dialog.getByRole('button', { name: BULK.applyNewPrices, exact: true }).click(), { abort: true });
}

async function bulkState() {
  return sql<{ id: string; price_paise: string; mrp_paise: string }>(
    'select id, price_paise::text, mrp_paise::text from public.product_variants where id = any($1::uuid[]) order by id',
    [s.bulk.all.map((x) => x.id)],
  );
}
async function bulkBatchCount(): Promise<number> {
  const rows = await sql<{ n: string }>(
    `select count(*)::text as n from public.audit_log where entity_id = any($1::uuid[]) and details ? 'batch_id'`,
    [s.bulk.all.map((x) => x.id)],
  );
  return Number(rows[0].n);
}

test('AC-28 a captured adjust replayed as FO, PC, PR and customer → FORBIDDEN, anon → sign-in; no movement', W, async ({ page, baseURL }) => {
  const action = await captureAdjust(page);
  const before = await levelsOf(s.variants.grl.id);
  await expectRefused(baseURL, action, [
    ['fulfilment_operator', 'FORBIDDEN'],
    ['priest_coordinator', 'FORBIDDEN'],
    ['prohithar', 'FORBIDDEN'],
    ['customer', 'FORBIDDEN'],
    ['anon', SIGN_IN],
  ]);
  expect(await levelsOf(s.variants.grl.id)).toEqual(before);
  expect((await ledgerOf(s.variants.grl.id)).filter((r) => r.movement_type === 'adjust')).toEqual([]);
});

test('AC-28 / AC-16 / A11Y-13 a captured bulk apply replayed as IO, FO, PC, PR and customer → FORBIDDEN, anon → sign-in; no price changes', W, async ({ page, baseURL }) => {
  const action = await captureApply(page);
  const before = await bulkState();
  await expectRefused(baseURL, action, [
    ['inventory_operator', 'FORBIDDEN'],
    ['fulfilment_operator', 'FORBIDDEN'],
    ['priest_coordinator', 'FORBIDDEN'],
    ['prohithar', 'FORBIDDEN'],
    ['customer', 'FORBIDDEN'],
    ['anon', SIGN_IN],
  ]);
  expect(await bulkState()).toEqual(before);
  expect(await bulkBatchCount()).toBe(0);
});
