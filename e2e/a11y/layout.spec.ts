// A11Y-12 (touch targets ≥ 44 × 44 at 360 px) and A11Y-13 (reflow: no horizontal scroll at 360 px;
// 200 % text at 1280 px simulated with root font-size 200 %) — anonymous screens.
// Step 4: `/` (menu closed and open) and the 404 page. Step 11 adds /sign-in step 1. Step 15 adds
// /admin/staff and its revoke dialog (bottom sheet at 360 px).
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { FIXTURE_USERS, storageStatePath } from '../../tests/fixtures/users';
import { revokeButton, revokeDialog } from '../helpers/staff';

const MISSING = '/this-page-does-not-exist-e2e';
const ANON_PATHS = ['/', MISSING, '/sign-in'];

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024;

// Visible interactive elements smaller than 44 × 44 px. Inline links inside paragraphs are exempt
// (WCAG 2.5.8 inline exception); 1 px "visually hidden" elements (unfocused skip link) are ignored.
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const sel = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=menuitem], summary';
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (r.width <= 1 || r.height <= 1 || style.visibility === 'hidden' || style.display === 'none') continue;
      if (el.tagName === 'A' && el.closest('p')) continue;
      if (r.width < 44 || r.height < 44) {
        const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40);
        out.push(`${el.tagName.toLowerCase()} "${name}" ${Math.round(r.width)}×${Math.round(r.height)}`);
      }
    }
    return out;
  });
}

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

for (const path of ANON_PATHS) {
  test(`A11Y-13 ${path}: no horizontal scroll at this viewport`, async ({ page }) => {
    await page.goto(path);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    if (isMobile(page)) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    }
  });

  test(`A11Y-12 ${path}: touch targets are at least 44 × 44 px at 360 px`, async ({ page }) => {
    test.skip(!isMobile(page), 'touch-target rule is checked on the mobile-360 project');
    await page.goto(path);
    expect(await smallTargets(page)).toEqual([]);
  });

  test(`A11Y-13 ${path}: 200 % text at 1280 px causes no horizontal scroll`, async ({ page }) => {
    test.skip(isMobile(page), '200 % text is checked on the desktop project');
    await page.goto(path);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
}

test('A11Y-12 open Menu drawer: targets ≥ 44 × 44 px and no horizontal scroll at 360 px', async ({ page }) => {
  test.skip(!isMobile(page), 'the Menu drawer exists below 1024 px');
  await page.goto('/');
  await page.getByRole('button', { name: messages.header.menu }).click();
  await expect(page.getByRole('navigation', { name: messages.header.mainNavLabel })).toBeVisible();
  expect(await smallTargets(page)).toEqual([]);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

// ---------- Step 15: Staff & roles page and revoke dialog (store_admin; hosted-safe: open/cancel only) ----------
test.describe('staff page (store_admin)', () => {
  test.use({ storageState: storageStatePath('store_admin') });
  const INV = FIXTURE_USERS.inventory_operator.email;

  test('A11Y-13 /admin/staff: no horizontal scroll (cards < 640 px, table ≥ 1024 px)', async ({ page }) => {
    await page.goto('/admin/staff');
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    if (!isMobile(page)) await expect(page.getByRole('table')).toBeVisible(); // desktop: one row per person-role pair
  });

  test('A11Y-12 /admin/staff: touch targets ≥ 44 × 44 px at 360 px', async ({ page }) => {
    test.skip(!isMobile(page), 'touch-target rule is checked on the mobile-360 project');
    await page.goto('/admin/staff');
    expect(await smallTargets(page)).toEqual([]);
  });

  test('A11Y-13 /admin/staff: 200 % text at 1280 px causes no horizontal scroll', async ({ page }) => {
    test.skip(isMobile(page), '200 % text is checked on the desktop project');
    await page.goto('/admin/staff');
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test('Part B §7 at 360 px the revoke dialog is a full-width bottom sheet with stacked buttons, destructive last', async ({ page }) => {
    test.skip(!isMobile(page), 'bottom sheet is the < 640 px layout');
    await page.goto('/admin/staff');
    await revokeButton(page, 'inventory_operator', INV).click();
    const d = revokeDialog(page, 'inventory_operator', INV);
    await expect(d.dialog).toBeVisible();
    const box = (await d.dialog.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(355);
    expect(box.y + box.height).toBeGreaterThanOrEqual(740 - 2); // anchored to the bottom
    const cancel = (await d.cancel.boundingBox())!;
    const confirm = (await d.confirm.boundingBox())!;
    expect(confirm.y).toBeGreaterThan(cancel.y); // stacked, "Revoke role" last
    expect(await smallTargets(page)).toEqual([]);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await d.cancel.click();
  });
});
