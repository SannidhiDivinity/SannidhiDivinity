// 04a step 16 — pooja types and poojas screens (spec Part A AC-1, AC-2, AC-12, FR-5; Part B §12, §13, §15, §16;
// Part C §2.1 AC-1 / AC-2 rows; plan step 16, P11, P12).
// Two halves:
//   * hosted-safe (no tag): GET-only reads of the fixture types and poojas (tests/fixtures/kits.ts) as the fixture
//     store admin, plus one dialog opened and cancelled under expectNoActionCall (spec Part C §1);
//   * @writes: everything that seeds (seedKitScenario: own types typeOn/typeOff, poojas poojaOn/poojaOff, run-id
//     names, sort_order 9000) or submits. Local stack only; the pooja image upload uses real local Storage.
// Contracts fixed here for the builder (beyond the copy in tests/fixtures/admin-kits-copy.ts):
//   * /admin/kits/types: the add form is <form aria-labelledby> named by its h2 "Add a type" (role form, name
//     "Add a type") with inputs "Type name", "Tamil name (optional)", "Web address name" (03a SlugInput: auto-filled
//     from the name until edited, e.g. "E2E4A x Added Type" → "e2e4a-x-added-type") and "Display order", and the
//     button "Add type". The list is the PoojaTypeList table (caption "Pooja types"), one row per type.
//   * /admin/kits/poojas: a table with caption "Poojas" (cards below 1024 px by CSS), one row per pooja, the pooja
//     name as the row's one link to /admin/kits/poojas/<id>; Tamil name lang="ta"; "{n} kits ({m} active)" counts
//     every linked kit, active or not.
//   * pooja edit page: PoojaForm in edit mode ("Save changes"), the 03a image section ("Pooja image (optional)",
//     "Choose an image", "Upload image" / "Replace image"), and the activation buttons "Activate pooja" /
//     "Deactivate pooja" opening ConfirmDialog "Activate {name}?" / "Deactivate {name}?" (confirm "Activate" /
//     "Deactivate").
//   * conflicts use the 03a ConflictAlert with entity "pooja type" / "pooja": heading "Someone else changed this
//     pooja type" / "Someone else changed this pooja".
import { expect, test } from '@playwright/test';
import { STATUS } from '../../tests/fixtures/admin-catalogue-copy';
import { H1, KIT, POOJA, TYPES } from '../../tests/fixtures/admin-kits-copy';
import { POOJA_TYPES, POOJAS } from '../../tests/fixtures/kits';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectNoActionCall, UUID } from '../helpers/admin-catalogue';
import { chooseImage, fixtureImage, objectStatus } from '../helpers/admin-images';
import { kitAudit, kitPaths, kitSql, seedKitScenario, touchRow, type KitScenario } from '../helpers/admin-kits';

const W = { tag: ['@writes'] };
const CONFLICT_TYPE = 'Someone else changed this pooja type';
const CONFLICT_POOJA = 'Someone else changed this pooja';

test.use({ storageState: storageStatePath('store_admin') });

const typeTable = (page: import('@playwright/test').Page) => page.getByRole('table', { name: TYPES.caption });
const typeRow = (page: import('@playwright/test').Page, name: string) =>
  typeTable(page)
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: TYPES.editType(name), exact: true }) });
const poojaRow = (page: import('@playwright/test').Page, name: string) =>
  page
    .getByRole('table', { name: H1.poojas })
    .getByRole('row')
    .filter({ has: page.getByRole('link', { name, exact: true }) });

type TypeDb = { name: string; name_ta: string | null; slug: string; sort_order: number; is_active: boolean; updated_by: string | null };
const typeDb = async (id: string) =>
  (await kitSql<TypeDb>('select name, name_ta, slug, sort_order, is_active, updated_by::text from public.pooja_types where id = $1', [id]))[0];
type PoojaDb = TypeDb & { pooja_type_id: string | null; description: string | null; image_path: string | null };
const poojaDb = async (id: string) =>
  (
    await kitSql<PoojaDb>(
      'select name, name_ta, slug, sort_order, is_active, updated_by::text, pooja_type_id::text, description, image_path from public.poojas where id = $1',
      [id],
    )
  )[0];

