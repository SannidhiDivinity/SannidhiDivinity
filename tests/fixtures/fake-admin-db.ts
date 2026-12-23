// In-memory stand-in for the USER-SCOPED Supabase client (`Db`) used by the 03a admin services
// (src/server/services/admin-write.ts, admin-catalogue.ts; later admin-images.ts, stock.ts). Tester-owned (03a
// plan step 9); builder never edits. The 01 fake (fake-db.ts) and the 02 fake (fake-catalogue-db.ts) are untouched.
//
// It behaves like PostgREST + the 02/03a schema wherever that decides whether a service is correct, so a wrong
// query fails the way it would on the real stack. The SQL itself is proven by pgTAP (20–28); this fake mirrors it.
// - Tables: categories, products, product_variants, product_images, inventory_levels, stock_movements, audit_log,
//   profiles, staff_roles. Unknown columns → PGRST204 (write) / 42703 (read), like PostgREST (camelCase leaks fail).
// - Timestamps are PostgREST strings ("2026-12-22T10:00:01.000123+00:00": microseconds, trailing zeros dropped,
//   no fraction at 0 µs). Filters on created_at/updated_at compare as timestamptz INSTANTS to the microsecond,
//   never as text: "…00.123456Z" equals "…00.123456+00:00"; "…00.123Z" (Date-rounded) does not equal "…00.123456".
//   A malformed timestamp filter → 22007. Every filter value is recorded verbatim in `calls[].filters` (C22).
// - Triggers (02 + 03a §4): set_row_meta (updated_at = now(), updated_by = caller, created_at kept), new rows
//   inactive for app callers (NEW_ROW_INACTIVE), CATEGORY_DEPTH, product activation guard
//   (PRODUCT_NEEDS_ACTIVE_VARIANT), SKU lock (SKU_LOCKED), image path/limit guards (IMAGE_PATH_MISMATCH,
//   IMAGE_LIMIT), category image path guard, inventory row on variant insert, catalogue audit entries
//   (product_variant.created/updated, product.*, category.*; source 'app').
// - Constraints: primary keys (`<table>_pkey`), `categories_slug_key`, `products_slug_key`,
//   `product_variants_sku_key` (23505), price/MRP checks `product_variants_price_paise_check`,
//   `product_variants_price_le_mrp` and the other column checks (23514), foreign keys (23503), not-null (23502),
//   bigint/integer columns refuse non-integers (22P02: a float paise value is a bug).
// - RLS / grants as 02 + 01: catalogue tables readable by store_admin and inventory_operator only (others 0 rows);
//   catalogue writes store_admin only (insert by others → 42501; update by others matches 0 rows);
//   inventory_levels / stock_movements / audit_log / profiles / staff_roles not writable (42501); audit_log
//   readable by store_admin only; profiles: store_admin reads all, others their own. delete → throws (AC-20:
//   03a never deletes).
// - Embeds follow the real foreign keys (one select = one round-trip): products → categories (category_id),
//   categories → categories (parent, hint `parent_id` or `categories_parent_id_fkey`; with option
//   `selfEmbed: 'children'` the hinted self-embed comes back as the CHILD categories array instead, the
//   one-to-many shape hosted PostgREST can return for `categories!parent_id` — 03a G5), products →
//   product_variants / product_images, product_variants → inventory_levels (one-to-one: an object) and
//   stock_movements (`stock_movements(count)` → [{ count }]), any `updated_by` → profiles. audit_log has no FK
//   to profiles (PGRST200), like the real schema. `!inner` drops parents whose embed is empty.
// - Filters: eq, neq, gt, gte, lt, lte, in, is, like, ilike, not, match, filter, or (PostgREST logic-tree
//   syntax incl. and(...)); columns may be JSON paths (`details->>product_id`). order (incl. referencedTable),
//   range, limit, single, maybeSingle, select(cols, { count: 'exact', head }), throwOnError.
// - rpc(fn, args) answers only what a test scripts with respond(); every call is recorded.
// - storage.from(bucket): in-memory objects; list (prefix search, like storage-api), createSignedUploadUrl,
//   uploadToSignedUrl, upload, download, remove, getPublicUrl; every call recorded in `storageCalls`.
// Unsupported builder methods throw "fake admin db: …" so a gap shows up loudly instead of passing silently.
// 04a (step 13, additive; nothing above changed): the kit tables pooja_types, poojas, kits, store_settings
// (SA read/insert/update; store_settings update only) and kit_tiers (SA read only: only save_kit_tier /
// set_kit_tier_active write it, AC-30), as migration 20261225000100: set_row_meta, NEW_ROW_INACTIVE (types,
// poojas, kits), kit image path guard (IMAGE_PATH_MISMATCH; domain check `kit_image_path_check`), kits_guard
// (KIT_NEEDS_ACTIVE_DEFAULT_TIER), composite FKs `kits_default_tier_fk` / `kits_popular_tier_fk` (the tier must
// belong to the same kit), slug keys, audit_kit_change entries (pooja_type.* / pooja.* / kit.* / store_setting.updated).
import { randomUUID } from 'node:crypto';

export type Row = Record<string, unknown>;
export type TableName =
  | 'categories'
  | 'products'
  | 'product_variants'
  | 'product_images'
  | 'inventory_levels'
  | 'stock_movements'
  | 'audit_log'
  | 'profiles'
  | 'staff_roles'
  | 'pooja_types'
  | 'poojas'
  | 'kits'
  | 'kit_tiers'
  | 'store_settings';
export type Tables = Record<TableName, Row[]>;
export type PgError = { code: string; message: string; details: string | null; hint: string | null };
export type Result = { data: unknown; error: PgError | null; count: number | null; status: number; statusText: string };
export type FilterRecord = [method: string, column: string, value: unknown];
export type Call = {
  table: string;
  op: 'select' | 'insert' | 'update' | 'delete' | 'upsert';
  columns?: string;
  filters: FilterRecord[];
  payload?: unknown;
  options?: Record<string, unknown>;
  rows?: number;
};
export type RpcCall = { fn: string; args: Record<string, unknown> | undefined };
export type StorageCall = { bucket: string; method: string; args: unknown[] };
export type Caller = { userId: string | null; roles: readonly string[] };

export const pgError = (code: string, message: string, details: string | null = null): PgError => ({
  code,
  message,
  details,
  hint: null,
});

// ---------------------------------------------------------------- timestamps (PostgREST timestamptz strings)

const TS_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|z|[+-]\d{2}(?::?\d{2})?)?$/;

/** Microseconds since the epoch for a timestamptz string, or null when Postgres would refuse it. */
export function parseTimestamptz(s: unknown): bigint | null {
  if (typeof s !== 'string') return null;
  const m = TS_RE.exec(s);
  if (!m) return null;
  const [, y, mo, d, h, mi, se, fracRaw, off] = m;
  const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(se));
  if (Number.isNaN(ms)) return null;
  let us = BigInt(ms) * 1000n;
  if (fracRaw) {
    const six = Number((fracRaw + '000000').slice(0, 6));
    const roundUp = fracRaw.length > 6 && Number(fracRaw[6]) >= 5 ? 1 : 0;
    us += BigInt(six + roundUp);
  }
  if (off && off !== 'Z' && off !== 'z') {
    const sign = off.startsWith('-') ? -1n : 1n;
    const digits = off.slice(1).replace(':', '');
    const oh = BigInt(Number(digits.slice(0, 2)));
    const om = BigInt(Number(digits.slice(2, 4) || '0'));
    us -= sign * (oh * 3600n + om * 60n) * 1_000_000n;
  }
  return us;
}

/** The string PostgREST emits for a timestamptz: UTC, "+00:00", fraction without trailing zeros. */
export function formatTimestamptz(us: bigint): string {
  const secs = us / 1_000_000n;
  const frac = Number(us % 1_000_000n);
  const base = new Date(Number(secs) * 1000).toISOString().slice(0, 19);
  const f = frac ? `.${String(frac).padStart(6, '0').replace(/0+$/, '')}` : '';
  return `${base}${f}+00:00`;
}

let clockUs = parseTimestamptz('2026-12-22T10:00:00+00:00') ?? 0n;
/** now(): advances 1.000123 s per call so every write gets a distinct, non-trivial microsecond value. */
export function nextTimestamp(): string {
  clockUs += 1_000_123n;
  return formatTimestamptz(clockUs);
}

// ---------------------------------------------------------------- schema

