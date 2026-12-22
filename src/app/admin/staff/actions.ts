'use server';
// Staff-roles server actions (spec §5.3, Part B §7, AC-15–AC-21, C3, C4). Each action checks the role
// itself (AC-14) before reading the form, then calls the service with the caller's user-scoped client.
import { revalidatePath } from 'next/cache';
import { messages } from '@/lib/i18n/messages/en';
import { GrantStaffRoleInput, RevokeStaffRoleInput, StaffRole, StaffRoleId } from '@/lib/validation/staff-roles';
import { requireRole } from '@/server/auth/session';
import { AppError } from '@/server/http/errors';
import { toAppError } from '@/server/http/respond';
import { grantStaffRole, revokeStaffRole } from '@/server/services/staff-roles';
import type { StaffActionError, StaffActionResult } from './types';

const t = messages.staff;
const STAFF_PATH = '/admin/staff';

const fail = (error: StaffActionError): StaffActionResult => ({ error });
const field = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');

/** Known outcomes keep their code; anything else is the generic nothing-changed message (no raw text). */
function failure(e: unknown): StaffActionResult {
  const err: AppError = toAppError(e);
  if (err.code === 'USER_NOT_FOUND') {
    return fail({ code: err.code, message: t.errors.userNotFound, fieldErrors: { email: [t.errors.userNotFound] } });
  }
  if (err.code === 'LAST_STORE_ADMIN') return fail({ code: err.code, message: t.errors.lastAdmin });
  if (err.code === 'VALIDATION_FAILED') {
    return fail({ code: err.code, message: t.errors.reasonTooShort, fieldErrors: { reason: [t.errors.reasonTooShort] } });
  }
  if (err.code === 'NOT_FOUND' || err.code === 'FORBIDDEN') return fail({ code: err.code, message: err.message });
  return fail({ code: 'INTERNAL', message: t.errors.server });
}

export async function grantStaffRoleAction(_prev: StaffActionResult | undefined, formData: FormData): Promise<StaffActionResult> {
  const { supabase, user } = await requireRole('staff');

  const email = field(formData.get('email'));
  const role = field(formData.get('role'));
  const fieldErrors: StaffActionError['fieldErrors'] = {};
  if (!GrantStaffRoleInput.shape.email.safeParse(email).success) fieldErrors.email = [t.errors.invalidEmail];
  if (!StaffRole.safeParse(role).success) fieldErrors.role = [t.errors.chooseRole];
  if (fieldErrors.email || fieldErrors.role) {
    return fail({ code: 'VALIDATION_FAILED', message: messages.api.errors.validation, fieldErrors });
  }
  const input = GrantStaffRoleInput.parse({ email, role });

  try {
    const { created } = await grantStaffRole(supabase, user.id, input);
    const label = t.roles[input.role];
    if (!created) return { ok: true, created: false, message: t.alreadyHolds(input.email, label) };
    revalidatePath(STAFF_PATH);
    return { ok: true, created: true, message: t.granted(label, input.email) };
  } catch (e) {
    return failure(e);
  }
}

export async function revokeStaffRoleAction(_prev: StaffActionResult | undefined, formData: FormData): Promise<StaffActionResult> {
  const { supabase } = await requireRole('staff');

  const reason = RevokeStaffRoleInput.safeParse({ reason: field(formData.get('reason')) });
  if (!reason.success) {
    return fail({ code: 'VALIDATION_FAILED', message: t.errors.reasonTooShort, fieldErrors: { reason: [t.errors.reasonTooShort] } });
  }
  const id = StaffRoleId.safeParse(field(formData.get('id')));
  if (!id.success) return fail({ code: 'VALIDATION_FAILED', message: messages.api.errors.validation });

  // Label and email for the toast come from the form (display only; the id decides what is revoked).
  const role = StaffRole.safeParse(field(formData.get('role')));
  const email = field(formData.get('email'));

  try {
    await revokeStaffRole(supabase, id.data, reason.data.reason);
  } catch (e) {
    return failure(e);
  }
  revalidatePath(STAFF_PATH);
  return {
    ok: true,
    message: role.success && email ? t.revoked(t.roles[role.data], email) : messages.staff.confirmRevoke,
  };
}
