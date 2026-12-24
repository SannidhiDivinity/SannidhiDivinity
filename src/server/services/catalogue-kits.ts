// Public kit and pooja service (04a spec Part A §5.1 DTOs, §5.2, FR-1, FR-2, AC-19–AC-24; Part B §7.2, §7.5; plan P4).
// Reads go only through the six SECURITY DEFINER read functions (rpc); never .from(), never a stock or admin function.
// Every loader takes the Db so tests can pass a fake. DTOs are built field by field, so no stock number, threshold,
// staff id, row id or allocation share can reach a client even if a row carried one (AC-19). Prices, savings and
// statuses are the database's numbers, passed through as they are.
import 'server-only';
import { cache } from 'react';
import { catalogueImageUrl } from '@/lib/catalogue/image-url';
import { supabaseUrl } from '@/lib/supabase/env';
import type { ImageDto, ListMeta, StockStatus } from '@/lib/validation/catalogue';
import type {
  KitCardDto,
  KitDetailDto,
  KitLineDto,
  KitTierDto,
  ListKitsQuery,
  ListPoojasQuery,
  OfferingsDto,
  PoojaCardDto,
  PoojaDetailDto,
  PoojaTypeDto,
} from '@/lib/validation/kits';
import { fromPostgrest, type PostgrestLikeError } from '@/server/http/errors';
import { createPublicClient, type PublicDb } from '@/server/supabase/public';

type RpcResult = { data: unknown; error: PostgrestLikeError | null };
/** The only part of the Supabase client this service uses. */
export type KitsDb = { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<RpcResult> };
type Row = Record<string, unknown>;

const NO_OFFERINGS: OfferingsDto = { hasKits: false, hasPoojas: false };

function asDb(db: PublicDb | KitsDb): KitsDb {
  return db as unknown as KitsDb;
}

/** Drops absent values so rpc() sends only the filters that are set (the SQL defaults apply otherwise). */
function args(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));
}

async function call<T>(db: KitsDb, fn: string, a?: Record<string, unknown>): Promise<T> {
  const { data, error } = await (a === undefined ? db.rpc(fn) : db.rpc(fn, a));
  if (error) throw fromPostgrest(error);
  return data as T;
}

// ---------------------------------------------------------------- field mapping

const str = (v: unknown): string => (typeof v === 'string' ? v : String(v ?? ''));
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0));
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);

const STATUSES: readonly StockStatus[] = ['in_stock', 'low_stock', 'out_of_stock'];
const status = (v: unknown): StockStatus => (STATUSES.includes(v as StockStatus) ? (v as StockStatus) : 'out_of_stock');

/** T12-1: kit, pooja and line images have no alt column and unknown dimensions (UQ5). */
function image(path: unknown): ImageDto | null {
  if (typeof path !== 'string' || path === '') return null;
  return { url: catalogueImageUrl(path, supabaseUrl() ?? ''), alt: '', width: 0, height: 0 };
}

function meta(page: number, pageSize: number, total: number): ListMeta {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
    facets: { categories: [], price: { minPaise: null, maxPaise: null } }, // T12-2
  };
}

const totalOf = (list: Row[]): number => (list[0] ? num(list[0].total_count) : 0);

function toKitCard(r: Row, pooja: { slug: string; name: string } | null): KitCardDto {
  return {
    slug: str(r.slug),
    name: str(r.name),
    nameTa: strOrNull(r.name_ta),
    image: image(r.image_path),
    pooja,
    tierCount: num(r.tier_count),
    pricePaise: num(r.price_paise),
    priceVaries: r.price_varies === true,
    stockStatus: status(r.stock_status),
  };
}

function toPoojaCard(r: Row): PoojaCardDto {
  const typeSlug = strOrNull(r.type_slug);
  return {
    slug: str(r.slug),
    name: str(r.name),
    nameTa: strOrNull(r.name_ta),
    image: image(r.image_path),
    type: typeSlug === null ? null : { slug: typeSlug, name: str(r.type_name) },
    kitCount: num(r.kit_count),
  };
}

