// 04a steps 18–19 — the two tier editor routes hand the right data to TierEditor and TierStatusPanel (spec Part A FR-2,
// FR-4; Part B §10 "?copy=", §10.5 tier status panel; A11Y-8 / A11Y-11 copy via GET; plan steps 18–19). Access, 404s,
// the sub-nav and titles are pinned by tests/unit/admin/kits-pages-require-role.test.ts (step 15) and stay as they are.
// Harness: the session module and the kit services are mocked; pages are loaded by path and their returned trees are
// walked (components are never called), so the components must sit DIRECTLY in the returned tree (step 15 rule).
// Contract (builder):
//   '@/app/admin/kits/[id]/tiers/[tierId]/page' (after requireRole('kits') and the id checks of step 15):
//     ONE getTierAdmin(db, id, tierId) (null → notFound), ONE getKitDiscountLimit(db) (rejected → limitBp 1500, the
//     store default; the page still renders), and in the tree:
//       <TierStatusPanel kitId={id} tier={found.tier} tiers={found.tiers} />   ('@/components/admin/kits/tier-status-panel')
//       <TierEditor kit={{ id, name, slug } of found.kit} tier={found.tier} lines={found.lines} tiers={found.tiers}
//                   copiedFrom={null} limitBp idempotencyKey={a fresh uuid per render} />   ('@/components/admin/kits/tier-editor')
//   '@/app/admin/kits/[id]/tiers/new/page' (`?copy=` = a tier id of this kit):
//     copy absent or not a uuid → ONE getKitAdmin(db, id) (null → notFound); TierEditor tier null, lines [], tiers =
//       kit tiers, copiedFrom null.
//     copy a uuid → ONE getTierAdmin(db, id, copy) and NO getKitAdmin: found → TierEditor kit / tiers from it, lines =
//       found.lines, copiedFrom { id: found.tier.id, name: found.tier.name }; null (unknown, or a tier of another kit) →
//       then ONE getKitAdmin(db, id) and the empty editor (copiedFrom null; an invalid value is ignored, Part B §1).
//     ONE getKitDiscountLimit(db) as above; no TierStatusPanel (nothing saved yet).
import { isValidElement, type ReactElement } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminKit, adminLine, adminTier, KIT_ID, T_KIT, TIER_BASIC, TIER_STANDARD } from '../../fixtures/admin-kits-editor';
import { loadExport } from '../../fixtures/load-component';

const client = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), auth: {} }));
const svc = vi.hoisted(() => ({
  listPoojaTypesAdmin: vi.fn(),
  listPoojasAdmin: vi.fn(),
  getPoojaAdmin: vi.fn(),
  listKitsAdmin: vi.fn(),
  getKitAdmin: vi.fn(),
  getTierAdmin: vi.fn(),
  listPriceCheck: vi.fn(),
  getKitDiscountLimit: vi.fn(),
  kitUsage: vi.fn(),
  searchKitVariants: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/server/supabase/server', () => ({ createClient: vi.fn(async () => client) }));
vi.mock('@/server/services/admin-kits', () => svc);
vi.mock('@/server/auth/session', () => {
  const ctx = () => ({ supabase: client, user: { id: '10000000-0000-4000-8000-000000000001', email: 'e2e-store-admin@sannidhi.test' }, roles: ['store_admin'] });
  return {
    requireRole: vi.fn(async () => ctx()),
    requirePageAction: vi.fn(async () => ctx()),
    staffViewer: vi.fn(async () => ctx()),
    staffContext: vi.fn(async () => ctx()),
    adminPageTitle: vi.fn(async (_s: string, title: string) => title),
  };
});
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/navigation', () => {
  const thrower = (msg: string) =>
    vi.fn(() => {
      throw Object.assign(new Error(msg), { digest: msg });
    });
  return {
    redirect: thrower('NEXT_REDIRECT'),
    permanentRedirect: thrower('NEXT_REDIRECT'),
    forbidden: thrower('NEXT_FORBIDDEN'),
    notFound: thrower('NEXT_NOT_FOUND'),
    unauthorized: vi.fn(),
    usePathname: () => '/admin/kits',
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
  };
});
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

type PageFn = (p: { params: Promise<Record<string, string>>; searchParams: Promise<Record<string, string>> }) => Promise<unknown>;
const EDIT = '@/app/admin/kits/[id]/tiers/[tierId]/page';
const NEW = '@/app/admin/kits/[id]/tiers/new/page';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let TierEditor: unknown;
let TierStatusPanel: unknown;
async function page(mod: string): Promise<PageFn> {
  return ((await import(/* @vite-ignore */ mod)) as { default: PageFn }).default;
}
beforeAll(async () => {
  // P8: pages first, then components, one after the other (never Promise.all).
  await page(EDIT);
  await page(NEW);
  TierEditor = await loadExport<unknown>('@/components/admin/kits/tier-editor', 'TierEditor');
  TierStatusPanel = await loadExport<unknown>('@/components/admin/kits/tier-status-panel', 'TierStatusPanel');
});

function elements(node: unknown, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) for (const n of node) elements(n, out);
  else if (isValidElement(node)) {
    out.push(node);
    for (const v of Object.values((node.props ?? {}) as Record<string, unknown>)) elements(v, out);
  }
  return out;
}
const propsOf = (tree: unknown, type: unknown) => elements(tree).filter((e) => e.type === type).map((e) => e.props as Record<string, unknown>);
const args = (params: Record<string, string>, search: Record<string, string> = {}) => ({ params: Promise.resolve(params), searchParams: Promise.resolve(search) });
async function outcome(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return 'render';
  } catch (e) {
    return (e as Error).message;
  }
}

