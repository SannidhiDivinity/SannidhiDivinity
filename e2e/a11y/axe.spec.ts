// A11Y-1 / AC-37 / A11Y-9 — axe-core sweep of every screen and reachable state, on both projects
// (mobile-360 and desktop). C6: serious or critical violations fail; moderate/minor are attached as evidence
// (fixed before R1). Tags wcag2a, wcag2aa, wcag21aa, wcag22aa (spec Part B §10). Each result is attached as
// JSON to the test (Part C §5).
// Hosted-safe: GET pages, open/close UI, submit forms that only fail validation. The sign-in code step needs
// the email form → @local-mail (+ @writes: grant-target user).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { FIXTURE_USERS, grantTargetEmail, type Principal } from '../../tests/fixtures/users';
import { stateFor } from '../helpers/auth';
import { markCodeSent, requestCode, signInForm } from '../helpers/sign-in-form';
import { revokeButton, revokeDialog, staffPage } from '../helpers/staff';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];
const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024;

async function expectNoBlockingViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  await test.info().attach(`axe-${label}.json`, { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
  const blocking = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(blocking, `${label}: serious/critical axe violations`).toEqual([]);
}

type Screen = { id: string; principal: Principal; path: string; prepare?: (page: Page) => Promise<void> };

const SCREENS: Screen[] = [
  // storefront + auth (anon)
  { id: 'home', principal: 'anon', path: '/' },
  {
    id: 'home-main-drawer-open',
    principal: 'anon',
    path: '/',
    prepare: async (page) => {
      test.skip(!isMobile(page), 'the Main drawer exists below 1024 px');
      await page.getByRole('banner').getByRole('button', { name: messages.header.menu, exact: true }).click();
      await expect(page.getByRole('navigation', { name: messages.header.mainNavLabel })).toBeVisible();
    },
  },
  { id: 'sign-in', principal: 'anon', path: '/sign-in' },
  {
    id: 'sign-in-field-error',
    principal: 'anon',
    path: '/sign-in',
    prepare: async (page) => {
      const f = signInForm(page);
      await f.email.fill('not-an-email');
      await f.sendCode.click();
      markCodeSent('not-an-email');
      await expect(f.email).toHaveAttribute('aria-invalid', 'true');
    },
  },
  { id: 'sign-in-link-invalid', principal: 'anon', path: '/sign-in?error=link_invalid' },
  { id: '404', principal: 'anon', path: '/this-page-does-not-exist-e2e' },
  // signed in
  {
    id: 'home-account-menu-open',
    principal: 'customer',
    path: '/',
    prepare: async (page) => {
      await page.getByRole('banner').getByRole('button', { name: messages.accountMenu.label }).click();
      await expect(page.getByRole('menu')).toBeVisible();
    },
  },
  { id: 'access-denied-customer', principal: 'customer', path: '/admin' },
  { id: 'admin-dashboard-store-admin', principal: 'store_admin', path: '/admin' },
  { id: 'admin-dashboard-prohithar', principal: 'prohithar', path: '/admin' },
  {
    id: 'admin-drawer-open',
    principal: 'store_admin',
    path: '/admin',
    prepare: async (page) => {
      test.skip(!isMobile(page), 'the Admin drawer exists below 1024 px');
      await page.getByRole('button', { name: messages.header.menu, exact: true }).click();
      await expect(page.getByRole('navigation', { name: messages.admin.navLabel })).toBeVisible();
    },
  },
  { id: 'admin-coming-soon', principal: 'inventory_operator', path: '/admin/catalogue' },
  { id: 'access-denied-staff', principal: 'prohithar', path: '/admin/staff' },
  { id: 'admin-404', principal: 'store_admin', path: '/admin/this-section-does-not-exist' },
  { id: 'staff', principal: 'store_admin', path: '/admin/staff' },
  {
    id: 'staff-grant-field-errors',
    principal: 'store_admin',
    path: '/admin/staff',
    prepare: async (page) => {
      const s = staffPage(page);
      await s.email.fill('not-an-email');
      await s.grant.click();
      await expect(s.email).toHaveAttribute('aria-invalid', 'true');
    },
  },
  {
    id: 'staff-revoke-dialog-open',
    principal: 'store_admin',
    path: '/admin/staff',
    prepare: async (page) => {
      const inv = FIXTURE_USERS.inventory_operator.email;
      await revokeButton(page, 'inventory_operator', inv).click();
      await expect(revokeDialog(page, 'inventory_operator', inv).reason).toBeFocused();
    },
  },
  {
    id: 'staff-revoke-dialog-error',
    principal: 'store_admin',
    path: '/admin/staff',
    prepare: async (page) => {
      const inv = FIXTURE_USERS.inventory_operator.email;
      await revokeButton(page, 'inventory_operator', inv).click();
      const d = revokeDialog(page, 'inventory_operator', inv);
      await d.confirm.click(); // empty reason: validation only, nothing is revoked
      await expect(d.reason).toHaveAttribute('aria-invalid', 'true');
    },
  },
];

for (const principal of [...new Set(SCREENS.map((s) => s.principal))]) {
  test.describe(`as ${principal}`, () => {
    test.use({ storageState: stateFor(principal) });
    for (const screen of SCREENS.filter((s) => s.principal === principal)) {
      test(`A11Y-1 / AC-37 ${screen.id} (${screen.path}): no serious or critical axe violations`, async ({ page }) => {
        await page.goto(screen.path);
        await page.waitForLoadState('networkidle');
        if (screen.prepare) await screen.prepare(page);
        await expectNoBlockingViolations(page, `${screen.id}-${test.info().project.name}`);
      });
    }
  });
}

test('A11Y-1 / AC-37 sign-in code step (step 2): no serious or critical axe violations', { tag: ['@local-mail', '@writes'] }, async ({ page }, info) => {
  await requestCode(page, grantTargetEmail(info.parallelIndex));
  await expect(signInForm(page).code).toBeVisible();
  await expectNoBlockingViolations(page, `sign-in-code-${info.project.name}`);
});

test('A11Y-1 / C5 sign-in code step with the wrong-code error shown', { tag: ['@local-mail', '@writes'] }, async ({ page }, info) => {
  const mail = await requestCode(page, grantTargetEmail(info.parallelIndex));
  const f = signInForm(page);
  await f.code.fill(mail.code === '000000' ? '111111' : '000000');
  await f.submitCode.click();
  await expect(f.code).toHaveAttribute('aria-invalid', 'true');
  await expectNoBlockingViolations(page, `sign-in-code-error-${info.project.name}`);
});
