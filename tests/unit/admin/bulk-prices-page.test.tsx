// 03b steps 21–22 — /admin/catalogue/prices page wiring (spec Part A AC-17–AC-19, FR-2, FR-4, FR-5; Part B §8.1,
// §8.2, "Preview-time states"; G2; C7; plan P4 and the builder open item "rule-field errors show the generic line").
// Same harness as tests/unit/admin/stock-ops-pages-require-role.test.ts: the Supabase client is mocked, the REAL
// requirePageAction / services / parsers run. The page's returned tree is rendered to static HTML (server render,
// no effects) and read as text, so the test does not depend on how the builder splits the page into components.
//
// Describes are split by plan step: "step 21 — …" go green with step 21, "step 22 — …" with step 22 (P7 deviation, logged).
//
// Contract (builder):
//   * '@/app/admin/catalogue/prices/page' default async page ({ searchParams }) as store_admin returns a tree with NO
//     async child components (it is rendered with react-dom/server renderToStaticMarkup here).
//   * FR-2: exactly ONE bulk_price_preview rpc per render whenever a filter (q / category / status) or a rule is in the
//     URL: no rule → the selection read (p_mode null, p_value null, p_apply_to_mrp false); a complete valid rule
//     (parseBulkPriceParams().rule) → the rule read (toDbRule values). The step 1 result line comes from that same
//     call (total_count of the first row; BULK_TOO_MANY details.count). An invalid rule never reaches the rpc.
//   * Step 1 (Part B §8.1): h2 "Choose variants" with "Step 1 of 3"; role="status" result line "{n} variants match."
//     + "Including: {first 5 DISTINCT product names, in row order, joined by ', '}" (more than 5 → the sixth is not
//     named); n > 500 (BULK_TOO_MANY) → "{n} variants match." + "That's more than 500. …"; 0 rows → "No variants
//     match" / "Check the spelling, or choose another category." + link "Clear search and filters" →
//     /admin/catalogue/prices.
//   * Step 2: h2 "Choose the change" with "Step 2 of 3" and PriceRuleForm fed with parseBulkPriceParams() raw values
//     and ruleErrors, so the no-JS page shows Part B's per-field sentences ("Enter a percentage from 0.1 to 90.", …)
//     and ErrorSummary "Fix {n} problems to preview" for 2+, never the generic "This value is not valid.".
//   * Step 3 only with a complete valid rule and rows: h2 "Preview" with "Step 3 of 3", PricePreview with the rows and
//     a hidden idempotencyKey = a fresh UUID v4 per render (FR-5). Rule present but BULK_TOO_MANY → "This selection
//     has {n} variants. …"; 0 rows → "No variants match the search. Change step 1 first."; any other rpc error →
//     "We couldn't build the preview. Please try again." (never a throw).
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BULK, BULK_ERRORS, BULK_TEXT } from '../../fixtures/admin-stock-copy';

type RpcResult = { data: unknown; error: unknown };

const state = vi.hoisted(() => ({
  roles: [] as string[],
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
  rpcImpl: null as null | ((fn: string, args: Record<string, unknown>) => RpcResult),
}));

function query(table: string) {
  const result = table === 'staff_roles' ? { data: state.roles.map((role) => ({ role })), error: null } : { data: null, error: null, count: 0 };
  const proxy: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'then') return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result).then(res, rej);
        return () => proxy;
      },
    },
  );
  return proxy;
}

const client = vi.hoisted(() => ({
  auth: { getClaims: vi.fn(), getSession: vi.fn(), getUser: vi.fn() },
  from: vi.fn(),
  rpc: vi.fn(),
  storage: { from: vi.fn() },
}));

