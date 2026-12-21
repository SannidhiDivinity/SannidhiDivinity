// 02 step 18 — A11Y-1 (axe clean) and AC-34's axe part: every storefront screen and state at 360 and 1280 px
// (both projects), filter drawer open at 360 px. New 02 screens use the stricter rule (plan: "Axe: new screens
// 0 violations", A11Y-1): ANY violation fails, not only serious/critical. Each result is attached as JSON.
// Read-only GETs on the fixture catalogue: hosted-safe on dev/staging, untagged (the prod-safe subset is in smoke).
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { AXE_TAGS } from '../helpers/catalogue';
import { CATALOGUE_SCREENS } from '../helpers/catalogue-screens';

for (const screen of CATALOGUE_SCREENS) {
  test(`A11Y-1 / AC-34 ${screen.id} (${screen.path}) has 0 axe violations`, async ({ page }) => {
    const res = await page.goto(screen.path);
    expect(res?.status(), screen.path).toBe(200);
    await screen.prepare?.(page);
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    await test.info().attach(`axe-${screen.id}.json`, { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
    const all = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    expect(all, `${screen.id}: axe violations`).toEqual([]);
  });
}
