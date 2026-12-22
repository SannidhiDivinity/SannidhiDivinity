// 03a step 19 — server-side refusal of catalogue and receive writes over HTTP (AC-25, FR-3, NFR-S1; spec Part C §5
// capture-and-replay). A store_admin's real server-action request is captured with page.route and ABORTED (so it
// never runs), then replayed with the cookies of inventory_operator, fulfilment_operator, customer and anon. The
// server must refuse each signed-in non-admin (FORBIDDEN); anon is stopped earlier by the 01 proxy, which answers
// 307 to /sign-in before the action runs (AC-24). Either way the rows must stay unchanged. This tests the action's
// own guard without depending on build-time action ids. @writes: seeds and posts on the ephemeral stack only.
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { storageStatePath, type Principal } from '../../tests/fixtures/users';
import {
  actionErrorCode,
  auditCount,
  captureAction,
  movementsOf,
  paths,
  replayAction,
  requestAs,
  seedScenario,
  sql,
  type CapturedAction,
} from '../helpers/admin-catalogue';

const W = { tag: ['@writes'] };
const c = messages.adminCatalogue;

test.use({ storageState: storageStatePath('store_admin') });

let s: AdminScenario;
test.beforeEach(async () => {
  s = await seedScenario();
});

/** Anon never reaches the action: the 01 proxy redirects any /admin request to sign-in (AC-24). */
const SIGN_IN_REDIRECT = 'REDIRECT_TO_SIGN_IN';

const REFUSED: [Principal, string][] = [
  ['inventory_operator', 'FORBIDDEN'],
  ['fulfilment_operator', 'FORBIDDEN'],
  ['customer', 'FORBIDDEN'],
  ['anon', SIGN_IN_REDIRECT],
];

async function expectRefused(
  baseURL: string | undefined,
  action: CapturedAction,
  who: [Principal, string][],
  unchanged: () => Promise<unknown>,
) {
  const before = await unchanged();
  for (const [principal, code] of who) {
    const ctx = await requestAs(principal, baseURL);
    try {
      const res = await replayAction(ctx, action);
      if (code === SIGN_IN_REDIRECT) {
        expect(res.status, `${principal}: status`).toBe(307);
        expect(res.location, `${principal}: location`).toBeTruthy();
        expect(new URL(res.location!, 'http://placeholder.test').pathname, `${principal}: redirect target`).toBe('/sign-in');
      } else {
        expect(actionErrorCode(res.text), `${principal}: ${res.status}`).toBe(code);
      }
    } finally {
      await ctx.dispose();
    }
  }
  expect(await unchanged()).toEqual(before);
}

const productState = (id: string) => sql('select name, slug, is_active, updated_at::text from public.products where id = $1', [id]);

async function captureProductSave(page: Page, id: string) {
  await page.goto(paths.product(id));
  await page.getByLabel(COPY.productName, { exact: true }).fill('E2E3A forbidden rename');
  return captureAction(page, () => page.getByRole('button', { name: COPY.saveChanges }).click(), { abort: true });
}

test('AC-25 product edit replayed as IO / FO / customer / anon is refused; the row is unchanged', W, async ({ page, baseURL }) => {
  const p = s.products.upload;
  const action = await captureProductSave(page, p.id);
  await expectRefused(baseURL, action, REFUSED, () => productState(p.id));
});

test('AC-25 product activation replayed by non-admins is refused; no audit entry', W, async ({ page, baseURL }) => {
  const p = s.products.ready;
  await page.goto(paths.product(p.id));
  await page.getByRole('button', { name: c.activation.activate }).click();
  const action = await captureAction(page, () => page.getByRole('dialog').getByRole('button', { name: c.activation.confirmActivate, exact: true }).click(), {
    abort: true,
  });
  await expectRefused(baseURL, action, REFUSED, async () => [await productState(p.id), await auditCount(p.id)]);
});

test('AC-25 category create replayed by non-admins writes no row', W, async ({ page, baseURL }) => {
  const name = `E2E3A ${s.runId} Forbidden Category`;
  await page.goto(paths.categoryNew);
  await page.getByLabel(COPY.categoryName, { exact: true }).fill(name);
  const action = await captureAction(page, () => page.getByRole('button', { name: COPY.createCategory }).click(), { abort: true });
  await expectRefused(baseURL, action, REFUSED, () => sql('select id from public.categories where name = $1', [name]));
});

test('AC-25 variant price edit replayed by non-admins is refused', W, async ({ page, baseURL }) => {
  const v = s.variants.out;
  await page.goto(paths.variant(v.productId, v.id));
  await page.getByLabel(COPY.price, { exact: true }).fill('1');
  const action = await captureAction(page, () => page.getByRole('button', { name: COPY.saveChanges }).click(), { abort: true });
  await expectRefused(baseURL, action, REFUSED, () =>
    sql('select price_paise::text, updated_at::text from public.product_variants where id = $1', [v.id]),
  );
});

test('AC-25 image move replayed by non-admins is refused; the order is unchanged', W, async ({ page, baseURL }) => {
  const p = s.products.eightImages;
  await page.goto(paths.images(p.id));
  const action = await captureAction(page, () => page.getByRole('button', { name: c.images.down(1) }).click(), { abort: true });
  await expectRefused(baseURL, action, REFUSED, () =>
    sql('select id, sort_order from public.product_images where product_id = $1 order by sort_order, id', [p.id]),
  );
});

test('AC-25 image alt edit replayed by non-admins is refused', W, async ({ page, baseURL }) => {
  const p = s.products.images;
  await page.goto(paths.images(p.id));
  const card = page.getByRole('list', { name: c.images.listLabel }).locator('li').first();
  await card.getByRole('button', { name: c.images.editAlt }).click();
  await card.getByLabel(c.images.altLabel).fill('E2E forbidden alt');
  const action = await captureAction(page, () => card.getByRole('button', { name: c.images.save, exact: true }).click(), { abort: true });
  await expectRefused(baseURL, action, REFUSED, () =>
    sql('select alt_text, updated_at::text from public.product_images where product_id = $1 order by id', [p.id]),
  );
});

test('AC-25 receive replayed by FO / customer / anon is refused (IO may receive); no movement', W, async ({ page, baseURL }) => {
  const v = s.variants.out;
  await page.goto(paths.receive(v.id));
  await page.getByLabel(COPY.quantity, { exact: true }).fill('5');
  await page.getByLabel(COPY.note, { exact: true }).fill('E2E forbidden receipt');
  await page.getByRole('button', { name: COPY.review }).click();
  const action = await captureAction(page, () => page.getByRole('dialog').getByRole('button', { name: COPY.addToStock }).click(), { abort: true });
  await expectRefused(
    baseURL,
    action,
    REFUSED.filter(([p]) => p !== 'inventory_operator'),
    async () => [await movementsOf(v.id), await sql('select on_hand from public.inventory_levels where variant_id = $1', [v.id])],
  );
});
