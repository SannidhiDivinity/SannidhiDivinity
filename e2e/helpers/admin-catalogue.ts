// 03a admin catalogue / inventory e2e helpers (plan step 15; spec Part C §1, §3, §5). Tester-owned.
// WRITE helpers are listed in ADMIN_WRITE_HELPERS: every test that calls one carries @writes
// (tests/unit/ci/smoke-tags.test.ts, 03a block). They seed, read or write the LOCAL database through the owner
// connection (DB_URL, host-guarded to 127.0.0.1/localhost), or capture / replay server-action requests.
// Everything else here is hosted-safe: GET-only page reads as the fixed fixture users.
import { expect, request as apiRequest, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page, type Request } from '@playwright/test';
import pg from 'pg';
import { messages } from '../../src/lib/i18n/messages/en';
import { seedAdminScenario, type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { assertLocalDbUrl } from '../../tests/fixtures/local-db';
import { runId } from '../../tests/fixtures/pg-local';
import { ANON_STATE, storageStatePath, type Principal } from '../../tests/fixtures/users';

/** Server actions are POSTs to the page URL carrying this header (Next.js). */
const ACTION_HEADER = 'next-action';

export const ADMIN_WRITE_HELPERS = [
  'seedScenario',
  'sql',
  'auditRows',
  'auditCount',
  'movementsOf',
  'captureAction',
  'replayAction',
  'deactivateCategory',
] as const;

export const paths = {
  products: '/admin/catalogue',
  productNew: '/admin/catalogue/products/new',
  product: (id: string) => `/admin/catalogue/products/${id}`,
  variants: (id: string) => `/admin/catalogue/products/${id}/variants`,
  variantNew: (id: string) => `/admin/catalogue/products/${id}/variants/new`,
  variant: (id: string, variantId: string) => `/admin/catalogue/products/${id}/variants/${variantId}`,
  images: (id: string) => `/admin/catalogue/products/${id}/images`,
  history: (id: string) => `/admin/catalogue/products/${id}/history`,
  categories: '/admin/catalogue/categories',
  categoryNew: '/admin/catalogue/categories/new',
  category: (id: string) => `/admin/catalogue/categories/${id}`,
  inventory: '/admin/inventory',
  receive: (variantId: string) => `/admin/inventory/variants/${variantId}/receive`,
} as const;

export const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
/** A well-formed id that no row has (admin 404 checks). */
export const MISSING_ID = '00000000-0000-4000-8000-0000000e3a00';

export const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024;

/** Browser context signed in as a fixture principal (storage state from global setup), or anon. */
export function contextAs(browser: Browser, principal: Principal): Promise<BrowserContext> {
  return browser.newContext({ storageState: principal === 'anon' ? { ...ANON_STATE, cookies: [], origins: [] } : storageStatePath(principal) });
}

/** The 403 page (01 AccessDenied) for a GET that the server refused. */
export async function expectAccessDenied(page: Page, status: number | undefined) {
  expect(status).toBe(403);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.accessDenied.title);
}

/**
 * Names of the product rows/cards in `scope` (normally main), in DOM order, de-duplicated. Only links to a product
 * detail page (`/admin/catalogue/products/<uuid>`) count, so the "Add product" link (`…/products/new`) and any
 * per-row sub-page links are never mistaken for list entries.
 */
export async function productListNames(scope: Locator): Promise<string[]> {
  const detail = new RegExp(`^/admin/catalogue/products/${UUID.source}$`);
  const links = await scope
    .locator('a[href^="/admin/catalogue/products/"]')
    .evaluateAll((els) => els.map((a) => ({ href: a.getAttribute('href') ?? '', text: (a.textContent ?? '').trim() })));
  const names = links.filter((l) => detail.test(l.href) && l.text).map((l) => l.text);
  return names.filter((t, i, a) => a.indexOf(t) === i);
}

/** Product id from the products list (GET /admin/catalogue?q=…): the href of the row link named `name`. */
export async function productIdFromList(page: Page, q: string, name: string): Promise<string> {
  await page.goto(`${paths.products}?q=${encodeURIComponent(q)}`);
  const href = await page.getByRole('main').getByRole('link', { name, exact: true }).first().getAttribute('href');
  const id = href?.match(new RegExp(`^/admin/catalogue/products/(${UUID.source})$`))?.[1];
  if (!id) throw new Error(`no product link "${name}" for q=${q} (href ${href})`);
  return id;
}

