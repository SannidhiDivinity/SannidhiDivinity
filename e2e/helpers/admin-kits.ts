// 04a admin kit e2e helpers (spec Part C §1 tags, §3.2 "KIT_WRITE_HELPERS"; plan steps 15–21, P11, P12). Tester-owned.
// WRITE helpers are listed in KIT_WRITE_HELPERS: every test that calls one carries @writes
// (tests/unit/ci/smoke-tags-kits.test.ts). They seed, read or write the LOCAL database through the owner connection
// (DB_URL, host-guarded to 127.0.0.1/localhost). Everything else here is hosted-safe: paths, fixture ids from
// tests/fixtures/kits.ts (the seed's fixed UUIDs) and GET-only page reads as the fixed fixture users.
// Reused from e2e/helpers/admin-catalogue.ts: contextAs, expectAccessDenied, expectNoActionCall, captureAction,
// replayAction, setPriceViaSql (03b), MISSING_ID, UUID.
import { expect, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import { seedKitScenario as seedKitScenarioFixture, SA_EMAIL, type KitScenario } from '../../tests/fixtures/admin-kits';
import { KIT_A, KIT_B, KIT_C, POOJAS } from '../../tests/fixtures/kits';
import { assertLocalDbUrl } from '../../tests/fixtures/local-db';
import { runId } from '../../tests/fixtures/pg-local';

export type { KitScenario };

export const KIT_WRITE_HELPERS = [
  'seedKitScenario',
  'kitSql',
  'kitAudit',
  'saveTierViaSql',
  'setTierActiveViaSql',
  'touchRow',
  'deactivateAllKitsLocalOnly',
] as const;

export const kitPaths = {
  kits: '/admin/kits',
  kitNew: '/admin/kits/new',
  kit: (id: string) => `/admin/kits/${id}`,
  tierNew: (id: string, copy?: string) => `/admin/kits/${id}/tiers/new${copy ? `?copy=${copy}` : ''}`,
  tier: (id: string, tierId: string) => `/admin/kits/${id}/tiers/${tierId}`,
  priceCheck: '/admin/kits/price-check',
  poojas: '/admin/kits/poojas',
  poojaNew: '/admin/kits/poojas/new',
  pooja: (id: string) => `/admin/kits/poojas/${id}`,
  types: '/admin/kits/types',
} as const;

/** Hosted-safe fixture ids (supabase/seed.sql kit section, asserted by pgTAP 45). */
export const FIXTURE = {
  kitA: KIT_A,
  kitB: KIT_B,
  kitC: KIT_C,
  standardA: KIT_A.tiers[1],
  ganapathy: POOJAS.ganapathy,
} as const;

/** The "Kit sections" sub-nav (Part B §1). */
export function kitSections(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Kit sections' });
}

/** Hosted-safe. The kits list row (table row below 1024 px restyled as a card) whose kit link is named `name`. */
export function kitRow(page: Page, name: string): Locator {
  return page
    .getByRole('main')
    .getByRole('row')
    .filter({ has: page.getByRole('link', { name, exact: true }) });
}

/**
 * Hosted-safe. A tier card on the kit page (Part B §9 tiers list). Contract: the tiers list sits in
 * <section aria-labelledby="tiers"> whose h2 "Tiers" has id="tiers" (role region named "Tiers"); each tier is one
 * <li> holding an h3 with the tier name.
 */
export function tierCard(page: Page, name: string): Locator {
  return page
    .getByRole('region', { name: 'Tiers', exact: true })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 3, name, exact: true }) });
}

/** Hosted-safe. Asserts the current page is the admin 404 inside the shell. */
export async function expectAdminNotFound(page: Page, status: number | undefined, notFoundTitle: string) {
  expect(status).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(notFoundTitle);
}

// ------------------------------------------------------------------------------------------------------------
// WRITE helpers (ephemeral stacks only; callers carry @writes)
// ------------------------------------------------------------------------------------------------------------

/** WRITE. A fresh kit scenario (tests/fixtures/admin-kits.ts) under a new run id. */
export async function seedKitScenario(): Promise<KitScenario> {
  return seedKitScenarioFixture(runId());
}

/** WRITE (reads too, through the owner connection: local only). */
export async function kitSql<T extends Record<string, unknown> = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: assertLocalDbUrl(process.env.DB_URL), application_name: 'sannidhi-e2e-04a' });
  await client.connect();
  try {
    return (await client.query(text, params)).rows as T[];
  } finally {
    await client.end();
  }
}

export type KitAuditRow = { action: string; actor_id: string | null; entity_type: string; entity_id: string; details: Record<string, unknown> };

/** WRITE (owner read). audit_log rows for one kit, tier, pooja, type or setting, oldest first. */
export async function kitAudit(entityId: string): Promise<KitAuditRow[]> {
  return kitSql<KitAuditRow>(
    'select action, actor_id, entity_type, entity_id::text, details from public.audit_log where entity_id = $1 order by created_at, id',
    [entityId],
  );
}