const COLUMNS: Record<TableName, readonly string[]> = {
  categories: ['id', 'parent_id', 'slug', 'name', 'name_ta', 'image_path', 'sort_order', 'is_active', 'updated_by', 'created_at', 'updated_at'],
  products: ['id', 'category_id', 'slug', 'name', 'name_ta', 'description', 'specifications', 'sort_order', 'is_active', 'updated_by', 'created_at', 'updated_at'],
  product_variants: ['id', 'product_id', 'sku', 'label', 'label_ta', 'price_paise', 'mrp_paise', 'weight_grams', 'low_stock_threshold', 'sort_order', 'is_active', 'updated_by', 'created_at', 'updated_at'],
  product_images: ['id', 'product_id', 'storage_path', 'alt_text', 'width', 'height', 'sort_order', 'is_active', 'updated_by', 'created_at', 'updated_at'],
  inventory_levels: ['id', 'variant_id', 'on_hand', 'reserved', 'created_at', 'updated_at'],
  stock_movements: ['id', 'variant_id', 'movement_type', 'quantity', 'on_hand_delta', 'reserved_delta', 'on_hand_after', 'reserved_after', 'reason', 'reference', 'idempotency_key', 'actor_id', 'created_at', 'updated_at'],
  audit_log: ['id', 'actor_id', 'action', 'entity_type', 'entity_id', 'subject_user_id', 'details', 'reason', 'created_at', 'updated_at'],
  profiles: ['id', 'email', 'display_name', 'preferred_locale', 'created_at', 'updated_at'],
  staff_roles: ['id', 'user_id', 'role', 'granted_by', 'created_at', 'updated_at'],
  pooja_types: ['id', 'slug', 'name', 'name_ta', 'sort_order', 'is_active', 'updated_by', 'created_at', 'updated_at'],
  poojas: ['id', 'pooja_type_id', 'slug', 'name', 'name_ta', 'description', 'image_path', 'sort_order', 'is_active', 'updated_by', 'created_at', 'updated_at'],
  kits: ['id', 'pooja_id', 'slug', 'name', 'name_ta', 'description', 'image_path', 'sort_order', 'is_active', 'default_tier_id', 'popular_tier_id', 'updated_by', 'created_at', 'updated_at'],
  kit_tiers: ['id', 'kit_id', 'slug', 'name', 'name_ta', 'description', 'sort_order', 'is_active', 'pricing_mode', 'fixed_price_paise', 'discount_type', 'discount_value', 'updated_by', 'created_at', 'updated_at'],
  store_settings: ['id', 'singleton', 'kit_discount_warn_bp', 'updated_by', 'created_at', 'updated_at'],
};
const TABLES = Object.keys(COLUMNS) as TableName[];
const TS_COLUMNS = new Set(['created_at', 'updated_at']);
const INT_COLUMNS = new Set([
  'price_paise', 'mrp_paise', 'weight_grams', 'low_stock_threshold', 'sort_order', 'width', 'height', 'on_hand', 'reserved',
  'quantity', 'on_hand_delta', 'reserved_delta', 'on_hand_after', 'reserved_after',
  'fixed_price_paise', 'discount_value', 'kit_discount_warn_bp',
]);
const UUID_COLUMNS = new Set(['id', 'parent_id', 'category_id', 'product_id', 'variant_id', 'updated_by', 'actor_id', 'entity_id', 'subject_user_id', 'user_id', 'granted_by', 'pooja_type_id', 'pooja_id', 'default_tier_id', 'popular_tier_id', 'kit_id']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATALOGUE_WRITABLE = new Set<TableName>(['categories', 'products', 'product_variants', 'product_images']);
const CATALOGUE_READ = new Set<TableName>(['categories', 'products', 'product_variants', 'product_images', 'inventory_levels', 'stock_movements']);
// 04a: store_admin only (RLS); kit_tiers has no insert/update grant; store_settings has no insert grant.
const KIT_READ = new Set<TableName>(['pooja_types', 'poojas', 'kits', 'kit_tiers', 'store_settings']);
const KIT_INSERTABLE = new Set<TableName>(['pooja_types', 'poojas', 'kits']);
const KIT_UPDATABLE = new Set<TableName>(['pooja_types', 'poojas', 'kits', 'store_settings']);
const ROW_META = new Set<TableName>([...CATALOGUE_WRITABLE, 'pooja_types', 'poojas', 'kits', 'kit_tiers', 'store_settings']);
const insertable = (t: TableName) => CATALOGUE_WRITABLE.has(t) || KIT_INSERTABLE.has(t);
const updatable = (t: TableName) => CATALOGUE_WRITABLE.has(t) || KIT_UPDATABLE.has(t);
const NOT_NULL: Partial<Record<TableName, string[]>> = {
  categories: ['slug', 'name'],
  products: ['category_id', 'slug', 'name'],
  product_variants: ['product_id', 'sku', 'label', 'price_paise', 'mrp_paise'],
  product_images: ['product_id', 'storage_path', 'alt_text', 'width', 'height'],
  pooja_types: ['slug', 'name', 'sort_order', 'is_active'],
  poojas: ['slug', 'name', 'sort_order', 'is_active'],
  kits: ['slug', 'name', 'sort_order', 'is_active'],
  kit_tiers: ['kit_id', 'slug', 'name', 'sort_order', 'is_active', 'pricing_mode', 'discount_type', 'discount_value'],
  store_settings: ['singleton', 'kit_discount_warn_bp'],
};
const DEFAULTS: Partial<Record<TableName, Row>> = {
  categories: { parent_id: null, name_ta: null, image_path: null, sort_order: 0, is_active: false, updated_by: null },
  products: { name_ta: null, description: null, specifications: [], sort_order: 0, is_active: false, updated_by: null },
  product_variants: { label_ta: null, weight_grams: null, low_stock_threshold: 5, sort_order: 0, is_active: false, updated_by: null },
  product_images: { sort_order: 0, is_active: true, updated_by: null },
  inventory_levels: { on_hand: 0, reserved: 0 },
  audit_log: { actor_id: null, entity_id: null, subject_user_id: null, details: {}, reason: null },
  profiles: { email: null, display_name: null, preferred_locale: 'en' },
  pooja_types: { name_ta: null, sort_order: 0, is_active: false, updated_by: null },
  poojas: { pooja_type_id: null, name_ta: null, description: null, image_path: null, sort_order: 0, is_active: false, updated_by: null },
  kits: { pooja_id: null, name_ta: null, description: null, image_path: null, sort_order: 0, is_active: false, default_tier_id: null, popular_tier_id: null, updated_by: null },
  kit_tiers: { name_ta: null, description: null, sort_order: 0, is_active: false, pricing_mode: 'calculated', fixed_price_paise: null, discount_type: 'none', discount_value: 0, updated_by: null },
  store_settings: { singleton: true, kit_discount_warn_bp: 1500, updated_by: null },
};
const UNIQUE: Partial<Record<TableName, [column: string, constraint: string][]>> = {
  categories: [['slug', 'categories_slug_key']],
  products: [['slug', 'products_slug_key']],
  product_variants: [['sku', 'product_variants_sku_key']],
  inventory_levels: [['variant_id', 'inventory_levels_variant_id_key']],
  pooja_types: [['slug', 'pooja_types_slug_key']],
  poojas: [['slug', 'poojas_slug_key']],
  kits: [['slug', 'kits_slug_key']],
  store_settings: [['singleton', 'store_settings_singleton_key']],
};

type Fk = { table: TableName; column: string; ref: TableName; name: string; unique?: boolean; sameKit?: boolean };
const FKS: Fk[] = [
  { table: 'categories', column: 'parent_id', ref: 'categories', name: 'categories_parent_id_fkey' },
  { table: 'categories', column: 'updated_by', ref: 'profiles', name: 'categories_updated_by_fkey' },
  { table: 'products', column: 'category_id', ref: 'categories', name: 'products_category_id_fkey' },
  { table: 'products', column: 'updated_by', ref: 'profiles', name: 'products_updated_by_fkey' },
  { table: 'product_variants', column: 'product_id', ref: 'products', name: 'product_variants_product_id_fkey' },
  { table: 'product_variants', column: 'updated_by', ref: 'profiles', name: 'product_variants_updated_by_fkey' },
  { table: 'product_images', column: 'product_id', ref: 'products', name: 'product_images_product_id_fkey' },
  { table: 'product_images', column: 'updated_by', ref: 'profiles', name: 'product_images_updated_by_fkey' },
  { table: 'inventory_levels', column: 'variant_id', ref: 'product_variants', name: 'inventory_levels_variant_id_fkey', unique: true },
  { table: 'stock_movements', column: 'variant_id', ref: 'product_variants', name: 'stock_movements_variant_id_fkey' },
  { table: 'staff_roles', column: 'user_id', ref: 'profiles', name: 'staff_roles_user_id_fkey' },
  { table: 'staff_roles', column: 'granted_by', ref: 'profiles', name: 'staff_roles_granted_by_fkey' },
  { table: 'pooja_types', column: 'updated_by', ref: 'profiles', name: 'pooja_types_updated_by_fkey' },
  { table: 'poojas', column: 'pooja_type_id', ref: 'pooja_types', name: 'poojas_pooja_type_id_fkey' },
  { table: 'poojas', column: 'updated_by', ref: 'profiles', name: 'poojas_updated_by_fkey' },
  { table: 'kits', column: 'pooja_id', ref: 'poojas', name: 'kits_pooja_id_fkey' },
  { table: 'kits', column: 'default_tier_id', ref: 'kit_tiers', name: 'kits_default_tier_fk', sameKit: true },
  { table: 'kits', column: 'popular_tier_id', ref: 'kit_tiers', name: 'kits_popular_tier_fk', sameKit: true },
  { table: 'kits', column: 'updated_by', ref: 'profiles', name: 'kits_updated_by_fkey' },
  { table: 'kit_tiers', column: 'kit_id', ref: 'kits', name: 'kit_tiers_kit_id_fkey' },
  { table: 'kit_tiers', column: 'updated_by', ref: 'profiles', name: 'kit_tiers_updated_by_fkey' },
  { table: 'store_settings', column: 'updated_by', ref: 'profiles', name: 'store_settings_updated_by_fkey' },
];

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SKU_RE = /^[A-Z0-9][A-Z0-9-]{1,39}$/;
const IMAGE_PATH_RE =
  /^(fixtures\/[a-z0-9-]{1,60}\.svg|(products|categories)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-z0-9-]{1,80}\.(webp|png|jpg|jpeg|avif))$/;
