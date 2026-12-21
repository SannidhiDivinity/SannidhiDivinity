// DELETE /api/v1/admin/staff-roles/{id} (spec §5.2, C3): JSON body { reason } (5–500 chars, trimmed).
// Role check (401/403) first, then Origin, then Zod, then revoke_staff_role through the service.
import { RevokeStaffRoleInput, StaffRoleId } from '@/lib/validation/staff-roles';
import { requireRole } from '@/server/auth/session';
import { assertSameOrigin } from '@/server/http/origin';
import { noContent, withErrors } from '@/server/http/respond';
import { checkIdempotencyKey, parseWith, readJson } from '@/server/http/validation';
import { revokeStaffRole } from '@/server/services/staff-roles';

export const DELETE = withErrors(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { supabase } = await requireRole('api.staffRoles');
  assertSameOrigin(req);
  checkIdempotencyKey(req);
  const id = parseWith(StaffRoleId, (await ctx.params).id);
  const { reason } = parseWith(RevokeStaffRoleInput, await readJson(req));
  await revokeStaffRole(supabase, id, reason);
  return noContent();
});
