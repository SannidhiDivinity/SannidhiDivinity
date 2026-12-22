// Single source of truth for who may open which admin section (AC-12 + C2). Pure: no I/O.
import type { StaffRole } from '@/lib/validation/staff-roles';

export type AdminSection =
  | 'dashboard'
  | 'staff'
  | 'catalogue'
  | 'inventory'
  | 'kits'
  | 'orders'
  | 'priests'
  | 'bookings'
  | 'api.staffRoles';

export type AdminPageSection = Exclude<AdminSection, `api.${string}`>;

export const SECTION_ROLES = {
  dashboard: ['store_admin', 'inventory_operator', 'fulfilment_operator', 'priest_coordinator', 'prohithar'],
  staff: ['store_admin'],
  catalogue: ['store_admin', 'inventory_operator'],
  inventory: ['store_admin', 'inventory_operator'],
  kits: ['store_admin'],
  orders: ['store_admin', 'fulfilment_operator'],
  priests: ['store_admin', 'priest_coordinator'],
  bookings: ['store_admin', 'priest_coordinator', 'prohithar'],
  'api.staffRoles': ['store_admin'],
} as const satisfies Record<AdminSection, readonly StaffRole[]>;

/** Admin pages in nav order; the dashboard comes first so every staff member lands on it. */
export const PAGE_SECTIONS: readonly AdminPageSection[] = [
  'dashboard',
  'staff',
  'catalogue',
  'inventory',
  'kits',
  'orders',
  'priests',
  'bookings',
];

export function isApiSection(section: AdminSection): section is Exclude<AdminSection, AdminPageSection> {
  return section.startsWith('api.');
}

export function canAccess(roles: readonly StaffRole[], section: AdminSection): boolean {
  const allowed: readonly StaffRole[] = SECTION_ROLES[section];
  return roles.some((r) => allowed.includes(r));
}

export function visibleSections(roles: readonly StaffRole[]): AdminPageSection[] {
  return PAGE_SECTIONS.filter((s) => canAccess(roles, s));
}

/** URL of an admin page section: /admin for the dashboard, /admin/<section> otherwise. */
export function sectionPath(section: AdminPageSection): string {
  return section === 'dashboard' ? '/admin' : `/admin/${section}`;
}

/**
 * Who may run each admin write (server actions; 03a FR-3, C12, C16). A separate map from SECTION_ROLES: a page
 * section can be readable by a role that may not write in it (IO reads the catalogue, writes only stock).
 */
export const ACTION_ROLES = {
  'write.catalogue': ['store_admin'],
  'write.stock': ['store_admin', 'inventory_operator'],
} as const satisfies Record<string, readonly StaffRole[]>;

export type AdminAction = keyof typeof ACTION_ROLES;
