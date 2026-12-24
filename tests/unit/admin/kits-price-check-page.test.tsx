// 04a step 20 — /admin/kits/price-check, rendered (spec Part A AC-13, AC-15, FR-2; Part B §11 layout, rows, order,
// states; A11Y-12 profit note; A11Y-15 "Fix price for {kit}, {tier}"; plan step 20, P12). The hosted-safe fixture rows
// and the limit edit are in e2e/admin/kits-price-check.spec.ts; the empty and no-result states are pinned HERE (a
// hosted or shared stack always holds the fixture problem tiers, so e2e cannot reach them without rewriting fixtures).
// Access and the sub-nav count rules are tests/unit/admin/kits-pages-require-role.test.ts (step 15).
// Harness: session and kit services mocked; the page's tree is rendered with its real children except
// DiscountLimitForm (client, its own test), stubbed to record its props.
// Contract ('@/app/admin/kits/price-check/page', after requireRole('kits')):
//   * Query parsed leniently with PriceCheckQuery: show ∈ above_mrp_total | above_items_total | discount_over_limit,
//     page 1–401; anything else dropped. Rows = ONE listPriceCheck(db, q) with only the valid keys. When show or a
//     page > 1 is present, ONE more listPriceCheck(db, {}) for the unfiltered total (sub-nav count, the limit form's
//     attentionCount and the empty state); otherwise the rows read serves it. ONE getKitDiscountLimit(db).
//   * Tree: h1 "Price check"; KitsSubnav (current 'price-check'); the intro; the profit note (adminKits.profitNote);
//     <DiscountLimitForm limitBp updatedAt attentionCount={unfiltered total} /> ('@/components/admin/kits/discount-limit-form');
//     a GET form with Select "Show" (name="show": "" All problems · above_mrp_total "Above MRP total" ·
//     above_items_total "Costs more than the items" · discount_over_limit "Discount over the limit"; selected = show)
//     and submit "Apply"; when the rows total > 0 a role="status" summary "{n} tiers need attention" (n = rows total);
//     a table captioned "Tiers needing a price check" (cards below 1024 px by CSS), one tbody row per item in the
//     read's order holding: h3 "{kit} · {tier}", PriceCheckStatus (status, limitBp = row.limitBp), "Kit price {price} ·
//     Items total {items} · MRP total {mrp}" (formatPaise), the mode ("Fixed price" / "Calculated, {pct}% off" with pct
//     = discountBp as percent text, PriceCheckStatus's truncation rule), "Kit inactive" / "Tier inactive" badges when
//     so, and a link "Fix" named "Fix price for {kit}, {tier}" → /admin/kits/{kitId}/tiers/{tierId}; AdminPagination
//     (25) when the rows total > 25.
//   * Empty (no show, unfiltered total 0): h2 "Every tier passes the price check", "Kits appear here when an item price
//     change or a discount puts them outside the rules.", a success icon; no table, no summary.
//   * No result for show (show present, rows total 0, unfiltered > 0): "No tiers have this problem." and a link "Show
//     all problems" → /admin/kits/price-check; no table.
//   * Rows read rejected → "We couldn't load the price check" (role="alert"), no table, no throw. Limit read rejected →
//     no DiscountLimitForm, the same alert text once; the rows still show.
import { render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRICE_CHECK, PRICE_CHECK_STATUS, PROFIT_NOTE } from '../../fixtures/admin-kits-copy';
import { KIT_ID, priceCheckRow, rupees, T_KIT, TIER_COMPLETE } from '../../fixtures/admin-kits-editor';

const state = vi.hoisted(() => ({ formProps: [] as Record<string, unknown>[] }));
const client = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), auth: {} }));
const svc = vi.hoisted(() => ({
  listPriceCheck: vi.fn(),
  getKitDiscountLimit: vi.fn(),
  getKitAdmin: vi.fn(),
  getTierAdmin: vi.fn(),
  listKitsAdmin: vi.fn(),
  listPoojasAdmin: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/server/supabase/server', () => ({ createClient: vi.fn(async () => client) }));
vi.mock('@/server/services/admin-kits', () => svc);
vi.mock('@/app/admin/kits/actions', async () => (await import('../../fixtures/kits-actions-mock')).kitsActionMocks);
vi.mock('@/components/admin/kits/discount-limit-form', () => ({
  DiscountLimitForm: (p: Record<string, unknown>) => {
    state.formProps.push(p);
    return <div data-testid="discount-limit-form" />;
  },
}));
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
    usePathname: () => '/admin/kits/price-check',
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
  };
});
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

