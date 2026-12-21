// Scripted stand-in for the anon Supabase client used by src/server/services/catalogue.ts (02 step 10).
// Tester-owned. The SQL behaviour of the read functions is proven by pgTAP (14_, 15_); this fake only returns
// rows in the exact shape PostgREST returns for them (snake_case, bigint as number) so the service's mapping,
// call pattern and error handling can be tested.
// - rpc(fn, args) answers the four catalogue read functions from `responses` (set per test) and records the call.
// - `hold()` makes every rpc wait until `release()`, so a test can see whether calls were started together
//   (NFR-P2: one Promise.all) before any of them resolved.
// - from(...) and every other function throw/err loudly: FR-1 says catalogue reads go only through the
//   read functions, and 02 app code never calls reserve/release/receive.
export type PgError = { code: string; message: string; details: string | null; hint: string | null };
export type RpcResult = { data: unknown; error: PgError | null; status?: number };
export type RpcCall = { fn: string; args: Record<string, unknown> | undefined };

export const pgError = (code: string, message: string, details: string | null = null): PgError => ({
  code,
  message,
  details,
  hint: null,
});

export const CATALOGUE_RPCS = ['catalogue_products', 'catalogue_category_counts', 'catalogue_price_range', 'catalogue_product'] as const;
export type CatalogueRpc = (typeof CATALOGUE_RPCS)[number];

export type ProductRow = {
  product_id: string;
  slug: string;
  name: string;
  name_ta: string | null;
  category_slug: string;
  category_name: string;
  price_paise: number;
  mrp_paise: number;
  variant_count: number;
  stock_status: 'in_stock' | 'low_stock' | 'out_of_stock';
  image_path: string | null;
  image_alt: string | null;
  image_width: number | null;
  image_height: number | null;
  total_count: number;
};

export type CategoryCountRow = {
  category_id: string;
  parent_id: string | null;
  slug: string;
  name: string;
  name_ta: string | null;
  image_path: string | null;
  sort_order: number;
  product_count: number;
};

export type PriceRangeRow = { min_price_paise: number | null; max_price_paise: number | null };

export function createFakeCatalogueDb() {
  const rpcCalls: RpcCall[] = [];
  const responses: Partial<Record<string, RpcResult | ((args: Record<string, unknown> | undefined) => RpcResult)>> = {};
  let held = false;
  const waiting: (() => void)[] = [];

  const client = {
    rpc(fn: string, args?: Record<string, unknown>) {
      rpcCalls.push({ fn, args });
      const answer = (): RpcResult => {
        if (!(CATALOGUE_RPCS as readonly string[]).includes(fn)) {
          return { data: null, error: pgError('42501', `fake catalogue db: ${fn} is not a catalogue read function`), status: 403 };
        }
        const r = responses[fn];
        if (r === undefined) throw new Error(`fake catalogue db: no response scripted for rpc('${fn}')`);
        return typeof r === 'function' ? r(args) : r;
      };
      const p = held ? new Promise<void>((res) => waiting.push(res)).then(answer) : Promise.resolve().then(answer);
      // PostgREST builders are thenables with modifiers; the service should await rpc() directly.
      return Object.assign(p, {
        throwOnError() {
          return p.then((r) => {
            if (r.error) throw r.error;
            return r;
          });
        },
        abortSignal() {
          return p;
        },
      });
    },
    from(table: string) {
      throw new Error(`fake catalogue db: .from('${table}') — catalogue reads must use the read functions (FR-1)`);
    },
    schema(name: string) {
      throw new Error(`fake catalogue db: .schema('${name}') is not allowed`);
    },
    auth: {
      getClaims: async () => {
        throw new Error('fake catalogue db: the public catalogue service needs no session');
      },
      getSession: async () => {
        throw new Error('fake catalogue db: the public catalogue service needs no session');
      },
      getUser: async () => {
        throw new Error('fake catalogue db: the public catalogue service needs no session');
      },
    },
  };

  return {
    client,
    rpcCalls,
    /** Script one rpc: a fixed result or a function of its args. */
    respond(fn: CatalogueRpc, result: RpcResult | ((args: Record<string, unknown> | undefined) => RpcResult)) {
      responses[fn] = result;
    },
    hold() {
      held = true;
    },
    release() {
      held = false;
      for (const w of waiting.splice(0)) w();
    },
  };
}

export type FakeCatalogueDb = ReturnType<typeof createFakeCatalogueDb>;
