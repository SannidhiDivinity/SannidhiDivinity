// Step 2 — message catalogue (FR-8, product principle 5: Tamil-ready).
// Contract: `export const messages = { … } as const` in src/lib/i18n/messages/en.ts, keyed by screen.
// Where an AC gives text the AC text is used; otherwise the designer copy from spec Part B.
// Later tests (unit + e2e) import these keys instead of repeating strings.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

function get(path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], messages);
}

function leaves(o: unknown, prefix = ''): Array<[string, unknown]> {
  if (o !== null && typeof o === 'object' && !Array.isArray(o)) {
    return Object.entries(o).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
  }
  if (Array.isArray(o)) return o.flatMap((v, i) => leaves(v, `${prefix}[${i}]`));
  return [[prefix, o]];
}

const EXACT: Array<[string, string]> = [
  // brand + document
  ['brand.name', 'Sannidhi'],
  ['brand.homeLinkLabel', 'Sannidhi home'],
  ['brand.tagline', 'Traditional Products · Pooja Kits · Prohithar Services'],
  ['meta.titleTemplate', '%s · Sannidhi'],
  ['common.skipToContent', 'Skip to content'],
  ['common.loading', 'Loading…'],
  ['common.comingSoon', 'Coming soon'],
  ['common.dismiss', 'Dismiss'],
  // storefront header / nav / home / footer (Part B §3, mockup patterns)
  ['header.signIn', 'Sign in'],
  ['header.menu', 'Menu'],
  ['header.closeMenu', 'Close menu'],
  ['header.mainNavLabel', 'Main'],
  ['nav.home', 'Home'],
  ['home.heroTitle', 'Everything for your pooja, in one trusted place'],
  ['home.heroCta', 'Sign in to get updates'],
  ['home.catalogueTitle', 'Our catalogue is on its way'],
  ['home.catalogueText', 'Pooja items, kits and priest booking are coming soon to Chennai.'],
  ['footer.copyright', '© 2026 Sannidhi'],
  // 404 / error (Part B §9)
  ['notFound.title', "We couldn't find that page"],
  ['notFound.text', 'It may have moved, or the link may be wrong.'],
  ['notFound.homeAction', 'Go to store home'],
  ['error.title', 'Something went wrong'],
  ['error.text', 'Please try again. If it keeps happening, contact the store.'],
  ['error.retry', 'Try again'],
  ['error.homeAction', 'Go to store home'],
  // sign-in (Part B §4; AC-4 / C5 single code message)
  ['signIn.emailHeading', 'Sign in or create an account'],
  ['signIn.emailLabel', 'Email address'],
  ['signIn.emailHelper', "We'll email you a 6-digit code and a sign-in link. No password needed."],
  ['signIn.sendCode', 'Send code'],
  ['signIn.sending', 'Sending…'],
  ['signIn.codeHeading', 'Check your email'],
  ['signIn.codeLabel', '6-digit code'],
  ['signIn.submitCode', 'Sign in'],
  ['signIn.signingIn', 'Signing in…'],
  ['signIn.resendCode', 'Resend code'],
  ['signIn.useDifferentEmail', 'Use a different email'],
  ['signIn.codeResent', 'New code sent.'],
  ['signIn.errors.invalidEmail', 'Enter an email address like name@example.com.'],
  ['signIn.errors.rateLimited', 'Too many attempts. Please wait a minute, then try again.'],
  ['signIn.errors.server', 'Something went wrong on our side. Please try again.'],
  ['signIn.errors.linkInvalid', 'That sign-in link has expired or was already used. Enter your email to get a new one.'],
  // toasts + account menu (Part B §3, §5)
  ['toast.signedIn', "You're signed in."],
  ['toast.signedOut', "You've signed out."],
  ['toast.signOutFailed', "Couldn't sign you out. Try again."],
  ['accountMenu.label', 'Account menu'],
  ['accountMenu.admin', 'Admin'],
  ['accountMenu.signOut', 'Sign out'],
  ['accountMenu.signingOut', 'Signing out…'],
  // access denied (Part B §8)
  ['accessDenied.title', "You don't have access to this page"],
  ['accessDenied.text', 'If you work at Sannidhi and need access, ask a store admin to give you a role.'],
  ['accessDenied.homeAction', 'Go to store home'],
  ['accessDenied.adminAction', 'Go to admin dashboard'],
  // admin shell (Part B §6; C2)
  ['admin.navLabel', 'Admin'],
  ['admin.backToStore', 'Back to store'],
  ['admin.dashboardEmpty', 'Tools for your role will appear here as they are built.'],
  ['admin.sections.dashboard', 'Dashboard'],
  ['admin.sections.staff', 'Staff & roles'],
  ['admin.sections.catalogue', 'Catalogue'],
  ['admin.sections.inventory', 'Inventory'],
  ['admin.sections.kits', 'Poojas & kits'],
  ['admin.sections.orders', 'Orders'],
  ['admin.sections.bookings', 'Priest bookings'],
  // staff & roles (Part B §7; AC-17 text; C3)
  ['staff.title', 'Staff & roles'],
  ['staff.emailLabel', "Staff member's email"],
  ['staff.roleLabel', 'Role'],
  ['staff.grant', 'Grant role'],
  ['staff.currentStaff', 'Current staff'],
  ['staff.revoke', 'Revoke'],
  ['staff.confirmRevoke', 'Revoke role'],
  ['staff.cancel', 'Cancel'],
  ['staff.revokeBody', 'They will lose access to these admin sections immediately.'],
  ['staff.selfRevoke', 'You are revoking your own access.'],
  ['staff.reasonLabel', 'Reason (required)'],
  ['staff.reasonHelper', 'Saved in the audit log.'],
  ['staff.roles.store_admin', 'Store admin'],
  ['staff.roles.inventory_operator', 'Inventory operator'],
  ['staff.roles.fulfilment_operator', 'Fulfilment operator'],
  ['staff.roles.priest_coordinator', 'Priest coordinator'],
  ['staff.roles.prohithar', 'Prohithar (priest)'],
  ['staff.errors.invalidEmail', 'Enter an email address like name@example.com.'],
  ['staff.errors.userNotFound', 'No account with that email. Ask them to sign in once first.'],
  ['staff.errors.chooseRole', 'Choose a role.'],
  ['staff.errors.reasonTooShort', 'Enter a reason of at least 5 characters.'],
  ['staff.errors.server', "Couldn't save the change. Nothing was changed. Try again."],
];

