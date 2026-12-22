// 03a admin catalogue fixtures (spec Part C §3, Part B §14). Tester-owned; builder never edits.
// Step 6: the host guard of seedAdminScenario. Step 15 (this commit): the Part B §14 shapes and the screen
// expectation literals (Part B copy and AC text, copied from the spec, never imported from src/; 01 rule).
//
// Zero-growth rule 1: seeding writes through the local owner connection only (DB_URL must point at
// 127.0.0.1/localhost; hosted URLs are refused before any connection is opened). Every e2e test that calls
// seedAdminScenario carries @writes (tests/unit/ci/smoke-tags.test.ts).
//
// Builder contract (CI): the ci.yml `e2e` job must export DB_URL (`supabase status -o env`, the local stack's
// postgres URL, like the `perf` job's export step) so @writes e2e tests can seed. Without it every
// seedAdminScenario call fails with NonLocalDatabaseError ("DB_URL is not set").
//
// What one scenario holds (all rows invented; SKUs E2E3A-<RUN>-…; slugs e2e3a-<run>-…):
//   root   top-level category, INACTIVE (keeps every row below off the storefront, so the parallel 02
//          storefront specs are unaffected)
//   child  sub-category of root; toggled 11 times as postgres (11 category.* audit entries, source database),
//          ends ACTIVE → "Hidden: parent inactive"
//   products (child unless noted):
//     threeVariant  ACTIVE, Tamil name; variants LOW (active, on hand 3 ≤ threshold 5, received → SKU locked),
//                   OUT (active, 0, never received → SKU editable), OFF (INACTIVE, on hand 50, received)
//     noVariant     in ROOT, inactive, no variants
//     singleVariant ACTIVE, one active variant ONE (on hand 20): its last active variant (AC-13, AC-37 b)
//     images        ACTIVE, variant IMG; 2 active images + 1 hidden (fixtures/*.svg paths; AC-18 allows them)
//     eightImages   inactive, 8 active images (AC-16 limit)
//     upload        inactive, no images (upload target)
//     history       inactive, variant HIST created as postgres (System), then 19 price edits as the fixture SA
//                   (actor SA, source app), then one audit row whose actor has no profile (Former staff member)
//                   → 21 entries, newest first: former staff, then SA ₹119 … ₹101, then System (created)
//     prefixPair    inactive, variants PX (in stock, 50) and PX1 (out of stock): exact-SKU-first case (AC-39)
//     ready         inactive, one ACTIVE variant RDY, no image, no stock, category hidden by parent (AC-36)
//     paging × 26   inactive, no variants, "E2E3A <run> Paging 01…26" (AC-5 paging: 25 + 1)
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { assertLocalDbUrl } from './local-db';

export const SCENARIO = {
  pagingCount: 26,
  productCount: 35,
  historyEntries: 21,
  categoryToggles: 11,
  recentChangesShown: 10,
  historyPageSize: 20,
  listPageSize: 25,
  lowThreshold: 5,
  supplierReference: 'INV-TEST-0001',
} as const;

export type SeedVariant = {
  id: string;
  productId: string;
  sku: string;
  label: string;
  labelTa: string | null;
  pricePaise: number;
  mrpPaise: number;
  isActive: boolean;
  onHand: number;
  lowStockThreshold: number;
};
export type SeedProduct = { id: string; slug: string; name: string; nameTa: string | null; categoryId: string; isActive: boolean };
export type SeedCategory = { id: string; slug: string; name: string; parentId: string | null; isActive: boolean };
export type SeedImage = { id: string; productId: string; storagePath: string; altText: string; sortOrder: number; isActive: boolean };

export type AdminScenario = {
  runId: string;
  /** root category id (kept from step 6). */
  categoryId: string;
  saId: string;
  root: SeedCategory;
  child: SeedCategory;
  products: {
    threeVariant: SeedProduct;
    noVariant: SeedProduct;
    singleVariant: SeedProduct;
    images: SeedProduct;
    eightImages: SeedProduct;
    upload: SeedProduct;
    history: SeedProduct;
    prefixPair: SeedProduct;
    ready: SeedProduct;
    paging: SeedProduct[];
  };
  variants: {
    low: SeedVariant;
    out: SeedVariant;
    off: SeedVariant;
    one: SeedVariant;
    img: SeedVariant;
    hist: SeedVariant;
    px: SeedVariant;
    px1: SeedVariant;
    rdy: SeedVariant;
  };
  images: { active: SeedImage[]; hidden: SeedImage; eight: SeedImage[] };
  /** Search term matching every product of this scenario by name (and every SKU by prefix via `skuPrefix`). */
  q: string;
  /** q for the 26 paging products only. */
  pagingQ: string;
  skuPrefix: string;
  /** Prices of the HIST variant after seeding, newest edit last (paise). */
  historyPrices: number[];
};

