// Admin shell (plan step 12; Part B §6, §8, §9; C2; A11Y-12/13/15/16 for admin screens).
// Hosted-safe: GET only, shared fixture sessions from global setup.
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { FIXTURE_USERS, localPart, storageStatePath } from '../../tests/fixtures/users';
import { allowedPaths, SECTION_OF } from '../helpers/role-matrix';

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024;
// 04a Part C §6 #3 (Raja approved this test change, S7 2026-12-23 20:22 UTC): Poojas & kits is a live section, no longer Coming soon.
const COMING_SOON = ['/admin/orders', '/admin/priests', '/admin/bookings'];
// 03a D5 (Raja approved this test change, 2026-12-22): Catalogue and Inventory are live sections, no longer Coming soon.
const LIVE_03A = ['/admin/catalogue', '/admin/inventory', '/admin/kits'];
const label = (path: string) => messages.admin.sections[SECTION_OF[path]];

/** Opens the Admin nav (drawer below 1024 px) and returns it. */
async function adminNav(page: Page) {
  if (isMobile(page)) await page.getByRole('button', { name: messages.header.menu, exact: true }).click();
  const nav = page.getByRole('navigation', { name: messages.admin.navLabel });
  await expect(nav).toBeVisible();
  return nav;
}

async function overflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test.describe('as store_admin', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('Part B §6 dashboard: welcome with the email local part, role badges and the empty state', async ({ page }) => {
    const res = await page.goto('/admin');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(localPart(FIXTURE_USERS.store_admin.email));
    const main = page.getByRole('main');
    await expect(main.getByText(messages.staff.roles.store_admin, { exact: true })).toBeVisible();
    await expect(main.getByText(messages.admin.dashboardEmpty)).toBeVisible();
    await expect(page).toHaveTitle(`${messages.admin.sections.dashboard} · Sannidhi`);
  });

  for (const path of COMING_SOON) {
    test(`Part B §6 / C2 ${path}: h1 "${label(path)}", a Coming soon badge and a unique title`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(label(path));
      await expect(page.getByRole('main').getByText(messages.common.comingSoon, { exact: true })).toBeVisible();
      await expect(page).toHaveTitle(`${label(path)} · Sannidhi`);
    });
  }

  for (const path of LIVE_03A) {
    test(`AC-41 / D5 ${path}: h1 "${label(path)}", title "${label(path)} · Sannidhi" and no Coming soon badge`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(label(path));
      await expect(page).toHaveTitle(`${label(path)} · Sannidhi`);
      await expect(page.getByRole('main').getByText(messages.common.comingSoon, { exact: true })).toHaveCount(0);
    });
  }

  test('AC-12 at this viewport the Admin nav lists all 8 sections (drawer below 1024 px)', async ({ page }) => {
    await page.goto('/admin');
    const nav = await adminNav(page);
    for (const path of allowedPaths('store_admin')) {
      await expect(nav.getByRole('link', { name: label(path) })).toHaveAttribute('href', path);
    }
  });

  test('Part B §6 the current section is marked aria-current="page", others are not', async ({ page }) => {
    await page.goto('/admin/orders');
    const nav = await adminNav(page);
    await expect(nav.getByRole('link', { name: label('/admin/orders') })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: label('/admin/kits') })).not.toHaveAttribute('aria-current', 'page');
  });

  test('Part B §6 "Back to store" goes to /', async ({ page }) => {
    await page.goto('/admin');
    if (isMobile(page)) await adminNav(page);
    await page.getByRole('link', { name: messages.admin.backToStore }).click();
    await expect(page).toHaveURL((u) => u.pathname === '/');
  });

  test('Part B §9 an unknown /admin path: 404 inside the admin shell with "Go to admin dashboard"', async ({ page }) => {
    const res = await page.goto('/admin/does-not-exist-e2e');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.notFound.title);
    await expect(page.getByRole('main').getByRole('link', { name: messages.accessDenied.adminAction })).toHaveAttribute('href', '/admin');
  });

  test('A11Y-15 /admin: one h1, one main, named Admin nav, skip link first', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('main')).toHaveCount(1);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: messages.common.skipToContent })).toBeFocused();
    await adminNav(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('A11Y-16 admin screens have unique "<Screen> · Sannidhi" titles', async ({ page }) => {
    const titles: string[] = [];
    for (const path of ['/admin', '/admin/kits', ...COMING_SOON]) {
      await page.goto(path);
      titles.push(await page.title());
    }
    for (const t of titles) expect(t).toMatch(/^.+ · Sannidhi$/);
    expect(new Set(titles).size).toBe(titles.length);
  });

  for (const path of ['/admin', '/admin/kits']) {
    test(`A11Y-13 ${path}: no horizontal scroll at this viewport`, async ({ page }) => {
      await page.goto(path);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('as inventory_operator', () => {
  test.use({ storageState: storageStatePath('inventory_operator') });

  test('Part B §6 dashboard shows the Inventory operator badge', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByRole('main').getByText(messages.staff.roles.inventory_operator, { exact: true })).toBeVisible();
  });

  test('Part B §8 staff without the section role: Access denied offers the admin dashboard', async ({ page }) => {
    const res = await page.goto('/admin/staff');
    expect(res?.status()).toBe(403);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.accessDenied.title);
    await expect(page.getByRole('main').getByText(messages.accessDenied.text)).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: messages.accessDenied.adminAction })).toHaveAttribute('href', '/admin');
  });
});

test.describe('as customer', () => {
  test.use({ storageState: storageStatePath('customer') });

  test('AC-11 / Part B §8 Access denied: 403, storefront header, store-home action only', async ({ page }) => {
    const res = await page.goto('/admin');
    expect(res?.status()).toBe(403);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.accessDenied.title);
    await expect(page.getByRole('banner').getByRole('link', { name: messages.brand.homeLinkLabel })).toBeVisible();
    const main = page.getByRole('main');
    await expect(main.getByText(messages.accessDenied.text)).toBeVisible();
    await expect(main.getByRole('link', { name: messages.accessDenied.homeAction })).toHaveAttribute('href', '/');
    await expect(main.getByRole('link', { name: messages.accessDenied.adminAction })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: messages.admin.navLabel })).toHaveCount(0);
    await expect(page).toHaveTitle(`${messages.accessDenied.metaTitle} · Sannidhi`);
  });

  test('A11Y-13 Access denied: no horizontal scroll at this viewport', async ({ page }) => {
    await page.goto('/admin/kits');
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
});