const KIT_IMAGE_PATH_RE =
  /^(fixtures\/[a-z0-9-]{1,60}\.svg|(poojas|kits)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-z0-9-]{1,80}\.(webp|png|jpg|jpeg|avif))$/;
const len = (v: unknown) => (typeof v === 'string' ? v.trim().length : -1);
const between = (n: number, lo: number, hi: number) => n >= lo && n <= hi;

function isSpecList(v: unknown): boolean {
  if (!Array.isArray(v) || v.length > 20) return false;
  return v.every(
    (e) =>
      typeof e === 'object' &&
      e !== null &&
      !Array.isArray(e) &&
      Object.keys(e).length === 2 &&
      typeof (e as Row).label === 'string' &&
      typeof (e as Row).value === 'string' &&
      between(len((e as Row).label), 1, 40) &&
      between(len((e as Row).value), 1, 120),
  );
}

/** Column CHECKs (02 migration 1): [constraint name, ok?]. */
function checks(table: TableName, r: Row): [string, boolean][] {
  switch (table) {
    case 'categories':
      return [
        ['categories_slug_check', typeof r.slug === 'string' && r.slug.length <= 80 && SLUG_RE.test(r.slug)],
        ['categories_name_check', between(len(r.name), 1, 80)],
        ['categories_name_ta_check', r.name_ta === null || between(len(r.name_ta), 1, 80)],
        ['categories_not_own_parent', r.parent_id === null || r.parent_id !== r.id],
        ['catalogue_image_path_check', r.image_path === null || (typeof r.image_path === 'string' && IMAGE_PATH_RE.test(r.image_path))],
      ];
    case 'products':
      return [
        ['products_slug_check', typeof r.slug === 'string' && r.slug.length <= 80 && SLUG_RE.test(r.slug)],
        ['products_name_check', between(len(r.name), 1, 120)],
        ['products_name_ta_check', r.name_ta === null || between(len(r.name_ta), 1, 120)],
        ['products_description_check', r.description === null || (typeof r.description === 'string' && r.description.length <= 5000)],
        ['products_specifications_check', isSpecList(r.specifications)],
      ];
    case 'product_variants':
      return [
        ['product_variants_sku_check', typeof r.sku === 'string' && SKU_RE.test(r.sku)],
        ['product_variants_label_check', between(len(r.label), 1, 60)],
        ['product_variants_label_ta_check', r.label_ta === null || between(len(r.label_ta), 1, 60)],
        ['product_variants_price_paise_check', typeof r.price_paise === 'number' && r.price_paise > 0 && r.price_paise <= 100_000_000],
        ['product_variants_weight_grams_check', r.weight_grams === null || (typeof r.weight_grams === 'number' && between(r.weight_grams, 1, 1_000_000))],
        ['product_variants_low_stock_threshold_check', typeof r.low_stock_threshold === 'number' && between(r.low_stock_threshold, 0, 100_000)],
        ['product_variants_price_le_mrp', typeof r.mrp_paise === 'number' && typeof r.price_paise === 'number' && r.mrp_paise >= r.price_paise],
      ];
    case 'product_images':
      return [
        ['catalogue_image_path_check', typeof r.storage_path === 'string' && IMAGE_PATH_RE.test(r.storage_path)],
        ['product_images_alt_text_check', between(len(r.alt_text), 3, 200)],
        ['product_images_width_check', typeof r.width === 'number' && between(r.width, 1, 10_000)],
        ['product_images_height_check', typeof r.height === 'number' && between(r.height, 1, 10_000)],
      ];
    case 'pooja_types':
      return [
        ['pooja_types_slug_check', typeof r.slug === 'string' && r.slug.length <= 80 && SLUG_RE.test(r.slug)],
        ['pooja_types_name_check', between(len(r.name), 1, 40)],
        ['pooja_types_name_ta_check', r.name_ta === null || between(len(r.name_ta), 1, 40)],
      ];
    case 'poojas':
    case 'kits':
      return [
        [`${table}_slug_check`, typeof r.slug === 'string' && r.slug.length <= 80 && SLUG_RE.test(r.slug)],
        [`${table}_name_check`, between(len(r.name), 1, 120)],
        [`${table}_name_ta_check`, r.name_ta === null || between(len(r.name_ta), 1, 120)],
        [`${table}_description_check`, r.description === null || (typeof r.description === 'string' && r.description.length <= 2000)],
        ['kit_image_path_check', r.image_path === null || (typeof r.image_path === 'string' && KIT_IMAGE_PATH_RE.test(r.image_path))],
      ];
    case 'store_settings':
      return [
        ['store_settings_singleton_check', r.singleton === true],
        ['store_settings_kit_discount_warn_bp_check', typeof r.kit_discount_warn_bp === 'number' && between(r.kit_discount_warn_bp, 10, 9000) && r.kit_discount_warn_bp % 10 === 0],
      ];
    default:
      return [];
  }
}

// ---------------------------------------------------------------- row builders for seeding (owner writes)

let seq = 0;
const nextSlug = (p: string) => `${p}-${++seq}`;

export function category(over: Row = {}): Row {
  const t = nextTimestamp();
  return { id: randomUUID(), parent_id: null, slug: nextSlug('cat'), name: `Category ${seq}`, name_ta: null, image_path: null, sort_order: 0, is_active: true, updated_by: null, created_at: t, updated_at: t, ...over };
}
export function product(categoryId: string, over: Row = {}): Row {
  const t = nextTimestamp();
  return { id: randomUUID(), category_id: categoryId, slug: nextSlug('prod'), name: `Product ${seq}`, name_ta: null, description: null, specifications: [], sort_order: 0, is_active: false, updated_by: null, created_at: t, updated_at: t, ...over };
}
export function variant(productId: string, over: Row = {}): Row {
  const t = nextTimestamp();
  return { id: randomUUID(), product_id: productId, sku: `FX-${++seq}`, label: `Label ${seq}`, label_ta: null, price_paise: 10_000, mrp_paise: 12_000, weight_grams: null, low_stock_threshold: 5, sort_order: 0, is_active: false, updated_by: null, created_at: t, updated_at: t, ...over };
}
export function image(productId: string, over: Row = {}): Row {
  const t = nextTimestamp();
  return { id: randomUUID(), product_id: productId, storage_path: `fixtures/img-${++seq}.svg`, alt_text: `Image ${seq} alt`, width: 1200, height: 900, sort_order: 10, is_active: true, updated_by: null, created_at: t, updated_at: t, ...over };
}
export function level(variantId: string, onHand = 0, reserved = 0): Row {
  const t = nextTimestamp();
  return { id: randomUUID(), variant_id: variantId, on_hand: onHand, reserved, created_at: t, updated_at: t };
}
export function movement(variantId: string, over: Row = {}): Row {
  const t = nextTimestamp();
  return { id: randomUUID(), variant_id: variantId, movement_type: 'receive', quantity: 10, on_hand_delta: 10, reserved_delta: 0, on_hand_after: 10, reserved_after: 0, reason: 'Test receipt', reference: null, idempotency_key: null, actor_id: null, created_at: t, updated_at: t, ...over };
}
export function audit(over: Row = {}): Row {
  const t = nextTimestamp();
  return { id: randomUUID(), actor_id: null, action: 'product.activated', entity_type: 'products', entity_id: null, subject_user_id: null, details: {}, reason: null, created_at: t, updated_at: t, ...over };
}
export function poojaType(over: Row = {}): Row {
  const t = nextTimestamp();
  return { id: randomUUID(), slug: nextSlug('type'), name: `Type ${seq}`, name_ta: null, sort_order: 0, is_active: false, updated_by: null, created_at: t, updated_at: t, ...over };
}
export function pooja(over: Row = {}): Row {
  const t = nextTimestamp();
  return { id: randomUUID(), pooja_type_id: null, slug: nextSlug('pooja'), name: `Pooja ${seq}`, name_ta: null, description: null, image_path: null, sort_order: 0, is_active: false, updated_by: null, created_at: t, updated_at: t, ...over };
}
export function kit(over: Row = {}): Row {
  const t = nextTimestamp();
  return { id: randomUUID(), pooja_id: null, slug: nextSlug('kit'), name: `Kit ${seq}`, name_ta: null, description: null, image_path: null, sort_order: 0, is_active: false, default_tier_id: null, popular_tier_id: null, updated_by: null, created_at: t, updated_at: t, ...over };
}
export function kitTier(kitId: string, over: Row = {}): Row {
  const t = nextTimestamp();
  return { id: randomUUID(), kit_id: kitId, slug: nextSlug('tier'), name: `Tier ${seq}`, name_ta: null, description: null, sort_order: 0, is_active: false, pricing_mode: 'calculated', fixed_price_paise: null, discount_type: 'none', discount_value: 0, updated_by: null, created_at: t, updated_at: t, ...over };
}
export function storeSettings(over: Row = {}): Row {
  const t = nextTimestamp();
  return { id: randomUUID(), singleton: true, kit_discount_warn_bp: 1500, updated_by: null, created_at: t, updated_at: t, ...over };
}
export function profileRow(id: string, email: string | null): Row {
  const t = nextTimestamp();
  return { id, email, display_name: null, preferred_locale: 'en', created_at: t, updated_at: t };
}

