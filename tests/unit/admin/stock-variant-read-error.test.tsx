// 03b review follow-up — a failed variant header read on the adjust and history pages renders an inline error state,
// never a throw (plan step 17 "A failed read renders the error state"; plan "builder · review fixes" finding 11; spec
// Part B §1 "Back links and from", §4 / §5 error states; AC-27 "never a throw"). A missing variant still → admin 404.
// Same harness as tests/unit/admin/stock-ops-pages-require-role.test.ts (Supabase client mocked, the REAL
// requireRole / services / parsers run) and tests/unit/admin/bulk-prices-page.test.tsx (the returned tree is rendered
// with react-dom/server renderToStaticMarkup and read as HTML).
//
// Contract (builder, already shipped in src/app/admin/inventory/variants/[variantId]/{adjust,history}/page.tsx):
//   * the variant read (product_variants … maybeSingle) failing — a PostgREST error, a synchronous throw or a rejected
//     promise — renders: the page h1 ("Adjust stock" / "Stock history"), a back link per `from` (low-stock →
//     "Low stock" /admin/inventory/low-stock; inventory or product → "Inventory" /admin/inventory, the product being
//     unknown), an h2 error title and a "Try again" link back to the same URL: `from` kept (absent for inventory) and,
//     on history, the valid filters (type, from_date, to_date) kept. No form, no stock nav, no history rpc.
//   * adjust error copy: "We couldn't load this variant's stock" / "Please try again."; history error copy: "We
//     couldn't load the stock history" / "Please try again." (the history list error copy, Part B §5).
//   * a well-formed id with no row ({ data: null, error: null }) → notFound(), unchanged.
//   * generateMetadata with a failed read → the bare page title, never the SKU, never a throw.
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import { H1 } from '../../fixtures/admin-stock-copy';

type ReadMode = 'ok' | 'missing' | 'error' | 'throw' | 'reject';

const state = vi.hoisted(() => ({
  roles: [] as string[],
  tables: [] as string[],
  rpcs: [] as string[],
  read: 'ok' as 'ok' | 'missing' | 'error' | 'throw' | 'reject',
}));

const VID = '40000000-0000-4000-8000-000000000001';
const PID = '30000000-0000-4000-8000-000000000001';
const SKU = 'TST-03B-GRL';
const BOOM = { code: 'XX000', message: 'boom', details: '', hint: '' };
const VARIANT_ROW = {
  id: VID,
  sku: SKU,
  label: '1 m',
  label_ta: null,
  is_active: true,
  low_stock_threshold: 5,
  product: { id: PID, name: 'Test Garland', name_ta: null, is_active: true },
  inventory_levels: [{ on_hand: 12, reserved: 0 }],
};

function query(table: string) {
  state.tables.push(table);
  if (table === 'product_variants' && state.read === 'throw') throw new Error('network down');
  const result =
    table === 'staff_roles'
      ? { data: state.roles.map((role) => ({ role })), error: null }
      : table === 'product_variants'
        ? state.read === 'ok'
          ? { data: VARIANT_ROW, error: null }
          : state.read === 'error'
            ? { data: null, error: BOOM }
            : { data: null, error: null }
        : { data: null, error: null, count: 0 };
  const proxy: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'then') {
          return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
            (table === 'product_variants' && state.read === 'reject' ? Promise.reject(new Error('socket hang up')) : Promise.resolve(result)).then(res, rej);
        }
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
    usePathname: () => '/admin/inventory',
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
  };
});
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

const USER = { sub: '22222222-2222-4222-8222-222222222222', email: 'e2e-inventory-operator@sannidhi.test' };

beforeEach(() => {
  vi.clearAllMocks();
  state.roles = ['inventory_operator'];
  state.tables = [];
  state.rpcs = [];
  state.read = 'ok';
  client.auth.getClaims.mockImplementation(async () => ({ data: { claims: USER, header: {}, signature: new Uint8Array() }, error: null }));
  client.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  client.from.mockImplementation((t: string) => query(t));
  client.rpc.mockImplementation(async (fn: string) => {
    state.rpcs.push(fn);
    return { data: null, error: null };
  });
});

