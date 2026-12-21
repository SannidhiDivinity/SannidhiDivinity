// Staff & roles helpers for e2e specs (steps 13–14; Part B §7; zero-growth rules).
// WRITE helpers — every test that calls one MUST carry @writes (tests/unit/ci/smoke-tags.test.ts enforces it):
//   seedRole, removeRoles, apiGrant, apiRevoke, grantViaUi, confirmRevoke
// They only ever touch grant-target users or, in @local-only tests, the store_admin fixture, and always on
// an ephemeral stack. Read helpers (locators, roleRowsOf, auditRowsFor, idOf) are hosted-safe.
import { expect, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { createAdminClient, findUserId, type AdminClient } from '../../tests/fixtures/admin-client';
import { roleLabel, staffCopy } from '../../tests/fixtures/staff-copy';
import { ANON_STATE } from '../../tests/fixtures/users';
import { signInWithLink } from './auth';

export type StaffRole = keyof typeof messages.staff.roles;
export const STAFF_API = '/api/v1/admin/staff-roles';

let admin: AdminClient | undefined;
/** Service-role client (harness only; reads anywhere, writes only from the WRITE helpers above). */
export function adminDb(): AdminClient {
  admin ??= createAdminClient();
  return admin;
}

export async function idOf(email: string): Promise<string> {
  const id = await findUserId(adminDb(), email);
  if (!id) throw new Error(`no profile for ${email}`);
  return id;
}

export async function roleRowsOf(email: string): Promise<{ id: string; role: string; granted_by: string | null }[]> {
  const { data, error } = await adminDb().from('staff_roles').select('id, role, granted_by').eq('user_id', await idOf(email));
  if (error) throw new Error(`staff_roles read failed: ${error.message}`);
  return data ?? [];
}

export async function auditRowsFor(entityId: string) {
  const { data, error } = await adminDb()
    .from('audit_log')
    .select('id, actor_id, action, entity_type, entity_id, subject_user_id, details, reason, created_at')
    .eq('entity_type', 'staff_roles')
    .eq('entity_id', entityId)
    .order('created_at', { ascending: true });
  if (error) throw new Error(`audit_log read failed: ${error.message}`);
  return data ?? [];
}

/** WRITE. Gives `email` the role through the service client (audit source 'service_role'); returns the row id. */
export async function seedRole(email: string, role: StaffRole): Promise<string> {
  const user_id = await idOf(email);
  const { error } = await adminDb().from('staff_roles').upsert({ user_id, role }, { onConflict: 'user_id,role', ignoreDuplicates: true });
  if (error) throw new Error(`seedRole ${role} failed: ${error.message}`);
  const row = (await roleRowsOf(email)).find((r) => r.role === role);
  if (!row) throw new Error(`seedRole ${role}: row missing after insert`);
  return row.id;
}

/** WRITE. Removes roles of `email` (all, or only `only`) through the service client (no reason needed: no auth.uid()). */
export async function removeRoles(email: string, only?: StaffRole[]): Promise<void> {
  const rows = (await roleRowsOf(email)).filter((r) => !only || only.includes(r.role as StaffRole));
  if (rows.length === 0) return;
  const { error } = await adminDb().from('staff_roles').delete().in('id', rows.map((r) => r.id));
  if (error) throw new Error(`removeRoles failed: ${error.message}`);
}

const json = { 'content-type': 'application/json' };
const originOf = (baseURL: string | undefined) => new URL(baseURL ?? 'http://127.0.0.1:3000').origin;

/** WRITE. POST /api/v1/admin/staff-roles as the request context's user. */
export function apiGrant(request: APIRequestContext, baseURL: string | undefined, body: unknown) {
  return request.post(STAFF_API, { data: body, headers: { ...json, origin: originOf(baseURL) }, maxRedirects: 0 });
}

/** WRITE. DELETE /api/v1/admin/staff-roles/{id} with a JSON reason, as the request context's user. */
export function apiRevoke(request: APIRequestContext, baseURL: string | undefined, id: string, reason: string | undefined) {
  return request.delete(`${STAFF_API}/${id}`, {
    data: reason === undefined ? undefined : { reason },
    headers: { ...json, origin: originOf(baseURL) },
    maxRedirects: 0,
  });
}

/** A fresh browser context signed in as `email` through a magic link (no email sent). Close it when done. */
export async function contextSignedInAs(browser: Browser, email: string, baseURL: string | undefined): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL, storageState: { ...ANON_STATE, cookies: [], origins: [] } });
  const page = await context.newPage();
  await signInWithLink(page, email);
  await page.close();
  return context;
}

