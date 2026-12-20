// A11Y-7 (menus and drawers return focus) — plan step 11: AccountMenu + Main drawer; plan step 12: Admin drawer.
// Hosted-safe: GET only, shared fixture sessions from global setup. Step 14 adds A11Y-6 (revoke dialog).
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { FIXTURE_USERS, storageStatePath } from '../../tests/fixtures/users';
import { accountMenuButton, openAccountMenu } from '../helpers/auth';

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024;

test.describe('Main drawer (anon, < 1024 px)', () => {
  test('A11Y-7 Escape closes the Main drawer and returns focus to "Menu" (aria-expanded=false)', async ({ page }) => {
    test.skip(!isMobile(page), 'the Main drawer exists below 1024 px');
    await page.goto('/');
    const menu = page.getByRole('banner').getByRole('button', { name: messages.header.menu, exact: true });
    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('navigation', { name: messages.header.mainNavLabel })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
  });

  test('A11Y-7 "Close menu" closes the Main drawer and returns focus to "Menu"', async ({ page }) => {
    test.skip(!isMobile(page), 'the Main drawer exists below 1024 px');
    await page.goto('/');
    const menu = page.getByRole('banner').getByRole('button', { name: messages.header.menu, exact: true });
    await menu.click();
    await page.getByRole('button', { name: messages.header.closeMenu, exact: true }).click();
    await expect(menu).toBeFocused();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
  });
});

test.describe('AccountMenu (customer)', () => {
  test.use({ storageState: storageStatePath('customer') });

  test('A11Y-7 / Part B §5 the button is "Account menu" with aria-haspopup=menu and starts collapsed', async ({ page }) => {
    await page.goto('/');
    const button = accountMenuButton(page);
    await expect(button).toHaveAttribute('aria-haspopup', 'menu');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  test('A11Y-7 Enter opens and focuses the first item; Escape closes and returns focus (aria-expanded=false)', async ({ page }) => {
    await page.goto('/');
    const button = accountMenuButton(page);
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  test('A11Y-7 ArrowDown opens the menu too; a click outside closes it', async ({ page }) => {
    await page.goto('/');
    const button = accountMenuButton(page);
    await button.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menu')).toBeVisible();
    await page.getByRole('main').click({ position: { x: 5, y: 5 } });
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  test('Part B §5 a customer sees "Signed in as <email>" and Sign out, but no Admin link', async ({ page }) => {
    await page.goto('/');
    const menu = await openAccountMenu(page);
    await expect(menu).toContainText(FIXTURE_USERS.customer.email);
    await expect(menu.getByRole('menuitem', { name: messages.accountMenu.signOut })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: messages.accountMenu.admin, exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: messages.accountMenu.admin, exact: true })).toHaveCount(0);
  });
});

test.describe('AccountMenu (staff)', () => {
  test.use({ storageState: storageStatePath('prohithar') });

  test('Part B §5 any staff role sees the Admin item, which opens /admin', async ({ page }) => {
    await page.goto('/');
    const menu = await openAccountMenu(page);
    const admin = menu.getByRole('menuitem', { name: messages.accountMenu.admin, exact: true });
    await expect(admin).toBeVisible();
    await admin.click();
    await expect(page).toHaveURL((u) => u.pathname === '/admin');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('A11Y-7 ArrowDown moves between menu items', async ({ page }) => {
    await page.goto('/');
    await openAccountMenu(page);
    const items = page.getByRole('menu').getByRole('menuitem');
    await expect(items).toHaveCount(2); // Admin, Sign out
    await items.first().focus();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
  });
});

test.describe('Admin drawer (store_admin, step 12)', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('A11Y-7 below 1024 px: "Menu" opens the Admin nav; Escape closes it and returns focus', async ({ page }) => {
    test.skip(!isMobile(page), 'the Admin drawer exists below 1024 px');
    await page.goto('/admin');
    const menu = page.getByRole('button', { name: messages.header.menu, exact: true });
    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('navigation', { name: messages.admin.navLabel })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
  });

  test('A11Y-7 below 1024 px: "Close menu" closes the Admin drawer and returns focus', async ({ page }) => {
    test.skip(!isMobile(page), 'the Admin drawer exists below 1024 px');
    await page.goto('/admin');
    const menu = page.getByRole('button', { name: messages.header.menu, exact: true });
    await menu.click();
    await page.getByRole('button', { name: messages.header.closeMenu, exact: true }).click();
    await expect(menu).toBeFocused();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
  });

  test('Part B §6 at 1024 px and up the Admin nav is a persistent sidebar with no Menu button', async ({ page }) => {
    test.skip(isMobile(page), 'sidebar layout is ≥ 1024 px');
    await page.goto('/admin');
    await expect(page.getByRole('navigation', { name: messages.admin.navLabel })).toBeVisible();
    await expect(page.getByRole('button', { name: messages.header.menu, exact: true })).toHaveCount(0);
  });
});