type PageModule = { default: (props: unknown) => Promise<ReactElement>; generateMetadata: (props: unknown) => Promise<{ title?: unknown }> };
const ADJUST = '@/app/admin/inventory/variants/[variantId]/adjust/page';
const HISTORY = '@/app/admin/inventory/variants/[variantId]/history/page';
const load = (spec: string): Promise<PageModule> => import(/* @vite-ignore */ spec) as Promise<PageModule>;
const props = (search: Record<string, string> = {}, variantId = VID) => ({
  params: Promise.resolve({ variantId }),
  searchParams: Promise.resolve(search),
});

async function renderPage(module: string, search: Record<string, string> = {}): Promise<HTMLElement> {
  const { default: Page } = await load(module);
  const tree = await Page(props(search));
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(tree);
  return host;
}

const linkByText = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll('a')].filter((a) => (a.textContent ?? '').replace(/\s+/g, ' ').trim() === text);
const linkContaining = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll('a')].filter((a) => (a.textContent ?? '').replace(/\s+/g, ' ').includes(text));
const url = (href: string | null) => new URL(href ?? '', 'http://x');

const ADJUST_PATH = `/admin/inventory/variants/${VID}/adjust`;
const HISTORY_PATH = `/admin/inventory/variants/${VID}/history`;
const COPY = {
  adjustErrorTitle: "We couldn't load this variant's stock",
  historyErrorTitle: "We couldn't load the stock history",
  errorText: 'Please try again.',
  tryAgain: 'Try again',
  lowStock: 'Low stock',
  inventory: 'Inventory',
};
const FAILURES: ReadMode[] = ['error', 'throw', 'reject'];

/** The shared error-state shape: one h1, the error h2 + text, exactly one "Try again", no form, no stock nav, no SKU. */
function expectErrorState(host: HTMLElement, h1: string, title: string) {
  const h1s = host.querySelectorAll('h1');
  expect(h1s).toHaveLength(1);
  expect(h1s[0].textContent).toBe(h1);
  expect([...host.querySelectorAll('h2')].map((h) => h.textContent)).toContain(title);
  expect(host.textContent).toContain(COPY.errorText);
  expect(linkByText(host, COPY.tryAgain)).toHaveLength(1);
  expect(host.querySelector('form'), 'no form on the error state').toBeNull();
  expect(host.querySelector('nav'), 'no variant stock nav on the error state').toBeNull();
  expect(host.textContent, 'the unread variant is never named').not.toContain(SKU);
}

function expectBack(host: HTMLElement, label: string, href: string) {
  const back = linkContaining(host, label);
  expect(back.length, `back link "${label}"`).toBeGreaterThanOrEqual(1);
  expect(back[0].getAttribute('href')).toBe(href);
}

describe('Plan step 17 / finding 11 adjust page: a failed variant read renders the inline error state', () => {
  it.each(FAILURES)('read %s, from=low-stock → error box, "Try again" keeps from=low-stock, back to Low stock', async (mode) => {
    state.read = mode;
    const host = await renderPage(ADJUST, { from: 'low-stock' });
    expectErrorState(host, H1.adjust, COPY.adjustErrorTitle);
    const retry = url(linkByText(host, COPY.tryAgain)[0].getAttribute('href'));
    expect(retry.pathname).toBe(ADJUST_PATH);
    expect(retry.searchParams.get('from')).toBe('low-stock');
    expectBack(host, COPY.lowStock, '/admin/inventory/low-stock');
    expect(state.rpcs, 'no stock rpc after a failed header read').toEqual([]);
  });

  it('from=product → "Try again" keeps from=product; back falls back to Inventory (product unknown)', async () => {
    state.read = 'error';
    const host = await renderPage(ADJUST, { from: 'product' });
    expectErrorState(host, H1.adjust, COPY.adjustErrorTitle);
    const retry = url(linkByText(host, COPY.tryAgain)[0].getAttribute('href'));
    expect(retry.pathname).toBe(ADJUST_PATH);
    expect(retry.searchParams.get('from')).toBe('product');
    expectBack(host, COPY.inventory, '/admin/inventory');
  });

  it('no from → "Try again" is the bare adjust URL; back to Inventory', async () => {
    state.read = 'throw';
    const host = await renderPage(ADJUST);
    expectErrorState(host, H1.adjust, COPY.adjustErrorTitle);
    const retry = url(linkByText(host, COPY.tryAgain)[0].getAttribute('href'));
    expect(retry.pathname).toBe(ADJUST_PATH);
    expect(retry.searchParams.get('from')).toBeNull();
    expectBack(host, COPY.inventory, '/admin/inventory');
  });

  it('control: a successful read renders the form, not the error state', async () => {
    const host = await renderPage(ADJUST, { from: 'low-stock' });
    expect(host.querySelector('form')).not.toBeNull();
    expect(host.textContent).not.toContain(COPY.adjustErrorTitle);
  });
});