// ---------- Staff & roles page (Part B §7) ----------

export const staffPage = (page: Page) => ({
  h1: page.getByRole('heading', { level: 1, name: messages.staff.title }),
  email: page.getByLabel(messages.staff.emailLabel, { exact: true }),
  role: page.getByLabel(messages.staff.roleLabel, { exact: true }),
  grant: page.getByRole('button', { name: messages.staff.grant }),
  currentStaffHeading: page.getByRole('heading', { name: /^Current staff/ }),
  audit: page.getByRole('region', { name: staffCopy.auditTitle }),
});

/** The Revoke button of one person-role pair; accessible name "Revoke <Role> from <email>". */
export function revokeButton(page: Page, role: StaffRole, email: string): Locator {
  return page.getByRole('button', { name: staffCopy.revokeLabel(roleLabel(role), email), exact: true });
}

/** All visible per-row Revoke buttons, in DOM order. */
export function revokeButtons(page: Page): Locator {
  return page.getByRole('button', { name: /^Revoke .+ from .+@.+$/ });
}

export function revokeDialog(page: Page, role: StaffRole, email: string) {
  const dialog = page.getByRole('dialog', { name: staffCopy.revokeTitle(roleLabel(role), email) });
  return {
    dialog,
    reason: dialog.getByLabel(messages.staff.reasonLabel, { exact: true }),
    confirm: dialog.getByRole('button', { name: messages.staff.confirmRevoke }),
    cancel: dialog.getByRole('button', { name: messages.staff.cancel, exact: true }),
  };
}

export function statusMessage(page: Page, text: string): Locator {
  return page.getByRole('status').filter({ hasText: text });
}

/** WRITE. Fills and submits the grant form with the pointer. */
export async function grantViaUi(page: Page, email: string, role: StaffRole): Promise<void> {
  const f = staffPage(page);
  await f.email.fill(email);
  await f.role.selectOption({ label: roleLabel(role) });
  await f.grant.click();
}

/** WRITE. Opens the revoke dialog for (role, email), types the reason and confirms. */
export async function confirmRevoke(page: Page, role: StaffRole, email: string, reason: string): Promise<void> {
  await revokeButton(page, role, email).click();
  const d = revokeDialog(page, role, email);
  await expect(d.dialog).toBeVisible();
  await d.reason.fill(reason);
  await d.confirm.click();
}

/** The field is aria-invalid, its aria-describedby text holds `message`. */
export async function expectDescribedError(page: Page, field: Locator, message: string): Promise<void> {
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  const ids = ((await field.getAttribute('aria-describedby')) ?? '').split(/\s+/).filter(Boolean);
  expect(ids.length, 'aria-describedby is set').toBeGreaterThan(0);
  const described = await page.evaluate((list) => list.map((id) => document.getElementById(id)?.textContent ?? '').join(' '), ids);
  expect(described).toContain(message);
}

/** Role and accessible name of the first element `loc` matches, from Playwright's ARIA snapshot. */
export async function ariaOf(loc: Locator): Promise<{ role: string; name: string }> {
  const snap = await loc.first().ariaSnapshot();
  const m = /^- ([\w-]+)(?: "((?:[^"\\]|\\.)*)")?/m.exec(snap);
  return { role: m?.[1] ?? '', name: m?.[2] ? (JSON.parse(`"${m[2]}"`) as string) : '' };
}
