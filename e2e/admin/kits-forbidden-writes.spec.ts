// 04a step 19 — server-side refusal of the tier editor's and price check's actions over HTTP (spec Part A AC-27, AC-28;
// Part C §2 / §5 capture-and-replay, the 03a pattern of e2e/admin/catalogue-forbidden-writes.spec.ts; plan step 19).
// A store_admin's real server-action request is captured with page.route and ABORTED (it never runs), then replayed
// with the cookies of inventory_operator, fulfilment_operator, priest_coordinator and customer (→ FORBIDDEN: every
// tier write, the preview read and the limit write call requireActionRole('write.catalogue') first) and anon (→ the
// 01 proxy answers 307 to /sign-in before the action runs). Afterwards the kit's tiers, recipe lines, their audit
// entries and the store settings row are unchanged (0 rows). Desktop only (viewport-independent). @writes.
// Actions are told apart by a field only they send (TierEditor / PriceCheckPanel / TierStatusPanel /
// DiscountLimitForm contracts): saveTierAction "idempotencyKey", previewTierAction "pricingMode" without a key,
// setTierActiveAction "active", setKitDiscountLimitAction "limit".
import { expect, test, type Page } from '@playwright/test';
import { PRICE_CHECK, TIER } from '../../tests/fixtures/admin-kits-copy';
import { storageStatePath, type Principal } from '../../tests/fixtures/users';
import { actionErrorCode, actionFieldValue, captureAction, replayAction, requestAs, type CapturedAction } from '../helpers/admin-catalogue';
import { kitPaths, kitSql, seedKitScenario, type KitScenario } from '../helpers/admin-kits';

const W = { tag: ['@writes'] };
const SIGN_IN_REDIRECT = 'REDIRECT_TO_SIGN_IN';
const REFUSED: [Principal, string][] = [
  ['inventory_operator', 'FORBIDDEN'],
  ['fulfilment_operator', 'FORBIDDEN'],
  ['priest_coordinator', 'FORBIDDEN'],
  ['customer', 'FORBIDDEN'],
  ['anon', SIGN_IN_REDIRECT],
];

test.use({ storageState: storageStatePath('store_admin') });

let s: KitScenario;
test.beforeEach(async () => {
  test.skip(test.info().project.name !== 'desktop', 'action guards are viewport-independent; runs once, on desktop');
  s = await seedKitScenario();
});

/** Everything a kit write could touch: the kit row, its tiers, their lines, their audit entries, the settings row. */
async function kitState(kitId: string) {
  return {
    kit: await kitSql('select is_active, default_tier_id::text, popular_tier_id::text, updated_at::text from public.kits where id = $1', [kitId]),
    tiers: await kitSql(
      'select id::text, name, is_active, pricing_mode, fixed_price_paise::text, discount_type, discount_value::text, updated_at::text from public.kit_tiers where kit_id = $1 order by id',
      [kitId],
    ),
    lines: await kitSql(
      'select c.tier_id::text, c.variant_id::text, c.role, c.quantity, c.sort_order from public.kit_tier_components c join public.kit_tiers t on t.id = c.tier_id where t.kit_id = $1 order by 1, 2, 3',
      [kitId],
    ),
    audit: await kitSql(
      `select count(*)::int as n from public.audit_log where entity_id = $1 or entity_id in (select id from public.kit_tiers where kit_id = $1)`,
      [kitId],
    ),
    settings: await kitSql('select kit_discount_warn_bp, updated_at::text from public.store_settings'),
  };
}

async function expectRefused(baseURL: string | undefined, action: CapturedAction, kitId: string) {
  const before = await kitState(kitId);
  for (const [principal, code] of REFUSED) {
    const ctx = await requestAs(principal, baseURL);
    try {
      const res = await replayAction(ctx, action);
      if (code === SIGN_IN_REDIRECT) {
        expect(res.status, `${principal}: status`).toBe(307);
        expect(new URL(res.location ?? '/', 'http://placeholder.test').pathname, `${principal}: redirect target`).toBe('/sign-in');
      } else {
        expect(actionErrorCode(res.text), `${principal}: ${res.status}`).toBe(code);
      }
    } finally {
      await ctx.dispose();
    }
  }
  expect(await kitState(kitId)).toEqual(before);
}

