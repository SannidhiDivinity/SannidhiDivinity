// Admin catalogue domain service (03a spec Part A FR-1, FR-2, FR-4, FR-5, FR-6, §5.3, AC-1–AC-14, AC-34–AC-37,
// AC-40, C15, C22). Every function takes the caller's user-scoped Db (FR-1): RLS, grants and the catalogue
// triggers decide every read and write. Services throw (AppError, or a mapped database error); server actions
// turn the throw into an ActionResult with toActionError. No service writes audit_log (the DB triggers do) or
// removes Storage objects (AC-40).
import 'server-only';
import { formatPaise } from '@/lib/catalogue/money';
import { paiseToRupeesInput, rupeesToPaise } from '@/lib/catalogue/rupees';
import { messages } from '@/lib/i18n/messages/en';
import type { CategoryInput, ProductInput, ProductListQuery, VariantInput } from '@/lib/validation/admin-catalogue';
import type { StockStatus } from '@/lib/validation/catalogue';
import { fromAdminPostgrest } from '@/server/http/errors';
import { idFromKey } from '@/server/http/idempotency';
import type { Db } from '@/server/supabase/server';
import { assertId, createIdempotent, loose, updateWithToken, type Row } from '@/server/services/admin-write';

export const ADMIN_PRODUCTS_PAGE_SIZE = 25;
export const HISTORY_PAGE_SIZE = 20;

// ---------------------------------------------------------------- types

export type AdminCategory = {
  id: string;
  parentId: string | null;
  slug: string;
  name: string;
  nameTa: string | null;
  imagePath: string | null;
  sortOrder: number;
  isActive: boolean;
  updatedAt: string;
};
export type AdminCategoryNode = AdminCategory & { productCount: number; hiddenByParent: boolean; children: AdminCategoryNode[] };

export type Specification = { label: string; value: string };
export type AdminProduct = {
  id: string;
  categoryId: string;
  slug: string;
  name: string;
  nameTa: string | null;
  description: string | null;
  specifications: Specification[];
  sortOrder: number;
  isActive: boolean;
  updatedAt: string;
};

export type AdminProductRow = {
  productId: string;
  slug: string;
  name: string;
  nameTa: string | null;
  categoryId: string;
  categoryName: string;
  categoryVisible: boolean;
  isActive: boolean;
  variantCount: number;
  activeVariantCount: number;
  outOfStockVariantCount: number;
  minPricePaise: number | null;
  maxPricePaise: number | null;
  stockStatus: StockStatus | null;
  imagePath: string | null;
  updatedAt: string;
};

export type AdminVariant = {
  id: string;
  productId: string;
  sku: string;
  label: string;
  labelTa: string | null;
  pricePaise: number;
  mrpPaise: number;
  weightGrams: number | null;
  lowStockThreshold: number;
  sortOrder: number;
  isActive: boolean;
  updatedAt: string;
};
export type AdminVariantDetail = AdminVariant & {
  onHand: number;
  reserved: number;
  available: number;
  hasStockHistory: boolean;
  isLastActiveVariant: boolean;
};
export type AdminImage = {
  id: string;
  storagePath: string;
  altText: string;
  width: number;
  height: number;
  sortOrder: number;
  isActive: boolean;
  updatedAt: string;
};
export type AdminImageDetail = AdminImage & { isLastActiveImage: boolean };

export type ProductVisibility = 'live' | 'product_inactive' | 'no_active_variant' | 'category_inactive';
export type ProductReadiness = {
  activeVariantCount: number;
  activeImageCount: number;
  categoryActive: boolean;
  parentActive: boolean;
  availableUnits: number;
};
export type AdminProductDetail = {
  product: AdminProduct;
  category: { id: string; name: string; isActive: boolean; parent: { id: string; name: string; isActive: boolean } | null };
  variants: AdminVariantDetail[];
  images: AdminImageDetail[];
  readiness: ProductReadiness;
  visibility: ProductVisibility;
};

export type HistoryChange =
  | { field: 'price' | 'mrp'; old: string | null; new: string }
  | { field: 'isActive'; old: boolean | null; new: boolean };
export type HistoryEntry = {
  id: string;
  createdAt: string;
  action: string;
  entityType: string;
  actor: string;
  sku: string | null;
  changes: HistoryChange[];
  /** 03b AC-23: the bulk price batch (`details.batch_id`, uuid-checked); toHistory always sets it (uuid or null).
   *  Optional so 03a HistoryEntry literals stay valid. */
  batchId?: string | null;
};

