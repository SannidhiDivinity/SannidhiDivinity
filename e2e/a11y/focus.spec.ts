// A11Y-7 (menus and drawers return focus) — plan step 11: AccountMenu + Main drawer; plan step 12: Admin drawer.
// Hosted-safe: GET only, shared fixture sessions from global setup. Step 14: A11Y-6 revoke dialog (open/Tab/
// Cancel/Escape hosted-safe; the confirmed revoke is @writes).
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { roleLabel, staffCopy } from '../../tests/fixtures/staff-copy';
import { FIXTURE_USERS, grantTargetEmail, storageStatePath } from '../../tests/fixtures/users';
import { accountMenuButton, openAccountMenu } from '../helpers/auth';
import { ariaOf, confirmRevoke, removeRoles, revokeButton, revokeButtons, revokeDialog, seedRole } from '../helpers/staff';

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

// ---------- Step 14: A11Y-6 revoke dialog (Part B §7) ----------
// Open / Tab / Cancel / Escape on the fixed inventory fixture's role are hosted-safe (nothing is submitted).
// The confirmed revoke is @writes on this worker's grant-target.
test.describe('Revoke dialog (store_admin)', () => {
  test.use({ storageState: storageStatePath('store_admin') });
  const INV = FIXTURE_USERS.inventory_operator.email;

  test('A11Y-6 opening moves focus to the reason field; the dialog is modal (page behind inert)', async ({ page }) => {
    await page.goto('/admin/staff');
    await revokeButton(page, 'inventory_operator', INV).click();
    const d = revokeDialog(page, 'inventory_operator', INV);
    await expect(d.reason).toBeFocused();
    const modal = await d.dialog.evaluate((el) => el.matches(':modal') || el.getAttribute('aria-modal') === 'true');
    expect(modal, 'dialog is modal').toBe(true);
    // The page behind cannot be clicked: the h1 is covered/inert while the dialog is open.
    const inert = await page.evaluate(() => {
      const h1 = document.querySelector('main h1');
      if (!h1) return false;
      const r = h1.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + 2, r.top + 2);
      return !hit || !h1.contains(hit) || !!h1.closest('[inert]');
    });
    expect(inert, 'content behind the dialog is not reachable').toBe(true);
  });

  test('A11Y-6 Tab and Shift+Tab stay inside the dialog', async ({ page }) => {
    await page.goto('/admin/staff');
    await revokeButton(page, 'inventory_operator', INV).click();
    const d = revokeDialog(page, 'inventory_operator', INV);
    await expect(d.reason).toBeFocused();
    for (const key of [...Array(8).fill('Tab'), ...Array(8).fill('Shift+Tab')]) {
      await page.keyboard.press(key);
      const inside = await d.dialog.evaluate((el) => el.contains(document.activeElement));
      expect(inside, `focus left the dialog after ${key}`).toBe(true);
    }
  });

  for (const how of ['Cancel', 'Escape'] as const) {
    test(`A11Y-6 closing with ${how} returns focus to the Revoke button that opened it`, async ({ page }) => {
      await page.goto('/admin/staff');
      const opener = revokeButton(page, 'inventory_operator', INV);
      await opener.click();
      const d = revokeDialog(page, 'inventory_operator', INV);
      await expect(d.reason).toBeFocused();
      if (how === 'Cancel') await d.cancel.click();
      else await page.keyboard.press('Escape');
      await expect(d.dialog).toBeHidden();
      await expect(opener).toBeFocused();
    });
  }

  test('A11Y-6 after a confirmed revoke, focus moves to the next Revoke button (or the "Current staff" heading)', { tag: '@writes' }, async ({ page }, info) => {
    const target = grantTargetEmail(info.parallelIndex);
    await seedRole(target, 'fulfilment_operator');
    await seedRole(target, 'prohithar');
    try {
      await page.goto('/admin/staff');
      const buttons = revokeButtons(page);
      const names: string[] = [];
      for (let i = 0; i < (await buttons.count()); i++) names.push((await ariaOf(buttons.nth(i))).name);
      const revokedName = staffCopy.revokeLabel(roleLabel('fulfilment_operator'), target);
      expect(names).toContain(revokedName);
      const next = names[names.indexOf(revokedName) + 1];
      await confirmRevoke(page, 'fulfilment_operator', target, 'Focus order check');
      await expect(revokeButton(page, 'fulfilment_operator', target)).toHaveCount(0);
      const focused = await ariaOf(page.locator(':focus'));
      if (next && next.includes(target)) {
        // The following row is our own (stable under parallel workers): it must be exactly that button.
        expect(focused).toEqual({ role: 'button', name: next });
      } else {
        const onRevoke = focused.role === 'button' && /^Revoke .+ from .+@.+$/.test(focused.name);
        const onHeading = focused.role === 'heading' && focused.name.startsWith(messages.staff.currentStaff);
        expect(onRevoke || onHeading, `focus is on ${focused.role} "${focused.name}"`).toBe(true);
      }
    } finally {
      await removeRoles(target);
    }
  });
});