const saveTier = (page: Page) => page.getByRole('button', { name: TIER.saveTier, exact: true });

test('AC-28 tier create (saveTierAction) replayed as IO / FO / PC / customer / anon: refused, no tier, no line, no audit', W, async ({ page, baseURL }) => {
  const k = s.kits.ready;
  await page.goto(kitPaths.tierNew(k.id));
  await page.getByLabel(TIER.tierName, { exact: true }).fill('Forbidden');
  const box = page.getByRole('searchbox', { name: TIER.findAnItem, exact: true });
  await box.fill(s.variants.CAM.sku);
  await box.press('Enter');
  await page.getByRole('radio', { name: TIER.fixedPrice, exact: true }).check();
  await page.getByLabel(TIER.kitPrice, { exact: true }).fill('40');
  const action = await captureAction(page, () => page.getByRole('button', { name: TIER.createTier, exact: true }).click(), { abort: true, match: 'idempotencyKey' });
  expect(actionFieldValue(action.body, 'name')).toBe('Forbidden');
  await expectRefused(baseURL, action, k.id);
  expect(await kitSql('select id from public.kit_tiers where kit_id = $1 and name = $2', [k.id, 'Forbidden'])).toEqual([]);
});

test('AC-28 tier edit (saveTierAction) replayed: refused, the tier and its recipe unchanged', W, async ({ page, baseURL }) => {
  const k = s.kits.ready;
  await page.goto(kitPaths.tier(k.id, k.tiers.basic.id));
  await page.getByLabel(TIER.kitPrice, { exact: true }).fill('95');
  const action = await captureAction(page, () => saveTier(page).click(), { abort: true, match: 'idempotencyKey' });
  expect(actionFieldValue(action.body, 'tierId')).toBe(k.tiers.basic.id);
  await expectRefused(baseURL, action, k.id);
});

test('AC-28 tier activation (setTierActiveAction) replayed: refused, the tier stays inactive', W, async ({ page, baseURL }) => {
  const k = s.kits.ready;
  const standard = k.tiers.standard; // inactive, eligible
  await page.goto(kitPaths.tier(k.id, standard.id));
  await page.getByRole('button', { name: TIER.activateTier, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: TIER.activateTierTitle('Standard') });
  const action = await captureAction(page, () => dialog.getByRole('button', { name: 'Activate', exact: true }).click(), { abort: true, match: 'expectedUpdatedAt' });
  expect(actionFieldValue(action.body, 'active')).toBe('true');
  await expectRefused(baseURL, action, k.id);
  expect((await kitSql<{ a: boolean }>('select is_active as a from public.kit_tiers where id = $1', [standard.id]))[0].a).toBe(false);
});

test('AC-28 the live price check (previewTierAction) replayed: refused (SA-only read), nothing changes', W, async ({ page, baseURL }) => {
  const k = s.kits.ready;
  await page.goto(kitPaths.tier(k.id, k.tiers.basic.id));
  const action = await captureAction(page, () => page.getByLabel(TIER.kitPrice, { exact: true }).fill('96'), { abort: true, match: 'pricingMode' });
  expect(actionFieldValue(action.body, 'idempotencyKey')).toBeUndefined();
  expect(actionFieldValue(action.body, 'fixedPrice')).toBe('96');
  await expectRefused(baseURL, action, k.id);
});

test('AC-28 the discount limit (setKitDiscountLimitAction) replayed: refused, the settings row unchanged', W, async ({ page, baseURL }) => {
  await page.goto(kitPaths.priceCheck);
  await page.getByLabel(PRICE_CHECK.limitLabel, { exact: true }).fill('20');
  const action = await captureAction(page, () => page.getByRole('button', { name: PRICE_CHECK.saveLimit, exact: true }).click(), { abort: true, match: 'limit' });
  expect(actionFieldValue(action.body, 'limit')).toBe('20');
  await expectRefused(baseURL, action, s.kits.ready.id);
});
