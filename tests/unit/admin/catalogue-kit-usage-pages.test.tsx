// 04a step 21 — "used in kits" on the 03a / 03b admin pages (spec Part A AC-16 U row: "03a product page, variants list,
// variant edit and /admin/catalogue/prices make ONE admin_kit_usage call (prices: ≤ 500 preview ids), SA only (IO:
// none), after the guard; a thrown or {error} read renders 'We couldn't check which kits use this.' and never throws";
// Part B §14; A11Y-20; plan step 21). tests/unit/admin/stock-touchups-pages.test.tsx and bulk-prices-page.test.tsx stay
// green unchanged (their session client has no usable rpc / answers { data: null }: the read must fail soft).
// Harness: session, 03a catalogue service, 03b pricing service and the leaf components are mocked (props recorded);
// the REAL kitUsage() of '@/server/services/admin-kits' runs against a fake client whose rpc is recorded.
// Contract (builder; components and KitUsageState from tests/unit/components/admin-catalogue/KitUsageNotice.test.tsx):
//   * Only when canEdit (store_admin) and only after requireCatalogue(): ONE kitUsage(supabase, ids) → ONE rpc
//     'admin_kit_usage' { p_variant_ids }; IO: no call and no kitUsage prop anywhere (03a screens unchanged).
//     A product without variants → no call. A rejected read → KitUsageState { status: 'error' } (never a throw).
//   * Product details '@/app/admin/catalogue/products/[id]/page': ids = every variant of the product; ActivationPanel
//     gets kitUsage = { status: 'ok', uses: every row } (or the error state).
//   * Variants list '@/app/admin/catalogue/products/[id]/variants/page': ids = every variant; each VariantToggle gets
//     kitUsage = { status: 'ok', uses: that variant's rows } (error state for all on failure); each variant row (tbody
//     tr) with n > 0 distinct kits shows the text "In {n} kits" (USAGE.inKits).
//   * Variant edit '@/app/admin/catalogue/products/[id]/variants/[variantId]/page': ids = [variantId]; VariantForm
//     (edit) gets kitUsage = { status: 'ok', uses: its rows } (or the error state).
//   * Bulk prices '@/app/admin/catalogue/prices/page': only when the preview read is ok with rows (a complete rule):
//     ids = the distinct variantIds of the preview rows (≤ 500 by the 03b cap); n = distinct kits over all rows; n > 0 →
//     a <p role="note"> USAGE.bulkPreview(n) directly after BulkPricesWorkspace; a failed kit read → the note
//     USAGE.failed; n = 0 → no note. No preview / no rule / tooMany / error → no kit read.
import { render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { USAGE } from '../../fixtures/admin-kits-copy';

const state = vi.hoisted(() => ({
  roles: ['store_admin'] as string[],
  detail: null as unknown,
  preview: null as unknown,
  rpcRows: [] as Record<string, unknown>[],
  rpcMode: 'ok' as 'ok' | 'error' | 'throw',
  props: {} as Record<string, Record<string, unknown>[]>,
}));
const client = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
const session = vi.hoisted(() => ({ requireRole: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => {
  const thrower = (digest: string) =>
    vi.fn(() => {
      throw Object.assign(new Error(digest), { digest });
    });
  return {
    redirect: thrower('NEXT_REDIRECT'),
    permanentRedirect: thrower('NEXT_REDIRECT'),
    forbidden: thrower('NEXT_HTTP_ERROR_FALLBACK;403'),
    notFound: thrower('NEXT_HTTP_ERROR_FALLBACK;404'),
    unauthorized: thrower('NEXT_HTTP_ERROR_FALLBACK;401'),
    usePathname: () => '/admin',
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
  };
});
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('@/server/supabase/server', () => ({ createClient: vi.fn(async () => client) }));
vi.mock('@/server/auth/session', () => {
  const ctx = () => ({ supabase: client, user: { id: '10000000-0000-4000-8000-000000000001', email: 'e2e-store-admin@sannidhi.test' }, roles: [...state.roles] });
  session.requireRole.mockImplementation(async () => ctx());
  return {
    requireRole: session.requireRole,
    requirePageAction: vi.fn(async () => {
      const c = await session.requireRole();
      if (!c.roles.includes('store_admin')) throw Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
      return c;
    }),
    staffViewer: vi.fn(async () => ctx()),
    staffContext: vi.fn(async () => ctx()),
    adminPageTitle: vi.fn(async (_s: string, t: string) => t),
  };
});
vi.mock('@/server/services/admin-catalogue', () => ({
  getProductAdmin: vi.fn(async () => state.detail),
  listCategoryTreeAdmin: vi.fn(async () => []),
}));
vi.mock('@/server/services/admin-pricing', () => ({
  previewBulkPrices: vi.fn(async () => state.preview),
}));
const record = (name: string) => {
  const Stub = (p: Record<string, unknown>) => {
    (state.props[name] ??= []).push(p);
    return <div data-stub={name} />;
  };
  Stub.displayName = name;
  return Stub;
};
vi.mock('@/components/admin/catalogue/product-page-header', () => ({ ProductPageHeader: record('ProductPageHeader') }));
vi.mock('@/components/admin/catalogue/product-subnav', () => ({ ProductSubnav: record('ProductSubnav') }));
vi.mock('@/components/admin/catalogue/activation-panel', () => ({ ActivationPanel: record('ActivationPanel') }));
vi.mock('@/components/admin/catalogue/product-form', () => ({ ProductForm: record('ProductForm') }));
vi.mock('@/components/admin/catalogue/variant-toggle', () => ({ VariantToggle: record('VariantToggle') }));
vi.mock('@/components/admin/catalogue/variant-form', () => ({ VariantForm: record('VariantForm') }));
vi.mock('@/components/admin/prices/bulk-prices-workspace', () => ({ BulkPricesWorkspace: record('BulkPricesWorkspace') }));

const PID = '30000000-0000-4000-8000-000000000041';
const V1 = '40000000-0000-4000-8000-000000000411';
const V2 = '40000000-0000-4000-8000-000000000412';
const KA = 'a4a00000-0000-4000-8000-00000000004a';
const KB = 'a4a00000-0000-4000-8000-00000000004b';
const T = '2026-12-23T10:00:00.000000+00:00';

function variant(id: string, sku: string, sortOrder: number) {
  return { id, productId: PID, sku, label: `Label ${sku}`, labelTa: null, pricePaise: 9900, mrpPaise: 11000, weightGrams: null, lowStockThreshold: 5, sortOrder, isActive: true, updatedAt: T, onHand: 8, reserved: 0, available: 8, hasStockHistory: true, isLastActiveVariant: false };
}
const DETAIL = {
  product: { id: PID, categoryId: '20000000-0000-4000-8000-000000000001', slug: 'camphor', name: 'Test Camphor', nameTa: null, description: null, specifications: [], sortOrder: 0, isActive: true, updatedAt: T },
  category: { id: '20000000-0000-4000-8000-000000000001', name: 'Samagri', isActive: true, parent: null },
  variants: [variant(V1, 'TST-41-A', 1), variant(V2, 'TST-41-B', 2)],
  images: [],
  readiness: { activeVariantCount: 2, activeImageCount: 0, categoryActive: true, parentActive: true, availableUnits: 16 },
  visibility: 'live',
};
const row = (variantId: string, kitId: string, kitName: string, tierName: string, role = 'included') => ({
  variant_id: variantId,
  kit_id: kitId,
  kit_name: kitName,
  kit_is_active: true,
  tier_id: `${kitId.slice(0, 24)}${tierName.length.toString().padStart(12, '0')}`,
  tier_name: tierName,
  tier_is_active: true,
  role,
  pricing_mode: 'calculated',
});
// V1 in kit A (Basic, Standard) and kit B (Standard); V2 unused.
const ROWS = [row(V1, KA, 'Kit A', 'Basic'), row(V1, KA, 'Kit A', 'Standard'), row(V1, KB, 'Kit B', 'Standard')];

beforeEach(() => {
  vi.clearAllMocks();
  state.roles = ['store_admin'];
  state.detail = structuredClone(DETAIL);
  state.preview = null;
  state.rpcRows = ROWS;
  state.rpcMode = 'ok';
  state.props = {};
  client.rpc.mockImplementation(async (fn: string) => {
    if (state.rpcMode === 'throw') throw new Error('network');
    if (state.rpcMode === 'error') return { data: null, error: { code: '42883', message: 'function does not exist', details: null, hint: null } };
    return fn === 'admin_kit_usage' ? { data: state.rpcRows, error: null } : { data: null, error: null };
  });
  client.from.mockImplementation(() => {
    throw new Error('the kit usage read is one rpc; no table reads from this page in the test');
  });
});

type PageFn = (p: { params: Promise<Record<string, string>>; searchParams?: Promise<Record<string, string>> }) => Promise<unknown>;
async function renderPage(mod: string, params: Record<string, string>, search: Record<string, string> = {}) {
  const page = ((await import(/* @vite-ignore */ mod)) as { default: PageFn }).default;
  const tree = await page({ params: Promise.resolve(params), searchParams: Promise.resolve(search) });
  return render(tree as ReactElement);
}
const usageCalls = () => client.rpc.mock.calls.filter((c) => c[0] === 'admin_kit_usage');
const ids = (i = 0) => [...((usageCalls()[i]?.[1] as { p_variant_ids: string[] }).p_variant_ids ?? [])].sort();
const kitUsageOf = (name: string, i = 0) => state.props[name]?.[i]?.kitUsage as { status: string; uses?: { kitId: string; tierName: string }[] } | undefined;
const afterGuard = () => expect(session.requireRole.mock.invocationCallOrder[0] as number).toBeLessThan(client.rpc.mock.invocationCallOrder[0] as number);

const PRODUCT = '@/app/admin/catalogue/products/[id]/page';
const VARIANTS = '@/app/admin/catalogue/products/[id]/variants/page';
const EDIT = '@/app/admin/catalogue/products/[id]/variants/[variantId]/page';
const PRICES = '@/app/admin/catalogue/prices/page';

describe('AC-16 product details: one read for every variant; ActivationPanel gets it', () => {
  it('AC-16 SA: one admin_kit_usage call after the guard with both variant ids', async () => {
    await renderPage(PRODUCT, { id: PID });
    expect(usageCalls()).toHaveLength(1);
    expect(ids()).toEqual([V1, V2].sort());
    afterGuard();
    const usage = kitUsageOf('ActivationPanel');
    expect(usage?.status).toBe('ok');
    expect(usage?.uses?.map((u) => [u.kitId, u.tierName])).toEqual([
      [KA, 'Basic'],
      [KA, 'Standard'],
      [KB, 'Standard'],
    ]);
  });

  it('AC-16 IO: no kit read; ActivationPanel has no kitUsage', async () => {
    state.roles = ['inventory_operator'];
    await renderPage(PRODUCT, { id: PID });
    expect(usageCalls()).toEqual([]);
    expect(kitUsageOf('ActivationPanel')).toBeUndefined();
  });

  it.each(['error', 'throw'] as const)('AC-16 a failed read (%s) → the error state; the page renders', async (mode) => {
    state.rpcMode = mode;
    await renderPage(PRODUCT, { id: PID });
    expect(kitUsageOf('ActivationPanel')).toEqual({ status: 'error' });
  });

  it('AC-16 a product with no variants → no call', async () => {
    (state.detail as { variants: unknown[] }).variants = [];
    await renderPage(PRODUCT, { id: PID });
    expect(usageCalls()).toEqual([]);
  });
});

describe('AC-16 variants list: one read; per-variant toggles and "In {n} kits"', () => {
  it('AC-16 / Part B §14 SA: one call; V1 row says "In 2 kits", V2 row nothing; each toggle gets its own rows', async () => {
    const { container } = await renderPage(VARIANTS, { id: PID });
    expect(usageCalls()).toHaveLength(1);
    expect(ids()).toEqual([V1, V2].sort());
    afterGuard();
    const rows = [...container.querySelectorAll<HTMLElement>('tbody > tr')];
    expect(within(rows[0] as HTMLElement).getByText(USAGE.inKits(2))).toBeInTheDocument();
    expect(rows[1]?.textContent).not.toMatch(/In \d+ kits/);
    const toggles = state.props.VariantToggle ?? [];
    expect(toggles.map((p) => p.variantId)).toEqual([V1, V2]);
    expect((toggles[0]?.kitUsage as { uses: unknown[] }).uses).toHaveLength(3);
    expect(toggles[1]?.kitUsage).toEqual({ status: 'ok', uses: [] });
  });

  it('AC-16 IO: no call, no "In n kits"', async () => {
    state.roles = ['inventory_operator'];
    const { container } = await renderPage(VARIANTS, { id: PID });
    expect(usageCalls()).toEqual([]);
    expect(container.textContent).not.toMatch(/In \d+ kits/);
  });

  it('AC-16 a failed read → every toggle gets the error state, no "In n kits", no throw', async () => {
    state.rpcMode = 'throw';
    const { container } = await renderPage(VARIANTS, { id: PID });
    for (const p of state.props.VariantToggle ?? []) expect(p.kitUsage).toEqual({ status: 'error' });
    expect(container.textContent).not.toMatch(/In \d+ kits/);
  });
});

describe('AC-16 variant edit: one read for that variant; VariantForm gets it', () => {
  it('AC-16 SA: ids = [variantId]; VariantForm kitUsage = its rows', async () => {
    await renderPage(EDIT, { id: PID, variantId: V1 });
    expect(usageCalls()).toHaveLength(1);
    expect(ids()).toEqual([V1]);
    afterGuard();
    expect(kitUsageOf('VariantForm')?.status).toBe('ok');
    expect(kitUsageOf('VariantForm')?.uses).toHaveLength(3);
  });

  it('AC-16 a failed read → VariantForm gets the error state', async () => {
    state.rpcMode = 'error';
    await renderPage(EDIT, { id: PID, variantId: V1 });
    expect(kitUsageOf('VariantForm')).toEqual({ status: 'error' });
  });

  it('AC-16 IO: no call, the read-only page as before', async () => {
    state.roles = ['inventory_operator'];
    await renderPage(EDIT, { id: PID, variantId: V1 });
    expect(usageCalls()).toEqual([]);
  });
});

describe('AC-16 bulk prices: the preview\'s variants, one read, one note', () => {
  const previewRow = (variantId: string) => ({ variantId, sku: 'X', label: 'L', productId: PID, productName: 'P', variantIsActive: true, oldPricePaise: 100, newPricePaise: 110, oldMrpPaise: 200, newMrpPaise: 200, changed: true, errorCode: null });
  const RULE = { q: 'camphor', mode: 'percent', direction: 'up', value: '10' };

  it('AC-16 a preview with rows → one call with the distinct ids; "These prices are used in 2 kits…" note', async () => {
    state.preview = { rows: [previewRow(V1), previewRow(V2), previewRow(V1)], total: 3, invalidCount: 0, changedCount: 3 };
    await renderPage(PRICES, {}, RULE);
    expect(usageCalls()).toHaveLength(1);
    expect(ids()).toEqual([V1, V2].sort());
    expect(screen.getByRole('note')).toHaveTextContent(USAGE.bulkPreview(2));
  });

  it('AC-16 no kit uses the previewed variants → no note', async () => {
    state.preview = { rows: [previewRow(V2)], total: 1, invalidCount: 0, changedCount: 1 };
    state.rpcRows = [];
    await renderPage(PRICES, {}, RULE);
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('AC-16 the kit read fails → the note says so; the preview still renders', async () => {
    state.preview = { rows: [previewRow(V1)], total: 1, invalidCount: 0, changedCount: 1 };
    state.rpcMode = 'throw';
    await renderPage(PRICES, {}, RULE);
    expect(screen.getByRole('note')).toHaveTextContent(USAGE.failed);
    expect(state.props.BulkPricesWorkspace).toHaveLength(1);
  });

  it('AC-16 no rule (selection only) → no kit read', async () => {
    state.preview = { rows: [previewRow(V1)], total: 1, invalidCount: 0, changedCount: 0 };
    await renderPage(PRICES, {}, { q: 'camphor' });
    expect(usageCalls()).toEqual([]);
  });
});