/**
 * WRITE. "Another admin" edits a row without the UI: bumps updated_at (and optionally sets one text column), so a
 * page opened earlier holds a stale token (FR-5, AC-5). Table must be one of the four admin-editable kit tables.
 */
export async function touchRow(table: 'pooja_types' | 'poojas' | 'kits' | 'kit_tiers', id: string, set?: { column: 'name'; value: string }): Promise<string> {
  const allowed = ['pooja_types', 'poojas', 'kits', 'kit_tiers'];
  if (!allowed.includes(table)) throw new Error(`touchRow: ${table} is not a kit table`);
  const rows = set
    ? await kitSql<{ updated_at: string }>(`update public.${table} set name = $2 where id = $1 returning updated_at::text`, [id, set.value])
    : await kitSql<{ updated_at: string }>(`update public.${table} set updated_at = clock_timestamp() where id = $1 returning updated_at::text`, [id]);
  if (!rows[0]) throw new Error(`touchRow: no ${table} row ${id}`);
  return rows[0].updated_at;
}

/** One owner transaction acting as the fixture store admin (JWT claims, role authenticated). */
async function asStoreAdmin<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: assertLocalDbUrl(process.env.DB_URL), application_name: 'sannidhi-e2e-04a' });
  await client.connect();
  try {
    const sa = await client.query('select id from public.profiles where lower(email) = lower($1)', [SA_EMAIL]);
    if (!sa.rows[0]) throw new Error(`asStoreAdmin: no profile for ${SA_EMAIL}`);
    await client.query('begin');
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: sa.rows[0].id, role: 'authenticated' })]);
    await client.query('set local role authenticated');
    const out = await fn(client);
    await client.query('commit');
    return out;
  } catch (e) {
    await client.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    await client.end();
  }
}

export type SqlTierLine = { variantId: string; role: 'included' | 'optional'; quantity: number; pricePaise?: number; mrpPaise?: number };
export type SqlTier = {
  tierId: string;
  kitId: string;
  expectedUpdatedAt: string | null;
  slug: string;
  name: string;
  sortOrder?: number;
  isPopular?: boolean;
  pricing: { mode: 'fixed'; pricePaise: number } | { mode: 'calculated'; discountType: 'none' | 'percent' | 'amount'; discountValue: number };
  lines: SqlTierLine[];
};

/** WRITE. public.save_kit_tier as the fixture store admin (exactly what the admin action writes). */
export async function saveTierViaSql(t: SqlTier): Promise<{ tier_id: string; updated_at: string; replayed: boolean }> {
  const [mode, fixed, dtype, dvalue] =
    t.pricing.mode === 'fixed' ? ['fixed', t.pricing.pricePaise, 'none', 0] : ['calculated', null, t.pricing.discountType, t.pricing.discountValue];
  const lines = t.lines.map((l) => ({ variant_id: l.variantId, role: l.role, quantity: l.quantity, price_paise: l.pricePaise, mrp_paise: l.mrpPaise }));
  return asStoreAdmin(async (c) => {
    const r = await c.query(
      `select tier_id::text, updated_at::text, replayed from public.save_kit_tier($1, $2, $3, $4, $5, null, null, $6, $7, $8, $9, $10, $11, $12::jsonb)`,
      [t.tierId, t.kitId, t.expectedUpdatedAt, t.slug, t.name, t.sortOrder ?? 0, t.isPopular ?? false, mode, fixed, dtype, dvalue, JSON.stringify(lines)],
    );
    return r.rows[0] as { tier_id: string; updated_at: string; replayed: boolean };
  });
}

/** WRITE. public.set_kit_tier_active as the fixture store admin. */
export async function setTierActiveViaSql(tierId: string, active: boolean, expectedUpdatedAt: string): Promise<{ is_active: boolean; kit_is_active: boolean }> {
  return asStoreAdmin(async (c) => {
    const r = await c.query('select is_active, kit_is_active from public.set_kit_tier_active($1, $2, $3)', [tierId, active, expectedUpdatedAt]);
    return r.rows[0] as { is_active: boolean; kit_is_active: boolean };
  });
}

/**
 * WRITE, @writes @local-only callers only (project `exclusive`). Deactivates every active kit and pooja as the owner
 * (A11Y-9 no-data branch) and returns a restore function for `finally`, which re-activates exactly those rows.
 */
export async function deactivateAllKitsLocalOnly(): Promise<() => Promise<void>> {
  const kits = await kitSql<{ id: string }>('update public.kits set is_active = false where is_active returning id::text');
  const poojas = await kitSql<{ id: string }>('update public.poojas set is_active = false where is_active returning id::text');
  return async () => {
    if (poojas.length) await kitSql('update public.poojas set is_active = true where id = any($1::uuid[]) and not is_active', [poojas.map((r) => r.id)]);
    if (kits.length) await kitSql('update public.kits set is_active = true where id = any($1::uuid[]) and not is_active', [kits.map((r) => r.id)]);
  };
}
