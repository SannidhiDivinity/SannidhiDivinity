// Server-side auth layer (spec §5.4, FR-5, NFR-P2, AC-10–14).
// Identity comes from auth.getClaims() (JWT verified, never getSession()); roles are read from Postgres
// on every call (AC-13), never from JWT claims or cookies.
// Page sections redirect anon users to /sign-in and render 403 via forbidden(); API sections ('api.*')
// throw AppError 401/403 for withErrors() to turn into JSON.
import 'server-only';
import { forbidden, redirect } from 'next/navigation';
import { cache } from 'react';
import { messages } from '@/lib/i18n/messages/en';
import {
  ACTION_ROLES,
  canAccess,
  isApiSection,
  sectionPath,
  type AdminAction,
  type AdminPageSection,
  type AdminSection,
} from '@/lib/auth/permissions';
import { STAFF_ROLES, type StaffRole } from '@/lib/validation/staff-roles';
import { AppError, fromPostgrest } from '@/server/http/errors';
import { createClient, type Db } from '@/server/supabase/server';

export type CurrentUser = { id: string; email: string | null };
export type Ctx = { user: CurrentUser; supabase: Db };
export type StaffCtx = Ctx & { roles: StaffRole[] };

async function claimsUser(supabase: Db): Promise<CurrentUser | null> {
  try {
    const { data, error } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (error || !claims || typeof claims.sub !== 'string' || claims.sub.length === 0) return null;
    return { id: claims.sub, email: typeof claims.email === 'string' && claims.email ? claims.email : null };
  } catch {
    // Auth unreachable: render signed out rather than fail the page (Part B §3).
    return null;
  }
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  try {
    return await claimsUser(await createClient());
  } catch {
    return null;
  }
}

export async function getMyRoles(supabase: Db, userId?: string): Promise<StaffRole[]> {
  const id = userId ?? (await claimsUser(supabase))?.id;
  if (!id) return [];
  const { data, error } = await supabase.from('staff_roles').select('role').eq('user_id', id);
  if (error) throw fromPostgrest(error);
  const known: readonly string[] = STAFF_ROLES;
  return (data ?? []).map((r) => r.role as string).filter((r): r is StaffRole => known.includes(r));
}

function signInUrl(next?: string): string {
  return next ? `/sign-in?next=${encodeURIComponent(next)}` : '/sign-in';
}

async function userOrNull(): Promise<Ctx | null> {
  const supabase = await createClient();
  const user = await claimsUser(supabase);
  return user ? { user, supabase } : null;
}

export async function requireUser(opts?: { next?: string }): Promise<Ctx> {
  const ctx = await userOrNull();
  if (!ctx) redirect(signInUrl(opts?.next));
  return ctx;
}

/**
 * Signed-in user + roles, read once per server render: the admin layout, a page and its generateMetadata
 * share one getClaims() and one roles query (NFR-P2). React's cache() is request-scoped (and a plain call
 * outside a server render), so a role revoked in Postgres applies on the next request (AC-13).
 */
const staffContext = cache(async (): Promise<StaffCtx | null> => {
  const ctx = await userOrNull();
  if (!ctx) return null;
  return { ...ctx, roles: await getMyRoles(ctx.supabase, ctx.user.id) };
});

export async function requireStaff(): Promise<StaffCtx> {
  const ctx = await staffContext();
  if (!ctx) redirect(signInUrl('/admin'));
  if (ctx.roles.length === 0) forbidden();
  return ctx;
}

export async function requireRole(section: AdminSection): Promise<StaffCtx> {
  if (isApiSection(section)) {
    const ctx = await userOrNull();
    if (!ctx) throw new AppError('UNAUTHENTICATED', 401, messages.api.errors.unauthenticated);
    const roles = await getMyRoles(ctx.supabase, ctx.user.id);
    if (!canAccess(roles, section)) throw new AppError('FORBIDDEN', 403, messages.api.errors.forbidden);
    return { ...ctx, roles };
  }
  const ctx = await staffContext();
  if (!ctx) redirect(signInUrl(sectionPath(section)));
  if (!canAccess(ctx.roles, section)) forbidden();
  return ctx;
}

/**
 * Page title for an admin page, resolved without throwing: the section's own title only when the viewer
 * may open it, otherwise the 403 title, so a refused page never names the section (Part B §8). Shares the
 * request's cached role lookup with requireRole(); the page itself still calls requireRole().
 */
export async function adminPageTitle(section: AdminPageSection, title: string): Promise<string> {
  const ctx = await staffContext();
  return ctx && canAccess(ctx.roles, section) ? title : messages.accessDenied.metaTitle;
}

/**
 * The signed-in staff viewer when they may open `section` (and hold one of `roles`, when given), else null. Never
 * redirects or throws: generateMetadata uses it so a refused page's title names nothing (03a AC-41, Part B §1).
 */
export async function staffViewer(section: AdminPageSection, roles?: readonly StaffRole[]): Promise<StaffCtx | null> {
  const ctx = await staffContext();
  if (!ctx || !canAccess(ctx.roles, section)) return null;
  if (roles && !ctx.roles.some((r) => roles.includes(r))) return null;
  return ctx;
}

/**
 * Guard for admin server actions (03a FR-3, C16). Never redirects or renders 403: actions return an
 * ActionResult, so refusals are thrown as AppError (UNAUTHENTICATED 401 / FORBIDDEN 403) for toActionError.
 * Roles are read from Postgres on every call (01 AC-13), never from JWT claims and never cached.
 */
export async function requireActionRole(action: AdminAction): Promise<{ userId: string; roles: StaffRole[]; supabase: Db }> {
  const ctx = await userOrNull();
  if (!ctx) throw new AppError('UNAUTHENTICATED', 401, messages.api.errors.unauthenticated);
  const roles = await getMyRoles(ctx.supabase, ctx.user.id);
  const allowed: readonly StaffRole[] = ACTION_ROLES[action];
  if (!roles.some((r) => allowed.includes(r))) throw new AppError('FORBIDDEN', 403, messages.api.errors.forbidden);
  return { userId: ctx.user.id, roles, supabase: ctx.supabase };
}

/**
 * Page guard for a page that only makes sense with a write action (03b NFR-S1, AC-16: /admin/catalogue/prices).
 * requireRole(section) first (anon → sign-in redirect, no section role → 403), then 403 unless a role in
 * ACTION_ROLES[action] is held. Shares the request's cached staff context; never throws AppError, never calls rpc.
 */
export async function requirePageAction(section: AdminPageSection, action: AdminAction): Promise<StaffCtx> {
  const ctx = await requireRole(section);
  const allowed: readonly StaffRole[] = ACTION_ROLES[action];
  if (!ctx.roles.some((r) => allowed.includes(r))) forbidden();
  return ctx;
}
