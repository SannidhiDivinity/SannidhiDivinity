// Result shape of the staff-roles server actions (spec §5.3, Part B §7).
export type StaffField = 'email' | 'role' | 'reason';

export type StaffActionError = {
  code: string;
  message: string;
  fieldErrors?: Partial<Record<StaffField, string[]>>;
};

export type StaffActionResult = { ok: true; created?: boolean; message: string } | { error: StaffActionError };
