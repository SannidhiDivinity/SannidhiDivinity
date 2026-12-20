import type { StaffRole } from '@/lib/validation/staff-roles';

/** One person-role pair as the staff-roles page shows it (dates pre-formatted on the server). */
export type StaffRow = {
  id: string;
  userId: string;
  email: string;
  displayName: string | null;
  role: StaffRole;
  grantedText: string;
  /** The only store_admin role: shown as text, never revocable from the UI (AC-21). */
  lastAdmin: boolean;
  /** The viewer's own store_admin role (the dialog adds the self-revoke line). */
  selfAdmin: boolean;
};