// ---------------------------------------------------------------- row mapping

const str = (v: unknown): string => (typeof v === 'string' ? v : String(v ?? ''));
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0));
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));

function toCategory(r: Row): AdminCategory {
  return {
    id: str(r.id),
    parentId: strOrNull(r.parent_id),
    slug: str(r.slug),
    name: str(r.name),
    nameTa: strOrNull(r.name_ta),
    imagePath: strOrNull(r.image_path),
    sortOrder: num(r.sort_order),
    isActive: r.is_active === true,
    updatedAt: str(r.updated_at),
  };
}

function toProduct(r: Row): AdminProduct {
  return {
    id: str(r.id),
    categoryId: str(r.category_id),
    slug: str(r.slug),
    name: str(r.name),
    nameTa: strOrNull(r.name_ta),
    description: strOrNull(r.description),
    specifications: Array.isArray(r.specifications) ? (r.specifications as Specification[]) : [],
    sortOrder: num(r.sort_order),
    isActive: r.is_active === true,
    updatedAt: str(r.updated_at),
  };
}

function toVariant(r: Row): AdminVariant {
  return {
    id: str(r.id),
    productId: str(r.product_id),
    sku: str(r.sku),
    label: str(r.label),
    labelTa: strOrNull(r.label_ta),
    pricePaise: num(r.price_paise),
    mrpPaise: num(r.mrp_paise),
    weightGrams: numOrNull(r.weight_grams),
    lowStockThreshold: num(r.low_stock_threshold),
    sortOrder: num(r.sort_order),
    isActive: r.is_active === true,
    updatedAt: str(r.updated_at),
  };
}

export function toImage(r: Row): AdminImage {
  return {
    id: str(r.id),
    storagePath: str(r.storage_path),
    altText: str(r.alt_text),
    width: num(r.width),
    height: num(r.height),
    sortOrder: num(r.sort_order),
    isActive: r.is_active === true,
    updatedAt: str(r.updated_at),
  };
}

// CONFLICT details.current: the row in form field names (AC-34), so the conflict UI can compare with the form.
const categoryCurrent = (r: Row) => {
  const c = toCategory(r);
  return { name: c.name, nameTa: c.nameTa, slug: c.slug, parentId: c.parentId, sortOrder: c.sortOrder, isActive: c.isActive };
};
const productCurrent = (r: Row) => {
  const p = toProduct(r);
  return {
    categoryId: p.categoryId,
    name: p.name,
    nameTa: p.nameTa,
    slug: p.slug,
    description: p.description,
    specifications: p.specifications,
    sortOrder: p.sortOrder,
    isActive: p.isActive,
  };
};
const variantCurrent = (r: Row) => {
  const v = toVariant(r);
  return {
    sku: v.sku,
    label: v.label,
    labelTa: v.labelTa,
    price: paiseToRupeesInput(v.pricePaise),
    mrp: paiseToRupeesInput(v.mrpPaise),
    weightGrams: v.weightGrams,
    lowStockThreshold: v.lowStockThreshold,
    sortOrder: v.sortOrder,
    isActive: v.isActive,
  };
};

const byOrder = (a: { sortOrder: number }, b: { sortOrder: number }) => a.sortOrder - b.sortOrder;

// ---------------------------------------------------------------- categories (step 9)

/** AC-1: two-level tree, inactive included, ordered by sort_order then name; one embedded select (FR-2). */
export async function listCategoryTreeAdmin(db: Db): Promise<AdminCategoryNode[]> {
  const { data, error } = await loose(db)
    .from('categories')
    .select('id, parent_id, slug, name, name_ta, image_path, sort_order, is_active, updated_at, products(count)')
    .order('sort_order')
    .order('name');
  if (error) throw fromAdminPostgrest(error);
  const rows = (data ?? []) as (Row & { products?: { count?: unknown }[] })[];
  const nodes = rows.map(
    (r): AdminCategoryNode => ({
      ...toCategory(r),
      productCount: num(r.products?.[0]?.count),
      hiddenByParent: false,
      children: [],
    }),
  );
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const top: AdminCategoryNode[] = [];
  for (const n of nodes) {
    const parent = n.parentId ? byId.get(n.parentId) : undefined;
    if (parent) {
      n.hiddenByParent = n.isActive && !parent.isActive;
      parent.children.push(n);
    } else top.push(n);
  }
  return top;
}