function toLine(r: Row): KitLineDto {
  return {
    productName: str(r.product_name),
    productNameTa: strOrNull(r.product_name_ta),
    productSlug: strOrNull(r.product_slug),
    variantLabel: str(r.variant_label),
    variantLabelTa: strOrNull(r.variant_label_ta),
    sku: strOrNull(r.sku),
    quantity: num(r.quantity),
    pricePaise: numOrNull(r.price_paise),
    image: image(r.image_path),
    stockStatus: status(r.stock_status),
  };
}

function toTier(r: Row): KitTierDto {
  return {
    slug: str(r.slug),
    name: str(r.name),
    nameTa: strOrNull(r.name_ta),
    description: strOrNull(r.description),
    isDefault: r.is_default === true,
    isPopular: r.is_popular === true,
    pricePaise: num(r.price_paise),
    itemsTotalPaise: num(r.items_total_paise),
    savingPaise: num(r.saving_paise),
    stockStatus: status(r.stock_status),
    included: rows(r.included).map(toLine),
    optional: rows(r.optional).map(toLine),
  };
}

/**
 * Part B §7.2 / AC-24: the tier named by ?tier= when it is one of the active tiers; else the default unless it is out
 * of stock; else the first tier (display order) that is not out of stock (low stock counts); else the default; with
 * no default flagged, the first not out of stock, else the first. Over public statuses only.
 */
function selectTier(tiers: KitTierDto[], tierSlug: string | undefined): string {
  const named = tierSlug ? tiers.find((t) => t.slug === tierSlug) : undefined;
  if (named) return named.slug;
  const def = tiers.find((t) => t.isDefault);
  if (def && def.stockStatus !== 'out_of_stock') return def.slug;
  const inStock = tiers.find((t) => t.stockStatus !== 'out_of_stock');
  if (inStock) return inStock.slug;
  return (def ?? tiers[0])?.slug ?? '';
}

// ---------------------------------------------------------------- offerings (AC-20, fail-soft)

const safeCode = (e: unknown): string => {
  const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
  return typeof code === 'string' && /^[0-9A-Z]{5,8}$/.test(code) ? code : 'unknown';
};

function logOfferingsFailure(code: string): void {
  // Only a code: database and network messages can hold hosts, schema names or other details.
  console.error(`[catalogue-kits] offerings unavailable, showing none code=${code}`);
}

/** AC-20 / T12-4: any error, a missing function included, means no kits and no poojas; never throws. */
export async function getOfferings(db: PublicDb | KitsDb): Promise<OfferingsDto> {
  try {
    const { data, error } = await asDb(db).rpc('catalogue_offerings');
    if (error) {
      logOfferingsFailure(safeCode(error));
      return NO_OFFERINGS;
    }
    const row = (Array.isArray(data) ? data[0] : data) as Row | null | undefined;
    if (!row || typeof row !== 'object') return NO_OFFERINGS;
    return { hasKits: row.has_kits === true, hasPoojas: row.has_poojas === true };
  } catch {
    logOfferingsFailure('thrown');
    return NO_OFFERINGS;
  }
}

/** P4: one call per request (React cache), shared by the header and home; creating the client is inside the guard. */
export const getOfferingsForRequest = cache(async (): Promise<OfferingsDto> => {
  let db: PublicDb;
  try {
    db = createPublicClient();
  } catch {
    logOfferingsFailure('client');
    return NO_OFFERINGS;
  }
  return getOfferings(db);
});

// ---------------------------------------------------------------- poojas (AC-21, AC-22)

export async function listPoojaTypes(db: PublicDb | KitsDb): Promise<PoojaTypeDto[]> {
  const data = await call<unknown>(asDb(db), 'catalogue_pooja_types');
  return rows(data).map((r) => ({ slug: str(r.slug), name: str(r.name), nameTa: strOrNull(r.name_ta), poojaCount: num(r.pooja_count) }));
}