describe('FR-8 message catalogue (en.ts)', () => {
  it.each(EXACT)('FR-8 messages.%s', (path, expected) => {
    expect(get(path)).toBe(expected);
  });

  it('AC-4 one message for a wrong or expired code (C5)', () => {
    expect(get('signIn.errors.codeInvalid')).toMatch(/^That code is wrong or has expired\.?$/);
  });

  it('AC-21 last store admin text exists for the staff page', () => {
    expect(String(get('staff.errors.lastAdmin'))).toMatch(/^Last store admin/);
  });

  // Step 14 — Staff & roles copy (Part B §7; C4). Formatters take (role label, email) unless noted.
  it('Part B §7 staff.granted / staff.revoked toast text', () => {
    const granted = get('staff.granted') as (r: string, e: string) => string;
    const revoked = get('staff.revoked') as (r: string, e: string) => string;
    expect(granted('Inventory operator', 'x@example.test')).toBe('Granted Inventory operator to x@example.test.');
    expect(revoked('Store admin', 'x@example.test')).toBe('Revoked Store admin from x@example.test.');
  });

  it('C4 staff.alreadyHolds(email, role label) is an info note with the right article', () => {
    const f = get('staff.alreadyHolds') as (e: string, r: string) => string;
    expect(f('x@example.test', 'Inventory operator')).toBe('x@example.test is already an Inventory operator.');
    expect(f('x@example.test', 'Store admin')).toBe('x@example.test is already a Store admin.');
    expect(f('x@example.test', 'Fulfilment operator')).toBe('x@example.test is already a Fulfilment operator.');
    expect(f('x@example.test', 'Prohithar (priest)')).toBe('x@example.test is already a Prohithar (priest).');
  });

  it('Part B §7 revoke dialog title and per-row Revoke button name', () => {
    const title = get('staff.revokeTitle') as (r: string, e: string) => string;
    const label = get('staff.revokeLabel') as (r: string, e: string) => string;
    expect(title('Store admin', 'x@example.test')).toBe('Revoke Store admin from x@example.test?');
    expect(label('Store admin', 'x@example.test')).toBe('Revoke Store admin from x@example.test');
  });

  it('Part B §7 "Current staff (N)" heading, only-staff note and audit heading', () => {
    const count = get('staff.currentStaffCount') as (n: number) => string;
    expect(count(3)).toBe('Current staff (3)');
    expect(get('staff.onlyStaff')).toBe("You're the only staff member. Grant a role to add someone.");
    expect(typeof get('staff.auditTitle')).toBe('string');
    expect(String(get('staff.auditTitle')).length).toBeGreaterThan(0);
  });

  it('FR-8 admin.sections.priests has a label (C2)', () => {
    expect(typeof get('admin.sections.priests')).toBe('string');
    expect(String(get('admin.sections.priests')).length).toBeGreaterThan(0);
  });

  it('FR-8 every leaf is a non-empty, trimmed string or a formatter function', () => {
    const bad = leaves(messages).filter(
      ([, v]) => !(typeof v === 'function' || (typeof v === 'string' && v.length > 0 && v === v.trim())),
    );
    expect(bad).toEqual([]);
  });

  it('FR-8 voice: no exclamation marks, and the brand is never misspelt "Sanidhi"', () => {
    const strings = leaves(messages).filter(([, v]) => typeof v === 'string') as Array<[string, string]>;
    expect(strings.filter(([, v]) => v.includes('!'))).toEqual([]);
    expect(strings.filter(([, v]) => /\bSanidhi\b/.test(v))).toEqual([]);
  });

  it('FR-8 customer-visible copy is not hard-coded in components or pages', () => {
    const catalogue = join(ROOT, 'src/lib/i18n');
    const files: string[] = [];
    const walk = (dir: string) => {
      if (!existsSync(dir)) return;
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
          if (p !== catalogue) walk(p);
        } else if (/\.tsx?$/.test(name)) files.push(p);
      }
    };
    walk(join(ROOT, 'src'));
    const longStrings = (leaves(messages).filter(([, v]) => typeof v === 'string') as Array<[string, string]>)
      .map(([, v]) => v)
      .filter((v) => v.length >= 12 && !v.includes('%s'));
    const offenders: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const s of longStrings) if (text.includes(s)) offenders.push(`${relative(ROOT, file)}: "${s}"`);
    }
    expect(offenders).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------