function categoryRow(input: CategoryInput): Row {
  return { name: input.name, name_ta: input.nameTa, slug: input.slug, parent_id: input.parentId, sort_order: input.sortOrder };
}

/** AC-2, FR-4: new categories start inactive (database rule); id = idFromKey(userId, key). */
export async function createCategory(
  db: Db,
  userId: string,
  input: CategoryInput,
  key: string,
): Promise<{ category: AdminCategory; replayed: boolean }> {
  const row = categoryRow(input);
  const res = await createIdempotent(db, 'categories', idFromKey(userId, key), row, Object.keys(row));
  return { category: toCategory(res.row), replayed: res.replayed };
}

/** AC-3, AC-34. */
export async function updateCategory(
  db: Db,
  id: string,
  input: CategoryInput,
  expectedUpdatedAt: string,
): Promise<{ category: AdminCategory; replayed: boolean }> {
  const res = await updateWithToken(db, 'categories', id, categoryRow(input), expectedUpdatedAt, categoryCurrent);
  return { category: toCategory(res.row), replayed: res.replayed };
}

/** AC-4, AC-34. Deactivation is never blocked (D8); the trigger writes the audit entry. */
export async function setCategoryActive(
  db: Db,
  id: string,
  active: boolean,
  expectedUpdatedAt: string,
): Promise<{ category: AdminCategory; replayed: boolean }> {
  const res = await updateWithToken(db, 'categories', id, { is_active: active }, expectedUpdatedAt, categoryCurrent);
  return { category: toCategory(res.row), replayed: res.replayed };
}

/** AC-40: replace (path) or remove (null) the category image. The old Storage object is kept. */
export async function setCategoryImage(
  db: Db,
  id: string,
  path: string | null,
  expectedUpdatedAt: string,
): Promise<{ updatedAt: string; replayed: boolean }> {
  const res = await updateWithToken(db, 'categories', id, { image_path: path }, expectedUpdatedAt, categoryCurrent);
  return { updatedAt: str(res.row.updated_at), replayed: res.replayed };
}

type ImpactProduct = { is_active?: unknown; product_variants?: { is_active?: unknown }[] };
type ImpactCategory = Row & { parent?: unknown; products?: ImpactProduct[] };

type ParentRow = { id?: unknown; name?: unknown; is_active?: unknown };

/**
 * G5: hosted PostgREST resolves the self-referencing hint `categories!parent_id` to the one-to-many side
 * (the child categories, an array), not the parent. Use the embed only when it really is the parent row
 * (an object whose id equals parent_id); otherwise read the parent by id. A top-level category has no parent.
 */
async function resolveParent(db: Db, parentId: unknown, embedded: unknown): Promise<ParentRow | null> {
  if (typeof parentId !== 'string' || parentId === '') return null;
  if (embedded && !Array.isArray(embedded) && typeof embedded === 'object' && (embedded as ParentRow).id === parentId) {
    return embedded as ParentRow;
  }
  const { data, error } = await loose(db).from('categories').select('id, name, is_active').eq('id', parentId).maybeSingle();
  if (error) throw fromAdminPostgrest(error);
  return (data as ParentRow | null) ?? null;
}

const isLiveProduct = (p: ImpactProduct) => p.is_active === true && (p.product_variants ?? []).some((v) => v.is_active === true);

/**
 * AC-37 (a): live products a deactivation would hide: active, ≥ 1 active variant, every category on the path
 * active. A top-level category counts its sub-categories' products too. Read-only, one embedded select.
 */
export async function categoryImpact(db: Db, id: string): Promise<{ liveProducts: number }> {
  const categoryId = assertId(id);
  const { data, error } = await loose(db)
    .from('categories')
    .select('id, parent_id, is_active, parent:categories!parent_id(id, is_active), products(is_active, product_variants(is_active))')
    .or(`id.eq.${categoryId},parent_id.eq.${categoryId}`);
  if (error) throw fromAdminPostgrest(error);
  const rows = (data ?? []) as ImpactCategory[];
  const self = rows.find((r) => r.id === categoryId);
  if (!self || self.is_active !== true) return { liveProducts: 0 };
  const parent = await resolveParent(db, self.parent_id, self.parent);
  if (self.parent_id && (!parent || parent.is_active !== true)) return { liveProducts: 0 };
  let live = 0;
  for (const r of rows) {
    if (r.id !== categoryId && r.is_active !== true) continue;
    live += (r.products ?? []).filter(isLiveProduct).length;
  }
  return { liveProducts: live };
}

// ---------------------------------------------------------------- products (step 9)