export async function listPoojas(db: PublicDb | KitsDb, q: ListPoojasQuery): Promise<{ items: PoojaCardDto[]; meta: ListMeta }> {
  const d = asDb(db);
  const filter = { p_type_slug: q.type };
  const list = rows(await call<unknown>(d, 'catalogue_poojas', args({ ...filter, p_limit: q.pageSize, p_offset: (q.page - 1) * q.pageSize })));
  let total = totalOf(list);
  if (list.length === 0 && q.page > 1) {
    // 02 C5: a page past the last stays empty, but meta reports the real total of the same filter.
    total = totalOf(rows(await call<unknown>(d, 'catalogue_poojas', args({ ...filter, p_limit: 1, p_offset: 0 }))));
  }
  return { items: list.map(toPoojaCard), meta: meta(q.page, q.pageSize, total) };
}

/** AC-22: null when the pooja is unknown or inactive (the caller 404s). Kit cards link to this pooja (T12-3). */
export async function getPoojaBySlug(db: PublicDb | KitsDb, slug: string): Promise<PoojaDetailDto | null> {
  const p = await call<Row | null>(asDb(db), 'catalogue_pooja', { p_slug: slug });
  if (p === null || p === undefined || typeof p !== 'object') return null;
  const type = p.type as Row | null | undefined;
  const self = { slug: str(p.slug), name: str(p.name) };
  return {
    slug: self.slug,
    name: self.name,
    nameTa: strOrNull(p.name_ta),
    image: image(p.image_path),
    type: type && typeof type.slug === 'string' ? { slug: type.slug, name: str(type.name) } : null,
    description: strOrNull(p.description),
    kits: rows(p.kits).map((k) => toKitCard(k, { ...self })),
  };
}

// ---------------------------------------------------------------- kits (AC-23, AC-24)

function kitPooja(r: Row): { slug: string; name: string } | null {
  const slug = strOrNull(r.pooja_slug);
  return slug === null ? null : { slug, name: str(r.pooja_name) };
}

export async function listKits(db: PublicDb | KitsDb, q: ListKitsQuery): Promise<{ items: KitCardDto[]; meta: ListMeta }> {
  const d = asDb(db);
  const list = rows(await call<unknown>(d, 'catalogue_kits', { p_limit: q.pageSize, p_offset: (q.page - 1) * q.pageSize }));
  let total = totalOf(list);
  if (list.length === 0 && q.page > 1) {
    total = totalOf(rows(await call<unknown>(d, 'catalogue_kits', { p_limit: 1, p_offset: 0 })));
  }
  return { items: list.map((r) => toKitCard(r, kitPooja(r))), meta: meta(q.page, q.pageSize, total) };
}

/** AC-23 home rail: admin order, out of stock last (the SQL order is kept). */
export async function listKitRail(db: PublicDb | KitsDb, limit = 4): Promise<KitCardDto[]> {
  const list = rows(await call<unknown>(asDb(db), 'catalogue_kits', { p_limit: limit, p_offset: 0 }));
  return list.map((r) => toKitCard(r, kitPooja(r)));
}

/** AC-24: null when the kit is unknown, inactive or has no active tier (Part B §7.5 → 404). */
export async function getKitBySlug(db: PublicDb | KitsDb, slug: string, tierSlug?: string): Promise<KitDetailDto | null> {
  const k = await call<Row | null>(asDb(db), 'catalogue_kit', { p_slug: slug });
  if (k === null || k === undefined || typeof k !== 'object') return null;
  const tiers = rows(k.tiers).map(toTier);
  if (tiers.length === 0) return null;
  const pooja = k.pooja as Row | null | undefined;
  return {
    slug: str(k.slug),
    name: str(k.name),
    nameTa: strOrNull(k.name_ta),
    description: strOrNull(k.description),
    image: image(k.image_path),
    pooja: pooja && typeof pooja.slug === 'string' ? { slug: pooja.slug, name: str(pooja.name), nameTa: strOrNull(pooja.name_ta) } : null,
    tiers,
    selectedTierSlug: selectTier(tiers, tierSlug),
  };
}
