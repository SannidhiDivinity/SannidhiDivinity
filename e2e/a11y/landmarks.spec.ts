// A11Y-15 (landmarks & headings) and A11Y-16 (language & title) — anonymous screens.
// Step 4: `/` and the 404 page. Step 11 adds sign-in (storefront header + footer around the sign-in card).
// Admin and access-denied screens are covered in e2e/admin/admin-shell.spec.ts (step 12); step 15 adds
// the Staff & roles page here.
// Read-only (GET), safe on hosted dev/staging.
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { storageStatePath } from '../../tests/fixtures/users';

const MISSING = '/this-page-does-not-exist-e2e';
const ANON_SCREENS = [
  { name: 'home', path: '/', h1: messages.home.heroTitle, status: 200 },
  { name: '404', path: MISSING, h1: messages.notFound.title, status: 404 },
  { name: 'sign-in', path: '/sign-in', h1: messages.signIn.emailHeading, status: 200 },
];

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024;

async function openMainNav(page: Page) {
  if (isMobile(page)) {
    await page.getByRole('button', { name: messages.header.menu }).click();
  }
  const nav = page.getByRole('navigation', { name: messages.header.mainNavLabel });
  await expect(nav).toBeVisible();
  return nav;
}

for (const screen of ANON_SCREENS) {
  test.describe(`${screen.name} (${screen.path})`, () => {
    test(`A11Y-15 ${screen.name}: HTTP ${screen.status}, one h1, one main, a banner header`, async ({ page }) => {
      const res = await page.goto(screen.path);
      expect(res?.status()).toBe(screen.status);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(screen.h1);
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByRole('banner')).toHaveCount(1);
      await expect(page.getByRole('contentinfo')).toHaveCount(1);
    });

    test(`A11Y-15 ${screen.name}: a nav named "Main" is reachable at this width`, async ({ page }) => {
      await page.goto(screen.path);
      const nav = await openMainNav(page);
      await expect(nav.getByRole('link', { name: messages.nav.home })).toBeVisible();
    });

    test(`A11Y-15 ${screen.name}: "Skip to content" is the first focusable element and moves focus to main`, async ({ page }) => {
      await page.goto(screen.path);
      await page.keyboard.press('Tab');
      const skip = page.getByRole('link', { name: messages.common.skipToContent });
      await expect(skip).toBeFocused();
      await expect(skip).toBeVisible(); // visible when focused
      await page.keyboard.press('Enter');
      const focusInMain = await page.evaluate(() => {
        const main = document.querySelector('main');
        return !!main && (document.activeElement === main || main.contains(document.activeElement));
      });
      expect(focusInMain).toBe(true);
    });

    test(`A11Y-16 ${screen.name}: <html lang="en"> and a "<Screen> · Sannidhi" title`, async ({ page }) => {
      await page.goto(screen.path);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page).toHaveTitle(/^.+ · Sannidhi$/);
    });
  });
}

test('A11Y-16 each anonymous screen has a unique title', async ({ page }) => {
  const titles: string[] = [];
  for (const screen of ANON_SCREENS) {
    await page.goto(screen.path);
    titles.push(await page.title());
  }
  expect(new Set(titles).size).toBe(titles.length);
});

test('A11Y-15 404 page offers "Go to store home", which goes to /', async ({ page }) => {
  await page.goto(MISSING);
  await page.getByRole('main').getByRole('link', { name: messages.notFound.homeAction }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1, name: messages.home.heroTitle })).toBeVisible();
});

test('A11Y-15 main nav has no dead links: unshipped items are marked "Coming soon", not linked', async ({ page, request }) => {
  await page.goto('/');
  const nav = await openMainNav(page);
  await expect(nav.getByText(messages.common.comingSoon).first()).toBeVisible();
  const hrefs = await nav.getByRole('link').evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).getAttribute('href') ?? ''));
  expect(hrefs.length).toBeGreaterThan(0);
  for (const href of hrefs) {
    expect(href, 'nav links need a real href').toMatch(/^\//);
    const res = await request.get(href);
    expect(res.status(), `${href} is a dead link`).toBe(200);
  }
});

test('A11Y-15 header shows the wordmark link home and a "Sign in" link when signed out', async ({ page }) => {
  await page.goto(MISSING);
  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: messages.brand.homeLinkLabel })).toHaveAttribute('href', '/');
  await expect(header.getByRole('link', { name: messages.header.signIn })).toBeVisible();
});

// ---------- Step 15: Staff & roles page (store_admin) ----------
test.describe('staff page (store_admin)', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('A11Y-15 /admin/staff: one h1 "Staff & roles", one main, a banner, an "Admin" nav, h2 sections', async ({ page }) => {
    expect((await page.goto('/admin/staff'))?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.staff.title);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('banner')).toHaveCount(1);
    if (isMobile(page)) await page.getByRole('button', { name: messages.header.menu, exact: true }).click();
    await expect(page.getByRole('navigation', { name: messages.admin.navLabel })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: /^Current staff/ })).toBeVisible();
  });

  test('A11Y-15 /admin/staff: "Skip to content" is first and moves focus to main', async ({ page }) => {
    await page.goto('/admin/staff');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: messages.common.skipToContent });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => !!document.querySelector('main')?.contains(document.activeElement) || document.activeElement?.tagName === 'MAIN')).toBe(true);
  });

  test('A11Y-16 /admin/staff: lang="en" and title "Staff & roles · Sannidhi"', async ({ page }) => {
    await page.goto('/admin/staff');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle(`${messages.staff.title} · Sannidhi`);
  });
});
