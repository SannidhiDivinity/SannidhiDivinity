// 03a step 19 — image manager with real local Storage (AC-15, AC-16, AC-17, AC-37(c), AC-38; C21 retry; D2, D4;
// Part B §6; A11Y-7). @writes: uploads go browser → signed URL → local storage-api → attachImage, on ephemeral
// stacks only (e2e/helpers/admin-images.ts refuses any non-local Supabase URL). Every product here is inactive or
// under the scenario's inactive root category, so the storefront never shows these images.
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { actionFieldValue, captureAction, contextAs, paths, seedScenario, sql, UUID } from '../helpers/admin-catalogue';
import { chooseImage, fixtureImage, objectStatus, runtimeImages, storageNames, uploadProductImage } from '../helpers/admin-images';

const W = { tag: ['@writes'] };
const c = messages.adminCatalogue;

test.use({ storageState: storageStatePath('store_admin') });

let s: AdminScenario;
test.beforeEach(async () => {
  s = await seedScenario();
});

type ImageRow = { id: string; storage_path: string; alt_text: string; width: number; height: number; sort_order: number; is_active: boolean };
const imagesOf = (productId: string) =>
  sql<ImageRow>(
    'select id, storage_path, alt_text, width, height, sort_order, is_active from public.product_images where product_id = $1 order by is_active desc, sort_order, id',
    [productId],
  );
const activeOrder = async (productId: string) => (await imagesOf(productId)).filter((r) => r.is_active).map((r) => r.id);

async function expectFileError(page: Page, text: string) {
  const input = page.getByLabel(COPY.chooseImage, { exact: true });
  await expect(page.getByText(text)).toBeVisible({ timeout: 20_000 });
  await expect(input).toHaveAttribute('aria-invalid', 'true');
}

test.describe('AC-15 upload (real signed upload)', () => {
  for (const [file, ext, w, h] of [
    ['ok-1200x900.png', 'png', 1200, 900],
    ['ok-1200x900.jpg', 'jpg', 1200, 900],
    ['ok-1000x1000.webp', 'webp', 1000, 1000],
    ['ok-1000x1000.avif', 'avif', 1000, 1000],
    ['edge-800x600.png', 'png', 800, 600],
  ] as const) {
    test(`AC-15 ${file} → one active row with measured ${w}×${h}, stored at products/<id>/<imageId>.${ext}`, W, async ({ page }) => {
      const p = s.products.upload;
      await page.goto(paths.images(p.id));
      await uploadProductImage(page, fixtureImage(file), `E2E ${file} alt text`);
      const rows = await imagesOf(p.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ alt_text: `E2E ${file} alt text`, width: w, height: h, is_active: true, sort_order: 10 });
      expect(rows[0].storage_path).toBe(`products/${p.id}/${rows[0].id}.${ext}`);
      expect(rows[0].id).toMatch(UUID);
      expect(await objectStatus(rows[0].storage_path)).toBe(200);
      // the new image is in the list, last, with its real alt text
      await expect(page.getByRole('list', { name: c.images.listLabel }).getByRole('img', { name: `E2E ${file} alt text` })).toBeVisible();
    });
  }

  test('AC-15 an upload on a product with images goes last (max sort_order + 10); the counter updates', W, async ({ page }) => {
    const p = s.products.images;
    await page.goto(paths.images(p.id));
    await expect(page.getByRole('main')).toContainText(COPY.imagesCounter(2));
    await uploadProductImage(page, fixtureImage('ok-1200x900.png'), 'E2E third view');
    const active = (await imagesOf(p.id)).filter((r) => r.is_active);
    expect(active.map((r) => r.sort_order)).toEqual([10, 20, 40]); // hidden image keeps 30; max over all rows is 30
    await expect(page.getByRole('main')).toContainText(COPY.imagesCounter(3));
    await expect(page.getByRole('heading', { level: 3, name: c.images.heading(3) })).toBeFocused();
  });

  test('AC-15 C21 retry: attach blocked once → FormAlert; Upload again → exactly one row and one object, same path', W, async ({ page }) => {
    const p = s.products.upload;
    await page.goto(paths.images(p.id));
    let blocked = false;
    await page.route('**/*', async (route) => {
      const req = route.request();
      const body = req.postData() ?? '';
      if (!blocked && req.method() === 'POST' && req.headers()['next-action'] && body.includes('altText') && body.includes('imageId')) {
        blocked = true;
        return route.abort('failed');
      }
      return route.continue();
    });
    await chooseImage(page, fixtureImage('ok-1200x900.png'), 'E2E retried image');
    await page.getByRole('button', { name: COPY.uploadImage }).click();
    await expect(page.getByText(COPY.uploadFailed)).toBeVisible({ timeout: 20_000 });
    expect(blocked).toBe(true);
    // the object is already in Storage, no row yet; file and alt text are kept
    expect(await storageNames(`products/${p.id}`)).toHaveLength(1);
    expect(await imagesOf(p.id)).toEqual([]);
    await expect(page.getByLabel(COPY.altText, { exact: true })).toHaveValue('E2E retried image');
    await page.getByRole('button', { name: COPY.uploadImage }).click();
    await expect(page.getByText(COPY.imageAdded)).toBeVisible({ timeout: 20_000 });
    const rows = await imagesOf(p.id);
    expect(rows).toHaveLength(1);
    const names = await storageNames(`products/${p.id}`);
    expect(names).toEqual([rows[0].storage_path.split('/').pop()]);
  });

  test('C21 after a success the uploader holds a fresh idempotency key (a second image is a second row)', W, async ({ page }) => {
    const p = s.products.upload;
    await page.goto(paths.images(p.id));
    const first = await captureAction(page, () => uploadProductImage(page, fixtureImage('ok-1200x900.png'), 'E2E first'), { match: 'idempotencyKey' });
    const second = await captureAction(page, () => uploadProductImage(page, fixtureImage('ok-1000x1000.webp'), 'E2E second'), { match: 'idempotencyKey' });
    const key = (b: Buffer) => actionFieldValue(b, 'idempotencyKey');
    expect(key(first.body)).toBeTruthy();
    expect(key(second.body)).not.toBe(key(first.body));
    await expect
      .poll(async () => (await imagesOf(p.id)).map((r) => r.alt_text).sort(), { timeout: 20_000 })
      .toEqual(['E2E first', 'E2E second']);
  });
});

