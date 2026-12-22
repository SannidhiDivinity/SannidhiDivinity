// 03a step 14 — copy expectations for the shared admin catalogue components (spec Part B §0, §2–§9, §13, A11Y-4,
// A11Y-5, A11Y-8, A11Y-10). Literal copies of the spec text, never imported from src/ (01 rule). Tester-owned.
// The builder puts the same strings in src/lib/i18n/messages/en.ts under adminCatalogue.* / adminInventory.*
// (key names are the builder's choice; tests/unit/i18n/messages-admin-catalogue.test.ts checks the values exist).

export const STATUS = { active: 'Active', inactive: 'Inactive' } as const;

export const VISIBILITY = {
  live: 'Live on the shop',
  product_inactive: 'Hidden: product is inactive',
  category_inactive: 'Hidden: category is inactive',
  no_active_variant: 'Hidden: no active variant',
} as const;

export const ERROR_SUMMARY = { title: (n: number) => `Fix ${n} problems to save` } as const;

export const CONFLICT = {
  heading: (entity: 'product' | 'variant' | 'category') => `Someone else changed this ${entity}`,
  saved: (actor: string, time: string) => `${actor} saved changes at ${time}, after you opened this page. Your changes are not saved yet.`,
  difference: (label: string, theirs: string, yours: string) => `${label} — theirs: ${theirs} · yours: ${yours}`,
  reload: "We've loaded the latest version. Check it, then try again.",
  loadTheirs: 'Load their version',
  saveMine: 'Save my version',
} as const;

export const SPEC_LIST = {
  legend: (n: number) => `Specification ${n}`,
  label: 'Label',
  value: 'Value',
  add: 'Add specification',
  max: 'You can add up to 20.',
  up: (n: number) => `Move specification ${n} up`,
  down: (n: number) => `Move specification ${n} down`,
  remove: (n: number) => `Remove specification ${n}`,
} as const;

export const ACTIVATION = {
  heading: 'Shop status',
  checklist: 'Ready to go live',
  activate: 'Activate product',
  deactivate: 'Deactivate product',
  blocker: 'Add and activate a variant first, then activate the product.',
  variantMet: '1 or more active variants',
  variantNotMet: 'Needs an active variant with a price',
  goToVariants: 'Go to variants',
  imageMet: '1 or more images',
  imageNotMet: "No images: the shop will show 'Image coming soon'",
  addImage: 'Add an image',
  categoryMet: (name: string) => `Category '${name}' is active`,
  categoryNotMet: (name: string) => `Category '${name}' is inactive: the product stays hidden until it's activated`,
  parentNotMet: (name: string) => `Parent category '${name}' is inactive: the product stays hidden until it's activated`,
  stockMet: 'In stock',
  stockNotMet: "No stock yet: the shop will show 'Out of stock'",
  activateTitle: (name: string) => `Activate ${name}?`,
  activateBody: 'It will appear on the shop within a minute.',
  warnNoImage: 'No images yet.',
  warnCategory: 'Its category is inactive, so it stays hidden.',
  warnNoStock: 'No stock yet.',
  confirmActivate: 'Activate',
  deactivateTitle: (name: string) => `Deactivate ${name}?`,
  deactivateBody: 'It disappears from the shop within a minute. Nothing is deleted, and you can activate it again.',
  cancel: 'Cancel',
} as const;

export const IMAGE_LIST = {
  listLabel: 'Image order',
  heading: (n: number) => `Image ${n}`,
  main: 'Main image',
  up: (n: number) => `Move image ${n} up`,
  down: (n: number) => `Move image ${n} down`,
  makeMain: (n: number) => `Make image ${n} the main image`,
  editAlt: 'Edit alt text',
  hide: 'Hide image',
  moved: (n: number, p: number) => `Image ${n} moved to position ${p}.`,
} as const;

export const AUDIT = {
  empty: 'No changes recorded yet. Price, MRP and active changes will appear here.',
  error: "We couldn't load the history. Please try again.",
  retry: 'Try again',
  changedTo: 'changed to',
  price: (sku: string) => `${sku} price:`,
  mrp: (sku: string) => `${sku} MRP:`,
  variantActivated: (sku: string) => `${sku} variant activated`,
  variantDeactivated: (sku: string) => `${sku} variant deactivated`,
  productActivated: 'Product activated',
  productDeactivated: 'Product deactivated',
} as const;

/** Part B §0, §3, §13 static strings that must exist as copy values (FR-10). */
export const SECTION_COPY = [
  'Products',
  'Categories',
  'Add product',
  'Add variant',
  'Add category',
  'Details',
  'History',
  'Shop status',
  'Ready to go live',
  'Images on the shop',
  'Hidden images',
  'Recent changes',
  'Receive stock',
  'Stock received',
  'Active',
  'Inactive',
  'Live on the shop',
  'Hidden: product is inactive',
  'Hidden: category is inactive',
  'Hidden: parent inactive',
  'Hidden: no active variant',
  'Main image',
  'Variant inactive',
  'View only. You can receive stock. Ask a store admin to change product details.',
] as const;

// ---- 03a steps 15–19: the nine screen components the builder deferred from step 14 (plan Deviations, step 14).
export const PAGE_HEADER = { backArrow: '‹' } as const;

export const SUBNAV = {
  catalogueLabel: 'Catalogue sections',
  productLabel: 'Product sections',
  products: 'Products',
  categories: 'Categories',
  details: 'Details',
  variants: (n: number) => `Variants (${n})`,
  images: (n: number) => `Images (${n})`,
  history: 'History',
} as const;

export const VIEW_ONLY = 'View only. You can receive stock. Ask a store admin to change product details.';

export const SLUG = {
  helper: (prefix: string, slug: string) => `Used in the web address: ${prefix}${slug}`,
  liveWarning: 'Changing this breaks links people have shared.',
} as const;

export const SORT_ORDER = { label: 'Display order', helper: 'Lower numbers show first.' } as const;

export const STOCK_FIGURES = {
  onHand: 'On hand',
  reserved: 'Reserved',
  available: 'Available',
  // 02 StockBadge copy (messages.catalogue.stock), reused on admin screens (Part B §2)
  in_stock: 'In stock',
  low_stock: 'Only a few left',
  out_of_stock: 'Out of stock',
} as const;

export const UNSAVED = {
  title: 'Leave without saving?',
  body: 'Your changes to this page will be lost.',
  stay: 'Stay',
  leave: 'Leave',
} as const;

export const UPLOADER = {
  choose: 'Choose an image',
  helper: 'JPEG, PNG, WebP or AVIF, up to 5 MB, at least 800 px on the longest side.',
  alt: 'Alt text',
  upload: 'Upload image',
  replace: 'Replace image',
  uploading: 'Uploading…',
  added: 'Image added.',
  wrongType: 'Choose a JPEG, PNG, WebP or AVIF image.',
  tooLarge: /This image is 6(\.0)? MB\. Choose one up to 5 MB\./,
  tooSmall: (w: number, h: number) => `This image is ${w} × ${h} px. Choose one at least 800 px on its longest side.`,
  altShort: 'Describe the image in at least 3 characters.',
  failed: "The image didn't upload. Check your connection and try again.",
  limit: 'This product already has 8 images. Hide one to add another.',
  limitNote: 'You have 8 images, the most allowed. Hide one to add another.',
} as const;