type PageFn = (p: { params: Promise<Record<string, string>>; searchParams: Promise<Record<string, string>> }) => Promise<unknown>;
let Page: PageFn;
beforeAll(async () => {
  Page = ((await import(/* @vite-ignore */ '@/app/admin/kits/price-check/page')) as { default: PageFn }).default;
});

const B = priceCheckRow({ kitId: 'a4a00000-0000-4000-8000-0000000000b0', kitName: 'Navagraha Shanti Kit', tierId: 'a4b00000-0000-4000-8000-0000000000b1', tierName: 'Standard', pricingMode: 'fixed', pricePaise: 49900, itemsTotalPaise: 44800, mrpTotalPaise: 52900, discountBp: -1138, priceCheck: 'above_items_total' });
const A = priceCheckRow();
const C = priceCheckRow({ kitId: 'a4a00000-0000-4000-8000-0000000000c0', kitName: 'Fixture Inactive Kit', kitIsActive: false, tierId: 'a4b00000-0000-4000-8000-0000000000c1', tierName: 'Over MRP', tierIsActive: false, pricingMode: 'fixed', pricePaise: 30000, itemsTotalPaise: 21900, mrpTotalPaise: 24900, discountBp: -3698, priceCheck: 'above_mrp_total' });

beforeEach(() => {
  vi.clearAllMocks();
  state.formProps = [];
  for (const f of Object.values(svc)) f.mockReset();
  svc.listPriceCheck.mockResolvedValue({ items: [B, A, C], total: 3 });
  svc.getKitDiscountLimit.mockResolvedValue({ limitBp: 1500, updatedAt: T_KIT });
});

async function mount(search: Record<string, string> = {}) {
  const tree = await Page({ params: Promise.resolve({}), searchParams: Promise.resolve(search) });
  return render(tree as ReactElement);
}
const table = () => screen.getByRole('table', { name: PRICE_CHECK.caption });
const bodyRows = () => [...table().querySelectorAll('tbody > tr')] as HTMLElement[];

