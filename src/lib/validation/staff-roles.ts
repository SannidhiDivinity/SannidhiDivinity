// Staff-role input validation (spec §5.2, C3, §5.1 Idempotency-Key). Zod v4.
import { z } from 'zod';

export const STAFF_ROLES = [
  'store_admin',
  'inventory_operator',
  'fulfilment_operator',
  'priest_coordinator',
  'prohithar',
] as const;

export const StaffRole = z.enum(STAFF_ROLES);
export type StaffRole = z.infer<typeof StaffRole>;

export const GrantStaffRoleInput = z
  .object({
    email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
    role: StaffRole,
  })
  .strict();
export type GrantStaffRoleInput = z.infer<typeof GrantStaffRoleInput>;

export const StaffRoleId = z.uuid();

// C3: the revoke reason is stored in audit_log.reason (5–500 characters after trimming).
export const RevokeStaffRoleInput = z.object({ reason: z.string().trim().min(5).max(500) }).strict();
export type RevokeStaffRoleInput = z.infer<typeof RevokeStaffRoleInput>;

// Accepted and validated, unused in 01: grant and revoke are idempotent by construction (spec §5.1, §8.4).
export const IdempotencyKey = z.string().min(1).max(255);

export type StaffRoleDto = {
  id: string;
  userId: string;
  email: string | null;
  displayName: string | null;
  role: StaffRole;
  grantedAt: string;
  grantedByEmail: string | null;
};