// ---------------------------------------------------------------- value helpers

const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));

function jsonPath(row: Row, column: string): unknown {
  const parts = column.split(/(->>|->)/);
  let cur: unknown = row[parts[0] ?? ''];
  for (let i = 1; i < parts.length; i += 2) {
    const op = parts[i];
    const key = parts[i + 1] ?? '';
    if (cur === null || typeof cur !== 'object') return null;
    cur = (cur as Row)[key];
    if (cur === undefined) return null;
    if (op === '->>' && cur !== null && typeof cur === 'object') cur = JSON.stringify(cur);
    if (op === '->>' && cur !== null && typeof cur !== 'object') cur = String(cur);
  }
  return cur;
}
const baseColumn = (column: string) => column.split(/->>|->/)[0] ?? column;

function textOf(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  return JSON.stringify(v);
}

function likeRegex(pattern: string, insensitive: boolean): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i] ?? '';
    if (ch === '\\' && i + 1 < pattern.length) {
      re += (pattern[++i] ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    } else if (ch === '%' || ch === '*') re += '.*';
    else if (ch === '_') re += '.';
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, insensitive ? 'is' : 's');
}

class FilterError extends Error {
  constructor(readonly pg: PgError) {
    super(pg.message);
  }
}

function compare(column: string, op: string, rowValue: unknown, filterValue: unknown): boolean {
  const col = baseColumn(column);
  if (op === 'is') {
    const fv = textOf(filterValue);
    if (fv === null || fv === 'null') return rowValue === null || rowValue === undefined;
    if (fv === 'true') return rowValue === true;
    if (fv === 'false') return rowValue === false;
    if (fv === 'not_null') return rowValue !== null && rowValue !== undefined;
    throw new FilterError(pgError('PGRST100', `fake admin db: unsupported is.${fv}`));
  }
  if (op === 'in') {
    const list = Array.isArray(filterValue) ? filterValue : String(filterValue).replace(/^\(|\)$/g, '').split(',');
    return list.some((v) => compare(column, 'eq', rowValue, v));
  }
  if (op === 'like' || op === 'ilike') {
    const t = textOf(rowValue);
    return t !== null && likeRegex(String(filterValue), op === 'ilike').test(t);
  }
  if (rowValue === null || rowValue === undefined) return false;
  if (TS_COLUMNS.has(col) && column === col) {
    const fv = parseTimestamptz(filterValue);
    if (fv === null) {
      throw new FilterError(pgError('22007', `invalid input syntax for type timestamp with time zone: "${String(filterValue)}"`));
    }
    const rv = parseTimestamptz(rowValue);
    if (rv === null) return false;
    switch (op) {
      case 'eq': return rv === fv;
      case 'neq': return rv !== fv;
      case 'gt': return rv > fv;
      case 'gte': return rv >= fv;
      case 'lt': return rv < fv;
      case 'lte': return rv <= fv;
    }
  }
  if (UUID_COLUMNS.has(col) && column === col && (op === 'eq' || op === 'neq')) {
    const fv = textOf(filterValue);
    if (fv === null || !UUID_RE.test(fv)) {
      throw new FilterError(pgError('22P02', `invalid input syntax for type uuid: "${String(filterValue)}"`));
    }
  }
  const rv = textOf(rowValue);
  const fv = textOf(filterValue);
  const numeric = typeof rowValue === 'number' && fv !== null && fv.trim() !== '' && !Number.isNaN(Number(fv));
  switch (op) {
    case 'eq': return numeric ? Number(rowValue) === Number(fv) : rv === fv;
    case 'neq': return numeric ? Number(rowValue) !== Number(fv) : rv !== fv;
    case 'gt': return numeric ? Number(rowValue) > Number(fv) : (rv ?? '') > (fv ?? '');
    case 'gte': return numeric ? Number(rowValue) >= Number(fv) : (rv ?? '') >= (fv ?? '');
    case 'lt': return numeric ? Number(rowValue) < Number(fv) : (rv ?? '') < (fv ?? '');
    case 'lte': return numeric ? Number(rowValue) <= Number(fv) : (rv ?? '') <= (fv ?? '');
  }
  throw new FilterError(pgError('PGRST100', `fake admin db: unsupported operator ${op}`));
}

type Pred = (row: Row) => boolean;