type AdminProductsRpcRow = {
  product_id: string;
  product_slug: string;
  product_name: string;
  product_name_ta: string | null;
  category_id: string;
  category_name: string;
  category_visible: boolean;
  is_active: boolean;
  variant_count: number;
  active_variant_count: number;
  out_of_stock_variant_count: number;
  min_price_paise: number | null;
  max_price_paise: number | null;
  stock_status: StockStatus | null;
  image_path: string | null;
  updated_at: string;
  total_count: number;
};

/** AC-5: one rpc admin_products call per page, 25 per page (C6). Absent filters → null. */
export async function listProductsAdmin(db: Db, query: ProductListQuery): Promise<{ items: AdminProductRow[]; total: number }> {
  const page = query.page ?? 1;
  const { data, error } = await loose(db).rpc('admin_products', {
    p_q: query.q ?? null,
    p_category_id: query.category ?? null,
    p_active: query.status === 'active' ? true : query.status === 'inactive' ? false : null,
    p_stock: query.stock ?? null,
    p_limit: ADMIN_PRODUCTS_PAGE_SIZE,
    p_offset: (page - 1) * ADMIN_PRODUCTS_PAGE_SIZE,
  });
  if (error) throw fromAdminPostgrest(error);
  const rows = (data ?? []) as AdminProductsRpcRow[];
  return {
    total: rows[0] ? num(rows[0].total_count) : 0,
    items: rows.map((r) => ({
      productId: r.product_id,
      slug: r.product_slug,
      name: r.product_name,
      nameTa: r.product_name_ta,
      categoryId: r.category_id,
      categoryName: r.category_name,
      categoryVisible: r.category_visible,
      isActive: r.is_active,
      variantCount: num(r.variant_count),
      activeVariantCount: num(r.active_variant_count),
      outOfStockVariantCount: num(r.out_of_stock_variant_count),
      minPricePaise: numOrNull(r.min_price_paise),
      maxPricePaise: numOrNull(r.max_price_paise),
      stockStatus: r.stock_status,
      imagePath: r.image_path,
      updatedAt: r.updated_at,
    })),
  };
}

function productRow(input: ProductInput): Row {
  return {
    category_id: input.categoryId,
    name: input.name,
    name_ta: input.nameTa,
    slug: input.slug,
    description: input.description,
    specifications: input.specifications,
    sort_order: input.sortOrder,
  };
}

/** AC-6, FR-4: new products start inactive; an inactive category is allowed. */
export async function createProduct(
  db: Db,
  userId: string,
  input: ProductInput,
  key: string,
): Promise<{ product: AdminProduct; replayed: boolean }> {
  const row = productRow(input);
  const res = await createIdempotent(db, 'products', idFromKey(userId, key), row, Object.keys(row));
  return { product: toProduct(res.row), replayed: res.replayed };
}

/** AC-7, AC-34. */
export async function updateProduct(
  db: Db,
  id: string,
  input: ProductInput,
  expectedUpdatedAt: string,
): Promise<{ product: AdminProduct; replayed: boolean }> {
  const res = await updateWithToken(db, 'products', id, productRow(input), expectedUpdatedAt, productCurrent);
  return { product: toProduct(res.row), replayed: res.replayed };
}

/** AC-8 / AC-9: activation needs an active variant (database rule, PRODUCT_NEEDS_ACTIVE_VARIANT). */
export async function setProductActive(
  db: Db,
  id: string,
  active: boolean,
  expectedUpdatedAt: string,
): Promise<{ product: AdminProduct; replayed: boolean }> {
  const res = await updateWithToken(db, 'products', id, { is_active: active }, expectedUpdatedAt, productCurrent);
  return { product: toProduct(res.row), replayed: res.replayed };
}

// ---------------------------------------------------------------- variants (step 10)

function variantRow(input: VariantInput): Row {
  return {
    sku: input.sku,
    label: input.label,
    label_ta: input.labelTa,
    price_paise: rupeesToPaise(input.price),
    mrp_paise: rupeesToPaise(input.mrp),
    weight_grams: input.weightGrams,
    low_stock_threshold: input.lowStockThreshold,
    sort_order: input.sortOrder,
  };
}

/** AC-10, FR-4, FR-6: new variants start inactive; rupee strings become paise without floats. */
export async function createVariant(
  db: Db,
  userId: string,
  productId: string,
  input: VariantInput,
  key: string,
): Promise<{ variant: AdminVariant; replayed: boolean }> {
  const row = { product_id: productId, ...variantRow(input) };
  const res = await createIdempotent(db, 'product_variants', idFromKey(userId, key), row, Object.keys(row));
  return { variant: toVariant(res.row), replayed: res.replayed };
}

