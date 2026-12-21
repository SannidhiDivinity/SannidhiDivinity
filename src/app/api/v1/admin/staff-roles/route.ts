// GET / POST /api/v1/admin/staff-roles (spec §5.2). Thin: role check (401/403) first, then Origin
// (POST), then Zod, then the service with the caller's user-scoped client.
import { z } from 'zod';
import { GrantStaffRoleInput, StaffRole } from '@/lib/validation/staff-roles';
import { requireRole } from '@/server/auth/session';
import { assertSameOrigin } from '@/server/http/origin';
import { created, ok, withErrors } from '@/server/http/respond';
import { checkIdempotencyKey, parseWith, readJson } from '@/server/http/validation';
import { grantStaffRole, listStaffRoles } from '@/server/services/staff-roles';

const ListQuery = z.object({ role: StaffRole.optional() });

export const GET = withErrors(async (req: Request) => {
  const { supabase } = await requireRole('api.staffRoles');
  const role = new URL(req.url).searchParams.get('role');
  const query = parseWith(ListQuery, role === null ? {} : { role });
  const rows = query.role ? await listStaffRoles(supabase, { role: query.role }) : await listStaffRoles(supabase);
  return ok(rows);
});

export const POST = withErrors(async (req: Request) => {
  const { supabase, user } = await requireRole('api.staffRoles');
  assertSameOrigin(req);
  checkIdempotencyKey(req);
  const input = parseWith(GrantStaffRoleInput, await readJson(req));
  const result = await grantStaffRole(supabase, user.id, input);
  return result.created ? created(result.row) : ok(result.row);
});
