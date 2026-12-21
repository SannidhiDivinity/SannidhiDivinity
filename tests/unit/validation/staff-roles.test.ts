// Step 9 — staff-role input validation (spec §5.2, AC-16, AC-19, AC-20/C3, §5.1 Idempotency-Key).
// Contract ('@/lib/validation/staff-roles', zod v4):
//   STAFF_ROLES, StaffRole, GrantStaffRoleInput, StaffRoleId exactly as spec §5.2;
//   RevokeStaffRoleInput = z.object({ reason: z.string().trim().min(5).max(500) }).strict();
//   IdempotencyKey = string of 1–255 characters (the route reads the optional header and validates it when present).
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  GrantStaffRoleInput,
  IdempotencyKey,
  RevokeStaffRoleInput,
  STAFF_ROLES,
  StaffRole,
  StaffRoleId,
} from '@/lib/validation/staff-roles';
import { messages } from '@/lib/i18n/messages/en';

describe('STAFF_ROLES / StaffRole', () => {
  it('AC-19 the five roles, in schema order', () => {
    expect(STAFF_ROLES).toEqual(['store_admin', 'inventory_operator', 'fulfilment_operator', 'priest_coordinator', 'prohithar']);
  });

  it('AC-19 every role has a label in en.ts', () => {
    expect(Object.keys(messages.staff.roles).sort()).toEqual([...STAFF_ROLES].sort());
  });

  it('AC-19 StaffRole rejects anything else', () => {
    expect(StaffRole.safeParse('store_admin').success).toBe(true);
    expect(StaffRole.safeParse('admin').success).toBe(false);
    expect(StaffRole.safeParse('STORE_ADMIN').success).toBe(false);
  });
});

describe('GrantStaffRoleInput (AC-16, AC-19)', () => {
  it('AC-16 trims and lower-cases the email', () => {
    const r = GrantStaffRoleInput.safeParse({ email: '  E2E-Grant-Target@Sannidhi.TEST ', role: 'inventory_operator' });
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ email: 'e2e-grant-target@sannidhi.test', role: 'inventory_operator' });
  });

  it('AC-19 an invalid email gives fieldErrors.email', () => {
    const r = GrantStaffRoleInput.safeParse({ email: 'not-an-email', role: 'prohithar' });
    expect(r.success).toBe(false);
    expect(z.flattenError(r.error!).fieldErrors).toHaveProperty('email');
  });

  it('AC-19 an unknown role gives fieldErrors.role', () => {
    const r = GrantStaffRoleInput.safeParse({ email: 'a@example.test', role: 'owner' });
    expect(r.success).toBe(false);
    expect(z.flattenError(r.error!).fieldErrors).toHaveProperty('role');
  });

  it('AC-19 a missing role is refused', () => {
    expect(GrantStaffRoleInput.safeParse({ email: 'a@example.test' }).success).toBe(false);
  });

  it('AC-19 unknown keys are refused (strict), e.g. granted_by', () => {
    expect(
      GrantStaffRoleInput.safeParse({ email: 'a@example.test', role: 'prohithar', grantedBy: '11111111-1111-4111-8111-111111111111' })
        .success,
    ).toBe(false);
  });

  it('AC-19 an email over 254 characters is refused', () => {
    const email = `${'a'.repeat(64)}@${'b'.repeat(180)}.example.test`;
    expect(GrantStaffRoleInput.safeParse({ email, role: 'prohithar' }).success).toBe(false);
  });
});

describe('StaffRoleId (AC-20)', () => {
  it('AC-20 accepts a uuid and rejects anything else', () => {
    expect(StaffRoleId.safeParse('3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b').success).toBe(true);
    for (const v of ['abc', '', '3f1c2a4e5b6d4e7f8a9b0c1d2e3f4a5b', "1' or '1'='1"]) {
      expect(StaffRoleId.safeParse(v).success, v).toBe(false);
    }
  });
});

describe('RevokeStaffRoleInput (C3)', () => {
  it('C3 trims the reason', () => {
    const r = RevokeStaffRoleInput.safeParse({ reason: '  Left the store  ' });
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ reason: 'Left the store' });
  });

  it('C3 accepts exactly 5 and exactly 500 characters', () => {
    expect(RevokeStaffRoleInput.safeParse({ reason: 'Moved' }).success).toBe(true);
    expect(RevokeStaffRoleInput.safeParse({ reason: 'r'.repeat(500) }).success).toBe(true);
  });

  it.each([
    ['empty', ''],
    ['4 characters', 'abcd'],
    ['2 characters after trimming', '  ab  '],
    ['501 characters', 'r'.repeat(501)],
  ])('C3 refuses a reason that is %s, with fieldErrors.reason', (_label, reason) => {
    const r = RevokeStaffRoleInput.safeParse({ reason });
    expect(r.success).toBe(false);
    expect(z.flattenError(r.error!).fieldErrors).toHaveProperty('reason');
  });

  it('C3 a missing reason or extra keys are refused (strict)', () => {
    expect(RevokeStaffRoleInput.safeParse({}).success).toBe(false);
    expect(RevokeStaffRoleInput.safeParse({ reason: 'Left the store', id: 'x' }).success).toBe(false);
  });
});

describe('IdempotencyKey (§5.1)', () => {
  it('§5.1 accepts a key up to 255 characters', () => {
    expect(IdempotencyKey.safeParse('3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b').success).toBe(true);
    expect(IdempotencyKey.safeParse('k'.repeat(255)).success).toBe(true);
  });

  it('§5.1 refuses a key longer than 255 characters', () => {
    expect(IdempotencyKey.safeParse('k'.repeat(256)).success).toBe(false);
  });
});