/** AC-11, AC-12, AC-34, AC-35 (SKU_LOCKED comes from the database). */
export async function updateVariant(
  db: Db,
  id: string,
  input: VariantInput,
  expectedUpdatedAt: string,
): Promise<{ variant: AdminVariant; replayed: boolean }> {
  const res = await updateWithToken(db, 'product_variants', id, variantRow(input), expectedUpdatedAt, variantCurrent);
  return { variant: toVariant(res.row), replayed: res.replayed };
}

/** AC-13: deactivating the last active variant leaves the product active (it just leaves the shop). */
export async function setVariantActive(
  db: Db,
  id: string,
  active: boolean,
  expectedUpdatedAt: string,
): Promise<{ variant: AdminVariant; replayed: boolean }> {
  const res = await updateWithToken(db, 'product_variants', id, { is_active: active }, expectedUpdatedAt, variantCurrent);
  return { variant: toVariant(res.row), replayed: res.replayed };
}

// ---------------------------------------------------------------- product detail (step 10)

const PRODUCT_DETAIL_SELECT = [
  'id, category_id, slug, name, name_ta, description, specifications, sort_order, is_active, updated_at',
  'category:categories(id, parent_id, name, is_active, parent:categories!parent_id(id, name, is_active))',
  'product_variants(id, product_id, sku, label, label_ta, price_paise, mrp_paise, weight_grams, low_stock_threshold, sort_order, is_active, updated_at, inventory_levels(on_hand, reserved), stock_movements(count))',
  'product_images(id, storage_path, alt_text, width, height, sort_order, is_active, updated_at)',
].join(', ');

type DetailCategory = { id: string; parent_id?: string | null; name: string; is_active: boolean; parent?: unknown };
type DetailVariant = Row & { inventory_levels?: { on_hand?: unknown; reserved?: unknown } | null; stock_movements?: { count?: unknown }[] };
type DetailRow = Row & { category?: DetailCategory | null; product_variants?: DetailVariant[]; product_images?: Row[] };

/**
 * AC-35/36/37 (b, c), FR-2: the product with its category (and parent), variants with stock levels and a
 * movement count, and images (hidden included), in ONE embedded select. null when the product is not found.
 */
export async function getProductAdmin(db: Db, id: string): Promise<AdminProductDetail | null> {
  const { data, error } = await loose(db).from('products').select(PRODUCT_DETAIL_SELECT).eq('id', assertId(id)).maybeSingle();
  if (error) throw fromAdminPostgrest(error);
  if (!data) return null;
  const r = data as DetailRow;
  const product = toProduct(r);

  const cat = r.category ?? null;
  const parent = cat ? await resolveParent(db, cat.parent_id, cat.parent) : null;
  const category = {
    id: str(cat?.id ?? r.category_id),
    name: str(cat?.name),
    isActive: cat?.is_active === true,
    parent: parent ? { id: str(parent.id), name: str(parent.name), isActive: parent.is_active === true } : null,
  };

  const baseVariants = (r.product_variants ?? []).map((v) => {
    const onHand = num(v.inventory_levels?.on_hand);
    const reserved = num(v.inventory_levels?.reserved);
    return {
      ...toVariant(v),
      onHand,
      reserved,
      available: onHand - reserved,
      hasStockHistory: num(v.stock_movements?.[0]?.count) > 0,
    };
  });
  baseVariants.sort(byOrder);
  const activeVariants = baseVariants.filter((v) => v.isActive);
  const variants = baseVariants.map((v) => ({
    ...v,
    isLastActiveVariant: product.isActive && v.isActive && activeVariants.length === 1,
  }));

  const baseImages = (r.product_images ?? []).map(toImage);
  baseImages.sort(byOrder);
  const activeImageCount = baseImages.filter((i) => i.isActive).length;
  const images = baseImages.map((i) => ({
    ...i,
    isLastActiveImage: product.isActive && i.isActive && activeImageCount === 1,
  }));

  const readiness: ProductReadiness = {
    activeVariantCount: activeVariants.length,
    activeImageCount,
    categoryActive: category.isActive,
    parentActive: category.parent ? category.parent.isActive : true,
    availableUnits: activeVariants.reduce((sum, v) => sum + v.available, 0),
  };
  // AC-36 precedence: product → variant → category (and parent).
  const visibility: ProductVisibility = !product.isActive
    ? 'product_inactive'
    : readiness.activeVariantCount === 0
      ? 'no_active_variant'
      : !readiness.categoryActive || !readiness.parentActive
        ? 'category_inactive'
        : 'live';

  return { product, category, variants, images, readiness, visibility };
}

