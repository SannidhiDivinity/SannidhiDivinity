// AC-12 role × protected-route matrix, copied literally from spec Part A §1 (AC-12) plus C2
// (/admin/kits: store_admin only; /admin/priests: store_admin + priest_coordinator).
// Deliberately NOT imported from src/lib/auth/permissions.ts, so a wrong map cannot make its own test pass.
// 8 pages × 7 principals + 3 API operations × 7 principals = 77 cases.
import type { Principal } from '../../tests/fixtures/users';

/** Column order of the spec table. */
export const COLUMNS = [
  'store_admin', // SA
  'inventory_operator', // IO
  'fulfilment_operator', // FO
  'priest_coordinator', // PC
  'prohithar', // PR
  'customer',
  'anon',
] as const satisfies readonly Principal[];

type Cell = '✓' | '403' | '→ sign-in' | '401';
type Row = readonly [path: string, sa: Cell, io: Cell, fo: Cell, pc: Cell, pr: Cell, customer: Cell, anon: Cell];

// | Route | SA | IO | FO | PC | PR | customer | anon |
export const PAGE_ROWS: readonly Row[] = [
  ['/admin', '✓', '✓', '✓', '✓', '✓', '403', '→ sign-in'],
  ['/admin/staff', '✓', '403', '403', '403', '403', '403', '→ sign-in'],
  ['/admin/catalogue', '✓', '✓', '403', '403', '403', '403', '→ sign-in'],
  ['/admin/inventory', '✓', '✓', '403', '403', '403', '403', '→ sign-in'],
  ['/admin/kits', '✓', '403', '403', '403', '403', '403', '→ sign-in'], // C2
  ['/admin/orders', '✓', '403', '✓', '403', '403', '403', '→ sign-in'],
  ['/admin/priests', '✓', '403', '403', '✓', '403', '403', '→ sign-in'], // C2
  ['/admin/bookings', '✓', '403', '403', '✓', '✓', '403', '→ sign-in'],
];

export type ApiOp = 'GET /api/v1/admin/staff-roles' | 'POST /api/v1/admin/staff-roles' | 'DELETE /api/v1/admin/staff-roles/{id}';

export const API_ROWS: readonly (readonly [ApiOp, Cell, Cell, Cell, Cell, Cell, Cell, Cell])[] = [
  ['GET /api/v1/admin/staff-roles', '✓', '403', '403', '403', '403', '403', '401'],
  ['POST /api/v1/admin/staff-roles', '✓', '403', '403', '403', '403', '403', '401'],
  ['DELETE /api/v1/admin/staff-roles/{id}', '✓', '403', '403', '403', '403', '403', '401'],
];

/** Page section key (en.ts `admin.sections.<key>`) for each admin path. */
export const SECTION_OF: Record<string, 'dashboard' | 'staff' | 'catalogue' | 'inventory' | 'kits' | 'orders' | 'priests' | 'bookings'> = {
  '/admin': 'dashboard',
  '/admin/staff': 'staff',
  '/admin/catalogue': 'catalogue',
  '/admin/inventory': 'inventory',
  '/admin/kits': 'kits',
  '/admin/orders': 'orders',
  '/admin/priests': 'priests',
  '/admin/bookings': 'bookings',
};

export type PageExpectation = 'allow' | 'deny' | 'sign-in';
export type ApiExpectation = 'allow' | 'forbidden' | 'unauthenticated';

export type PageCase = { kind: 'page'; path: string; principal: Principal; expect: PageExpectation };
export type ApiCase = { kind: 'api'; op: ApiOp; principal: Principal; expect: ApiExpectation };

function pageExpectation(cell: Cell): PageExpectation {
  if (cell === '✓') return 'allow';
  if (cell === '403') return 'deny';
  if (cell === '→ sign-in') return 'sign-in';
  throw new Error(`bad page cell ${cell}`);
}

function apiExpectation(cell: Cell): ApiExpectation {
  if (cell === '✓') return 'allow';
  if (cell === '403') return 'forbidden';
  if (cell === '401') return 'unauthenticated';
  throw new Error(`bad api cell ${cell}`);
}

export function pageCases(): PageCase[] {
  return PAGE_ROWS.flatMap(([path, ...cells]) =>
    cells.map((cell, i) => ({ kind: 'page' as const, path, principal: COLUMNS[i], expect: pageExpectation(cell) })),
  );
}

export function apiCases(): ApiCase[] {
  return API_ROWS.flatMap(([op, ...cells]) =>
    cells.map((cell, i) => ({ kind: 'api' as const, op, principal: COLUMNS[i], expect: apiExpectation(cell) })),
  );
}

/** Pages a principal may open: the Admin nav must list exactly these (AC-12). */
export function allowedPaths(principal: Principal): string[] {
  return pageCases()
    .filter((c) => c.principal === principal && c.expect === 'allow')
    .map((c) => c.path);
}

export const EXPECTED_CASE_COUNT = 8 * 7 + 3 * 7; // 77

/**
 * Read-only probes for the API rows (zero-growth: no row is ever written, so the matrix runs hosted).
 * An allowed store_admin call proves it passed the role check without writing:
 * GET → 200; POST with an invalid email → 400 VALIDATION_FAILED; DELETE of an id that does not exist → 404 NOT_FOUND.
 */
export const NONEXISTENT_ROLE_ID = '00000000-0000-4000-8000-00000000e2e0';
export const API_PROBES: Record<ApiOp, { method: 'GET' | 'POST' | 'DELETE'; path: string; body?: unknown; allowStatus: number; allowCode?: string }> = {
  'GET /api/v1/admin/staff-roles': { method: 'GET', path: '/api/v1/admin/staff-roles', allowStatus: 200 },
  'POST /api/v1/admin/staff-roles': {
    method: 'POST',
    path: '/api/v1/admin/staff-roles',
    body: { email: 'not-an-email', role: 'store_admin' },
    allowStatus: 400,
    allowCode: 'VALIDATION_FAILED',
  },
  'DELETE /api/v1/admin/staff-roles/{id}': {
    method: 'DELETE',
    path: `/api/v1/admin/staff-roles/${NONEXISTENT_ROLE_ID}`,
    body: { reason: 'role matrix read-only probe' },
    allowStatus: 404,
    allowCode: 'NOT_FOUND',
  },
};
