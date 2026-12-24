// 04a step 17 — kits list and kit page (spec Part A AC-3, AC-10 (a)–(d) on screen, AC-12 kit audit, FR-5; Part B §8,
// §9, §15, §18 UQ1; Part C §2.1 AC-3 / AC-10 rows; plan step 17, P5, P11, P12).
// Two halves:
//   * hosted-safe (no tag): GET-only reads of the fixture kits A, B, C (tests/fixtures/kits.ts) as the fixture store
//     admin; list rows are found through ?q= (never by position or totals: parallel @writes kits sort among them);
//     dialogs and the blocked "Activate kit" run under expectNoActionCall (spec Part C §1);
//   * @writes: everything that seeds (seedKitScenario: kits ready / dormant / blocked / live / live2, poojaOn) or
//     submits. Local stack only; the kit image upload uses real local Storage.
// Contracts fixed here for the builder (beyond tests/fixtures/admin-kits-copy.ts and the component test headers):
//   * /admin/kits list: a table with caption "Kits" (cards below 1024 px by CSS), one row per kit, the kit name the
//     row's one link; the GET search form's inputs "Search kits", "Pooja", "Status" and button "Search"; query
//     params q, pooja (a pooja id, or "none"), status (active | inactive).
//   * kit page: KitActivationPanel (h2 "Shop status"), the tiers list as <section aria-labelledby="tiers"> with
//     <h2 id="tiers">Tiers</h2> and one <li> per tier holding an <h3> (tierCard helper), then "Kit details" (the kit
//     form: "Save changes"; Select "Shown first" listing ACTIVE tiers by name) and the image section.
//   * after create the focused element is the "Add tier" control linking to /admin/kits/<id>/tiers/new.
//   * conflicts use the 03a ConflictAlert with entity "kit": heading "Someone else changed this kit".
import { expect, test, type Page } from '@playwright/test';
import { STATUS } from '../../tests/fixtures/admin-catalogue-copy';
import { H1, KIT, KIT_LIST, PRICE_CHECK_STATUS } from '../../tests/fixtures/admin-kits-copy';
import { KIT_A, KIT_B, KIT_C, POOJAS } from '../../tests/fixtures/kits';
import { storageStatePath } from '../../tests/fixtures/users';
import { expectNoActionCall, UUID } from '../helpers/admin-catalogue';
import { chooseImage, fixtureImage, objectStatus } from '../helpers/admin-images';
import { kitAudit, kitPaths, kitRow, kitSql, seedKitScenario, setTierActiveViaSql, tierCard, touchRow, type KitScenario } from '../helpers/admin-kits';

const W = { tag: ['@writes'] };
const CONFLICT_KIT = 'Someone else changed this kit';
const SLUG_TAKEN_KIT = 'Another kit already uses this web address. Try adding the pooja name, like varalakshmi-kit-standard.';

test.use({ storageState: storageStatePath('store_admin') });

const shopStatus = (page: Page) => page.getByRole('heading', { level: 2, name: KIT.shopStatus, exact: true });
const checklist = (page: Page) => page.getByRole('list', { name: KIT.checklist, exact: true });
const listUrl = (params: Record<string, string>) => `${kitPaths.kits}?${new URLSearchParams(params)}`;

type KitDb = { name: string; slug: string; pooja_id: string | null; is_active: boolean; default_tier_id: string | null; updated_by: string | null; image_path: string | null; sort_order: number };
const kitDb = async (id: string) =>
  (
    await kitSql<KitDb>(
      'select name, slug, pooja_id::text, is_active, default_tier_id::text, updated_by::text, image_path, sort_order from public.kits where id = $1',
      [id],
    )
  )[0];
const tierActive = async (id: string) => (await kitSql<{ is_active: boolean }>('select is_active from public.kit_tiers where id = $1', [id]))[0].is_active;