describe('Plan step 17 / finding 11 history page: a failed variant read renders the inline error state', () => {
  it.each(FAILURES)('read %s, from=low-stock + filters → error box, "Try again" keeps from and type / from_date / to_date', async (mode) => {
    state.read = mode;
    const host = await renderPage(HISTORY, { from: 'low-stock', type: 'adjust', from_date: '2026-12-01', to_date: '2026-12-20' });
    expectErrorState(host, H1.history, COPY.historyErrorTitle);
    const retry = url(linkByText(host, COPY.tryAgain)[0].getAttribute('href'));
    expect(retry.pathname).toBe(HISTORY_PATH);
    expect(retry.searchParams.get('from')).toBe('low-stock');
    expect(retry.searchParams.get('type')).toBe('adjust');
    expect(retry.searchParams.get('from_date')).toBe('2026-12-01');
    expect(retry.searchParams.get('to_date')).toBe('2026-12-20');
    expectBack(host, COPY.lowStock, '/admin/inventory/low-stock');
    expect(state.rpcs, 'no stock_history rpc after a failed header read').toEqual([]);
  });

  it('from=product, invalid filters dropped → "Try again" keeps from=product only; back to Inventory', async () => {
    state.read = 'error';
    const host = await renderPage(HISTORY, { from: 'product', type: 'bogus', from_date: 'not-a-date' });
    expectErrorState(host, H1.history, COPY.historyErrorTitle);
    const retry = url(linkByText(host, COPY.tryAgain)[0].getAttribute('href'));
    expect(retry.pathname).toBe(HISTORY_PATH);
    expect(retry.searchParams.get('from')).toBe('product');
    expect(retry.searchParams.has('type')).toBe(false);
    expect(retry.searchParams.has('from_date')).toBe(false);
    expectBack(host, COPY.inventory, '/admin/inventory');
  });

  it('no from, no filters → "Try again" is the bare history URL', async () => {
    state.read = 'reject';
    const host = await renderPage(HISTORY);
    expectErrorState(host, H1.history, COPY.historyErrorTitle);
    const href = linkByText(host, COPY.tryAgain)[0].getAttribute('href');
    expect(url(href).pathname).toBe(HISTORY_PATH);
    expect(url(href).search).toBe('');
  });
});

describe('Part B §1 a missing variant still → admin 404 on both pages', () => {
  it.each([
    ['adjust', ADJUST],
    ['history', HISTORY],
  ])('%s: { data: null, error: null } → notFound(), no error state', async (_kind, module) => {
    state.read = 'missing';
    const { default: Page } = await load(module);
    await expect(Page(props({ from: 'low-stock' }))).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

describe('Part B §11 titles on a failed variant read', () => {
  it.each([
    ['adjust', ADJUST, 'Adjust stock'],
    ['history', HISTORY, 'Stock history'],
  ])('%s: generateMetadata resolves to the bare page title, never the SKU', async (_kind, module, page) => {
    for (const mode of FAILURES) {
      state.read = mode;
      const { generateMetadata } = await load(module);
      const { title } = await generateMetadata(props());
      expect(title).toBe(messages.adminCatalogue.pageTitle(page));
      expect(String(title)).not.toContain(SKU);
    }
  });
});