/** Variant id from the variants page: the href of "Edit variant {SKU}" (SA) or "Receive stock for {SKU}". */
export async function variantIdFromPage(page: Page, productId: string, sku: string): Promise<string> {
  await page.goto(paths.variants(productId));
  const link = page.getByRole('main').getByRole('link', { name: `Receive stock for ${sku}`, exact: true });
  const href = await link.first().getAttribute('href');
  const id = href?.match(new RegExp(`/admin/inventory/variants/(${UUID.source})/receive`))?.[1];
  if (!id) throw new Error(`no receive link for ${sku} (href ${href})`);
  return id;
}

/** Category id from the categories tree: the href of the row link named `name`. */
export async function categoryIdFromTree(page: Page, name: string): Promise<string> {
  await page.goto(paths.categories);
  const href = await page.getByRole('main').getByRole('link', { name, exact: true }).first().getAttribute('href');
  const id = href?.match(new RegExp(`^/admin/catalogue/categories/(${UUID.source})$`))?.[1];
  if (!id) throw new Error(`no category link "${name}" (href ${href})`);
  return id;
}

/**
 * Hosted-safe dialog check (spec Part C §1): run `fn` (open a confirm dialog, read it, cancel it) and assert no
 * server-action request was sent meanwhile. Impact figures are read when the page or dialog loads, never by an action.
 */
export async function expectNoActionCall(page: Page, fn: () => Promise<void>) {
  const calls: string[] = [];
  const onRequest = (req: Request) => {
    if (req.method() === 'POST' && req.headers()[ACTION_HEADER]) calls.push(req.url());
  };
  page.on('request', onRequest);
  try {
    await fn();
    await page.waitForTimeout(300);
  } finally {
    page.off('request', onRequest);
  }
  expect(calls, 'no server action may run').toEqual([]);
}

// ------------------------------------------------------------------------------------------------------------
// WRITE helpers (ephemeral stacks only; callers carry @writes)
// ------------------------------------------------------------------------------------------------------------

/** WRITE. A fresh Part B §14 scenario (tests/fixtures/admin-catalogue.ts) under a new run id. */
export async function seedScenario(): Promise<AdminScenario> {
  return seedAdminScenario(runId());
}

/** WRITE (reads too, through the owner connection: local only). */
export async function sql<T extends Record<string, unknown> = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: assertLocalDbUrl(process.env.DB_URL), application_name: 'sannidhi-e2e' });
  await client.connect();
  try {
    return (await client.query(text, params)).rows as T[];
  } finally {
    await client.end();
  }
}

export type AuditRow = { action: string; actor_id: string | null; entity_type: string; entity_id: string; details: Record<string, unknown>; created_at: string };

/** WRITE (owner read). audit_log rows for one entity, oldest first. */
export async function auditRows(entityId: string): Promise<AuditRow[]> {
  return sql<AuditRow>(
    'select action, actor_id, entity_type, entity_id, details, created_at from public.audit_log where entity_id = $1 order by created_at, id',
    [entityId],
  );
}

/** WRITE (owner read). Number of audit_log rows for one entity. */
export async function auditCount(entityId: string): Promise<number> {
  const rows = await sql<{ n: string }>('select count(*)::text as n from public.audit_log where entity_id = $1', [entityId]);
  return Number(rows[0]?.n ?? 0);
}

export type MovementRow = { movement_type: string; quantity: number; reference: string | null; idempotency_key: string | null; actor_id: string | null; reason: string };

/** WRITE (owner read). stock_movements of one variant, oldest first. */
export async function movementsOf(variantId: string): Promise<MovementRow[]> {
  return sql<MovementRow>(
    'select movement_type::text, quantity, reference, idempotency_key, actor_id, reason from public.stock_movements where variant_id = $1 order by created_at, id',
    [variantId],
  );
}

/** WRITE. Makes a category inactive again (finally-blocks of @local-only tests: keep /shop as the 02 specs expect). */
export async function deactivateCategory(categoryId: string): Promise<void> {
  await sql('update public.categories set is_active = false where id = $1 and is_active', [categoryId]);
}