// ---------------------------------------------------------------- history (step 10)

type AuditRow = {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: {
    changes?: Record<string, { old?: unknown; new?: unknown }>;
    source?: unknown;
    sku?: unknown;
    batch_id?: unknown;
  } | null;
  created_at: string;
};

// The form bulk_price_apply writes (gen_random_uuid / a client UUID v4, lower case).
const BATCH_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const batchIdOf = (v: unknown): string | null => (typeof v === 'string' && BATCH_ID_RE.test(v) ? v : null);

const AUDIT_SELECT = 'id, actor_id, action, entity_type, entity_id, details, created_at';

function moneyChange(field: 'price' | 'mrp', c: { old?: unknown; new?: unknown } | undefined): HistoryChange | null {
  if (!c || typeof c.new !== 'number') return null;
  return { field, old: typeof c.old === 'number' ? formatPaise(c.old) : null, new: formatPaise(c.new) };
}

async function toHistory(db: Db, rows: AuditRow[]): Promise<HistoryEntry[]> {
  const actorIds = [...new Set(rows.map((r) => r.actor_id).filter((a): a is string => typeof a === 'string'))];
  const emails = new Map<string, string>();
  if (actorIds.length > 0) {
    const { data, error } = await loose(db).from('profiles').select('id, email').in('id', actorIds);
    if (error) throw fromAdminPostgrest(error);
    for (const p of (data ?? []) as { id: string; email: string | null }[]) {
      if (p.email) emails.set(p.id, p.email);
    }
  }
  const labels = messages.adminCatalogue.history;
  return rows.map((r) => {
    const changes = r.details?.changes ?? {};
    const list: HistoryChange[] = [];
    const price = moneyChange('price', changes.price_paise);
    if (price) list.push(price);
    const mrp = moneyChange('mrp', changes.mrp_paise);
    if (mrp) list.push(mrp);
    const active = changes.is_active;
    if (active && typeof active.new === 'boolean') {
      list.push({ field: 'isActive', old: typeof active.old === 'boolean' ? active.old : null, new: active.new });
    }
    const actor = r.actor_id === null ? labels.system : (emails.get(r.actor_id) ?? labels.formerStaff);
    return {
      id: r.id,
      createdAt: r.created_at,
      action: r.action,
      entityType: r.entity_type,
      actor,
      sku: r.entity_type === 'product_variants' && typeof r.details?.sku === 'string' ? r.details.sku : null,
      changes: list,
      batchId: batchIdOf(r.details?.batch_id),
    };
  });
}

/** AC-14: the product's entries and its variants' entries, newest first, 20 per page. SA only (RLS). */
export async function productHistory(db: Db, productId: string, page: number): Promise<{ items: HistoryEntry[]; total: number }> {
  const id = assertId(productId);
  const p = Number.isInteger(page) && page > 0 ? page : 1;
  const from = (p - 1) * HISTORY_PAGE_SIZE;
  const { data, error, count } = await loose(db)
    .from('audit_log')
    .select(AUDIT_SELECT, { count: 'exact' })
    .or(`and(entity_type.eq.products,entity_id.eq.${id}),and(entity_type.eq.product_variants,details->>product_id.eq.${id})`)
    .order('created_at', { ascending: false })
    .order('id')
    .range(from, from + HISTORY_PAGE_SIZE - 1);
  if (error) throw fromAdminPostgrest(error);
  const rows = (data ?? []) as AuditRow[];
  return { items: await toHistory(db, rows), total: count ?? rows.length };
}

/** C15: a category's last `limit` entries, newest first (shown on the category page). SA only (RLS). */
export async function categoryHistory(db: Db, categoryId: string, limit = 10): Promise<HistoryEntry[]> {
  const id = assertId(categoryId);
  const { data, error } = await loose(db)
    .from('audit_log')
    .select(AUDIT_SELECT)
    .eq('entity_type', 'categories')
    .eq('entity_id', id)
    .order('created_at', { ascending: false })
    .order('id')
    .limit(limit);
  if (error) throw fromAdminPostgrest(error);
  return toHistory(db, (data ?? []) as AuditRow[]);
}