vi.mock('server-only', () => ({}));
vi.mock('@/server/supabase/server', () => ({ createClient: vi.fn(async () => client) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/navigation', () => {
  const fail = (m: string) =>
    vi.fn(() => {
      throw new Error(m);
    });
  return {
    redirect: fail('NEXT_REDIRECT'),
    permanentRedirect: fail('NEXT_REDIRECT'),
    forbidden: fail('NEXT_FORBIDDEN'),
    notFound: fail('NEXT_NOT_FOUND'),
    unauthorized: vi.fn(),
    usePathname: () => '/admin/catalogue/prices',
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
  };
});
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

const USER = { sub: '22222222-2222-4222-8222-222222222222', email: 'e2e-store-admin@sannidhi.test' };
const CAT = '30000000-0000-4000-8000-0000000000c1';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

beforeEach(() => {
  vi.clearAllMocks();
  state.roles = ['store_admin'];
  state.rpcs = [];
  state.rpcImpl = null;
  client.auth.getClaims.mockImplementation(async () => ({ data: { claims: USER, header: {}, signature: new Uint8Array() }, error: null }));
  client.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  client.from.mockImplementation((t: string) => query(t));
  client.rpc.mockImplementation(async (fn: string, args?: Record<string, unknown>) => {
    state.rpcs.push({ fn, args: args ?? {} });
    return state.rpcImpl ? state.rpcImpl(fn, args ?? {}) : { data: null, error: null };
  });
});

/** One bulk_price_preview row as the database returns it. */
function dbRow(n: number, product: string, over: Record<string, unknown> = {}, total = 0) {
  return {
    variant_id: `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    sku: `TST-PG-${n}`,
    label: `Pack ${n}`,
    product_id: `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    product_name: product,
    variant_is_active: true,
    old_price_paise: 10000,
    new_price_paise: 10000,
    old_mrp_paise: 12000,
    new_mrp_paise: 12000,
    changed: false,
    error_code: null,
    total_count: total,
    ...over,
  };
}
const previewReturns = (r: RpcResult) => {
  state.rpcImpl = (fn) => (fn === 'bulk_price_preview' ? r : { data: null, error: null });
};
const previewCalls = () => state.rpcs.filter((c) => c.fn === 'bulk_price_preview');

async function renderPage(search: Record<string, string>): Promise<HTMLElement> {
  const mod = (await import(/* @vite-ignore */ '@/app/admin/catalogue/prices/page')) as { default: (p: unknown) => Promise<ReactElement> };
  const tree = await mod.default({ params: Promise.resolve({}), searchParams: Promise.resolve(search) });
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(tree);
  return host;
}
const text = (host: HTMLElement) => (host.textContent ?? '').replace(/\s+/g, ' ').trim();
const h2s = (host: HTMLElement) => [...host.querySelectorAll('h2')].map((h) => (h.textContent ?? '').replace(/\s+/g, ' ').trim());
const statusText = (host: HTMLElement) =>
  [...host.querySelectorAll('[role="status"]')].map((s) => (s.textContent ?? '').replace(/\s+/g, ' ').trim()).join(' | ');

describe('step 21 — step 1 selection (AC-17, G2, FR-2)', () => {
  it('FR-2 / G2 filters without a rule: one no-rule bulk_price_preview call; count and the first 5 distinct product names', async () => {
    const names = ['Alpha', 'Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta'];
    previewReturns({ data: names.map((p, i) => dbRow(i + 1, `Test ${p}`, {}, 7)), error: null });
    const host = await renderPage({ q: 'test', category: CAT, status: 'inactive' });
    expect(previewCalls()).toEqual([
      { fn: 'bulk_price_preview', args: { p_q: 'test', p_category_id: CAT, p_active: false, p_mode: null, p_value: null, p_apply_to_mrp: false } },
    ]);
    const status = statusText(host);
    expect(status).toContain(BULK_TEXT.matches(7));
    expect(status).toContain(BULK_TEXT.including(['Test Alpha', 'Test Beta', 'Test Gamma', 'Test Delta', 'Test Epsilon']));
    expect(status).not.toContain('Test Zeta');
    expect(h2s(host)).toEqual(expect.arrayContaining([BULK.chooseVariants, BULK.chooseChange]));
    expect(h2s(host)).not.toContain(BULK.preview);
    expect(text(host)).toContain(BULK_TEXT.stepOf(1));
    expect(text(host)).toContain(BULK_TEXT.stepOf(2));
    expect(text(host)).not.toContain(BULK_TEXT.stepOf(3));
    expect(host.querySelector('input[name="idempotencyKey"]')).toBeNull();
  });

  it('AC-17 one variant: singular line', async () => {
    previewReturns({ data: [dbRow(1, 'Test Solo', {}, 1)], error: null });
    const host = await renderPage({ category: CAT });
    expect(statusText(host)).toContain(BULK_TEXT.matches(1));
    expect(statusText(host)).toContain(BULK_TEXT.including(['Test Solo']));
  });

  it('AC-17 more than 500 (BULK_TOO_MANY): the count from the detail and the narrow-the-search line', async () => {
    previewReturns({ data: null, error: { code: 'P0001', message: 'BULK_TOO_MANY', details: '{"count": 501, "max": 500}', hint: '' } });
    const host = await renderPage({ category: CAT });
    expect(previewCalls()).toHaveLength(1);
    expect(statusText(host)).toContain(BULK_TEXT.matches(501));
    expect(text(host)).toContain(BULK.over500);
  });

  it('AC-17 0 matches: "No variants match" with "Clear search and filters" back to the bare page', async () => {
    previewReturns({ data: [], error: null });
    const host = await renderPage({ q: 'zzzz' });
    expect(text(host)).toContain(BULK.noMatchTitle);
    expect(text(host)).toContain(BULK.noMatchText);
    const clear = [...host.querySelectorAll('a')].find((a) => (a.textContent ?? '').trim() === BULK.clearSearch);
    expect(clear?.getAttribute('href')).toBe('/admin/catalogue/prices');
  });
});

describe('step 21 — step 2 rule from the URL (AC-18, AC-19, FR-4, P4)', () => {
  it('FR-4 / C7 the rule form is a GET form carrying the step 1 filters and the rule from the URL', async () => {
    previewReturns({ data: [dbRow(1, 'Test Alpha', { changed: true, new_price_paise: 11000 }, 1)], error: null });
    const host = await renderPage({ q: 'test', category: CAT, mode: 'amount', direction: 'down', value: '50' });
    const form = [...host.querySelectorAll('form')].find((f) => f.querySelector('input[name="mode"]'));
    expect(form, 'a form with the mode radios').toBeDefined();
    expect((form!.getAttribute('method') ?? 'get').toLowerCase()).toBe('get');
    expect(form!.querySelector('input[type="hidden"][name="category"]')?.getAttribute('value')).toBe(CAT);
    expect(form!.querySelector('input[type="hidden"][name="q"]')?.getAttribute('value')).toBe('test');
    expect(form!.querySelector('input[name="mode"][value="amount"]')?.hasAttribute('checked')).toBe(true);
    expect(form!.querySelector('input[name="direction"][value="down"]')?.hasAttribute('checked')).toBe(true);
  });

  it('builder open item: percent down 95 without JS shows "Enter a percentage from 0.1 to 90.", not the generic line; no rule call', async () => {
    previewReturns({ data: [dbRow(1, 'Test Alpha', {}, 1)], error: null });
    const host = await renderPage({ category: CAT, mode: 'percent', direction: 'down', value: '95' });
    expect(previewCalls()).toHaveLength(1);
    expect(previewCalls()[0].args).toMatchObject({ p_mode: null, p_value: null, p_apply_to_mrp: false });
    expect(text(host)).toContain(BULK_ERRORS.percentDown);
    expect(text(host)).not.toContain(BULK_ERRORS.generic);
    expect(h2s(host)).not.toContain(BULK.preview);
    const field = host.querySelector('input[name="value"][aria-invalid="true"]');
    expect(field, 'the amount field is aria-invalid').not.toBeNull();
  });

  it('builder open item: rupees without direction and "49.50" → both Part B sentences and "Fix 2 problems to preview"', async () => {
    previewReturns({ data: [dbRow(1, 'Test Alpha', {}, 1)], error: null });
    const host = await renderPage({ category: CAT, mode: 'amount', value: '49.50' });
    expect(text(host)).toContain(BULK_ERRORS.chooseDirection);
    expect(text(host)).toContain(BULK_ERRORS.wholeRupees);
    expect(text(host)).toContain(BULK_TEXT.errorSummary(2));
    expect(text(host)).not.toContain(BULK_ERRORS.generic);
  });

  it.each([
    [{ mode: 'set', value: '0' }, BULK_ERRORS.setPrice],
    [{ mode: 'percent', direction: 'up', value: '100.5' }, BULK_ERRORS.percentUp],
    [{ mode: 'bogus', value: '10' }, BULK_ERRORS.chooseType],
  ])('builder open item: %o → "%s"', async (rule, message) => {
    previewReturns({ data: [dbRow(1, 'Test Alpha', {}, 1)], error: null });
    const host = await renderPage({ category: CAT, ...rule });
    expect(text(host)).toContain(message);
    expect(text(host)).not.toContain(BULK_ERRORS.generic);
    expect(h2s(host)).not.toContain(BULK.preview);
  });
});

describe('step 22 — the preview and preview-time states with a rule (Part B §8.3 and table)', () => {
  const RULE = { category: CAT, mode: 'percent', direction: 'up', value: '10' };

  it('FR-2 / FR-4 a complete valid rule: ONE rule call (toDbRule values), the preview with a fresh UUID key, the count line', async () => {
    previewReturns({
      data: [
        dbRow(1, 'Test Alpha', { new_price_paise: 11300, new_mrp_paise: 13500, changed: true }, 2),
        dbRow(2, 'Test Beta', { new_price_paise: 11300, new_mrp_paise: 13500, changed: true }, 2),
      ],
      error: null,
    });
    const search = { category: CAT, mode: 'percent', direction: 'up', value: '12.5', mrp: '1' };
    const host = await renderPage(search);
    expect(previewCalls()).toEqual([
      { fn: 'bulk_price_preview', args: { p_q: null, p_category_id: CAT, p_active: null, p_mode: 'percent', p_value: 1250, p_apply_to_mrp: true } },
    ]);
    expect(h2s(host)).toContain(BULK.preview);
    expect(text(host)).toContain(BULK_TEXT.stepOf(3));
    expect(text(host)).toContain('TST-PG-1');
    expect(text(host)).toContain('TST-PG-2');
    expect(statusText(host)).toContain(BULK_TEXT.matches(2));
    const key = host.querySelector<HTMLInputElement>('input[type="hidden"][name="idempotencyKey"]')?.getAttribute('value') ?? '';
    expect(key).toMatch(UUID_V4);
    const again = await renderPage(search);
    expect(again.querySelector('input[type="hidden"][name="idempotencyKey"]')?.getAttribute('value')).not.toBe(key);
  });

  it('Part B over 500: "This selection has {n} variants. …", no preview', async () => {
    previewReturns({ data: null, error: { code: 'P0001', message: 'BULK_TOO_MANY', details: '{"count": 612, "max": 500}', hint: '' } });
    const host = await renderPage(RULE);
    expect(previewCalls()).toHaveLength(1);
    expect(text(host)).toContain(BULK_TEXT.overLimit(612));
    expect(h2s(host)).not.toContain(BULK.preview);
    expect(host.querySelector('input[name="idempotencyKey"]')).toBeNull();
  });

  it('Part B no selection: "No variants match the search. Change step 1 first.", no preview', async () => {
    previewReturns({ data: [], error: null });
    const host = await renderPage(RULE);
    expect(text(host)).toContain(BULK_TEXT.noMatch);
    expect(h2s(host)).not.toContain(BULK.preview);
  });

  it('Part B preview error: "We couldn\'t build the preview. Please try again." and the page still renders', async () => {
    previewReturns({ data: null, error: { code: 'XX000', message: 'boom', details: '', hint: '' } });
    const host = await renderPage(RULE);
    expect(text(host)).toContain(BULK_TEXT.previewFailed);
    expect(h2s(host)).toEqual(expect.arrayContaining([BULK.chooseVariants, BULK.chooseChange]));
  });
});