export type CapturedAction = { url: string; headers: Record<string, string>; body: Buffer };

/**
 * WRITE. Runs `trigger` (a UI interaction that submits a server action) and records the first server-action
 * request it sends. With `abort: true` the request never reaches the server, so nothing changes and the captured
 * token stays fresh for a later replay (spec Part C §5 capture-and-replay).
 */
export async function captureAction(page: Page, trigger: () => Promise<void>, opts: { abort?: boolean; match?: string } = {}): Promise<CapturedAction> {
  let captured: CapturedAction | undefined;
  const handler = async (route: import('@playwright/test').Route) => {
    const req = route.request();
    const body = req.postDataBuffer() ?? Buffer.alloc(0);
    const isAction = req.method() === 'POST' && !!req.headers()[ACTION_HEADER];
    if (!captured && isAction && (!opts.match || body.toString('utf8').includes(opts.match))) {
      captured = { url: req.url(), headers: await req.allHeaders(), body };
      if (opts.abort) return route.abort('failed');
    }
    return route.continue();
  };
  await page.route('**/*', handler);
  try {
    await trigger();
    await expect.poll(() => !!captured, { timeout: 10_000 }).toBe(true);
  } finally {
    await page.unroute('**/*', handler);
  }
  return captured!;
}

/**
 * Multipart part for a server-action form field. React 19.3 `encodeReply` sends FormData fields as `_<n>_<field>`
 * (formFieldPrefix + "_" + id + "_", e.g. `_1_quantity`); older `<n>_<field>` and a plain `<field>` are accepted too.
 */
function actionFieldPattern(field: string): RegExp {
  return new RegExp(`(name="(?:_?\\d+_)?${field}"\\r\\n\\r\\n)([^\\r]*)`);
}

/** Value of a server-action form field in a captured multipart body, or undefined when absent. */
export function actionFieldValue(body: Buffer | string, field: string): string | undefined {
  return actionFieldPattern(field).exec(typeof body === 'string' ? body : body.toString('utf8'))?.[2];
}

/**
 * Rewrites one server-action form field in a captured multipart body. Throws when the field is absent or (with
 * `from`) holds another value, so a crafted replay can never silently re-send the original request.
 */
export function setActionField(body: string, field: string, value: string, from?: string): string {
  const current = actionFieldValue(body, field);
  if (current === undefined) throw new Error(`server-action body has no field "${field}"`);
  if (from !== undefined && current !== from) throw new Error(`field "${field}" is "${current}", expected "${from}"`);
  return body.replace(actionFieldPattern(field), (_m, head: string) => `${head}${value}`);
}

/**
 * WRITE. Re-sends a captured server-action request from another principal's cookies (or the same one), with an
 * optional body rewrite. Returns the status and the raw RSC response text, which holds the ActionResult JSON.
 */
export async function replayAction(
  request: APIRequestContext,
  action: CapturedAction,
  rewrite: (body: string) => string = (b) => b,
): Promise<{ status: number; text: string; location?: string }> {
  const keep = ['content-type', ACTION_HEADER, 'next-router-state-tree', 'accept', 'origin'];
  const headers = Object.fromEntries(Object.entries(action.headers).filter(([k]) => keep.includes(k.toLowerCase())));
  headers.origin ??= new URL(action.url).origin;
  const res = await request.post(action.url, { headers, data: Buffer.from(rewrite(action.body.toString('latin1')), 'latin1'), maxRedirects: 0 });
  return { status: res.status(), text: await res.text(), location: res.headers()['location'] };
}

/** An APIRequestContext with a principal's cookies (for replays). Caller disposes it. */
export async function requestAs(principal: Principal, baseURL: string | undefined): Promise<APIRequestContext> {
  return apiRequest.newContext({
    baseURL,
    storageState: principal === 'anon' ? { cookies: [], origins: [] } : storageStatePath(principal),
  });
}

/** The ActionResult error code inside an RSC action response, if any. */
export function actionErrorCode(text: string): string | null {
  return /"error":\{"code":"([A-Z_]+)"/.exec(text)?.[1] ?? null;
}

export type { AdminScenario };
