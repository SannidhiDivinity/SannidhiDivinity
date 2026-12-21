// Step 9 — permissions map (AC-11, AC-12 + C2). Single source of truth: src/lib/auth/permissions.ts.
// The expected table below is copied literally from spec AC-12 + C2 (kits: SA only; priests: SA + PC)
// and is deliberately NOT derived from the module under test.
// Contract ('@/lib/auth/permissions'):
//   export type AdminSection = 'dashboard'|'staff'|'catalogue'|'inventory'|'kits'|'orders'|'priests'|'bookings'|'api.staffRoles'
//   export const SECTION_ROLES: Record<AdminSection, readonly StaffRole[]>
//   export function canAccess(roles: readonly StaffRole[], section: AdminSection): boolean
//   export function visibleSections(roles: readonly StaffRole[]): AdminSection[]   // page sections only (no 'api.*')
import { describe, expect, it } from 'vitest';
import { canAccess, SECTION_ROLES, visibleSections, type AdminSection } from '@/lib/auth/permissions';
import { messages } from '@/lib/i18n/messages/en';
import { STAFF_ROLES } from '@/lib/validation/staff-roles';

type StaffRole = (typeof STAFF_ROLES)[number];

const SA = 'store_admin';
const IO = 'inventory_operator';
const FO = 'fulfilment_operator';
const PC = 'priest_coordinator';
const PR = 'prohithar';
const ROLES = [SA, IO, FO, PC, PR] as const satisfies readonly StaffRole[];

it('AC-12 the five staff roles match STAFF_ROLES', () => {
  expect([...STAFF_ROLES].sort()).toEqual([...ROLES].sort());
});

const EXPECTED: Record<AdminSection, readonly StaffRole[]> = {
  dashboard: [SA, IO, FO, PC, PR],
  staff: [SA],
  catalogue: [SA, IO],
  inventory: [SA, IO],
  kits: [SA],
  orders: [SA, FO],
  priests: [SA, PC],
  bookings: [SA, PC, PR],
  'api.staffRoles': [SA],
};
const SECTIONS = Object.keys(EXPECTED) as AdminSection[];
const PAGE_SECTIONS = SECTIONS.filter((s) => !s.startsWith('api.'));

describe('SECTION_ROLES (AC-12 + C2)', () => {
  it('AC-12 lists exactly the eight admin pages plus the staff-roles API', () => {
    expect(Object.keys(SECTION_ROLES).sort()).toEqual([...SECTIONS].sort());
  });

  it.each(SECTIONS)('AC-12 %s is open to exactly the matrix roles', (section) => {
    expect([...SECTION_ROLES[section]].sort()).toEqual([...EXPECTED[section]].sort());
  });

  it('AC-12 every page section has a nav label in en.ts', () => {
    expect(Object.keys(messages.admin.sections).sort()).toEqual([...PAGE_SECTIONS].sort());
  });
});

describe('canAccess (AC-11, AC-12)', () => {
  const cases = ROLES.flatMap((role) => SECTIONS.map((section) => [role, section, EXPECTED[section].includes(role)] as const));

  it.each(cases)('AC-12 %s → %s = %s', (role, section, allowed) => {
    expect(canAccess([role], section)).toBe(allowed);
  });

  it.each(SECTIONS)('AC-11 a customer (no roles) cannot access %s', (section) => {
    expect(canAccess([], section)).toBe(false);
  });

  it('AC-12 several roles grant the union of their sections', () => {
    expect(canAccess([IO, FO], 'catalogue')).toBe(true);
    expect(canAccess([IO, FO], 'orders')).toBe(true);
    expect(canAccess([IO, FO], 'staff')).toBe(false);
    expect(canAccess([PR, PC], 'priests')).toBe(true);
  });

  it('AC-14 an unknown role string never grants access', () => {
    expect(canAccess(['owner' as StaffRole], 'staff')).toBe(false);
    expect(canAccess(['owner' as StaffRole], 'dashboard')).toBe(false);
  });
});

describe('visibleSections (AC-12 admin nav)', () => {
  it.each(ROLES)('AC-12 %s sees exactly its allowed pages', (role) => {
    const expected = PAGE_SECTIONS.filter((s) => EXPECTED[s].includes(role));
    expect([...visibleSections([role])].sort()).toEqual([...expected].sort());
  });

  it('AC-12 store_admin sees all eight pages', () => {
    expect([...visibleSections([SA])].sort()).toEqual([...PAGE_SECTIONS].sort());
  });

  it('AC-11 no roles → no sections', () => {
    expect(visibleSections([])).toEqual([]);
  });

  it('AC-12 never lists API sections and never repeats a section', () => {
    const all = visibleSections([...ROLES]);
    expect(all.some((s) => s.startsWith('api.'))).toBe(false);
    expect(new Set(all).size).toBe(all.length);
  });

  it('AC-12 dashboard comes first so every staff member lands on it', () => {
    for (const role of ROLES) expect(visibleSections([role])[0]).toBe('dashboard');
  });
});
