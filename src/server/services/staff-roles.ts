// Staff-roles domain service (spec §5.4, FR-6, AC-15–AC-21, C3, C4).
// Every function takes the caller's USER-SCOPED client, so RLS stays the final check; the service never
// creates its own client. JSON is camelCase here, snake_case in the database (spec §5.1).
import 'server-only';
import { messages } from '@/lib/i18n/messages/en';
import { STAFF_ROLES, type GrantStaffRoleInput, type StaffRole, type StaffRoleDto } from '@/lib/validation/staff-roles';
import { AppError, fromPostgrest } from '@/server/http/errors';
import type { Db } from '@/server/supabase/server';

export type { StaffRoleDto };

export type AuditEntryDto = {
  id: string;
  action: 'staff_role.granted' | 'staff_role.revoked';
  role: StaffRole | null;
  source: string | null;
  reason: string | null;
  actorEmail: string | null;
  subjectEmail: string | null;
  createdAt: string;
};

// staff_roles has two FKs to profiles, so each embed names its constraint.
const ROLE_COLUMNS =
  'id, user_id, role, granted_by, created_at, holder:profiles!staff_roles_user_id_fkey(email, display_name), granter:profiles!staff_roles_granted_by_fkey(email)';

type RoleRow = {
  id: string;
  user_id: string;
  role: string;
  granted_by: string | null;
  created_at: string;
  holder: { email: string | null; display_name: string | null } | null;
  granter: { email: string | null } | null;
};

function toDto(r: RoleRow): StaffRoleDto {
  return {
    id: r.id,
    userId: r.user_id,
    email: r.holder?.email ?? null,
    displayName: r.holder?.display_name ?? null,
    role: r.role as StaffRole,
    grantedAt: r.created_at,
    grantedByEmail: r.granter?.email ?? null,
  };
}

const roleIndex = (role: string) => (STAFF_ROLES as readonly string[]).indexOf(role);

/** Grouped by person (email), then in the fixed role order, so each person's roles sit together. */
function byPersonThenRole(a: StaffRoleDto, b: StaffRoleDto): number {
  const ea = a.email ?? '';
  const eb = b.email ?? '';
  if (ea !== eb) return ea < eb ? -1 : 1;
  return roleIndex(a.role) - roleIndex(b.role);
}

export async function listStaffRoles(db: Db, filter?: { role?: StaffRole }): Promise<StaffRoleDto[]> {
  let query = db.from('staff_roles').select(ROLE_COLUMNS);
  if (filter?.role) query = query.eq('role', filter.role);
  const { data, error } = await query;
  if (error) throw fromPostgrest(error);
  return ((data ?? []) as unknown as RoleRow[]).map(toDto).sort(byPersonThenRole);
}

export async function listRecentRoleAudit(db: Db, limit = 20): Promise<AuditEntryDto[]> {
  const { data, error } = await db
    .from('audit_log')
    .select('id, actor_id, action, subject_user_id, details, reason, created_at')
    .eq('entity_type', 'staff_roles')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw fromPostgrest(error);
  const rows = data ?? [];

  // audit_log has no FK to profiles (entries outlive users): look the emails up by id.
  const ids = [...new Set(rows.flatMap((r) => [r.actor_id, r.subject_user_id]).filter((v): v is string => !!v))];
  const emails = new Map<string, string | null>();
  if (ids.length > 0) {
    const { data: people, error: peopleError } = await db.from('profiles').select('id, email').in('id', ids);
    if (peopleError) throw fromPostgrest(peopleError);
    for (const p of people ?? []) emails.set(p.id, p.email);
  }

  return rows.map((r) => {
    const details = (r.details ?? {}) as Record<string, unknown>;
    return {
      id: r.id,
      action: r.action as AuditEntryDto['action'],
      role: typeof details.role === 'string' ? (details.role as StaffRole) : null,
      source: typeof details.source === 'string' ? details.source : null,
      reason: r.reason ?? null,
      actorEmail: r.actor_id ? (emails.get(r.actor_id) ?? null) : null,
      subjectEmail: r.subject_user_id ? (emails.get(r.subject_user_id) ?? null) : null,
      createdAt: r.created_at,
    };
  });
}

export async function grantStaffRole(
  db: Db,
  actorId: string,
  input: GrantStaffRoleInput,
): Promise<{ row: StaffRoleDto; created: boolean }> {
  // Exact match on the normalised email: ilike would treat "_" and "%" as wildcards (wrong person).
  const email = input.email.trim().toLowerCase();
  const { data: person, error: lookupError } = await db.from('profiles').select('id').eq('email', email).maybeSingle();
  if (lookupError) throw fromPostgrest(lookupError);
  if (!person) throw new AppError('USER_NOT_FOUND', 404, messages.staff.errors.userNotFound);

  // insert … on conflict (user_id, role) do nothing (never DO UPDATE: roles are not edited).
  const { data: inserted, error: insertError } = await db
    .from('staff_roles')
    .upsert({ user_id: person.id, role: input.role, granted_by: actorId }, { onConflict: 'user_id,role', ignoreDuplicates: true })
    .select(ROLE_COLUMNS);
  if (insertError) throw fromPostgrest(insertError);
  const created = (inserted ?? []) as unknown as RoleRow[];
  if (created.length > 0) return { row: toDto(created[0]), created: true };

  // Already held (C4): return the existing row.
  const { data: existing, error: existingError } = await db
    .from('staff_roles')
    .select(ROLE_COLUMNS)
    .eq('user_id', person.id)
    .eq('role', input.role)
    .maybeSingle();
  if (existingError) throw fromPostgrest(existingError);
  if (!existing) throw new AppError('NOT_FOUND', 404, messages.api.errors.notFound);
  return { row: toDto(existing as unknown as RoleRow), created: false };
}

/** C3: the reason and the delete share one call (revoke_staff_role); a direct delete is refused by the trigger. */
export async function revokeStaffRole(db: Db, id: string, reason: string): Promise<void> {
  const { data, error } = await db.rpc('revoke_staff_role', { p_id: id, p_reason: reason });
  if (error) throw fromPostgrest(error);
  if (!data) throw new AppError('NOT_FOUND', 404, messages.api.errors.notFound);
}