test.describe('AC-16 rejections (no row; an uploaded object is removed)', () => {
  test('AC-16 / A11Y-7 gif and svg are refused on the file input', W, async ({ page }) => {
    const p = s.products.upload;
    await page.goto(paths.images(p.id));
    for (const f of ['anim.gif', 'vector.svg']) {
      await chooseImage(page, fixtureImage(f));
      await expectFileError(page, COPY.wrongType);
    }
    expect(await imagesOf(p.id)).toEqual([]);
    expect(await storageNames(`products/${p.id}`)).toEqual([]);
  });

  test('AC-16 / A11Y-7 600 × 400 is refused with its dimensions', W, async ({ page }) => {
    await page.goto(paths.images(s.products.upload.id));
    await chooseImage(page, fixtureImage('small-600x400.png'));
    await expectFileError(page, COPY.tooSmall(600, 400));
  });

  test('AC-16 / A11Y-7 a 6 MB file is refused with its size', W, async ({ page }) => {
    const imgs = await runtimeImages();
    await page.goto(paths.images(s.products.upload.id));
    await chooseImage(page, imgs.oversize);
    await expect(page.getByText(/This image is 6(\.0)? MB\. Choose one up to 5 MB\./)).toBeVisible();
    await expect(page.getByLabel(COPY.chooseImage, { exact: true })).toHaveAttribute('aria-invalid', 'true');
  });

  test('AC-16 a file whose content does not match its name is refused by the server and its object removed', W, async ({ page }) => {
    const p = s.products.upload;
    await page.goto(paths.images(p.id));
    for (const f of ['png-named.jpg', 'text-named.jpg']) {
      await chooseImage(page, fixtureImage(f), 'E2E mismatched file');
      const upload = page.getByRole('button', { name: COPY.uploadImage });
      if (await upload.isEnabled()) await upload.click();
      await expect(page.getByText(/Choose a JPEG, PNG, WebP or AVIF image|This image can't be used/).first()).toBeVisible({ timeout: 20_000 });
    }
    expect(await imagesOf(p.id)).toEqual([]);
    expect(await storageNames(`products/${p.id}`)).toEqual([]);
  });

  test('AC-16 10 001 px on the longest side is refused; no row, no object', W, async ({ page }) => {
    const p = s.products.upload;
    await page.goto(paths.images(p.id));
    await chooseImage(page, fixtureImage('long-10001x40.png'), 'E2E very long image');
    const upload = page.getByRole('button', { name: COPY.uploadImage });
    if (await upload.isEnabled()) await upload.click();
    await expect(page.getByText(/This image can't be used|This image is 10001 × 40 px/).first()).toBeVisible({ timeout: 20_000 });
    expect(await imagesOf(p.id)).toEqual([]);
    expect(await storageNames(`products/${p.id}`)).toEqual([]);
  });

  test('AC-15 exactly 5 242 880 bytes is accepted (boundary)', W, async ({ page }) => {
    const imgs = await runtimeImages();
    const p = s.products.upload;
    await page.goto(paths.images(p.id));
    await uploadProductImage(page, imgs.exactLimit, 'E2E exactly five megabytes');
    expect(await imagesOf(p.id)).toHaveLength(1);
  });

  test('AC-16 at 8 active images the uploader is replaced by the note', W, async ({ page }) => {
    const p = s.products.eightImages;
    await page.goto(paths.images(p.id));
    await expect(page.getByText(COPY.limitNote)).toBeVisible();
    await expect(page.getByLabel(COPY.chooseImage, { exact: true })).toHaveCount(0);
  });
});

test.describe('AC-17 manage', () => {
  test('AC-17 alt text: 2 characters refused, 3 saved with "Alt text saved."', W, async ({ page }) => {
    const p = s.products.images;
    const first = s.images.active[0];
    await page.goto(paths.images(p.id));
    const card = page.getByRole('list', { name: c.images.listLabel }).locator('li').first();
    await card.getByRole('button', { name: c.images.editAlt }).click();
    await card.getByLabel(c.images.altLabel).fill('ab');
    await card.getByRole('button', { name: c.images.save, exact: true }).click();
    await expect(card.getByText(COPY.altShort)).toBeVisible();
    expect((await imagesOf(p.id)).find((r) => r.id === first.id)?.alt_text).toBe(first.altText);
    await card.getByLabel(c.images.altLabel).fill('Lamp');
    await card.getByRole('button', { name: c.images.save, exact: true }).click();
    await expect(page.getByText(c.images.altSaved)).toBeVisible();
    await expect(card.getByRole('button', { name: c.images.editAlt })).toBeFocused();
    expect((await imagesOf(p.id)).find((r) => r.id === first.id)?.alt_text).toBe('Lamp');
  });

  test('AC-17 hide then show again: the image returns last (max + 10); no delete control anywhere', W, async ({ page }) => {
    const p = s.products.images;
    await page.goto(paths.images(p.id));
    await expect(page.getByRole('button', { name: /delete/i })).toHaveCount(0);
    const first = page.getByRole('list', { name: c.images.listLabel }).locator('li').first();
    await first.getByRole('button', { name: c.images.hide }).click();
    const dialog = page.getByRole('dialog', { name: c.images.hideTitle(1) });
    await expect(dialog).toContainText(c.images.hideBody);
    await expect(dialog).not.toContainText(c.images.hideLastBody);
    await dialog.getByRole('button', { name: c.images.confirmHide }).click();
    await expect.poll(async () => (await activeOrder(p.id)).length).toBe(1);
    await expect(page.getByRole('heading', { level: 3, name: c.images.heading(1) })).toBeFocused();
    // two hidden now (seeded hidden + this one); show the seeded one again
    await page.locator('summary', { hasText: c.images.hidden }).click();
    const hiddenSeed = page.locator('details li').filter({ hasText: s.images.hidden.altText });
    await hiddenSeed.getByRole('button', { name: c.images.showAgain }).click();
    await expect.poll(async () => activeOrder(p.id)).toEqual([s.images.active[1].id, s.images.hidden.id]);
    const shown = (await imagesOf(p.id)).find((r) => r.id === s.images.hidden.id)!;
    expect(shown.sort_order).toBeGreaterThan(30);
  });

  test('AC-37(c) hiding the last active image of an active product warns "Image coming soon"', W, async ({ page }) => {
    const p = s.products.images;
    await sql('update public.product_images set is_active = false where id = $1', [s.images.active[0].id]);
    await page.goto(paths.images(p.id));
    await page.getByRole('list', { name: c.images.listLabel }).locator('li').first().getByRole('button', { name: c.images.hide }).click();
    await expect(page.getByRole('dialog')).toContainText(c.images.hideLastBody);
    await page.keyboard.press('Escape');
    expect((await activeOrder(p.id)).length).toBe(1);
  });
});

test.describe('AC-38 reorder (one atomic call per move)', () => {
  test('AC-38 / A11Y-8 move down, move up and "Make image 2 the main image" save at once', W, async ({ page }) => {
    const p = s.products.eightImages;
    const ids = s.images.eight.map((i) => i.id);
    await page.goto(paths.images(p.id));
    await page.getByRole('button', { name: c.images.down(1) }).click();
    await expect.poll(() => activeOrder(p.id)).toEqual([ids[1], ids[0], ...ids.slice(2)]);
    await expect(page.getByText(c.images.moved(1, 2))).toBeAttached();
    // Sync on the UI, not only the DB: the DB commits before the client applies the action result, and while the
    // move is pending the list still shows the old order (buttons disabled). Clicking then can hit the keyed <li>
    // that React later reorders in place, so wait until the list shows the new order and the button is enabled.
    const list = page.getByRole('list', { name: c.images.listLabel });
    const upThree = page.getByRole('button', { name: c.images.up(3), exact: true });
    await expect(upThree).toBeEnabled();
    await upThree.click();
    await expect.poll(() => activeOrder(p.id)).toEqual([ids[1], ids[2], ids[0], ...ids.slice(3)]);
    await expect(page.getByText(c.images.moved(3, 2))).toBeAttached();
    await expect(list.getByRole('listitem').nth(2).getByRole('img', { name: s.images.eight[0].altText, exact: true })).toBeVisible();
    const makeMainThree = page.getByRole('button', { name: c.images.makeMain(3), exact: true });
    await expect(makeMainThree).toBeEnabled();
    await makeMainThree.click();
    await expect.poll(() => activeOrder(p.id)).toEqual([ids[0], ids[1], ids[2], ...ids.slice(3)]);
    const orders = (await imagesOf(p.id)).filter((r) => r.is_active).map((r) => r.sort_order);
    expect(orders).toEqual([10, 20, 30, 40, 50, 60, 70, 80]);
    const first = page.getByRole('list', { name: c.images.listLabel }).locator('li').first();
    await expect(first).toContainText(c.images.main);
  });

  test('AC-38 a stale order (another admin moved first) → the reload alert, the other admin\'s order stands', W, async ({ page, browser }) => {
    const p = s.products.eightImages;
    const ids = s.images.eight.map((i) => i.id);
    await page.goto(paths.images(p.id));
    const other = await contextAs(browser, 'store_admin');
    try {
      const op = await other.newPage();
      await op.goto(paths.images(p.id));
      await op.getByRole('button', { name: c.images.down(1) }).click();
      await expect.poll(() => activeOrder(p.id)).toEqual([ids[1], ids[0], ...ids.slice(2)]);
    } finally {
      await other.close();
    }
    await page.getByRole('button', { name: c.images.down(2) }).click();
    await expect(page.getByRole('alert').filter({ hasText: COPY.imageOrderChanged })).toBeVisible();
    expect(await activeOrder(p.id)).toEqual([ids[1], ids[0], ...ids.slice(2)]);
  });

  test('AC-17 the storefront gallery is unaffected: the product is inactive, /products/<slug> is 404', W, async ({ page }) => {
    expect((await page.request.get(`/products/${s.products.eightImages.slug}`, { maxRedirects: 0 })).status()).toBe(404);
  });
});