function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quoted = false;
  let cur = '';
  for (const ch of s) {
    if (ch === '"') quoted = !quoted;
    if (!quoted && ch === '(') depth++;
    if (!quoted && ch === ')') depth--;
    if (!quoted && depth === 0 && ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** PostgREST logic tree: `a.eq.1,and(b.is.null,c.gt.2)`, `not.and(...)`, `col.not.eq.x`, quoted values. */
function parseLogic(expr: string, mode: 'and' | 'or'): Pred {
  const preds = splitTop(expr).map((item): Pred => {
    const group = /^(not\.)?(and|or)\((.*)\)$/s.exec(item);
    if (group) {
      const inner = parseLogic(group[3] ?? '', group[2] as 'and' | 'or');
      return group[1] ? (r) => !inner(r) : inner;
    }
    const m = /^([\w>-]+?)\.(not\.)?(eq|neq|gt|gte|lt|lte|like|ilike|is|in)\.(.*)$/s.exec(item);
    if (!m) throw new FilterError(pgError('PGRST100', `fake admin db: cannot parse filter "${item}"`));
    const [, column = '', not, op = '', raw = ''] = m;
    let value: unknown = raw;
    if (op === 'in') value = splitTop(raw.replace(/^\(|\)$/g, '')).map((v) => v.replace(/^"|"$/g, ''));
    else if (raw.startsWith('"') && raw.endsWith('"')) value = raw.slice(1, -1);
    const p: Pred = (r) => compare(column, op, jsonPath(r, column), value);
    return not ? (r) => !p(r) : p;
  });
  return mode === 'and' ? (r) => preds.every((p) => p(r)) : (r) => preds.some((p) => p(r));
}

// ---------------------------------------------------------------- select-list parsing and embedding

type Rel = { kind: 'one' | 'many'; target: TableName; localCol: string; remoteCol: string };

function resolveRel(from: TableName, target: string, hint: string | undefined): Rel | PgError {
  if (!TABLES.includes(target as TableName)) {
    return pgError('PGRST200', `Could not find a relationship between '${from}' and '${target}' in the schema cache`);
  }
  const t = target as TableName;
  let cands: (Rel & { fk: Fk })[] = [];
  for (const fk of FKS) {
    if (fk.table === from && fk.ref === t) cands.push({ kind: 'one', target: t, localCol: fk.column, remoteCol: 'id', fk });
    if (fk.ref === from && fk.table === t && from !== t) {
      cands.push({ kind: fk.unique ? 'one' : 'many', target: t, localCol: 'id', remoteCol: fk.column, fk });
    }
  }
  if (hint) cands = cands.filter((c) => c.fk.name === hint || c.fk.column === hint);
  if (cands.length === 0) return pgError('PGRST200', `Could not find a relationship between '${from}' and '${target}' in the schema cache`);
  if (cands.length > 1) return pgError('PGRST201', `Could not embed because more than one relationship was found for '${from}' and '${target}'`);
  const c = cands[0];
  if (!c) return pgError('PGRST200', 'unreachable');
  return { kind: c.kind, target: c.target, localCol: c.localCol, remoteCol: c.remoteCol };
}

type OrderSpec = { column: string; ascending: boolean; nullsFirst?: boolean; ref?: string };

function sortRows(rows: Row[], orders: OrderSpec[]): Row[] {
  if (orders.length === 0) return rows;
  return [...rows].sort((a, b) => {
    for (const o of orders) {
      const av = jsonPath(a, o.column);
      const bv = jsonPath(b, o.column);
      if (av === bv) continue;
      const an = av === null || av === undefined;
      const bn = bv === null || bv === undefined;
      if (an || bn) {
        const nullsFirst = o.nullsFirst ?? !o.ascending;
        if (an && bn) continue;
        return an ? (nullsFirst ? -1 : 1) : nullsFirst ? 1 : -1;
      }
      let c = 0;
      if (TS_COLUMNS.has(o.column)) {
        const x = parseTimestamptz(av) ?? 0n;
        const y = parseTimestamptz(bv) ?? 0n;
        c = x < y ? -1 : x > y ? 1 : 0;
      } else if (typeof av === 'number' && typeof bv === 'number') c = av - bv;
      else if (typeof av === 'boolean' && typeof bv === 'boolean') c = Number(av) - Number(bv);
      else c = String(av) < String(bv) ? -1 : String(av) > String(bv) ? 1 : 0;
      if (c !== 0) return o.ascending ? c : -c;
    }
    return 0;
  });
}

// ---------------------------------------------------------------- the fake

export type FakeAdminDbOptions = {
  caller?: Caller;
  /**
   * G5: shape of a hinted self-referencing embed (`parent:categories!parent_id(...)`). 'parent' (default): the
   * many-to-one parent object (or null). 'children': the one-to-many side, an array of the row's child
   * categories, as hosted PostgREST can resolve the column hint. Services must not trust it as the parent.
   */
  selfEmbed?: 'parent' | 'children';
};

export function createFakeAdminDb(init: Partial<Tables> = {}, opts: FakeAdminDbOptions = {}) {
  const tables = Object.fromEntries(TABLES.map((t) => [t, (init[t] ?? []).map((r) => clone(r))])) as Tables;
  const calls: Call[] = [];
  const rpcCalls: RpcCall[] = [];
  const storageCalls: StorageCall[] = [];
  const objects = new Map<string, { bytes: Uint8Array<ArrayBuffer>; contentType: string | null }>();
  const failures: { table: string; op?: Call['op']; error: PgError }[] = [];
  const before: { table: string; op: Call['op']; fn: () => Promise<void> | void }[] = [];
  const responses: Record<string, Result | ((args: Record<string, unknown> | undefined) => Result)> = {};

  const canRead = (caller: Caller, table: TableName, row: Row): boolean => {
    const sa = caller.roles.includes('store_admin');
    const staff = sa || caller.roles.includes('inventory_operator');
    // postgres (owner) and service_role bypass RLS, as on the real stack
    if (caller.userId === null && (caller.roles.includes('postgres') || caller.roles.includes('service_role'))) return true;
    if (CATALOGUE_READ.has(table)) return staff;
    if (KIT_READ.has(table)) return sa;
    if (table === 'audit_log') return sa;
    if (table === 'profiles') return sa || row.id === caller.userId;
    if (table === 'staff_roles') return sa || row.user_id === caller.userId;
    return false;
  };

  function project(caller: Caller, table: TableName, row: Row, columns: string): { row: Row } | { error: PgError } | { drop: true } {
    const out: Row = {};
    for (const token of splitTop(columns.trim() || '*')) {
      const embed = /^(?:(\w+):)?(\w+)((?:!\w+)*)\((.*)\)$/s.exec(token);
      if (embed) {
        const [, alias, target = '', bangs = '', inner = ''] = embed;
        const flags = bangs.split('!').filter(Boolean);
        const innerJoin = flags.includes('inner');
        const hint = flags.find((f) => f !== 'inner' && f !== 'left');
        const resolved = resolveRel(table, target, hint);
        if ('code' in resolved) return { error: resolved };
        const rel: Rel =
          opts.selfEmbed === 'children' && hint && resolved.target === table && resolved.kind === 'one'
            ? { kind: 'many', target: resolved.target, localCol: 'id', remoteCol: resolved.localCol }
            : resolved;
        const key = alias ?? target;
        const related = tables[rel.target].filter((r) => r[rel.remoteCol] === row[rel.localCol] && row[rel.localCol] != null && canRead(caller, rel.target, r));
        if (inner.trim() === 'count') {
          if (rel.kind !== 'many') return { error: pgError('PGRST100', `fake admin db: count on a to-one embed (${target})`) };
          out[key] = [{ count: related.length }];
          continue;
        }
        const refOrders = embedOrders.filter((o) => o.ref === key || o.ref === target);
        const projected: Row[] = [];
        for (const r of sortRows(related, refOrders)) {
          const sub = project(caller, rel.target, r, inner);
          if ('error' in sub) return sub;
          if ('drop' in sub) continue;
          projected.push(sub.row);
        }
        if (rel.kind === 'one') {
          out[key] = projected[0] ?? null;
          if (innerJoin && out[key] === null) return { drop: true };
        } else {
          out[key] = projected;
          if (innerJoin && projected.length === 0) return { drop: true };
        }
        continue;
      }
      if (token === '*') {
        for (const c of COLUMNS[table]) out[c] = clone(row[c]);
        continue;
      }
      const plain = /^(?:(\w+):)?([\w]+(?:(?:->>|->)\w+)*)(?:::\w+)?$/.exec(token);
      if (!plain) return { error: pgError('PGRST100', `fake admin db: cannot parse select item "${token}"`) };
      const [, alias, path = ''] = plain;
      const col = baseColumn(path);
      if (!COLUMNS[table].includes(col)) return { error: pgError('42703', `column ${table}.${col} does not exist`) };
      const key = alias ?? path.split(/->>|->/).pop() ?? path;
      out[key] = clone(path === col ? row[col] : jsonPath(row, path));
    }
    return { row: out };
  }

  // Orders on referenced tables are collected per query; `project` reads the active query's list.
  let embedOrders: OrderSpec[] = [];

  function unknownColumns(table: TableName, values: Row): PgError | null {
    for (const k of Object.keys(values)) {
      if (!COLUMNS[table].includes(k)) return pgError('PGRST204', `Could not find the '${k}' column of '${table}' in the schema cache`);
    }
    return null;
  }

  function coerce(table: TableName, row: Row): PgError | null {
    for (const [k, v] of Object.entries(row)) {
      if (v === null || v === undefined) continue;
      if (INT_COLUMNS.has(k)) {
        const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN;
        if (!Number.isInteger(n)) return pgError('22P02', `invalid input syntax for type ${k.endsWith('_paise') ? 'bigint' : 'integer'}: "${String(v)}"`);
        row[k] = n;
      }
      if (UUID_COLUMNS.has(k) && (typeof v !== 'string' || !UUID_RE.test(v))) {
        return pgError('22P02', `invalid input syntax for type uuid: "${String(v)}"`);
      }
      if (k === 'is_active' && typeof v !== 'boolean') {
        if (v === 'true' || v === 'false') row[k] = v === 'true';
        else return pgError('22P02', `invalid input syntax for type boolean: "${String(v)}"`);
      }
    }
    void table;
    return null;
  }

  const raise = (message: string) => pgError('P0001', message);

  /** BEFORE triggers + constraints for one row; returns the final row or an error. `pending` = rows of this statement. */
  function beforeWrite(caller: Caller, table: TableName, op: 'INSERT' | 'UPDATE', next: Row, old: Row | null, pending: Row[]): Row | PgError {
    const uid = caller.userId;
    if (ROW_META.has(table)) {
      next.updated_by = uid;
      next.updated_at = nextTimestamp();
      if (op === 'INSERT') {
        if (uid !== null || next.created_at == null) next.created_at = next.updated_at;
      } else next.created_at = old?.created_at;
    } else if (op === 'UPDATE') next.updated_at = nextTimestamp();
    else {
      next.created_at ??= nextTimestamp();
      next.updated_at ??= next.created_at;
    }
    if (op === 'INSERT' && (table === 'categories' || table === 'products' || table === 'product_variants')) {
      if (next.is_active === true && uid !== null) return raise('NEW_ROW_INACTIVE');
    }
    if (table === 'categories' && next.parent_id !== null && (op === 'INSERT' || next.parent_id !== old?.parent_id)) {
      const parent = tables.categories.find((c) => c.id === next.parent_id);
      const hasChildren = tables.categories.some((c) => c.parent_id === next.id);
      if ((parent && parent.parent_id !== null) || hasChildren) return raise('CATEGORY_DEPTH');
    }
    if (table === 'products' && op === 'UPDATE' && next.is_active === true && old?.is_active === false) {
      if (!tables.product_variants.some((v) => v.product_id === next.id && v.is_active === true)) return raise('PRODUCT_NEEDS_ACTIVE_VARIANT');
    }
    if (table === 'product_variants' && op === 'UPDATE' && old && old.sku !== next.sku) {
      if (tables.stock_movements.some((m) => m.variant_id === old.id)) return raise('SKU_LOCKED');
    }
    if (table === 'product_images') {
      const path = String(next.storage_path ?? '');
      if (path.startsWith('products/') && path.split('/')[1] !== next.product_id) return raise('IMAGE_PATH_MISMATCH');
      if (next.is_active === true && (op === 'INSERT' || old?.is_active === false || old?.product_id !== next.product_id)) {
        const others = [...tables.product_images.filter((i) => !pending.some((p) => p.id === i.id)), ...pending].filter(
          (i) => i.product_id === next.product_id && i.is_active === true && i.id !== next.id,
        );
        if (others.length >= 8) return raise('IMAGE_LIMIT');
      }
    }
    if (op === 'INSERT' && (table === 'pooja_types' || table === 'poojas' || table === 'kits')) {
      if (next.is_active === true && uid !== null) return raise('NEW_ROW_INACTIVE');
    }
    if ((table === 'poojas' || table === 'kits') && next.image_path !== null && next.image_path !== undefined) {
      const path = String(next.image_path);
      if (!path.startsWith('fixtures/') && (path.split('/')[0] !== table || path.split('/')[1] !== next.id)) return raise('IMAGE_PATH_MISMATCH');
    }
    if (table === 'kits' && next.is_active === true && (op === 'INSERT' || old?.is_active !== true || old?.default_tier_id !== next.default_tier_id)) {
      if (!tables.kit_tiers.some((t) => t.id === next.default_tier_id && t.is_active === true)) return raise('KIT_NEEDS_ACTIVE_DEFAULT_TIER');
    }
    if (table === 'categories' && next.image_path !== null && next.image_path !== undefined) {
      const path = String(next.image_path);
      if (path.startsWith('categories/') && path.split('/')[1] !== next.id) return raise('IMAGE_PATH_MISMATCH');
    }
    for (const col of NOT_NULL[table] ?? []) {
      if (next[col] === null || next[col] === undefined) {
        return pgError('23502', `null value in column "${col}" of relation "${table}" violates not-null constraint`);
      }
    }
    for (const [name, ok] of checks(table, next)) {
      if (!ok) {
        return name === 'catalogue_image_path_check' || name === 'kit_image_path_check'
          ? pgError('23514', `value for domain ${name.replace(/_check$/, '')} violates check constraint "${name}"`)
          : pgError('23514', `new row for relation "${table}" violates check constraint "${name}"`, 'Failing row contains (…).');
      }
    }
    const others = [...tables[table].filter((r) => r.id !== old?.id && !pending.some((p) => p.id === r.id)), ...pending.filter((p) => p.id !== next.id)];
    if (others.some((r) => r.id === next.id)) {
      return pgError('23505', `duplicate key value violates unique constraint "${table}_pkey"`, `Key (id)=(${String(next.id)}) already exists.`);
    }
    for (const [col, name] of UNIQUE[table] ?? []) {
      if (others.some((r) => r[col] === next[col])) {
        return pgError('23505', `duplicate key value violates unique constraint "${name}"`, `Key (${col})=(${String(next[col])}) already exists.`);
      }
    }
    for (const fk of FKS) {
      if (fk.table !== table || fk.ref === 'profiles') continue;
      const v = next[fk.column];
      if (v === null || v === undefined) continue;
      const exists = fk.sameKit
        ? tables[fk.ref].some((r) => r.id === v && r.kit_id === next.id)
        : tables[fk.ref].some((r) => r.id === v) || pending.some((p) => p.id === v && fk.ref === table);
      if (!exists) {
        return pgError('23503', `insert or update on table "${table}" violates foreign key constraint "${fk.name}"`, `Key (${fk.column})=(${String(v)}) is not present.`);
      }
    }
    return next;
  }

  function auditRow(caller: Caller, action: string, entityType: string, entityId: unknown, details: Row): Row {
    const t = nextTimestamp();
    const source = caller.userId !== null ? 'app' : caller.roles.includes('service_role') ? 'service_role' : 'database';
    return { id: randomUUID(), actor_id: caller.userId, action, entity_type: entityType, entity_id: entityId, subject_user_id: null, details: { ...details, source }, reason: null, created_at: t, updated_at: t };
  }

  const KIT_AUDIT: Partial<Record<TableName, [entity: string, columns: string[]]>> = {
    pooja_types: ['pooja_type', ['is_active']],
    poojas: ['pooja', ['is_active']],
    kits: ['kit', ['is_active', 'default_tier_id', 'popular_tier_id', 'pooja_id']],
    kit_tiers: ['kit_tier', ['is_active']],
    store_settings: ['store_setting', ['kit_discount_warn_bp']],
  };

  function afterWrite(caller: Caller, table: TableName, op: 'INSERT' | 'UPDATE', row: Row, old: Row | null) {
    const kitAudit = KIT_AUDIT[table];
    if (kitAudit) {
      if (op !== 'UPDATE') return;
      const [entity, cols] = kitAudit;
      const changes: Row = {};
      for (const c of cols) if ((old?.[c] ?? null) !== (row[c] ?? null)) changes[c] = { old: old?.[c] ?? null, new: row[c] ?? null };
      if (Object.keys(changes).length === 0) return;
      const action = `${entity}.${!('is_active' in changes) ? 'updated' : row.is_active ? 'activated' : 'deactivated'}`;
      const details: Row = { changes };
      if (typeof row.slug === 'string') details.slug = row.slug;
      if (typeof row.kit_id === 'string') details.kit_id = row.kit_id;
      tables.audit_log.push(auditRow(caller, action, table, row.id, details));
      return;
    }
    if (table === 'product_variants') {
      if (op === 'INSERT') {
        tables.inventory_levels.push(level(String(row.id)));
        tables.audit_log.push(
          auditRow(caller, 'product_variant.created', 'product_variants', row.id, {
            changes: { price_paise: { old: null, new: row.price_paise }, mrp_paise: { old: null, new: row.mrp_paise }, is_active: { old: null, new: row.is_active } },
            sku: row.sku,
            product_id: row.product_id,
          }),
        );
        return;
      }
      const changes: Row = {};
      for (const f of ['price_paise', 'mrp_paise', 'is_active']) {
        if (old?.[f] !== row[f]) changes[f] = { old: old?.[f], new: row[f] };
      }
      if (Object.keys(changes).length > 0) {
        tables.audit_log.push(auditRow(caller, 'product_variant.updated', 'product_variants', row.id, { changes, sku: row.sku, product_id: row.product_id }));
      }
      return;
    }
    if ((table === 'products' || table === 'categories') && op === 'UPDATE' && old?.is_active !== row.is_active) {
      const action = `${table === 'products' ? 'product' : 'category'}.${row.is_active ? 'activated' : 'deactivated'}`;
      tables.audit_log.push(auditRow(caller, action, table, row.id, { changes: { is_active: { old: old?.is_active, new: row.is_active } }, slug: row.slug }));
    }
  }

  function makeClient(caller: Caller) {
    class Query implements PromiseLike<Result> {
      private filters: Pred[] = [];
      private records: FilterRecord[] = [];
      private orders: OrderSpec[] = [];
      private rangeFrom: number | null = null;
      private rangeTo: number | null = null;
      private limitN: number | null = null;
      private mode: 'many' | 'single' | 'maybe' = 'many';
      private returning: string | null = null;
      private countOpt: string | null = null;
      private head = false;
      private throwing = false;
      private error: PgError | null = null;

      constructor(
        private readonly table: TableName,
        private op: Call['op'],
        private columns: string,
        private payload?: unknown,
        private options: Record<string, unknown> = {},
      ) {}

      select(columns = '*', o: { count?: string; head?: boolean } = {}) {
        if (this.op === 'select') {
          this.columns = columns;
          this.countOpt = o.count ?? null;
          this.head = !!o.head;
        } else this.returning = columns;
        return this;
      }
      private add(method: string, column: string, value: unknown, pred: Pred) {
        if (column.includes('.') && !column.includes('->')) {
          throw new Error(`fake admin db: filters on embedded tables (${column}) are not supported; filter in the parent query or in code`);
        }
        this.records.push([method, column, value]);
        this.filters.push(pred);
        return this;
      }
      eq(c: string, v: unknown) { return this.add('eq', c, v, (r) => compare(c, 'eq', jsonPath(r, c), v)); }
      neq(c: string, v: unknown) { return this.add('neq', c, v, (r) => compare(c, 'neq', jsonPath(r, c), v)); }
      gt(c: string, v: unknown) { return this.add('gt', c, v, (r) => compare(c, 'gt', jsonPath(r, c), v)); }
      gte(c: string, v: unknown) { return this.add('gte', c, v, (r) => compare(c, 'gte', jsonPath(r, c), v)); }
      lt(c: string, v: unknown) { return this.add('lt', c, v, (r) => compare(c, 'lt', jsonPath(r, c), v)); }
      lte(c: string, v: unknown) { return this.add('lte', c, v, (r) => compare(c, 'lte', jsonPath(r, c), v)); }
      like(c: string, v: string) { return this.add('like', c, v, (r) => compare(c, 'like', jsonPath(r, c), v)); }
      ilike(c: string, v: string) { return this.add('ilike', c, v, (r) => compare(c, 'ilike', jsonPath(r, c), v)); }
      is(c: string, v: unknown) { return this.add('is', c, v, (r) => compare(c, 'is', jsonPath(r, c), v)); }
      in(c: string, v: readonly unknown[]) { return this.add('in', c, v, (r) => compare(c, 'in', jsonPath(r, c), [...v])); }
      not(c: string, op: string, v: unknown) {
        return this.add(`not.${op}`, c, v, (r) => !compare(c, op, jsonPath(r, c), op === 'in' && typeof v === 'string' ? v.replace(/^\(|\)$/g, '').split(',') : v));
      }
      filter(c: string, op: string, v: unknown) {
        const neg = op.startsWith('not.');
        const o = neg ? op.slice(4) : op;
        return this.add(`filter.${op}`, c, v, (r) => {
          const hit = compare(c, o, jsonPath(r, c), o === 'in' && typeof v === 'string' ? v.replace(/^\(|\)$/g, '').split(',') : v);
          return neg ? !hit : hit;
        });
      }
      match(obj: Row) {
        for (const [c, v] of Object.entries(obj)) this.eq(c, v);
        return this;
      }
      or(expr: string, o: { referencedTable?: string; foreignTable?: string } = {}) {
        if (o.referencedTable || o.foreignTable) throw new Error('fake admin db: or() on a referenced table is not supported');
        let pred: Pred;
        try {
          pred = parseLogic(expr, 'or');
        } catch (e) {
          if (e instanceof FilterError) {
            this.error = e.pg;
            return this;
          }
          throw e;
        }
        this.records.push(['or', '', expr]);
        this.filters.push(pred);
        return this;
      }
      order(column: string, o: { ascending?: boolean; nullsFirst?: boolean; referencedTable?: string; foreignTable?: string } = {}) {
        const spec: OrderSpec = { column, ascending: o.ascending ?? true };
        if (o.nullsFirst !== undefined) spec.nullsFirst = o.nullsFirst;
        const ref = o.referencedTable ?? o.foreignTable;
        if (ref) spec.ref = ref;
        this.orders.push(spec);
        return this;
      }
      range(from: number, to: number, o: { referencedTable?: string; foreignTable?: string } = {}) {
        if (o.referencedTable || o.foreignTable) throw new Error('fake admin db: range() on a referenced table is not supported');
        this.rangeFrom = from;
        this.rangeTo = to;
        return this;
      }
      limit(n: number, o: { referencedTable?: string; foreignTable?: string } = {}) {
        if (o.referencedTable || o.foreignTable) throw new Error('fake admin db: limit() on a referenced table is not supported');
        this.limitN = n;
        return this;
      }
      single() { this.mode = 'single'; return this; }
      maybeSingle() { this.mode = 'maybe'; return this; }
      throwOnError() { this.throwing = true; return this; }
      abortSignal() { return this; }
      returns() { return this; }
      overrideTypes() { return this; }
      csv() { throw new Error('fake admin db: csv() is not supported'); }

      then<A = Result, B = never>(onOk?: ((v: Result) => A | PromiseLike<A>) | null, onErr?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
        return this.run().then((r) => {
          if (this.throwing && r.error) throw Object.assign(new Error(r.error.message), { name: 'PostgrestError', ...r.error });
          return r;
        }).then(onOk, onErr);
      }

      private async run(): Promise<Result> {
        const call: Call = { table: this.table, op: this.op, filters: this.records };
        if (this.columns) call.columns = this.columns;
        if (this.payload !== undefined) call.payload = clone(this.payload);
        if (Object.keys(this.options).length) call.options = this.options;
        calls.push(call);
        const hook = before.findIndex((b) => b.table === this.table && b.op === this.op);
        if (hook >= 0) {
          const [h] = before.splice(hook, 1);
          await h?.fn();
        }
        const fi = failures.findIndex((f) => f.table === this.table && (!f.op || f.op === this.op));
        if (fi >= 0) {
          const [f] = failures.splice(fi, 1);
          return fail(f?.error ?? pgError('XX000', 'fake failure'));
        }
        if (this.error) return fail(this.error);
        embedOrders = this.orders.filter((o) => o.ref);
        try {
          switch (this.op) {
            case 'select': return this.doSelect(call);
            case 'insert': return this.doInsert(call);
            case 'update': return this.doUpdate(call);
            default: throw new Error(`fake admin db: ${this.op} is not supported`);
          }
        } catch (e) {
          if (e instanceof FilterError) return fail(e.pg);
          throw e;
        }
      }

      private matched(): Row[] {
        return tables[this.table].filter((r) => canRead(caller, this.table, r) && this.filters.every((p) => p(r)));
      }

      private shape(rows: Row[], columns: string | null, status: number, count: number | null): Result {
        if (columns === null) return { data: null, error: null, count, status: status === 201 ? 201 : 204, statusText: 'OK' };
        const out: Row[] = [];
        for (const r of rows) {
          const p = project(caller, this.table, r, columns);
          if ('error' in p) return fail(p.error);
          if ('drop' in p) continue;
          out.push(p.row);
        }
        if (this.mode === 'single' && out.length !== 1) {
          return fail(pgError('PGRST116', 'JSON object requested, multiple (or no) rows returned', `The result contains ${out.length} rows`), 406);
        }
        if (this.mode === 'maybe' && out.length > 1) {
          return fail(pgError('PGRST116', 'JSON object requested, multiple (or no) rows returned', `The result contains ${out.length} rows`), 406);
        }
        const data = this.mode === 'many' ? out : (out[0] ?? null);
        return { data, error: null, count, status, statusText: 'OK' };
      }

      private doSelect(call: Call): Result {
        let rows = sortRows(this.matched(), this.orders.filter((o) => !o.ref));
        // !inner embeds drop parents before counting, as PostgREST does
        const probe: Row[] = [];
        for (const r of rows) {
          const p = project(caller, this.table, r, this.columns);
          if ('error' in p) return fail(p.error);
          if (!('drop' in p)) probe.push(r);
        }
        rows = probe;
        const count = this.countOpt ? rows.length : null;
        if (this.rangeFrom !== null && this.rangeTo !== null) rows = rows.slice(this.rangeFrom, this.rangeTo + 1);
        if (this.limitN !== null) rows = rows.slice(0, this.limitN);
        call.rows = rows.length;
        if (this.head) return { data: null, error: null, count, status: 200, statusText: 'OK' };
        return this.shape(rows, this.columns, 200, count);
      }

      private doInsert(call: Call): Result {
        if (!insertable(this.table)) return fail(pgError('42501', `permission denied for table ${this.table}`), 403);
        if (!caller.roles.includes('store_admin') && caller.userId !== null) {
          return fail(pgError('42501', `new row violates row-level security policy for table "${this.table}"`), 403);
        }
        const values = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[];
        const pending: Row[] = [];
        for (const v of values) {
          const bad = unknownColumns(this.table, v);
          if (bad) return fail(bad);
          const row: Row = { ...(DEFAULTS[this.table] ?? {}), ...clone(v) };
          row.id ??= randomUUID();
          const ce = coerce(this.table, row);
          if (ce) return fail(ce);
          const res = beforeWrite(caller, this.table, 'INSERT', row, null, pending);
          if ('code' in res && 'hint' in res) return fail(res as PgError, 409);
          pending.push(res);
        }
        for (const r of pending) {
          tables[this.table].push(r);
          afterWrite(caller, this.table, 'INSERT', r, null);
        }
        call.rows = pending.length;
        const count = this.options.count ? pending.length : null;
        return this.shape(pending, this.returning, 201, count);
      }

      private doUpdate(call: Call): Result {
        if (this.records.length === 0) throw new Error('fake admin db: update() without a filter would touch every row');
        if (!updatable(this.table)) return fail(pgError('42501', `permission denied for table ${this.table}`), 403);
        const patch = clone(this.payload) as Row;
        const bad = unknownColumns(this.table, patch);
        if (bad) return fail(bad);
        const ce = coerce(this.table, patch);
        if (ce) return fail(ce);
        const targets = caller.roles.includes('store_admin') || caller.userId === null ? this.matched() : [];
        const pending: Row[] = [];
        const olds: Row[] = [];
        for (const old of targets) {
          const next = { ...clone(old), ...clone(patch) };
          const res = beforeWrite(caller, this.table, 'UPDATE', next, old, pending);
          if ('code' in res && 'hint' in res) return fail(res as PgError, 409);
          pending.push(res);
          olds.push(old);
        }
        pending.forEach((r, i) => {
          const list = tables[this.table];
          const idx = list.findIndex((x) => x.id === r.id);
          list[idx] = r;
          afterWrite(caller, this.table, 'UPDATE', r, olds[i] ?? null);
        });
        call.rows = pending.length;
        const count = this.options.count ? pending.length : null;
        return this.shape(pending, this.returning, 200, count);
      }
    }

    function fail(error: PgError, status = 400): Result {
      return { data: null, error, count: null, status, statusText: 'Error' };
    }

    function from(table: string) {
      if (!TABLES.includes(table as TableName)) {
        throw new Error(`fake admin db: unknown table '${table}' (03a services touch only the 02 catalogue tables, audit_log and profiles)`);
      }
      const t = table as TableName;
      return {
        select: (columns = '*', o: { count?: string; head?: boolean } = {}) => new Query(t, 'select', '').select(columns, o),
        insert: (values: Row | Row[], o: Record<string, unknown> = {}) => new Query(t, 'insert', '', values, o),
        update: (values: Row, o: Record<string, unknown> = {}) => new Query(t, 'update', '', values, o),
        upsert: () => {
          throw new Error('fake admin db: upsert() is not used in 03a (FR-4: insert with the derived id, then re-read on 23505)');
        },
        delete: () => {
          throw new Error('fake admin db: delete() — 03a never deletes catalogue rows, images or audit entries (AC-20)');
        },
      };
    }

    function rpc(fn: string, args?: Record<string, unknown>) {
      rpcCalls.push({ fn, args: clone(args) });
      const p = Promise.resolve().then((): Result => {
        const r = responses[fn];
        if (r === undefined) throw new Error(`fake admin db: no response scripted for rpc('${fn}')`);
        return typeof r === 'function' ? r(args) : clone(r);
      });
      let throwing = false;
      const thenable = {
        then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, err?: ((e: unknown) => B | PromiseLike<B>) | null) {
          return p
            .then((r) => {
              if (throwing && r.error) throw Object.assign(new Error(r.error.message), { name: 'PostgrestError', ...r.error });
              return r;
            })
            .then(ok, err);
        },
        throwOnError() {
          throwing = true;
          return thenable;
        },
        abortSignal() {
          return thenable;
        },
        returns() {
          return thenable;
        },
        single() {
          throw new Error('fake admin db: rpc().single() is not supported; the admin read functions return sets');
        },
      };
      return thenable;
    }

    function bucket(name: string) {
      const rec = (method: string, args: unknown[]) => storageCalls.push({ bucket: name, method, args: clone(args) });
      const sa = caller.roles.includes('store_admin');
      const denied = () => ({ data: null, error: { name: 'StorageApiError', message: 'new row violates row-level security policy', statusCode: '403', status: 403 } });
      return {
        async list(dir = '', o: { search?: string; limit?: number } = {}) {
          rec('list', [dir, o]);
          const prefix = dir ? `${dir.replace(/\/$/, '')}/` : '';
          const names = [...objects.keys()]
            .filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
            .map((k) => k.slice(prefix.length))
            .filter((n) => !o.search || n.startsWith(o.search))
            .sort()
            .slice(0, o.limit ?? 100);
          return { data: names.map((n) => ({ name: n, id: randomUUID(), metadata: { size: objects.get(prefix + n)?.bytes.length ?? 0 } })), error: null };
        },
        async createSignedUploadUrl(path: string, o: { upsert?: boolean } = {}) {
          rec('createSignedUploadUrl', [path, o]);
          if (!sa) return denied();
          const token = `token-${randomUUID()}`;
          return { data: { signedUrl: `http://127.0.0.1:54321/storage/v1/object/upload/sign/${name}/${path}?token=${token}`, token, path }, error: null };
        },
        async uploadToSignedUrl(path: string, token: string, body: Uint8Array, o: { contentType?: string; upsert?: boolean } = {}) {
          rec('uploadToSignedUrl', [path, token, o]);
          if (objects.has(path) && !o.upsert) return { data: null, error: { name: 'StorageApiError', message: 'The resource already exists', statusCode: '409', status: 409 } };
          objects.set(path, { bytes: new Uint8Array(body), contentType: o.contentType ?? null });
          return { data: { path, fullPath: `${name}/${path}` }, error: null };
        },
        async upload(path: string, body: Uint8Array, o: { contentType?: string; upsert?: boolean } = {}) {
          rec('upload', [path, o]);
          if (!sa) return denied();
          if (objects.has(path) && !o.upsert) return { data: null, error: { name: 'StorageApiError', message: 'The resource already exists', statusCode: '409', status: 409 } };
          objects.set(path, { bytes: new Uint8Array(body), contentType: o.contentType ?? null });
          return { data: { path, fullPath: `${name}/${path}` }, error: null };
        },
        async download(path: string) {
          rec('download', [path]);
          const obj = objects.get(path);
          if (!obj) return { data: null, error: { name: 'StorageApiError', message: 'Object not found', statusCode: '404', status: 404 } };
          return { data: new Blob([obj.bytes], { type: obj.contentType ?? 'application/octet-stream' }), error: null };
        },
        async remove(paths: string[]) {
          rec('remove', [paths]);
          if (!sa) return denied();
          const removed = paths.filter((p) => objects.delete(p));
          return { data: removed.map((p) => ({ name: p })), error: null };
        },
        getPublicUrl(path: string) {
          rec('getPublicUrl', [path]);
          return { data: { publicUrl: `http://127.0.0.1:54321/storage/v1/object/public/${name}/${path}` } };
        },
      };
    }

    return {
      from,
      rpc,
      storage: { from: bucket },
      schema(name: string) {
        throw new Error(`fake admin db: .schema('${name}') is not allowed (private schema has no API grant)`);
      },
      auth: {
        async getClaims() {
          return caller.userId
            ? { data: { claims: { sub: caller.userId }, header: {}, signature: new Uint8Array() }, error: null }
            : { data: null, error: null };
        },
        async getSession() {
          throw new Error('fake admin db: services never read the session (identity comes from the action guard)');
        },
        async getUser() {
          throw new Error('fake admin db: services never call auth.getUser()');
        },
      },
    };
  }

  const defaultCaller: Caller = opts.caller ?? { userId: null, roles: ['postgres'] };
  const client = makeClient(defaultCaller);

  return {
    /** The user-scoped client for the caller given in options (pass as `Db`). */
    client,
    /** Another session on the same data (e.g. a second store admin editing concurrently). */
    clientAs: (caller: Caller) => makeClient(caller),
    tables,
    calls,
    rpcCalls,
    storageCalls,
    objects,
    /** One-shot: the next matching call returns this Postgres error instead of running. */
    failNext(table: string, error: PgError, op?: Call['op']) {
      const f: { table: string; op?: Call['op']; error: PgError } = { table, error };
      if (op) f.op = op;
      failures.push(f);
    },
    /** One-shot: run `fn` just before the next matching call executes (simulates a concurrent request). */
    beforeNext(table: string, op: Call['op'], fn: () => Promise<void> | void) {
      before.push({ table, op, fn });
    },
    /** Script an rpc: a fixed result or a function of its args. */
    respond(fn: string, result: Result | ((args: Record<string, unknown> | undefined) => Result)) {
      responses[fn] = result;
    },
    /** Calls that wrote (insert/update) to `table`, optional. */
    writes(table?: string) {
      return calls.filter((c) => (c.op === 'insert' || c.op === 'update' || c.op === 'upsert' || c.op === 'delete') && (!table || c.table === table));
    },
    row(table: TableName, id: string): Row | undefined {
      return tables[table].find((r) => r.id === id);
    },
  };
}

export type FakeAdminDb = ReturnType<typeof createFakeAdminDb>;

/** rpc result helper: rows → { data, error: null }. */
export const ok = (data: unknown): Result => ({ data, error: null, count: null, status: 200, statusText: 'OK' });
export const err = (e: PgError, status = 400): Result => ({ data: null, error: e, count: null, status, statusText: 'Error' });
