// 03a step 23 — A11Y-16 reduced motion on the 03a screens (spec Part B §3 "Loading", §6 uploader, §14 A11Y-16;
// Part C §2 row A11Y-16: motion hosted-safe). With prefers-reduced-motion: reduce, transitions and animations
// compute to ≤ 0.01 s, and progress is shown as text ("Loading…" / "Uploading…").
// Hosted-safe tests (untagged) are GET-only visits as the fixed fixture SA user on the 02 fixture catalogue. The
// filter change submits a GET form and the dialog check opens and cancels a ConfirmDialog; both run inside
// expectNoActionCall, so no server action can be sent (spec Part C §1 dialog rule). The upload progress case
// uploads to local Storage and is @writes.
// Builder contracts (Part B §3): while a filter or page change is in flight the products list keeps the old rows
// with aria-busy="true" on the results region and the text "Loading…" (messages.common.loading) inside it; the
// progress bar is static under reduced motion. Part B §6: while uploading, "Upload image" has aria-busy="true" and
// the label "Uploading…".
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { KUTHU_VILAKKU } from '../../tests/fixtures/catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { fixtureIds, readOnlyScreens, type FixtureIds } from '../helpers/admin-a11y';
import { expectNoActionCall, paths, productIdFromList, seedScenario } from '../helpers/admin-catalogue';
import { chooseImage, fixtureImage } from '../helpers/admin-images';
import { maxMotionSeconds } from '../helpers/catalogue';

const c = messages.adminCatalogue;
const W = { tag: ['@writes'] };

test.use({ reducedMotion: 'reduce', storageState: storageStatePath('store_admin') });

let ids: FixtureIds | undefined;
const EMPTY_IDS = { kuthu: '', kuthuVariant: '', brassLamps: '' };
const MOTION_SCREENS = ['products', 'categories', 'product-details', 'product-variants', 'product-images', 'inventory', 'receive'];

for (const screen of readOnlyScreens(EMPTY_IDS, 'store_admin').filter((x) => MOTION_SCREENS.includes(x.id))) {
  test(`A11Y-16 ${screen.id}: nothing in main moves under reduced motion`, async ({ page }) => {
    ids ??= await fixtureIds(page);
    const path = readOnlyScreens(ids, 'store_admin').find((x) => x.id === screen.id)!.path;
    await page.goto(path);
    expect(await maxMotionSeconds(page.getByRole('main'))).toBeLessThanOrEqual(0.01);
  });
}

test('A11Y-16 / Part B §3 a products-list filter change shows aria-busy with the text "Loading…", without motion', async ({ page }) => {
  await page.goto(paths.products);
  // Hold the navigation that the GET filter form starts, so the in-flight state can be inspected.
  let release: () => void = () => undefined;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/admin/catalogue?*', async (route) => {
    if (new URL(route.request().url()).searchParams.get('q') === 'brass') await held;
    await route.continue();
  });
  await expectNoActionCall(page, async () => {
    await page.getByRole('searchbox', { name: COPY.searchProducts }).fill('brass');
    await page.getByRole('main').getByRole('button', { name: 'Search', exact: true }).click();
    const busy = page.getByRole('main').locator('[aria-busy="true"]');
    await expect(busy.first()).toBeAttached();
    await expect(busy.first()).toContainText(messages.common.loading);
    expect(await maxMotionSeconds(busy.first())).toBeLessThanOrEqual(0.01);
    release();
    await expect(page).toHaveURL(/[?&]q=brass\b/);
    await expect(page.getByRole('main').locator('[aria-busy="true"]')).toHaveCount(0);
  });
});

test('A11Y-16 a confirm dialog opens without motion (opened and cancelled; no action sent)', async ({ page }) => {
  const kuthu = await productIdFromList(page, 'kuthu', KUTHU_VILAKKU.name);
  await page.goto(paths.product(kuthu));
  await expectNoActionCall(page, async () => {
    await page.getByRole('button', { name: c.activation.deactivate }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    expect(await maxMotionSeconds(dialog)).toBeLessThanOrEqual(0.01);
    await dialog.getByRole('button', { name: c.activation.cancel, exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test.describe('upload progress @writes', () => {
  let s: AdminScenario;
  test.beforeEach(async () => {
    s = await seedScenario();
  });

  test('A11Y-16 / A11Y-7 while uploading, "Upload image" is aria-busy and reads "Uploading…", without motion', W, async ({ page }) => {
    await page.goto(paths.images(s.products.upload.id));
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/storage/v1/object/**', async (route) => {
      if (route.request().method() !== 'GET') await held;
      await route.continue();
    });
    await chooseImage(page, fixtureImage('ok-1200x900.png'), 'E2E reduced motion upload');
    await page.getByRole('button', { name: COPY.uploadImage }).click();
    const busy = page.getByRole('main').locator('button[aria-busy="true"]');
    await expect(busy).toHaveCount(1);
    await expect(busy).toContainText(c.imageManager.uploading);
    expect(await maxMotionSeconds(page.getByRole('main'))).toBeLessThanOrEqual(0.01);
    release();
    await expect(page.getByText(COPY.imageAdded, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('main').locator('button[aria-busy="true"]')).toHaveCount(0);
  });
});