// ---------------------------------------------------------------------------------------------------------------
// Hosted-safe: the kits list
// ---------------------------------------------------------------------------------------------------------------
test.describe('kits list (hosted-safe)', () => {
  test('AC-3 / Part B §8 list shell: Add kit, search form, table caption and columns', async ({ page }) => {
    const res = await page.goto(kitPaths.kits);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.kits);
    await expect(page.getByRole('link', { name: KIT_LIST.addKit, exact: true })).toHaveAttribute('href', kitPaths.kitNew);
    await expect(page.getByLabel(KIT_LIST.searchKits, { exact: true })).toBeVisible();
    await expect(page.getByLabel(KIT_LIST.pooja, { exact: true })).toBeVisible();
    await expect(page.getByLabel(KIT_LIST.status, { exact: true })).toBeVisible();
    const table = page.getByRole('table', { name: KIT_LIST.caption });
    await expect(table).toHaveCount(1);
    if ((page.viewportSize()?.width ?? 1280) >= 1024) {
      for (const col of KIT_LIST.columns) await expect(table.getByRole('columnheader', { name: col, exact: true })).toBeVisible();
    }
  });

  test('AC-3 / AC-13 kit A row: link, Tamil name, pooja, "3 tiers (3 active)", ₹244 – ₹1,195, 1 tier needs attention, Active', async ({ page }) => {
    await page.goto(listUrl({ q: 'Ganapathy Homam Kit' }));
    const row = kitRow(page, KIT_A.name);
    await expect(row.getByRole('link', { name: KIT_A.name, exact: true })).toHaveAttribute('href', kitPaths.kit(KIT_A.id));
    await expect(row.locator('[lang="ta"]')).toHaveText(KIT_A.nameTa);
    await expect(row).toContainText(POOJAS.ganapathy.name);
    await expect(row).toContainText(KIT_LIST.tiers(3, 3));
    await expect(row).toContainText(KIT_LIST.priceRange('₹244', '₹1,195'));
    await expect(row).toContainText(KIT_LIST.attention(1));
    await expect(row).toContainText(STATUS.active);
    // Part B §8: the 48 px thumbnail is decorative (alt=""), so it has role presentation and getByRole('img') cannot
    // see it; find the <img> element itself and pin the empty alt.
    const thumb = row.locator('img');
    await expect(thumb).toHaveCount(1);
    await expect(thumb).toHaveAttribute('alt', '');
  });

  test('AC-3 kit B row: one price, the inactive pooja named, 1 tier needs attention', async ({ page }) => {
    await page.goto(listUrl({ q: 'Navagraha' }));
    const row = kitRow(page, KIT_B.name);
    await expect(row).toContainText(KIT_LIST.tiers(1, 1));
    await expect(row).toContainText('₹499');
    await expect(row).not.toContainText('₹499 –');
    await expect(row).toContainText(POOJAS.inactive.name);
    await expect(row).toContainText(KIT_LIST.attention(1));
  });

  test('AC-3 kit C row: "2 tiers (0 active)", priced tiers only (₹300), Inactive', async ({ page }) => {
    await page.goto(listUrl({ q: 'Fixture Inactive Kit' }));
    const row = kitRow(page, KIT_C.name);
    await expect(row).toContainText(KIT_LIST.tiers(2, 0));
    await expect(row).toContainText('₹300');
    await expect(row).toContainText(KIT_LIST.attention(1));
    await expect(row).toContainText(STATUS.inactive);
  });

  test('Part B §8 status filter: Inactive lists kit C, not kit A; Active lists kit A, not kit C', async ({ page }) => {
    // Each fixture kit is searched by its own full name: a broad q (e.g. "Kit") also matches every "E2E4A … Kit"
    // left by parallel @writes specs, which sort before "Fixture…" and push kit C off page 1 (25 rows).
    await page.goto(listUrl({ status: 'inactive', q: KIT_C.name }));
    await expect(kitRow(page, KIT_C.name)).toHaveCount(1);
    await expect(page.getByLabel(KIT_LIST.status, { exact: true })).toHaveValue('inactive');
    await page.goto(listUrl({ status: 'inactive', q: KIT_A.name }));
    await expect(page.getByRole('heading', { name: KIT_LIST.noMatchTitle })).toBeVisible();
    await expect(kitRow(page, KIT_A.name)).toHaveCount(0);
    // the same searches without the inactive filter find both, so the filter (not the search) removed kit A
    await page.goto(listUrl({ status: 'active', q: KIT_A.name }));
    await expect(kitRow(page, KIT_A.name)).toHaveCount(1);
    await expect(page.getByLabel(KIT_LIST.status, { exact: true })).toHaveValue('active');
    await page.goto(listUrl({ status: 'active', q: KIT_C.name }));
    await expect(kitRow(page, KIT_C.name)).toHaveCount(0);
  });

  test('Part B §8 pooja filter from the form: Ganapathy Homam keeps kit A only; inactive poojas say "(inactive)"', async ({ page }) => {
    await page.goto(kitPaths.kits);
    const select = page.getByLabel(KIT_LIST.pooja, { exact: true });
    await expect(select.locator('option', { hasText: KIT_LIST.inactiveOption(POOJAS.inactive.name) })).toHaveCount(1);
    await expect(select.locator('option', { hasText: KIT_LIST.noPooja })).toHaveCount(1);
    await expectNoActionCall(page, async () => {
      await select.selectOption({ label: POOJAS.ganapathy.name });
      await page.getByRole('button', { name: KIT_LIST.search, exact: true }).click();
      await expect(page).toHaveURL((u) => u.searchParams.get('pooja') === POOJAS.ganapathy.id);
    });
    await expect(kitRow(page, KIT_A.name)).toHaveCount(1);
    await expect(kitRow(page, KIT_B.name)).toHaveCount(0);
  });

  test('Part B §8 no match: "No kits match" with a way to clear the filters', async ({ page }) => {
    await page.goto(listUrl({ q: 'zz-no-such-kit-e2e' }));
    await expect(page.getByRole('heading', { name: KIT_LIST.noMatchTitle })).toBeVisible();
    await expect(page.getByText(KIT_LIST.noMatchText, { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: KIT_LIST.clearFilters, exact: true })).toHaveAttribute('href', kitPaths.kits);
    await expect(page.getByRole('table', { name: KIT_LIST.caption })).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Hosted-safe: the kit page
// ---------------------------------------------------------------------------------------------------------------
test.describe('kit page (hosted-safe)', () => {
  test('Part B §9 kit A header: h1, Active, "Live on the shop", sections in order', async ({ page }) => {
    const res = await page.goto(kitPaths.kit(KIT_A.id));
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(KIT_A.name);
    await expect(page.getByText(KIT.live, { exact: true }).first()).toBeVisible();
    const h2s = (await page.getByRole('heading', { level: 2 }).allTextContents()).map((t) => t.trim());
    const order = [KIT.shopStatus, KIT.tiersHeading, KIT.detailsHeading].map((h) => h2s.indexOf(h));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    await expect(page.locator('h2#tiers')).toHaveText(KIT.tiersHeading);
  });

  test('Part B §9 kit A tiers list: badges, price and mode, line counts, stock, price check, Edit links', async ({ page }) => {
    await page.goto(kitPaths.kit(KIT_A.id));
    const basic = tierCard(page, 'Basic');
    await expect(basic).toContainText(KIT.priceNone('₹244'));
    await expect(basic).toContainText(KIT.lineCounts(4, 0));
    await expect(basic).toContainText(PRICE_CHECK_STATUS.ok);
    await expect(basic).not.toContainText(KIT.shownFirst);
    await expect(basic.getByRole('link', { name: KIT.editTier('Basic'), exact: true })).toHaveAttribute('href', kitPaths.tier(KIT_A.id, KIT_A.tiers[0].id));

    const standard = tierCard(page, 'Standard');
    await expect(standard).toContainText(KIT.shownFirst);
    await expect(standard).toContainText(KIT.popular);
    await expect(standard).toContainText(KIT.pricePercent('₹716', '10'));
    await expect(standard).toContainText(KIT.lineCounts(12, 2));
    await expect(standard).toContainText(KIT.canMake(30));
    await expect(standard).toContainText(STATUS.active);

    const complete = tierCard(page, 'Complete');
    await expect(complete).toContainText(KIT.pricePercent('₹1,195', '20'));
    await expect(complete).toContainText(PRICE_CHECK_STATUS.discount_over_limit('15'));

    const tiers = page.getByRole('region', { name: KIT.tiersHeading, exact: true });
    await expect(tiers.getByRole('heading', { level: 3 })).toHaveText(['Basic', 'Standard', 'Complete']);
    await expect(tiers.getByRole('link', { name: KIT.addTier, exact: true })).toHaveAttribute('href', kitPaths.tierNew(KIT_A.id));
    await expect(tiers.getByRole('link', { name: KIT.addTierCopying('Complete'), exact: true })).toHaveAttribute(
      'href',
      kitPaths.tierNew(KIT_A.id, KIT_A.tiers[2].id),
    );
  });

  test('AC-10 / Part B §9 kit A checklist and Deactivate dialog (pooja named); Cancel sends nothing, focus back', async ({ page }) => {
    await page.goto(kitPaths.kit(KIT_A.id));
    const list = checklist(page);
    await expect(list.getByRole('listitem')).toHaveText([
      KIT.tierMet,
      new RegExp(`^${KIT.priceNotMet(1)}`),
      KIT.stockMet,
      KIT.imageMet,
      KIT.poojaMet(POOJAS.ganapathy.name),
    ]);
    await expect(list.getByRole('link', { name: KIT.seePriceCheck, exact: true })).toHaveAttribute('href', kitPaths.priceCheck);
    await expectNoActionCall(page, async () => {
      await page.getByRole('button', { name: KIT.deactivateKit, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: KIT.deactivateTitle(KIT_A.name) });
      await expect(dialog).toContainText(KIT.deactivateBody);
      await expect(dialog).toContainText(KIT.deactivateAlso(POOJAS.ganapathy.name));
      await dialog.getByRole('button', { name: KIT.cancel, exact: true }).click();
      await expect(dialog).toBeHidden();
    });
    await expect(page.getByRole('button', { name: KIT.deactivateKit, exact: true })).toBeFocused();
  });

  test('Part B §9 kit B: pooja inactive warning; the Deactivate dialog names no pooja page', async ({ page }) => {
    await page.goto(kitPaths.kit(KIT_B.id));
    await expect(checklist(page)).toContainText(KIT.poojaNotMet(POOJAS.inactive.name));
    await expectNoActionCall(page, async () => {
      await page.getByRole('button', { name: KIT.deactivateKit, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: KIT.deactivateTitle(KIT_B.name) });
      await expect(dialog).toContainText(KIT.deactivateBody);
      await expect(dialog).not.toContainText('It is also removed from the home page');
      await dialog.getByRole('button', { name: KIT.cancel, exact: true }).click();
    });
  });

  test('AC-10 (c) kit C: "Hidden: kit is inactive", tier check not met; Activate shows the blocker, no dialog, no action', async ({ page }) => {
    await page.goto(kitPaths.kit(KIT_C.id));
    await expect(page.getByText(KIT.hiddenInactive, { exact: true }).first()).toBeVisible();
    const list = checklist(page);
    await expect(list).toContainText(KIT.tierNotMet);
    await expect(list).toContainText(KIT.stockNotMet);
    await expect(list).toContainText(KIT.imageNotMet);
    await expect(list).toContainText(KIT.poojaMet(POOJAS.varalakshmi.name));
    await expect(list.getByRole('link', { name: KIT.goToTiers, exact: true })).toHaveAttribute('href', '#tiers');
    await expectNoActionCall(page, async () => {
      const button = page.getByRole('button', { name: KIT.activateKit, exact: true });
      await expect(button).toBeEnabled();
      await button.click();
      await expect(page.getByRole('alert').filter({ hasText: KIT.blocker })).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
    await expect(list.getByRole('link', { name: KIT.goToTiers, exact: true })).toBeFocused();
    // Draft has no lines: "Not priced yet"; Over MRP: "Above MRP total"
    await expect(tierCard(page, 'Draft')).toContainText(PRICE_CHECK_STATUS.notPriced);
    await expect(tierCard(page, 'Over MRP')).toContainText(PRICE_CHECK_STATUS.above_mrp_total);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// @writes: create, edit, conflicts, activation
// ---------------------------------------------------------------------------------------------------------------
test.describe('kits (@writes)', () => {
  let s: KitScenario;
  test.beforeEach(async () => {
    s = await seedKitScenario();
  });

  test('AC-3 create a kit: inactive row with its pooja, redirect, toast, focus on "Add tier"', W, async ({ page }) => {
    await page.goto(kitPaths.kitNew);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1.kitNew);
    const name = `E2E4A ${s.runId} New Kit`;
    await page.getByLabel(KIT.kitName, { exact: true }).fill(name);
    await expect(page.getByLabel(KIT.slug, { exact: true })).toHaveValue(`e2e4a-${s.runId}-new-kit`);
    await expect(page.getByText(KIT.slugHelper(`e2e4a-${s.runId}-new-kit`))).toBeVisible();
    const pooja = page.getByLabel(KIT.poojaOptional, { exact: true });
    await expect(pooja.locator('option').first()).toHaveText(KIT.none);
    await pooja.selectOption({ label: s.poojas.poojaOn.name });
    await page.getByLabel(KIT.displayOrder, { exact: true }).fill('9000');
    await page.getByRole('button', { name: KIT.createKit, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/kits/(${UUID.source})$`));
    await expect(page.getByText(KIT.created, { exact: true })).toBeVisible();
    const id = new URL(page.url()).pathname.split('/').pop()!;
    const focused = page.locator(':focus');
    await expect(focused).toHaveText(KIT.addTier);
    await expect(focused).toHaveAttribute('href', kitPaths.tierNew(id));
    expect(await kitDb(id)).toMatchObject({
      name,
      slug: `e2e4a-${s.runId}-new-kit`,
      pooja_id: s.poojas.poojaOn.id,
      is_active: false,
      default_tier_id: null,
      sort_order: 9000,
      updated_by: s.saId,
    });
    await expect(page.getByText(KIT.noTiers, { exact: true })).toBeVisible();
  });

  test('AC-3 a blank name is refused on the field, nothing written', W, async ({ page }) => {
    await page.goto(kitPaths.kitNew);
    await page.getByLabel(KIT.slug, { exact: true }).fill(`e2e4a-${s.runId}-blank`);
    await page.getByRole('button', { name: KIT.createKit, exact: true }).click();
    await expect(page.getByLabel(KIT.kitName, { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(KIT.enterName, { exact: true })).toBeVisible();
    expect(await kitSql('select 1 from public.kits where slug = $1', [`e2e4a-${s.runId}-blank`])).toEqual([]);
  });

  test('AC-3 a taken slug → field error, no row written', W, async ({ page }) => {
    await page.goto(kitPaths.kitNew);
    const name = `E2E4A ${s.runId} Dup Kit`;
    await page.getByLabel(KIT.kitName, { exact: true }).fill(name);
    await page.getByLabel(KIT.slug, { exact: true }).fill(s.kits.live.slug);
    await page.getByRole('button', { name: KIT.createKit, exact: true }).click();
    await expect(page.getByLabel(KIT.slug, { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(SLUG_TAKEN_KIT, { exact: true })).toBeVisible();
    expect(await kitSql('select 1 from public.kits where name = $1', [name])).toEqual([]);
  });

  test('AC-3 / FR-5 a stale kit edit → conflict alert focused, the other admin\'s change kept', W, async ({ page }) => {
    const k = s.kits.ready;
    await page.goto(kitPaths.kit(k.id));
    const theirs = `E2E4A ${s.runId} Their Kit`;
    await touchRow('kits', k.id, { column: 'name', value: theirs });
    await page.getByLabel(KIT.kitName, { exact: true }).fill(`E2E4A ${s.runId} My Kit`);
    await page.getByRole('button', { name: KIT.saveChanges, exact: true }).click();
    const alert = page.getByRole('alert').filter({ hasText: CONFLICT_KIT });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole('heading', { name: CONFLICT_KIT })).toBeFocused();
    expect((await kitDb(k.id)).name).toBe(theirs);
  });

  test('AC-3 / AC-12 "Shown first" lists active tiers only; changing it writes one kit.updated audit {old,new}', W, async ({ page }) => {
    const k = s.kits.dormant;
    const one = k.tiers.one;
    const two = k.tiers.two;
    const t1 = (await kitSql<{ u: string }>('select updated_at::text as u from public.kit_tiers where id = $1', [one.id]))[0].u;
    await setTierActiveViaSql(one.id, true, t1);
    const t2 = (await kitSql<{ u: string }>('select updated_at::text as u from public.kit_tiers where id = $1', [two.id]))[0].u;
    await setTierActiveViaSql(two.id, true, t2);
    expect((await kitDb(k.id)).default_tier_id).toBe(one.id);

    await page.goto(kitPaths.kit(k.id));
    const shownFirst = page.getByLabel(KIT.shownFirst, { exact: true });
    await expect(shownFirst.locator('option')).toHaveText([one.name, two.name]);
    await shownFirst.selectOption({ label: two.name });
    await page.getByRole('button', { name: KIT.saveChanges, exact: true }).click();
    await expect.poll(async () => (await kitDb(k.id)).default_tier_id).toBe(two.id);
    const updates = (await kitAudit(k.id)).filter((a) => a.action === 'kit.updated');
    expect(updates.at(-1)?.actor_id).toBe(s.saId);
    expect(JSON.stringify(updates.at(-1)?.details)).toContain(two.id);
    await expect(tierCard(page, two.name)).toContainText(KIT.shownFirst);
  });

  test('AC-10 / P5 "Also activate 2 tiers" (ticked): both tiers and the kit go live; toast; focus on "Shop status"; kit.activated audit', W, async ({ page }) => {
    const k = s.kits.dormant;
    await page.goto(kitPaths.kit(k.id));
    await page.getByRole('button', { name: KIT.activateKit, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: KIT.activateTitle(k.name) });
    await expect(dialog).toContainText(KIT.activateBody);
    const box = dialog.getByRole('checkbox', { name: KIT.alsoActivate(2), exact: true });
    await expect(box).toBeChecked();
    await dialog.getByRole('button', { name: KIT.confirmActivate, exact: true }).click();
    await expect(page.getByText(KIT.activated(k.name), { exact: true })).toBeVisible();
    await expect(shopStatus(page)).toBeFocused();
    await expect(page.getByText(KIT.live, { exact: true }).first()).toBeVisible();
    const row = await kitDb(k.id);
    expect(row).toMatchObject({ is_active: true, default_tier_id: k.tiers.one.id });
    expect(await tierActive(k.tiers.one.id)).toBe(true);
    expect(await tierActive(k.tiers.two.id)).toBe(true);
    expect((await kitAudit(k.id)).map((a) => a.action)).toContain('kit.activated');
    await expect(tierCard(page, k.tiers.two.name)).toContainText(STATUS.active);
  });

  test('AC-10 / P5 unticked "Also activate 1 tier": the kit goes live, the eligible tier stays inactive', W, async ({ page }) => {
    const k = s.kits.ready;
    await page.goto(kitPaths.kit(k.id));
    await page.getByRole('button', { name: KIT.activateKit, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: KIT.activateTitle(k.name) });
    // Ready kit warns: no image
    await expect(dialog).toContainText(KIT.imageNotMet);
    const box = dialog.getByRole('checkbox', { name: KIT.alsoActivate(1), exact: true });
    await box.uncheck();
    await dialog.getByRole('button', { name: KIT.confirmActivate, exact: true }).click();
    await expect(page.getByText(KIT.activated(k.name), { exact: true })).toBeVisible();
    expect((await kitDb(k.id)).is_active).toBe(true);
    expect(await tierActive(k.tiers.standard.id)).toBe(false);
    expect(await tierActive(k.tiers.draft.id)).toBe(false);
  });

  test('AC-10 / P5 a tier refused during "Also activate" (stale token): "changed" message names it, the kit stays inactive', W, async ({ page }) => {
    const k = s.kits.dormant;
    await page.goto(kitPaths.kit(k.id));
    await touchRow('kit_tiers', k.tiers.two.id);
    await page.getByRole('button', { name: KIT.activateKit, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: KIT.activateTitle(k.name) });
    await dialog.getByRole('button', { name: KIT.confirmActivate, exact: true }).click();
    // review 2026-12-24: a stale tier token (CONFLICT) reads as "changed", not the generic "couldn't be activated"
    const alert = page.getByRole('alert').filter({ hasText: KIT.tierChanged(k.tiers.two.name) });
    await expect(alert).toBeVisible();
    await expect(alert.locator(':focus')).toHaveCount(1);
    // Not one transaction (spec C9): One was activated before Two was refused; the kit was never activated.
    expect((await kitDb(k.id)).is_active).toBe(false);
    expect(await tierActive(k.tiers.one.id)).toBe(true);
    expect(await tierActive(k.tiers.two.id)).toBe(false);
    expect((await kitAudit(k.id)).map((a) => a.action)).not.toContain('kit.activated');
  });

  test('AC-10 (c) blocked kit (draft tier only): blocker alert, no dialog, nothing written', W, async ({ page }) => {
    const k = s.kits.blocked;
    await page.goto(kitPaths.kit(k.id));
    await expectNoActionCall(page, async () => {
      await page.getByRole('button', { name: KIT.activateKit, exact: true }).click();
      await expect(page.getByRole('alert').filter({ hasText: KIT.blocker })).toBeVisible();
    });
    expect((await kitDb(k.id)).is_active).toBe(false);
  });

  test('AC-10 deactivate a live kit: dialog names its pooja; kit inactive; "Hidden: kit is inactive"; kit.deactivated audit', W, async ({ page }) => {
    const k = s.kits.live;
    await page.goto(kitPaths.kit(k.id));
    await page.getByRole('button', { name: KIT.deactivateKit, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: KIT.deactivateTitle(k.name) });
    await expect(dialog).toContainText(KIT.deactivateAlso(s.poojas.poojaOn.name));
    await dialog.getByRole('button', { name: KIT.confirmDeactivate, exact: true }).click();
    await expect(page.getByText(KIT.hiddenInactive, { exact: true }).first()).toBeVisible();
    await expect(shopStatus(page)).toBeFocused();
    expect((await kitDb(k.id)).is_active).toBe(false);
    // the tier keeps its state; only the kit changed
    expect(await tierActive(k.tiers.main.id)).toBe(true);
    const audit = (await kitAudit(k.id)).filter((a) => a.action === 'kit.deactivated');
    expect(audit).toHaveLength(1);
    // entity_type is the table name (approved §4.2 trigger: tg_table_name); the action carries the singular name
    expect(audit[0]).toMatchObject({ actor_id: s.saId, entity_type: 'kits' });
  });

  test('AC-3 kit image: real upload to kits/<id>/<imageId>.png, publicly readable; the checklist then says "Has an image"', W, async ({ page }) => {
    const k = s.kits.ready;
    await page.goto(kitPaths.kit(k.id));
    await expect(page.getByText(KIT.kitImage, { exact: true })).toBeVisible();
    await chooseImage(page, fixtureImage('ok-1200x900.png'));
    await page.getByRole('button', { name: /^(Upload image|Replace image)$/ }).click();
    await expect
      .poll(async () => (await kitDb(k.id)).image_path, { timeout: 30_000 })
      .toMatch(new RegExp(`^kits/${k.id}/${UUID.source}\\.png$`));
    expect(await objectStatus((await kitDb(k.id)).image_path!)).toBe(200);
    await page.reload();
    await expect(checklist(page)).toContainText(KIT.imageMet);
  });
});
