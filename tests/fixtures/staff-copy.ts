// Staff & roles copy added in step 14 (Part B §7; C4 info note). The keys are asserted in
// tests/unit/i18n/messages.test.ts; tests read them through this typed view so the suites compile before
// the builder adds them to src/lib/i18n/messages/en.ts (same names, same signatures).
import { messages } from '../../src/lib/i18n/messages/en';

type RoleEmail = (roleLabel: string, email: string) => string;

export type StaffCopyContract = {
  /** Success toast: "Granted Inventory operator to x@example.test." */
  granted: RoleEmail;
  /** Success toast: "Revoked Store admin from x@example.test." */
  revoked: RoleEmail;
  /** C4 info note (not an error): "x@example.test is already an Inventory operator." (a/an by role label). */
  alreadyHolds: (email: string, roleLabel: string) => string;
  /** Revoke dialog title: "Revoke Store admin from x@example.test?" */
  revokeTitle: RoleEmail;
  /** Accessible name of each row's Revoke button (visible text "Revoke"): "Revoke Store admin from x@example.test" */
  revokeLabel: RoleEmail;
  /** Staff list heading: "Current staff (N)" */
  currentStaffCount: (n: number) => string;
  /** Shown when the viewer is the only staff member. */
  onlyStaff: string;
  /** Heading of the "last 20 role changes" section (AC-15). */
  auditTitle: string;
};

export const staffCopy = messages.staff as typeof messages.staff & StaffCopyContract;

/** Role label as the UI shows it (en.ts staff.roles). */
export const roleLabel = (role: keyof typeof messages.staff.roles): string => messages.staff.roles[role];