// 02-catalogue-inventory step 9 — `catalogue.*` copy (spec Part B §3–§7, AC text first, plan "Copy" line, C2, C4,
// C9, R1, R2). New keys only; nothing above changes (home.catalogueTitle stays for the 01 smoke test).
// Strings are trimmed (the "every leaf trimmed" rule above), so "From " is stored as "From" and the component
// adds the space. Formatters return the exact text below; plurals never concatenate ("1 product").
// Keys under catalogue.stock and catalogue.sort.options are the StockStatus / CATALOGUE_SORTS values, so
// components index them directly.
// ---------------------------------------------------------------------------------------------------------
const CATALOGUE_EXACT: Array<[string, string]> = [
  // section titles and links (Part B §3, §7; C9)
  ['catalogue.shopByCategory', 'Shop by Category'],
  ['catalogue.newArrivals', 'New arrivals'],
  ['catalogue.allProducts', 'All products'],
  ['catalogue.shopProducts', 'Shop products'],
  ['catalogue.viewAll', 'View all'],
  ['catalogue.viewAllProducts', 'View all products'],
  ['catalogue.browseByCategory', 'Browse by category'],
  ['catalogue.breadcrumb.label', 'Breadcrumb'],
  ['catalogue.breadcrumb.home', 'Home'],
  ['catalogue.breadcrumb.shop', 'Shop'],
  ['catalogue.rail.previous', 'Previous categories'],
  ['catalogue.rail.next', 'Next categories'],
  // header search (Part B §2 SearchBox; AC-9 text)
  ['catalogue.search.label', 'Search products'],
  ['catalogue.search.placeholder', 'Search for pooja items'],
  ['catalogue.search.submit', 'Search'],
  ['catalogue.search.tooShort', 'Type at least 2 characters.'],
  ['catalogue.search.noResultsText', 'Check the spelling, or try a simpler word like "diya" or "camphor".'],
  ['catalogue.search.errorTitle', "Search isn't working just now"],
  ['catalogue.search.errorText', 'Please try again, or browse by category.'],
  // filters (Part B §2 FilterPanel / FilterDrawer / ActiveFilterChips; R2 presets)
  ['catalogue.filters.title', 'Filters'],
  ['catalogue.filters.close', 'Close filters'],
  ['catalogue.filters.clearAll', 'Clear all'],
  ['catalogue.filters.clearAllFilters', 'Clear all filters'],
  ['catalogue.filters.apply', 'Apply'],
  ['catalogue.filters.category', 'Category'],
  ['catalogue.filters.price', 'Price'],
  ['catalogue.filters.minPrice', 'Min price (₹)'],
  ['catalogue.filters.maxPrice', 'Max price (₹)'],
  ['catalogue.filters.availability', 'Availability'],
  ['catalogue.filters.inStockOnly', 'In stock only'],
  ['catalogue.filters.presets.under100', 'Under ₹100'],
  ['catalogue.filters.presets.from100To500', '₹100–₹500'],
  ['catalogue.filters.presets.from500To2000', '₹500–₹2,000'],
  ['catalogue.filters.presets.over2000', 'Over ₹2,000'],
  ['catalogue.filters.errors.minAboveMax', 'Enter a minimum price lower than the maximum.'],
  ['catalogue.filters.errors.wholeRupees', 'Enter a price in whole rupees, like 500.'],
  // sort (Part B §2 SortSelect, §6 "Best match")
  ['catalogue.sort.label', 'Sort by'],
  ['catalogue.sort.submit', 'Sort'],
  ['catalogue.sort.options.popular', 'Popularity'],
  ['catalogue.sort.options.relevance', 'Best match'],
  ['catalogue.sort.options.price_asc', 'Price: low to high'],
  ['catalogue.sort.options.price_desc', 'Price: high to low'],
  ['catalogue.sort.options.newest', 'Newest'],
  // pagination (Part B §2)
  ['catalogue.pagination.label', 'Pagination'],
  ['catalogue.pagination.previous', 'Previous'],
  ['catalogue.pagination.next', 'Next'],
  // stock (A11Y-8: text, never a number)
  ['catalogue.stock.in_stock', 'In stock'],
  ['catalogue.stock.low_stock', 'Only a few left'],
  ['catalogue.stock.out_of_stock', 'Out of stock'],
  // price (A11Y-9; R1)
  ['catalogue.price.from', 'From'],
  ['catalogue.price.mrp', 'MRP'],
  ['catalogue.price.taxInclusive', 'Inclusive of all taxes'],
  // product page (Part B §5)
  ['catalogue.product.specifications', 'Specifications'],
  ['catalogue.product.galleryLabel', 'Product images'],
  ['catalogue.product.previousImage', 'Previous image'],
  ['catalogue.product.nextImage', 'Next image'],
  ['catalogue.product.imageComingSoon', 'Image coming soon'],
  ['catalogue.product.readMore', 'Read more'],
  ['catalogue.product.readLess', 'Read less'],
  ['catalogue.product.chooseOption', 'Choose an option'],
  ['catalogue.product.optionOutOfStock', 'This option is out of stock. Try another option or check back soon.'],
  ['catalogue.product.anotherOptionAvailable', 'Another option is available above.'],
  ['catalogue.product.productOutOfStock', 'Out of stock right now. Check back soon.'],
  ['catalogue.product.errorTitle', "We couldn't load this product"],
  // home (Part B §3)
  ['catalogue.home.newArrivalsEmptyTitle', 'New products are on their way'],
  ['catalogue.home.newArrivalsEmptyText', 'Check back soon.'],
  ['catalogue.home.loadError', "We couldn't load the catalogue just now. Please refresh the page."],
  // listing states (Part B §4; C5)
  ['catalogue.listing.emptyCategoryText', "We're adding products here soon. Browse other categories."],
  ['catalogue.listing.browseAll', 'Browse all products'],
  ['catalogue.listing.noMatchTitle', 'No products match these filters'],
  ['catalogue.listing.noMatchText', 'Try removing a filter or widening the price range.'],
  ['catalogue.listing.errorTitle', "We couldn't load these products"],
  ['catalogue.listing.errorText', 'Please try again.'],
];

