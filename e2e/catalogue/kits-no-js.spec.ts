// 04a step 24 — A11Y-8 storefront part (spec Part B §7.5 "Without JS", §17 A11Y-8; Part C row A11Y-8 "kits-no-js.spec.ts
// (storefront hosted-safe)"): with JavaScript disabled, a type chip, opening a kit, choosing a tier and pressing
// "Show this kit" render the right content (links and a GET form). Read-only on the fixture kits: hosted-safe,
// untagged, both projects. The tier-editor half of A11Y-8 is @writes and lives in e2e/admin/kits-tier-editor.spec.ts.
// Builder contract: TierChooser is a <form method="get"> with radios named "tier" and a <noscript> submit button
// "Show this kit" (tests/unit/components/kits/tier-chooser.test.tsx); the kit page reads ?tier= on the server.
// Note for the tag guard (tests/unit/ci/smoke-tags-kits.test.ts): pressing "Show this kit" submits a GET form, which
// reads only; the button is located and clicked in two statements so it is not counted as a write.
import { expect, test, type Page } from '@playwright/test';
import { KIT_A, POOJAS } from '../../tests/fixtures/kits';
import { K } from '../../tests/fixtures/kits-copy';
import { kitCardSlugs, poojaCardSlugs } from '../helpers/kits-storefront';

test.use({ javaScriptEnabled: false });

const main = (page: Page) => page.getByRole('main');

test('A11Y-8 a pooja type chip filters the list without JavaScript', async ({ page }) => {
  await page.goto('/poojas');
  await page.getByRole('navigation', { name: K.poojaTypes }).getByRole('link', { name: 'Vratam', exact: true }).click();
  await expect(page).toHaveURL((u) => u.pathname === '/poojas' && u.searchParams.get('type') === 'vratam');
  const slugs = await poojaCardSlugs(main(page));
  expect(slugs).toContain(POOJAS.varalakshmi.slug);
  expect(slugs).not.toContain(POOJAS.ganapathy.slug);
});

test('A11Y-8 open a kit from /kits, choose Complete and press "Show this kit": the Complete tier renders', async ({ page }) => {
  await page.goto('/kits');
  expect(await kitCardSlugs(main(page))).toContain(KIT_A.slug);
  await main(page).locator(`a[href="/kits/${KIT_A.slug}"]`).first().click();
  await expect(page).toHaveURL((u) => u.pathname === `/kits/${KIT_A.slug}`);
  await expect(page.getByRole('radio', { name: /^Standard/ })).toBeChecked();
  await page.getByRole('radio', { name: /^Complete/ }).check();
  const show = page.getByRole('button', { name: K.showThisKit });
  await expect(show).toBeVisible();
  await show.click();
  await expect(page).toHaveURL((u) => u.pathname === `/kits/${KIT_A.slug}` && u.searchParams.get('tier') === 'complete');
  await expect(page.getByRole('radio', { name: /^Complete/ })).toBeChecked();
  const t = (await main(page).innerText()).replace(/\s+/g, ' ');
  expect(t).toContain('₹1,195');
  expect(t).toContain(K.tierOutOfStock);
});

test('A11Y-8 without JavaScript the kit page still shows price, contents and extras (plain HTML)', async ({ page }) => {
  await page.goto(`/kits/${KIT_A.slug}?tier=standard`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(KIT_A.name);
  await expect(page.getByRole('heading', { level: 2, name: K.whatsInTheKit })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: K.optionalExtras })).toBeVisible();
  await expect(main(page)).toContainText('₹716');
});