describe('Part B §11 price-check page', () => {
  it('AC-15 FR-2 one rows read (unfiltered) + one limit read; the limit form gets limit, token and the total', async () => {
    await mount();
    expect(svc.listPriceCheck.mock.calls).toEqual([[client, {}]]);
    expect(svc.getKitDiscountLimit.mock.calls).toEqual([[client]]);
    expect(state.formProps).toEqual([{ limitBp: 1500, updatedAt: T_KIT, attentionCount: 3 }]);
    expect(screen.getByRole('heading', { level: 1, name: 'Price check' })).toBeInTheDocument();
    expect(screen.getByText(PRICE_CHECK.intro)).toBeInTheDocument();
    expect(screen.getByText(PROFIT_NOTE)).toBeInTheDocument();
  });

  it('AC-15 rows in the read\'s order: h3, status, figures, mode, badges, Fix link', async () => {
    await mount();
    const rows = bodyRows();
    expect(rows.map((r) => within(r).getByRole('heading', { level: 3 }).textContent?.trim())).toEqual([
      PRICE_CHECK.rowTitle('Navagraha Shanti Kit', 'Standard'),
      PRICE_CHECK.rowTitle(A.kitName, 'Complete'),
      PRICE_CHECK.rowTitle('Fixture Inactive Kit', 'Over MRP'),
    ]);
    const [b, a, c] = rows.map((r) => within(r));
    expect(b?.getByText(PRICE_CHECK_STATUS.above_items_total)).toBeInTheDocument();
    expect(b?.getByText(PRICE_CHECK.figures(rupees(49900), rupees(44800), rupees(52900)))).toBeInTheDocument();
    expect(b?.getByText(PRICE_CHECK.modeFixed)).toBeInTheDocument();
    expect(b?.queryByText(PRICE_CHECK.kitInactive)).toBeNull();
    expect(a?.getByText(PRICE_CHECK_STATUS.discount_over_limit('15'))).toBeInTheDocument();
    expect(a?.getByText(PRICE_CHECK.modeCalc('20'))).toBeInTheDocument();
    expect(a?.getByRole('link', { name: PRICE_CHECK.fixName(A.kitName, 'Complete') })).toHaveAttribute('href', `/admin/kits/${KIT_ID}/tiers/${TIER_COMPLETE}`);
    expect(a?.getByRole('link', { name: PRICE_CHECK.fixName(A.kitName, 'Complete') })).toHaveTextContent(PRICE_CHECK.fix);
    expect(c?.getByText(PRICE_CHECK_STATUS.above_mrp_total)).toBeInTheDocument();
    expect(c?.getByText(PRICE_CHECK.kitInactive)).toBeInTheDocument();
    expect(c?.getByText(PRICE_CHECK.tierInactive)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(PRICE_CHECK.needAttention(3));
  });

  it('Part B §11 the "Show" GET form: options, the current choice, "Apply"', async () => {
    await mount({ show: 'above_mrp_total' });
    const select = screen.getByRole('combobox', { name: PRICE_CHECK.show }) as HTMLSelectElement;
    expect(select).toHaveAttribute('name', 'show');
    expect([...select.options].map((o) => [o.value, o.textContent?.trim()])).toEqual([
      ['', PRICE_CHECK.allProblems],
      ['above_mrp_total', PRICE_CHECK.showAboveMrp],
      ['above_items_total', PRICE_CHECK.showAboveItems],
      ['discount_over_limit', PRICE_CHECK.showOverLimit],
    ]);
    expect(select.value).toBe('above_mrp_total');
    expect(select.form?.method).toBe('get');
    expect(screen.getByRole('button', { name: PRICE_CHECK.apply })).toBeInTheDocument();
  });

  it('AC-15 ?show= filters the rows read; a second, unfiltered read feeds the count', async () => {
    svc.listPriceCheck.mockImplementation(async (_db: unknown, q: { show?: string }) => (q.show ? { items: [C], total: 1 } : { items: [B, A, C], total: 3 }));
    await mount({ show: 'above_mrp_total', page: '1' });
    expect(svc.listPriceCheck.mock.calls).toEqual(expect.arrayContaining([[client, { show: 'above_mrp_total', page: 1 }], [client, {}]]));
    expect(svc.listPriceCheck).toHaveBeenCalledTimes(2);
    expect(bodyRows()).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(PRICE_CHECK.needAttention(1));
    expect(state.formProps[0]?.attentionCount).toBe(3);
  });

  it.each<Record<string, string>>([{ show: 'ok' }, { show: 'margin' }, { page: '0' }, { page: 'x' }])('Part B §1 invalid %j is dropped: one unfiltered read', async (search) => {
    await mount(search);
    expect(svc.listPriceCheck.mock.calls).toEqual([[client, {}]]);
  });

  it('Part B §11 empty: "Every tier passes the price check", no table, no summary', async () => {
    svc.listPriceCheck.mockResolvedValue({ items: [], total: 0 });
    await mount();
    expect(screen.getByRole('heading', { level: 2, name: PRICE_CHECK.emptyTitle })).toBeInTheDocument();
    expect(screen.getByText(PRICE_CHECK.emptyText)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(/tiers need attention/)).toBeNull();
    expect(screen.getByText(PROFIT_NOTE)).toBeInTheDocument();
    expect(state.formProps).toHaveLength(1);
  });

  it('Part B §11 no result for "Show": "No tiers have this problem." + "Show all problems"', async () => {
    svc.listPriceCheck.mockImplementation(async (_db: unknown, q: { show?: string }) => (q.show ? { items: [], total: 0 } : { items: [B, A, C], total: 3 }));
    await mount({ show: 'discount_over_limit' });
    expect(screen.getByText(PRICE_CHECK.noProblem)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: PRICE_CHECK.showAll })).toHaveAttribute('href', '/admin/kits/price-check');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(PRICE_CHECK.emptyTitle)).toBeNull();
  });

  it('Part B §11 a failed rows read → the load error, no table, no throw', async () => {
    svc.listPriceCheck.mockRejectedValue(new Error('boom'));
    await mount();
    expect(screen.getByRole('alert')).toHaveTextContent(PRICE_CHECK.loadError);
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('Part B §11 a failed limit read → no limit form, the load error once, rows still shown', async () => {
    svc.getKitDiscountLimit.mockRejectedValue(new Error('boom'));
    await mount();
    expect(state.formProps).toEqual([]);
    expect(screen.getAllByText(PRICE_CHECK.loadError)).toHaveLength(1);
    expect(bodyRows()).toHaveLength(3);
  });

  it('Part B §11 more than 25 rows → pagination', async () => {
    svc.listPriceCheck.mockResolvedValue({ items: [B, A, C], total: 30 });
    await mount();
    expect(screen.getByRole('navigation', { name: /pag/i })).toBeInTheDocument();
  });
});