describe('02 catalogue.* copy (Part B §7)', () => {
  it.each(CATALOGUE_EXACT)('FR-10 messages.%s', (path, expected) => {
    expect(get(path)).toBe(expected);
  });

  it('C5 a page past the last has a title and a "page 1" link label', () => {
    for (const k of ['catalogue.listing.pastLastTitle', 'catalogue.listing.firstPage']) {
      expect(typeof get(k), k).toBe('string');
      expect(String(get(k)).length, k).toBeGreaterThan(0);
    }
  });

  it('A11Y-8 catalogue.stock has exactly the three statuses', () => {
    expect(Object.keys(get('catalogue.stock') as object).sort()).toEqual(['in_stock', 'low_stock', 'out_of_stock']);
  });

  it('AC-5 catalogue.sort.options has exactly the five sorts', () => {
    expect(Object.keys(get('catalogue.sort.options') as object).sort()).toEqual(['newest', 'popular', 'price_asc', 'price_desc', 'relevance']);
  });

  type F1 = (a: number | string) => string;
  type F2 = (a: number | string, b: number | string) => string;
  type F3 = (a: number | string, b: number | string, c: number | string) => string;

  it('AC-3 catalogue.productCount(n): "1 product", "32 products", "0 products"', () => {
    const f = get('catalogue.productCount') as F1;
    expect(f(1)).toBe('1 product');
    expect(f(32)).toBe('32 products');
    expect(f(0)).toBe('0 products');
  });

  it('A11Y-4 catalogue.filters.withCount(n) and showProducts(n)', () => {
    expect((get('catalogue.filters.withCount') as F1)(2)).toBe('Filters (2)');
    const show = get('catalogue.filters.showProducts') as F1;
    expect(show(32)).toBe('Show 32 products');
    expect(show(1)).toBe('Show 1 product');
  });

  it('A11Y-5 catalogue.filters.removeFilter(name) chip button name', () => {
    expect((get('catalogue.filters.removeFilter') as F1)('Lamps & Diyas')).toBe('Remove filter: Lamps & Diyas');
  });

  it('C4 catalogue.filters.facetLabel(name, n) facet link name', () => {
    expect((get('catalogue.filters.facetLabel') as F2)('Lamps & Diyas', 18)).toBe('Lamps & Diyas (18)');
  });

  it('A11Y-12 catalogue.pagination.pageOf and showing', () => {
    expect((get('catalogue.pagination.pageOf') as F2)(2, 12)).toBe('Page 2 of 12');
    expect((get('catalogue.pagination.showing') as F3)(25, 48, 132)).toBe('Showing 25–48 of 132 products');
  });

  it('A11Y-10 catalogue.product.showImage and imageOf', () => {
    expect((get('catalogue.product.showImage') as F2)(2, 3)).toBe('Show image 2 of 3');
    expect((get('catalogue.product.imageOf') as F2)(2, 3)).toBe('Image 2 of 3');
  });

  it('A11Y-9 catalogue.price.percentOff(n)', () => {
    expect((get('catalogue.price.percentOff') as F1)(18)).toBe('(18% off)');
  });

  it('AC-10 catalogue.product.sku(sku)', () => {
    expect((get('catalogue.product.sku') as F1)('LMP-KUTHU-12IN')).toBe('SKU: LMP-KUTHU-12IN');
  });

  it('A11Y-6 catalogue.product.variantSelected(option, price, stock)', () => {
    expect((get('catalogue.product.variantSelected') as F3)('12 inch', '₹1,799', 'In stock')).toBe('12 inch selected. ₹1,799. In stock.');
  });

  it('C2 catalogue.search.resultsTitle, documentTitle and noResultsTitle', () => {
    expect((get('catalogue.search.resultsTitle') as F1)('kuthu vilaku')).toBe('Results for "kuthu vilaku"');
    // with meta.titleTemplate this becomes '"kuthu vilaku" search · Sannidhi'
    expect((get('catalogue.search.documentTitle') as F1)('kuthu vilaku')).toBe('"kuthu vilaku" search');
    expect((get('catalogue.search.noResultsTitle') as F1)('xyz')).toBe('No results for "xyz"');
  });

  it('Part B §4 catalogue.listing.emptyCategoryTitle(name)', () => {
    expect((get('catalogue.listing.emptyCategoryTitle') as F1)('Pooja Gifts')).toBe('Nothing in Pooja Gifts yet');
  });
});
