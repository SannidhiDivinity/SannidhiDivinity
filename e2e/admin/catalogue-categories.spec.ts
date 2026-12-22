// 03a step 16 — categories screens (AC-1, AC-2, AC-3, AC-4, AC-14 "Recent changes", AC-37(a), AC-40; Part B §12).
// @writes: seeds, submits and uploads on the local stack only (category image replace uses real local Storage,
// spec Part C §4 [D4]). Rows stay under the scenario's inactive root category; nothing here reaches the storefront
// (the live-product count case is in catalogue-visibility.spec.ts, @local-only).
import { expect, test } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { COPY, HISTORY_ACTOR, SCENARIO, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { storageStatePath } from '../../tests/fixtures/users';
import { auditRows, paths, seedScenario, sql, UUID } from '../helpers/admin-catalogue';
import { chooseImage, fixtureImage, objectStatus } from '../helpers/admin-images';

const W = { tag: ['@writes'] };
const c = messages.adminCatalogue;

let s: AdminScenario;
test.beforeEach(async () => {
  s = await seedScenario();
});

type CategoryRow = { name: string; name_ta: string | null; slug: string; parent_id: string | null; is_active: boolean; image_path: string | null; updated_by: string | null; sort_order: number };
const categoryRow = async (id: string) =>
  (
    await sql<CategoryRow>('select name, name_ta, slug, parent_id, is_active, image_path, updated_by, sort_order from public.categories where id = $1', [
      id,
    ])
  )[0];

test.describe('as store_admin', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('AC-1 the tree shows the scenario root (Inactive) with its sub-category marked "Hidden: parent inactive"', W, async ({ page }) => {
    await page.goto(paths.categories);
    const tree = page.getByRole('list', { name: 'Categories' });
    const root = tree.locator(':scope > li').filter({ has: page.getByRole('link', { name: s.root.name, exact: true }) });
    await expect(root).toContainText(c.status.inactive);
    await expect(root.getByRole('link', { name: s.root.name, exact: true })).toHaveAttribute('href', paths.category(s.root.id));
    const child = root.locator('ul > li').filter({ has: page.getByRole('link', { name: s.child.name, exact: true }) });
    await expect(child).toContainText(c.status.active);
    await expect(child).toContainText(COPY.hiddenParent);
    // product counts include inactive products (AC-1): child holds every scenario product but one
    await expect(child).toContainText(COPY.productsCount(SCENARIO.productCount - 1));
  });

  test('AC-2 create: one inactive category with updated_by = SA, then its edit page', W, async ({ page }) => {
    await page.goto(paths.categoryNew);
    const name = `E2E3A ${s.runId} New Category`;
    await page.getByLabel(COPY.categoryName, { exact: true }).fill(name);
    await page.getByLabel(COPY.tamilName, { exact: true }).fill('புதிய வகை');
    await expect(page.getByLabel(COPY.slug, { exact: true })).toHaveValue(`e2e3a-${s.runId}-new-category`);
    await page.getByLabel(COPY.parentCategory, { exact: true }).selectOption({ label: s.root.name });
    await page.getByRole('button', { name: COPY.createCategory }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/catalogue/categories/(${UUID.source})$`));
    const id = new URL(page.url()).pathname.split('/').pop()!;
    expect(await categoryRow(id)).toMatchObject({ name, name_ta: 'புதிய வகை', parent_id: s.root.id, is_active: false, updated_by: s.saId });
  });

  test('AC-2 a duplicate slug → SLUG_TAKEN on the slug field, no row written', W, async ({ page }) => {
    await page.goto(paths.categoryNew);
    await page.getByLabel(COPY.categoryName, { exact: true }).fill(`E2E3A ${s.runId} Dup`);
    await page.getByLabel(COPY.slug, { exact: true }).fill(s.child.slug);
    await page.getByRole('button', { name: COPY.createCategory }).click();
    await expect(page.getByLabel(COPY.slug, { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(COPY.slugTakenCategory)).toBeVisible();
    expect(await sql('select 1 from public.categories where name = $1', [`E2E3A ${s.runId} Dup`])).toEqual([]);
  });

  test('AC-2 the parent list offers top-level categories only; a category with children cannot change parent', W, async ({ page }) => {
    await page.goto(paths.categoryNew);
    const options = await page.getByLabel(COPY.parentCategory, { exact: true }).locator('option').allTextContents();
    expect(options.map((o) => o.trim())).toContain(s.root.name);
    expect(options.map((o) => o.trim())).not.toContain(s.child.name);
    await page.goto(paths.category(s.root.id));
    await expect(page.getByLabel(COPY.parentCategory, { exact: true })).toBeDisabled();
    await expect(page.getByText(COPY.hasChildren)).toBeVisible();
  });

  test('AC-3 edit name and sort order: saved, row updated, no audit entry', W, async ({ page }) => {
    const before = (await auditRows(s.child.id)).length;
    await page.goto(paths.category(s.child.id));
    await page.getByLabel(COPY.categoryName, { exact: true }).fill(`${s.child.name} Renamed`);
    await page.getByLabel(COPY.displayOrder, { exact: true }).fill('15');
    await page.getByRole('button', { name: COPY.saveChanges }).click();
    await expect(page.getByText(COPY.changesSaved)).toBeVisible();
    expect(await categoryRow(s.child.id)).toMatchObject({ name: `${s.child.name} Renamed`, sort_order: 15 });
    expect((await auditRows(s.child.id)).length).toBe(before);
  });

  test('AC-3 / AC-40 replace image: real upload to categories/<id>/<imageId>.png, no alt field, toast', W, async ({ page }) => {
    const audits = (await auditRows(s.child.id)).length;
    await page.goto(paths.category(s.child.id));
    await expect(page.getByLabel(COPY.altText, { exact: true })).toHaveCount(0);
    await chooseImage(page, fixtureImage('ok-1200x900.png'));
    await page.getByRole('button', { name: /^(Upload image|Replace image)$/ }).click();
    await expect(page.getByText(COPY.categoryImageReplaced)).toBeVisible({ timeout: 20_000 });
    const path = (await categoryRow(s.child.id)).image_path;
    expect(path).toMatch(new RegExp(`^categories/${s.child.id}/${UUID.source}\\.png$`));
    expect(await objectStatus(path!)).toBe(200);
    // AC-40: no audit entry for an image change
    expect((await auditRows(s.child.id)).length).toBe(audits);
  });

  test('AC-40 remove image: dialog copy, image_path null, the old object stays, focus to "Choose an image"', W, async ({ page }) => {
    await page.goto(paths.category(s.child.id));
    await chooseImage(page, fixtureImage('ok-1000x1000.webp'));
    await page.getByRole('button', { name: /^(Upload image|Replace image)$/ }).click();
    await expect(page.getByText(COPY.categoryImageReplaced)).toBeVisible({ timeout: 20_000 });
    const oldPath = (await categoryRow(s.child.id)).image_path!;
    await page.goto(paths.category(s.child.id));
    await page.getByRole('button', { name: COPY.removeImage }).click();
    const dialog = page.getByRole('dialog', { name: COPY.removeImageTitle(s.child.name) });
    await expect(dialog).toContainText(COPY.removeImageBody);
    await dialog.getByRole('button', { name: COPY.removeImage }).click();
    await expect(page.getByText(COPY.categoryImageRemoved)).toBeVisible();
    await expect(page.getByLabel(COPY.chooseImage, { exact: true })).toBeFocused();
    expect((await categoryRow(s.child.id)).image_path).toBeNull();
    expect(await objectStatus(oldPath)).toBe(200);
  });

  test('AC-16 a gif is refused for a category image, nothing changes', W, async ({ page }) => {
    await page.goto(paths.category(s.child.id));
    await chooseImage(page, fixtureImage('anim.gif'));
    await expect(page.getByText(COPY.wrongType)).toBeVisible();
    expect((await categoryRow(s.child.id)).image_path).toBeNull();
  });

  test('AC-4 / AC-37 activate a sub-category under an inactive parent: the dialog warns, one category.activated', W, async ({ page }) => {
    // the child ends active after the seed's 11 toggles: deactivate it first (dialog: 0 live products → standard body)
    await page.goto(paths.category(s.child.id));
    await page.getByRole('button', { name: COPY.deactivateCategory }).click();
    await expect(page.getByRole('dialog')).not.toContainText(/live products? in this category/);
    await page.getByRole('dialog').getByRole('button', { name: /^Deactivate$/ }).click();
    await expect.poll(async () => (await categoryRow(s.child.id)).is_active).toBe(false);
    await page.goto(paths.category(s.child.id));
    await page.getByRole('button', { name: COPY.activateCategory }).click();
    await expect(page.getByRole('dialog')).toContainText(COPY.categoryWarnParent(s.root.name));
    await page.getByRole('dialog').getByRole('button', { name: /^Activate$/ }).click();
    await expect.poll(async () => (await categoryRow(s.child.id)).is_active).toBe(true);
    const mine = (await auditRows(s.child.id)).filter((r) => r.actor_id === s.saId);
    expect(mine.map((r) => r.action)).toEqual(['category.deactivated', 'category.activated']);
  });

  test('AC-14 "Recent changes" on the category page: the last 10 entries, newest first, actor "System"', W, async ({ page }) => {
    await page.goto(paths.category(s.child.id));
    const section = page.getByRole('main').locator('section, div').filter({ has: page.getByRole('heading', { name: COPY.recentChanges }) }).last();
    const entries = section.locator('ol > li');
    await expect(entries).toHaveCount(SCENARIO.recentChangesShown);
    // 11 toggles from inactive: the newest is an activation
    await expect(entries.first()).toContainText(HISTORY_ACTOR.system);
    await expect(entries.first().locator('time')).toHaveAttribute('datetime', /\d{4}-\d{2}-\d{2}T/);
  });
});

test.describe('as inventory_operator', () => {
  test.use({ storageState: storageStatePath('inventory_operator') });

  test('AC-1 / A11Y-13 the scenario category page is read-only text without "Recent changes"', W, async ({ page }) => {
    const res = await page.goto(paths.category(s.child.id));
    expect(res?.status()).toBe(200);
    const main = page.getByRole('main');
    await expect(main.locator('input:not([type=hidden]), textarea, select')).toHaveCount(0);
    await expect(main.getByRole('heading', { name: COPY.recentChanges })).toHaveCount(0);
    await expect(main).toContainText(s.child.name);
  });
});