export const SA_EMAIL = 'e2e-store-admin@sannidhi.test';
const RUN_ID = /^[a-z0-9-]{1,24}$/;
const SVGS = ['lamp', 'diya', 'bowl', 'kumkum', 'incense', 'book', 'flower', 'gift'] as const;

export async function seedAdminScenario(runId: string): Promise<AdminScenario> {
  // 1. Guard first: throws NonLocalDatabaseError for unset / non-postgres / non-127.0.0.1|localhost URLs.
  const url = assertLocalDbUrl(process.env.DB_URL);
  if (!RUN_ID.test(runId)) throw new Error('seedAdminScenario: runId must be [a-z0-9-]{1,24}');
  const client = new pg.Client({ connectionString: url, application_name: 'sannidhi-e2e-seed' });
  await client.connect();
  try {
    return await seed(client, runId);
  } finally {
    try {
      await client.query("select set_config('request.jwt.claims', '', false)");
    } catch {
      /* connection already broken; end() below */
    }
    await client.end();
  }
}

async function seed(db: pg.Client, run: string): Promise<AdminScenario> {
  const RUN = run.toUpperCase();
  const q = (text: string, params: unknown[] = []) => db.query(text, params);

  const sa = await q('select id from public.profiles where lower(email) = lower($1)', [SA_EMAIL]);
  const saId = sa.rows[0]?.id as string | undefined;
  if (!saId) throw new Error(`seedAdminScenario: fixture user ${SA_EMAIL} has no profile (run e2e global setup first)`);

  const category = async (slug: string, name: string, parentId: string | null, isActive: boolean): Promise<SeedCategory> => {
    const id = randomUUID();
    await q(
      `insert into public.categories (id, parent_id, slug, name, name_ta, image_path, sort_order, is_active)
       values ($1, $2, $3, $4, null, null, 9000, $5)`,
      [id, parentId, slug, name, isActive],
    );
    return { id, slug, name, parentId, isActive };
  };
  const product = async (
    key: string,
    name: string,
    categoryId: string,
    isActive: boolean,
    nameTa: string | null = null,
  ): Promise<SeedProduct> => {
    const id = randomUUID();
    const slug = `e2e3a-${run}-${key}`;
    await q(
      `insert into public.products (id, category_id, slug, name, name_ta, description, specifications, sort_order, is_active)
       values ($1, $2, $3, $4, $5, $6, '[]'::jsonb, 0, $7)`,
      [id, categoryId, slug, name, nameTa, 'Invented e2e product. Not for sale.', isActive],
    );
    return { id, slug, name, nameTa, categoryId, isActive };
  };
  const variant = async (
    p: SeedProduct,
    code: string,
    label: string,
    pricePaise: number,
    mrpPaise: number,
    isActive: boolean,
    receive: number,
    sortOrder: number,
    labelTa: string | null = null,
  ): Promise<SeedVariant> => {
    const id = randomUUID();
    const sku = `E2E3A-${RUN}-${code}`;
    if (sku.length > 40) throw new Error(`seedAdminScenario: SKU ${sku} longer than 40`);
    await q(
      `insert into public.product_variants (id, product_id, sku, label, label_ta, price_paise, mrp_paise, low_stock_threshold, sort_order, is_active)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, p.id, sku, label, labelTa, pricePaise, mrpPaise, SCENARIO.lowThreshold, sortOrder, isActive],
    );
    if (receive > 0) {
      await q(`select * from private.receive_stock_core($1, $2, 'e2e seed receipt', 'seed:e2e3a', $3)`, [id, receive, `e2e3a-${run}-${code.toLowerCase()}`]);
    }
    return { id, productId: p.id, sku, label, labelTa, pricePaise, mrpPaise, isActive, onHand: receive, lowStockThreshold: SCENARIO.lowThreshold };
  };
  const image = async (p: SeedProduct, svg: string, alt: string, sortOrder: number, isActive: boolean): Promise<SeedImage> => {
    const id = randomUUID();
    const storagePath = `fixtures/${svg}.svg`;
    await q(
      `insert into public.product_images (id, product_id, storage_path, alt_text, width, height, sort_order, is_active)
       values ($1, $2, $3, $4, 800, 800, $5, $6)`,
      [id, p.id, storagePath, alt, sortOrder, isActive],
    );
    return { id, productId: p.id, storagePath, altText: alt, sortOrder, isActive };
  };

  // ---- categories
  const root = await category(`e2e3a-${run}`, `E2E3A ${run} Root`, null, false);
  const child = await category(`e2e3a-${run}-sub`, `E2E3A ${run} Sub`, root.id, false);
  // 11 toggles, one statement each (distinct now()), as postgres: source 'database', actor null. Ends active.
  for (let i = 0; i < SCENARIO.categoryToggles; i++) {
    await q('update public.categories set is_active = not is_active where id = $1', [child.id]);
  }
  child.isActive = true;

  // ---- products and variants
  const threeVariant = await product('three', `E2E3A ${run} Three Variant Lamp`, child.id, true, 'மூன்று விளக்கு');
  const low = await variant(threeVariant, 'LOW', '100 g', 4900, 6000, true, 3, 10, 'நூறு கிராம்');
  const out = await variant(threeVariant, 'OUT', '200 g', 8900, 9900, true, 0, 20);
  const off = await variant(threeVariant, 'OFF', '500 g', 19900, 24900, false, 50, 30);

  const noVariant = await product('novar', `E2E3A ${run} No Variant Product`, root.id, false);

  const singleVariant = await product('single', `E2E3A ${run} Single Variant Bell`, child.id, true);
  const one = await variant(singleVariant, 'ONE', 'Standard', 29900, 29900, true, 20, 10);

  const images = await product('images', `E2E3A ${run} Image Product`, child.id, true);
  const img = await variant(images, 'IMG', 'Standard', 9900, 9900, true, 10, 10);
  const activeImages = [
    await image(images, 'lamp', 'E2E lamp front view', 10, true),
    await image(images, 'diya', 'E2E diya side view', 20, true),
  ];
  const hiddenImage = await image(images, 'bowl', 'E2E bowl hidden view', 30, false);

  const eightImages = await product('eight', `E2E3A ${run} Eight Image Product`, child.id, false);
  const eight: SeedImage[] = [];
  for (let i = 0; i < 8; i++) eight.push(await image(eightImages, SVGS[i], `E2E eight image view ${i + 1}`, (i + 1) * 10, true));

  const upload = await product('upload', `E2E3A ${run} Upload Product`, child.id, false);

  const history = await product('history', `E2E3A ${run} History Product`, child.id, false);
  const hist = await variant(history, 'HIST', 'Standard', 10000, 50000, false, 0, 10);
  const historyPrices: number[] = [];
  await q(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: saId, role: 'authenticated' })]);
  for (let i = 1; i <= 19; i++) {
    const price = 10000 + i * 100;
    await q('update public.product_variants set price_paise = $2 where id = $1', [hist.id, price]);
    historyPrices.push(price);
  }
  await q(`select set_config('request.jwt.claims', '', false)`);
  hist.pricePaise = historyPrices[historyPrices.length - 1];
  // Former staff member: source app, actor with no profile (Part C §7 item 4). Written last, so newest.
  await q(
    `insert into public.audit_log (actor_id, action, entity_type, entity_id, details, created_at)
     values ($1, 'product_variant.updated', 'product_variants', $2, $3::jsonb, clock_timestamp() + interval '1 second')`,
    [
      randomUUID(),
      hist.id,
      JSON.stringify({
        changes: { price_paise: { old: hist.pricePaise, new: hist.pricePaise + 100 } },
        source: 'app',
        sku: hist.sku,
        product_id: history.id,
      }),
    ],
  );

  const prefixPair = await product('prefix', `E2E3A ${run} Prefix Pair`, child.id, false);
  const px = await variant(prefixPair, 'PX', 'Exact', 5000, 5000, true, 50, 10);
  const px1 = await variant(prefixPair, 'PX1', 'Longer', 5000, 5000, true, 0, 20);

  const ready = await product('ready', `E2E3A ${run} Ready Product`, child.id, false);
  const rdy = await variant(ready, 'RDY', 'Standard', 15000, 15000, true, 0, 10);

  const paging: SeedProduct[] = [];
  for (let i = 1; i <= SCENARIO.pagingCount; i++) {
    paging.push(await product(`paging-${String(i).padStart(2, '0')}`, `E2E3A ${run} Paging ${String(i).padStart(2, '0')}`, child.id, false));
  }

  return {
    runId: run,
    categoryId: root.id,
    saId,
    root,
    child,
    products: { threeVariant, noVariant, singleVariant, images, eightImages, upload, history, prefixPair, ready, paging },
    variants: { low, out, off, one, img, hist, px, px1, rdy },
    images: { active: activeImages, hidden: hiddenImage, eight },
    q: run,
    pagingQ: `${run} paging`,
    skuPrefix: `E2E3A-${RUN}-`,
    historyPrices,
  };
}

// ---- Expectation literals (03a plan step 10; Part A AC-14, Part B §8). Copied from the spec, never imported
// from src/ (01 rule). Step 14 puts the same strings in en.ts under adminCatalogue.*.
export const HISTORY_ACTOR = {
  /** actor_id null and details.source ≠ 'app' (service_role / database). */
  system: 'System',
  /** details.source = 'app' but no profile matches actor_id. */
  formerStaff: 'Former staff member',
} as const;

// ---- Screen copy (Part B §3–§12, AC text first). Literal copies; the builder puts the same strings in en.ts.
export const COPY = {
  titleSuffix: 'Admin · Sannidhi',
  addProduct: 'Add product',
  addVariant: 'Add variant',
  addCategory: 'Add category',
  catalogueSections: 'Catalogue sections',
  productSections: 'Product sections',
  viewOnly: 'View only. You can receive stock. Ask a store admin to change product details.',
  // §3 products list
  searchProducts: 'Search products',
  searchHelper: 'Name, Tamil name or SKU',
  category: 'Category',
  status: 'Status',
  stock: 'Stock',
  showing: (from: number, to: number, total: number, noun: 'products' | 'variants') => `Showing ${from}–${to} of ${total} ${noun}`,
  noMatch: 'No products match',
  variantsCount: (total: number, active: number) => `${total} variants (${active} active)`,
  outOfStockVariants: (n: number) => `Out of stock: ${n} variant`,
  // §4 product form
  productName: 'Product name',
  tamilName: 'Tamil name (optional)',
  slug: 'Web address name',
  description: 'Description (optional)',
  displayOrder: 'Display order',
  createProduct: 'Create product',
  saveChanges: 'Save changes',
  productCreated: "Product created. It's inactive. Add a variant to make it ready to go live.",
  changesSaved: 'Changes saved.',
  slugTakenProduct: 'Another product already uses this web address. Try adding a size or material, like brass-diya-small.',
  inactiveCategoryWarning: "This category is inactive, so the product won't show on the shop until it is activated.",
  slugLiveWarning: 'Changing this breaks links people have shared.',
  forbiddenCatalogue: "You don't have permission to change the catalogue.",
  // §5 variants
  sku: 'SKU',
  variantLabel: 'Size or weight label',
  tamilLabel: 'Tamil label (optional)',
  price: 'Price (₹)',
  mrp: 'MRP (₹)',
  weight: 'Shipping weight in grams (optional)',
  lowStockAt: 'Low-stock alert at',
  createVariant: 'Create variant',
  variantCreated: (sku: string) => `Variant ${sku} created. It's inactive.`,
  variantSaved: (sku: string) => `Variant ${sku} saved.`,
  skuTaken: (sku: string) => `Another variant already uses SKU ${sku}.`,
  skuLockedNote: "SKU can't change after stock has been received.",
  priceAboveMrp: "Price can't be more than the MRP.",
  pricePattern: 'Enter a price in rupees, like 1799 or 1799.50.',
  pricePreview: (price: string, mrp: string, pct: number) => `Customers see ${price}, MRP ${mrp} (${pct}% off).`,
  editVariant: (sku: string) => `Edit variant ${sku}`,
  receiveFor: (sku: string) => `Receive stock for ${sku}`,
  activateVariant: (sku: string) => `Activate variant ${sku}`,
  deactivateVariant: (sku: string) => `Deactivate variant ${sku}`,
  activateVariantTitle: (sku: string) => `Activate ${sku}?`,
  deactivateVariantTitle: (sku: string) => `Deactivate ${sku}?`,
  deactivateVariantBody: "Customers can't choose it any more. Its stock is kept.",
  lastVariantWarning: "This is the product's last active variant. The product will disappear from the shop.",
  auditNote: 'Price and MRP changes are recorded in the product history.',
  // §6 images
  chooseImage: 'Choose an image',
  imageHelper: 'JPEG, PNG, WebP or AVIF, up to 5 MB, at least 800 px on the longest side.',
  altText: 'Alt text',
  uploadImage: 'Upload image',
  imageAdded: 'Image added.',
  imagesCounter: (n: number) => `${n} of 8 images`,
  wrongType: 'Choose a JPEG, PNG, WebP or AVIF image.',
  tooLarge: (mb: string) => `This image is ${mb} MB. Choose one up to 5 MB.`,
  tooSmall: (w: number, h: number) => `This image is ${w} × ${h} px. Choose one at least 800 px on its longest side.`,
  altShort: 'Describe the image in at least 3 characters.',
  altLong: 'Keep alt text to 200 characters or fewer.',
  uploadFailed: "The image didn't upload. Check your connection and try again.",
  imageLimit: 'This product already has 8 images. Hide one to add another.',
  limitNote: 'You have 8 images, the most allowed. Hide one to add another.',
  imageOrderChanged: "The image order was changed by someone else. We've loaded the latest order. Try your move again.",
  // §7 activation
  categoryWarnParent: (parent: string) => `Its parent '${parent}' is inactive, so it stays hidden.`,
  liveProductsHidden: (n: number) => `${n} live ${n === 1 ? 'product' : 'products'} in this category will disappear from the shop.`,
  productActivated: (name: string) => `${name} is active. It will show on the shop within a minute.`,
  productDeactivated: (name: string) => `${name} is inactive.`,
  // §8 history
  historyIntro: 'Price, MRP and active changes for this product and its variants. Newest first.',
  // §9 conflict
  staleToken: 'This page is out of date. Reload it and try again.',
  // §10 inventory
  inventoryIntro: 'Find a variant to receive stock.',
  findVariant: 'Find a variant',
  findVariantHelper: 'SKU, product name or Tamil name',
  noVariantsMatch: (q: string) => `No variants match '${q}'. Check the SKU or try part of the product name.`,
  // §11 receive
  quantity: 'Quantity received',
  note: 'Note',
  noteHelper: "For example: supplier invoice number. Don't enter customer details.",
  reference: 'Supplier reference (optional)',
  referenceHelper: 'Invoice or delivery note number. Letters, numbers and . _ : - only.',
  review: 'Review',
  receiveTitle: (qty: number, sku: string) => `Add ${qty} to ${sku}?`,
  receiveBody: (product: string, label: string, before: number, after: number) => `${product}, ${label}. On hand goes from ${before} to ${after}.`,
  largeQuantity: "That's a large quantity. Check it before confirming.",
  addToStock: 'Add to stock',
  goBack: 'Go back',
  stockReceived: 'Stock received',
  receivedText: (qty: number, sku: string, after: number) => `${qty} added to ${sku}. On hand is now ${after}.`,
  receiveReplay: 'This receipt was already recorded. It was not counted twice.',
  receiveMore: 'Receive more for this variant',
  findAnother: 'Find another variant',
  receiveUnconfirmed: "We couldn't confirm the receipt. Try again. It won't be counted twice.",
  tryAgain: 'Try again',
  qtyMissing: 'Enter how many arrived.',
  qtyRange: 'Enter a whole number from 1 to 100,000.',
  noteShort: 'Add a note of at least 3 characters, like the invoice number.',
  noteLong: 'Keep the note to 200 characters or fewer.',
  referenceInvalid: 'Use letters, numbers and . _ : - only, up to 100 characters.',
  // §12 categories
  categoryName: 'Category name',
  parentCategory: 'Parent category',
  slugTakenCategory: 'Another category already uses this web address.',
  categoryDepth: "Sub-categories can't have their own sub-categories. Choose a top-level category.",
  hasChildren: 'This category has sub-categories, so it must stay at the top level.',
  createCategory: 'Create category',
  replaceImage: 'Replace image',
  removeImage: 'Remove image',
  categoryImageReplaced: 'Category image replaced.',
  categoryImageRemoved: 'Category image removed.',
  removeImageTitle: (name: string) => `Remove the image from ${name}?`,
  removeImageBody: 'The shop will show the category without a picture. You can add one again later.',
  hiddenParent: 'Hidden: parent inactive',
  productsCount: (n: number) => `${n} ${n === 1 ? 'product' : 'products'}`,
  activateCategory: 'Activate category',
  deactivateCategory: 'Deactivate category',
  recentChanges: 'Recent changes',
} as const;