// ---------------------------------------------------------------------------------------------------------------
// Hosted-safe reads (fixture data only, GET only)
// ---------------------------------------------------------------------------------------------------------------
test.describe('fixture types and poojas (hosted-safe)', () => {
  test('AC-1 / Part B §13 the types page: intro, add form and every fixture type with its status', async ({ page }) => {
    const res = await page.goto(kitPaths.types);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('main').getByText(TYPES.intro, { exact: true })).toBeVisible();
    const form = page.getByRole('form', { name: TYPES.addAType });
    await expect(form.getByLabel(TYPES.typeName, { exact: true })).toBeVisible();
    await expect(form.getByRole('button', { name: TYPES.addType, exact: true })).toBeVisible();
    for (const t of POOJA_TYPES) {
      const row = typeRow(page, t.name);
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(t.isActive ? STATUS.active : STATUS.inactive);
      await expect(row.getByRole('button', { name: (t.isActive ? TYPES.deactivateType : TYPES.activateType)(t.name), exact: true })).toBeVisible();
    }
    // Homam groups Ganapathy Homam only among the fixture poojas
    await expect(typeRow(page, 'Homam')).toContainText(TYPES.poojasCount(1));
  });

  test('AC-2 / Part B §12 the poojas list: fixture poojas link to their edit page with kit counts and status', async ({ page }) => {
    const res = await page.goto(kitPaths.poojas);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('link', { name: POOJA.addPooja, exact: true })).toHaveAttribute('href', kitPaths.poojaNew);
    const g = poojaRow(page, POOJAS.ganapathy.name);
    await expect(g.getByRole('link', { name: POOJAS.ganapathy.name, exact: true })).toHaveAttribute('href', kitPaths.pooja(POOJAS.ganapathy.id));
    await expect(g.locator('[lang="ta"]')).toHaveText(POOJAS.ganapathy.nameTa);
    await expect(g).toContainText(POOJA.kitsCount(1, 1));
    await expect(g).toContainText(STATUS.active);
    // Varalakshmi: its only kit (C) is inactive; admin counts it
    await expect(poojaRow(page, POOJAS.varalakshmi.name)).toContainText(POOJA.kitsCount(1, 0));
    const off = poojaRow(page, POOJAS.inactive.name);
    await expect(off).toContainText(STATUS.inactive);
    await expect(off).toContainText(POOJA.noType);
  });

  test('Part B §12 the poojas list filters by status (GET form) and keeps the query in the URL', async ({ page }) => {
    await page.goto(`${kitPaths.poojas}?status=inactive`);
    await expect(poojaRow(page, POOJAS.inactive.name)).toHaveCount(1);
    await expect(poojaRow(page, POOJAS.ganapathy.name)).toHaveCount(0);
  });

  test('AC-2 / Part B §12 the Ganapathy edit page: prefilled form, "Manage pooja types", deactivate dialog names 1 active kit (cancel sends nothing)', async ({ page }) => {
    const res = await page.goto(kitPaths.pooja(POOJAS.ganapathy.id));
    expect(res?.status()).toBe(200);
    await expect(page.getByLabel(POOJA.poojaName, { exact: true })).toHaveValue(POOJAS.ganapathy.name);
    await expect(page.getByLabel(KIT.slug, { exact: true })).toHaveValue(POOJAS.ganapathy.slug);
    await expect(page.getByRole('link', { name: POOJA.manageTypes, exact: true })).toHaveAttribute('href', kitPaths.types);
    await expectNoActionCall(page, async () => {
      await page.getByRole('button', { name: POOJA.deactivatePooja, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: POOJA.deactivateTitle(POOJAS.ganapathy.name) });
      await expect(dialog).toContainText(POOJA.deactivateKits(1));
      await dialog.getByRole('button', { name: KIT.cancel, exact: true }).click();
      await expect(dialog).toBeHidden();
    });
    await expect(page.getByRole('button', { name: POOJA.deactivatePooja, exact: true })).toBeFocused();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// @writes (own scenario rows; local stack only)
// ---------------------------------------------------------------------------------------------------------------
test.describe('pooja types (@writes)', () => {
  let s: KitScenario;
  test.beforeEach(async () => {
    s = await seedKitScenario();
  });

  test('AC-1 add a type: slug follows the name, toast, one inactive row with updated_by = SA', W, async ({ page }) => {
    await page.goto(kitPaths.types);
    const form = page.getByRole('form', { name: TYPES.addAType });
    const name = `E2E4A ${s.runId} Added Type`;
    await form.getByLabel(TYPES.typeName, { exact: true }).fill(name);
    await form.getByLabel(KIT.tamilName, { exact: true }).fill('புதிய வகை');
    await expect(form.getByLabel(KIT.slug, { exact: true })).toHaveValue(`e2e4a-${s.runId}-added-type`);
    await form.getByLabel(KIT.displayOrder, { exact: true }).fill('9000');
    await form.getByRole('button', { name: TYPES.addType, exact: true }).click();
    await expect(page.getByText(TYPES.typeAdded(name), { exact: true })).toBeVisible();
    await expect(typeRow(page, name)).toContainText(STATUS.inactive);
    const rows = await kitSql<{ id: string }>('select id::text from public.pooja_types where name = $1', [name]);
    expect(rows).toHaveLength(1);
    expect(await typeDb(rows[0].id)).toMatchObject({ slug: `e2e4a-${s.runId}-added-type`, name_ta: 'புதிய வகை', sort_order: 9000, is_active: false, updated_by: s.saId });
  });

  test('AC-1 double click on "Add type" creates one row (idempotency key reused)', W, async ({ page }) => {
    await page.goto(kitPaths.types);
    const form = page.getByRole('form', { name: TYPES.addAType });
    const name = `E2E4A ${s.runId} Once Type`;
    await form.getByLabel(TYPES.typeName, { exact: true }).fill(name);
    await form.getByRole('button', { name: TYPES.addType, exact: true }).dblclick();
    await expect(page.getByText(TYPES.typeAdded(name), { exact: true })).toBeVisible();
    expect(await kitSql('select 1 from public.pooja_types where name = $1', [name])).toHaveLength(1);
  });

  test('AC-1 inline edit: Save updates the row and returns focus to its Edit button; no audit for a name edit', W, async ({ page }) => {
    const t = s.types.typeOn;
    await page.goto(kitPaths.types);
    await page.getByRole('button', { name: TYPES.editType(t.name), exact: true }).click();
    const form = page.getByRole('form', { name: TYPES.editType(t.name) });
    await expect(form.getByLabel(TYPES.typeName, { exact: true })).toBeFocused();
    const renamed = `${t.name} Renamed`;
    await form.getByLabel(TYPES.typeName, { exact: true }).fill(renamed);
    await form.getByRole('button', { name: TYPES.save, exact: true }).click();
    await expect(page.getByRole('button', { name: TYPES.editType(renamed), exact: true })).toBeFocused();
    expect(await typeDb(t.id)).toMatchObject({ name: renamed, slug: t.slug, is_active: true, updated_by: s.saId });
    expect((await kitAudit(t.id)).filter((a) => a.action.startsWith('pooja_type.'))).toEqual([]);
  });

  test('AC-1 inline edit Cancel sends nothing and returns focus to Edit', W, async ({ page }) => {
    const t = s.types.typeOn;
    await page.goto(kitPaths.types);
    await expectNoActionCall(page, async () => {
      await page.getByRole('button', { name: TYPES.editType(t.name), exact: true }).click();
      const form = page.getByRole('form', { name: TYPES.editType(t.name) });
      await form.getByLabel(TYPES.typeName, { exact: true }).fill('Not saved');
      await form.getByRole('button', { name: KIT.cancel, exact: true }).click();
    });
    await expect(page.getByRole('button', { name: TYPES.editType(t.name), exact: true })).toBeFocused();
    expect((await typeDb(t.id)).name).toBe(t.name);
  });

  test('AC-1 / FR-5 a stale inline edit → conflict alert in the form, the other admin\'s change kept', W, async ({ page }) => {
    const t = s.types.typeOn;
    await page.goto(kitPaths.types);
    await page.getByRole('button', { name: TYPES.editType(t.name), exact: true }).click();
    const theirs = `E2E4A ${s.runId} Their Type`;
    await touchRow('pooja_types', t.id, { column: 'name', value: theirs });
    const form = page.getByRole('form', { name: TYPES.editType(t.name) });
    await form.getByLabel(TYPES.typeName, { exact: true }).fill(`E2E4A ${s.runId} My Type`);
    await form.getByRole('button', { name: TYPES.save, exact: true }).click();
    await expect(form.getByRole('alert').filter({ hasText: CONFLICT_TYPE })).toBeVisible();
    await expect(form.getByLabel(TYPES.typeName, { exact: true })).toHaveValue(`E2E4A ${s.runId} My Type`);
    expect((await typeDb(t.id)).name).toBe(theirs);
  });

  test('AC-1 activate an inactive type: dialog, row Active, one pooja_type.activated audit by SA', W, async ({ page }) => {
    const t = s.types.typeOff;
    await page.goto(kitPaths.types);
    await page.getByRole('button', { name: TYPES.activateType(t.name), exact: true }).click();
    const dialog = page.getByRole('dialog', { name: TYPES.activateTitle(t.name) });
    await dialog.getByRole('button', { name: KIT.confirmActivate, exact: true }).click();
    await expect(typeRow(page, t.name)).toContainText(STATUS.active);
    expect((await typeDb(t.id)).is_active).toBe(true);
    const audit = (await kitAudit(t.id)).filter((a) => a.action.startsWith('pooja_type.'));
    expect(audit.map((a) => a.action)).toEqual(['pooja_type.activated']);
    expect(audit[0]).toMatchObject({ actor_id: s.saId, entity_type: 'pooja_types' }); // table name (§4.2 trigger: tg_table_name)
    expect(audit[0].details).toMatchObject({ source: 'app' });
  });

  test('AC-1 deactivate a type: the body counts its poojas; row Inactive; pooja_type.deactivated audit', W, async ({ page }) => {
    const t = s.types.typeOn;
    await page.goto(kitPaths.types);
    await page.getByRole('button', { name: TYPES.deactivateType(t.name), exact: true }).click();
    const dialog = page.getByRole('dialog', { name: TYPES.deactivateTitle(t.name) });
    await expect(dialog).toContainText(TYPES.deactivateBody(1));
    await dialog.getByRole('button', { name: KIT.confirmDeactivate, exact: true }).click();
    await expect(typeRow(page, t.name)).toContainText(STATUS.inactive);
    expect((await typeDb(t.id)).is_active).toBe(false);
    expect((await kitAudit(t.id)).map((a) => a.action)).toContain('pooja_type.deactivated');
  });
});

test.describe('poojas (@writes)', () => {
  let s: KitScenario;
  test.beforeEach(async () => {
    s = await seedKitScenario();
  });

  test('AC-2 create a pooja: inactive row with its type, redirect to the edit page, toast', W, async ({ page }) => {
    await page.goto(kitPaths.poojaNew);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.poojaNew);
    const name = `E2E4A ${s.runId} New Pooja`;
    await page.getByLabel(POOJA.poojaName, { exact: true }).fill(name);
    await expect(page.getByLabel(KIT.slug, { exact: true })).toHaveValue(`e2e4a-${s.runId}-new-pooja`);
    await expect(page.getByText(POOJA.slugHelper(`e2e4a-${s.runId}-new-pooja`))).toBeVisible();
    await page.getByLabel(POOJA.poojaType, { exact: true }).selectOption({ label: s.types.typeOn.name });
    await page.getByLabel(KIT.description, { exact: true }).fill('A fixture pooja for the e2e run.');
    await page.getByLabel(KIT.displayOrder, { exact: true }).fill('9000');
    await page.getByRole('button', { name: POOJA.createPooja, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/kits/poojas/(${UUID.source})$`));
    await expect(page.getByText(POOJA.created, { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    const id = new URL(page.url()).pathname.split('/').pop()!;
    expect(await poojaDb(id)).toMatchObject({
      name,
      slug: `e2e4a-${s.runId}-new-pooja`,
      pooja_type_id: s.types.typeOn.id,
      description: 'A fixture pooja for the e2e run.',
      sort_order: 9000,
      is_active: false,
      updated_by: s.saId,
    });
  });

  test('AC-2 a taken slug → field error, no row written', W, async ({ page }) => {
    await page.goto(kitPaths.poojaNew);
    const name = `E2E4A ${s.runId} Dup Pooja`;
    await page.getByLabel(POOJA.poojaName, { exact: true }).fill(name);
    await page.getByLabel(KIT.slug, { exact: true }).fill(s.poojas.poojaOn.slug);
    await page.getByRole('button', { name: POOJA.createPooja, exact: true }).click();
    await expect(page.getByLabel(KIT.slug, { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(POOJA.slugTaken, { exact: true })).toBeVisible();
    expect(await kitSql('select 1 from public.poojas where name = $1', [name])).toEqual([]);
  });

  test('AC-2 / FR-5 a stale pooja edit → conflict alert, the other admin\'s change kept', W, async ({ page }) => {
    const p = s.poojas.poojaOn;
    await page.goto(kitPaths.pooja(p.id));
    const theirs = `E2E4A ${s.runId} Their Pooja`;
    await touchRow('poojas', p.id, { column: 'name', value: theirs });
    await page.getByLabel(POOJA.poojaName, { exact: true }).fill(`E2E4A ${s.runId} My Pooja`);
    await page.getByRole('button', { name: KIT.saveChanges, exact: true }).click();
    const alert = page.getByRole('alert').filter({ hasText: CONFLICT_POOJA });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole('heading', { name: CONFLICT_POOJA })).toBeFocused();
    expect((await poojaDb(p.id)).name).toBe(theirs);
  });

  test('AC-2 activate a pooja with no kits: dialog warns kits are coming soon; row active; pooja.activated audit', W, async ({ page }) => {
    const p = s.poojas.poojaOff;
    await page.goto(kitPaths.pooja(p.id));
    await page.getByRole('button', { name: POOJA.activatePooja, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: POOJA.activateTitle(p.name) });
    await expect(dialog).toContainText(POOJA.activateNoKits);
    await dialog.getByRole('button', { name: KIT.confirmActivate, exact: true }).click();
    await expect(page.getByRole('button', { name: POOJA.deactivatePooja, exact: true })).toBeVisible();
    expect((await poojaDb(p.id)).is_active).toBe(true);
    const audit = (await kitAudit(p.id)).filter((a) => a.action.startsWith('pooja.'));
    expect(audit.map((a) => a.action)).toEqual(['pooja.activated']);
    expect(audit[0]).toMatchObject({ actor_id: s.saId, entity_type: 'poojas' }); // table name (§4.2 trigger: tg_table_name)
  });

  test('AC-2 deactivate a pooja linked to 2 active kits: the body says they stay on the shop; pooja.deactivated audit', W, async ({ page }) => {
    const p = s.poojas.poojaOn;
    await page.goto(kitPaths.pooja(p.id));
    await page.getByRole('button', { name: POOJA.deactivatePooja, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: POOJA.deactivateTitle(p.name) });
    await expect(dialog).toContainText(POOJA.deactivateKits(2));
    await dialog.getByRole('button', { name: KIT.confirmDeactivate, exact: true }).click();
    await expect(page.getByRole('button', { name: POOJA.activatePooja, exact: true })).toBeVisible();
    expect((await poojaDb(p.id)).is_active).toBe(false);
    expect((await kitAudit(p.id)).map((a) => a.action)).toContain('pooja.deactivated');
    // the kits stay active (Part B §12: "They stay on the shop without the pooja link")
    const kits = await kitSql<{ n: number }>('select count(*)::int as n from public.kits where pooja_id = $1 and is_active', [p.id]);
    expect(kits[0].n).toBe(2);
  });

  test('AC-2 pooja image: real upload to poojas/<id>/<imageId>.png, publicly readable', W, async ({ page }) => {
    const p = s.poojas.poojaOn;
    await page.goto(kitPaths.pooja(p.id));
    await expect(page.getByText(POOJA.imageLabel, { exact: true })).toBeVisible();
    await chooseImage(page, fixtureImage('ok-1200x900.png'));
    await page.getByRole('button', { name: /^(Upload image|Replace image)$/ }).click();
    await expect
      .poll(async () => (await poojaDb(p.id)).image_path, { timeout: 30_000 })
      .toMatch(new RegExp(`^poojas/${p.id}/${UUID.source}\\.png$`));
    expect(await objectStatus((await poojaDb(p.id)).image_path!)).toBe(200);
  });
});