const KIT = adminKit();
const BASIC = adminTier({ id: TIER_BASIC, name: 'Basic' });
const STANDARD = adminTier({ id: TIER_STANDARD, name: 'Standard', sortOrder: 20 });
const LINES = [adminLine('CAM'), adminLine('WCK', { quantity: 2 })];
const FOUND = { kit: KIT, tiers: [BASIC, STANDARD], tier: BASIC, lines: LINES };

beforeEach(() => {
  vi.clearAllMocks();
  for (const f of Object.values(svc)) f.mockReset();
  svc.listPriceCheck.mockResolvedValue({ items: [], total: 0 });
  svc.getKitDiscountLimit.mockResolvedValue({ limitBp: 1250, updatedAt: T_KIT });
  svc.getKitAdmin.mockResolvedValue({ kit: KIT, tiers: [BASIC, STANDARD] });
  svc.getTierAdmin.mockResolvedValue(FOUND);
});

describe('Part B §10 tier page /admin/kits/<id>/tiers/<tierId>', () => {
  it('FR-2 one getTierAdmin + one limit read; TierStatusPanel and TierEditor get the read as it is', async () => {
    const tree = await (await page(EDIT))(args({ id: KIT_ID, tierId: TIER_BASIC }));
    expect(svc.getTierAdmin.mock.calls).toEqual([[client, KIT_ID, TIER_BASIC]]);
    expect(svc.getKitDiscountLimit.mock.calls).toEqual([[client]]);
    expect(svc.getKitAdmin).not.toHaveBeenCalled();
    const panels = propsOf(tree, TierStatusPanel);
    expect(panels).toHaveLength(1);
    expect(panels[0]).toEqual({ kitId: KIT_ID, tier: BASIC, tiers: [BASIC, STANDARD] });
    const editors = propsOf(tree, TierEditor);
    expect(editors).toHaveLength(1);
    expect(editors[0]).toMatchObject({
      kit: { id: KIT_ID, name: KIT.name, slug: KIT.slug },
      tier: BASIC,
      lines: LINES,
      tiers: [BASIC, STANDARD],
      copiedFrom: null,
      limitBp: 1250,
    });
    expect(String(editors[0]?.idempotencyKey)).toMatch(UUID);
  });

  it('FR-4 each render brings a fresh idempotency key', async () => {
    const a = propsOf(await (await page(EDIT))(args({ id: KIT_ID, tierId: TIER_BASIC })), TierEditor)[0]?.idempotencyKey;
    const b = propsOf(await (await page(EDIT))(args({ id: KIT_ID, tierId: TIER_BASIC })), TierEditor)[0]?.idempotencyKey;
    expect(a).not.toBe(b);
  });

  it('Part B §10.4 a failed limit read → limitBp 1500 (the store default); the page still renders', async () => {
    svc.getKitDiscountLimit.mockRejectedValue(new Error('boom'));
    const tree = await (await page(EDIT))(args({ id: KIT_ID, tierId: TIER_BASIC }));
    expect(propsOf(tree, TierEditor)[0]?.limitBp).toBe(1500);
  });

  it('Part B §1 a tier of another kit (read → null) → admin 404', async () => {
    svc.getTierAdmin.mockResolvedValue(null);
    expect(await outcome(async () => (await page(EDIT))(args({ id: KIT_ID, tierId: TIER_STANDARD })))).toBe('NEXT_NOT_FOUND');
  });
});

describe('Part B §10.2 new tier page /admin/kits/<id>/tiers/new (?copy=)', () => {
  it('Part B §10 no copy: one getKitAdmin; an empty editor; no status panel', async () => {
    const tree = await (await page(NEW))(args({ id: KIT_ID }));
    expect(svc.getKitAdmin.mock.calls).toEqual([[client, KIT_ID]]);
    expect(svc.getTierAdmin).not.toHaveBeenCalled();
    expect(propsOf(tree, TierStatusPanel)).toEqual([]);
    expect(propsOf(tree, TierEditor)[0]).toMatchObject({ kit: { id: KIT_ID, name: KIT.name, slug: KIT.slug }, tier: null, lines: [], tiers: [BASIC, STANDARD], copiedFrom: null, limitBp: 1250 });
  });

  it('A11Y-11 / A11Y-8 ?copy=<tier of this kit>: one getTierAdmin, no getKitAdmin; its lines and copiedFrom', async () => {
    const tree = await (await page(NEW))(args({ id: KIT_ID }, { copy: TIER_BASIC }));
    expect(svc.getTierAdmin.mock.calls).toEqual([[client, KIT_ID, TIER_BASIC]]);
    expect(svc.getKitAdmin).not.toHaveBeenCalled();
    expect(propsOf(tree, TierEditor)[0]).toMatchObject({ tier: null, lines: LINES, tiers: [BASIC, STANDARD], copiedFrom: { id: TIER_BASIC, name: 'Basic' } });
  });

  it('Part B §1 ?copy= of another kit (read → null) is ignored: getKitAdmin, the empty editor', async () => {
    svc.getTierAdmin.mockResolvedValue(null);
    const tree = await (await page(NEW))(args({ id: KIT_ID }, { copy: 'a4b00000-0000-4000-8000-0000000000f9' }));
    expect(svc.getKitAdmin.mock.calls).toEqual([[client, KIT_ID]]);
    expect(propsOf(tree, TierEditor)[0]).toMatchObject({ tier: null, lines: [], copiedFrom: null });
  });

  it('Part B §1 a malformed ?copy= is ignored without a tier read', async () => {
    const tree = await (await page(NEW))(args({ id: KIT_ID }, { copy: 'basic' }));
    expect(svc.getTierAdmin).not.toHaveBeenCalled();
    expect(propsOf(tree, TierEditor)[0]).toMatchObject({ lines: [], copiedFrom: null });
  });
});
