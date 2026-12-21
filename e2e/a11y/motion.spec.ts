// A11Y-14 (reduced motion): with prefers-reduced-motion: reduce, drawers, menus, dialogs and toasts appear
// without animation (computed transition/animation durations ≤ 0.01 s on the element and its descendants).
// "Loading…" text on busy buttons is unit-tested (tests/unit/components/button.test.tsx).
// Hosted-safe: open/close UI only; the toast comes from a magic-link sign-in of the customer fixture (no
// email sent; the session is revoked by global teardown).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { FIXTURE_USERS, storageStatePath } from '../../tests/fixtures/users';
import { signInWithLink } from '../helpers/auth';
import { revokeButton, revokeDialog } from '../helpers/staff';

test.use({ reducedMotion: 'reduce' });

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024;

/** Longest transition or animation duration (seconds) on the element and everything inside it. */
async function maxMotionSeconds(loc: Locator): Promise<number> {
  return loc.first().evaluate((root) => {
    const secs = (v: string) =>
      Math.max(0, ...v.split(',').map((t) => (t.trim().endsWith('ms') ? parseFloat(t) / 1000 : parseFloat(t) || 0)));
    let max = 0;
    for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
      const cs = getComputedStyle(el);
      const anim = cs.animationName && cs.animationName !== 'none' ? secs(cs.animationDuration) : 0;
      max = Math.max(max, secs(cs.transitionDuration), anim);
    }
    return max;
  });
}

test('A11Y-14 Main drawer opens without motion (< 1024 px)', async ({ page }) => {
  test.skip(!isMobile(page), 'the Main drawer exists below 1024 px');
  await page.goto('/');
  await page.getByRole('banner').getByRole('button', { name: messages.header.menu, exact: true }).click();
  const nav = page.getByRole('navigation', { name: messages.header.mainNavLabel });
  await expect(nav).toBeVisible();
  expect(await maxMotionSeconds(page.getByRole('dialog').or(nav))).toBeLessThanOrEqual(0.01);
});

test('A11Y-14 the sign-in toast appears without motion', async ({ page }) => {
  await signInWithLink(page, FIXTURE_USERS.customer.email);
  const toast = page.getByRole('status').filter({ hasText: messages.toast.signedIn });
  await expect(toast).toBeVisible();
  expect(await maxMotionSeconds(toast)).toBeLessThanOrEqual(0.01);
});

test.describe('signed in', () => {
  test.use({ storageState: storageStatePath('store_admin') });

  test('A11Y-14 AccountMenu opens without motion', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('banner').getByRole('button', { name: messages.accountMenu.label }).click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    expect(await maxMotionSeconds(menu)).toBeLessThanOrEqual(0.01);
  });

  test('A11Y-14 Admin drawer opens without motion (< 1024 px)', async ({ page }) => {
    test.skip(!isMobile(page), 'the Admin drawer exists below 1024 px');
    await page.goto('/admin');
    await page.getByRole('button', { name: messages.header.menu, exact: true }).click();
    const nav = page.getByRole('navigation', { name: messages.admin.navLabel });
    await expect(nav).toBeVisible();
    expect(await maxMotionSeconds(page.getByRole('dialog').or(nav))).toBeLessThanOrEqual(0.01);
  });

  test('A11Y-14 the revoke dialog opens without motion', async ({ page }) => {
    await page.goto('/admin/staff');
    const inv = FIXTURE_USERS.inventory_operator.email;
    await revokeButton(page, 'inventory_operator', inv).click();
    const d = revokeDialog(page, 'inventory_operator', inv);
    await expect(d.dialog).toBeVisible();
    expect(await maxMotionSeconds(d.dialog)).toBeLessThanOrEqual(0.01);
    await d.cancel.click();
  });
});
