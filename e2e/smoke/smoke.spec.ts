// Smoke suite (spec Part C §3) — read-only, prod-safe: no sign-in, no fixture users, no service-role
// key, GET only. Every test carries the @smoke tag.
// Step 4 covers items 1, 5 and 6 for `/`. Step 11 adds `/sign-in` to SMOKE_PAGES and item 3 (anon /admin
// redirect, /sign-in step 1 rendered without submitting); step 15 adds item 2 (health, AC-35 EXPECTED_SHA)
// and item 4 (NFR-S4 security headers, nonce on inline scripts).
// 02 step 13 adds the storefront catalogue smoke set at the end of the file. Prod has no fixture catalogue, so
// it never imports tests/fixtures/catalogue.ts (enforced by tests/unit/ci/smoke-tags.test.ts): a product is
// picked from the live GET /api/v1/catalogue/products, and the test skips when the catalogue is empty.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { API, CACHE, STOCK_FIELD, c, expectOneH1, expectOutOfScopeAbsent, randomSlug } from '../helpers/catalogue';

const SMOKE = { tag: '@smoke' };
const SMOKE_PAGES = ['/', '/sign-in'];
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

async function collectProblems(page: Page) {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
  // Any failed request (missing favicon, font, chunk) counts; the app loads nothing third-party.
  page.on('response', (res) => {
    if (res.status() >= 400) problems.push(`HTTP ${res.status()} ${res.url()}`);
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  return problems;
}

test.describe('smoke', () => {
  test('AC-34 / returns 200 and shows the Sannidhi brand and the hero heading', SMOKE, async ({ page }) => {
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('link', { name: messages.brand.homeLinkLabel })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: messages.home.heroTitle })).toBeVisible();
    // Changed with Raja's approval (02 plan, 2026-12-21): the 01 "Our catalogue is on its way" placeholder is
    // replaced by the 02 home sections. Prod-safe: an empty catalogue shows the New arrivals empty state instead.
    await expect(
      page
        .getByRole('heading', { level: 2, name: messages.catalogue.newArrivals })
        .or(page.getByRole('heading', { name: messages.catalogue.home.newArrivalsEmptyTitle })),
    ).toBeVisible();
    await expect(page.getByText(messages.catalogue.home.loadError)).toHaveCount(0);
    await expect(page).toHaveTitle(/ · Sannidhi$/);
  });

  for (const path of SMOKE_PAGES) {
    test(`AC-34 ${path} loads with no console errors, page errors, failed requests or CSP violations`, SMOKE, async ({ page }) => {
      const problems = await collectProblems(page);
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(problems).toEqual([]);
    });

    test(`AC-37 ${path} has no serious or critical axe violations`, SMOKE, async ({ page }) => {
      await page.goto(path);
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      const blocking = results.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      expect(blocking).toEqual([]);
    });
  }

  test('AC-34 /admin as anon redirects to /sign-in?next=%2Fadmin', SMOKE, async ({ request }) => {
    const res = await request.get('/admin', { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    const to = new URL(res.headers()['location'], 'http://placeholder.test');
    expect(to.pathname + to.search).toBe('/sign-in?next=%2Fadmin');
  });

  test('AC-34 /sign-in renders step 1 (nothing is submitted)', SMOKE, async ({ page }) => {
    const res = await page.goto('/sign-in?next=%2Fadmin');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: messages.signIn.emailHeading })).toBeVisible();
    await expect(page.getByLabel(messages.signIn.emailLabel, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: messages.signIn.sendCode })).toBeVisible();
    await expect(page).toHaveTitle(`${messages.signIn.metaTitle} · Sannidhi`);
  });

  // ---------- Step 15: item 2 (health) and item 4 (security headers) ----------
  test('AC-34 /api/v1/health → 200 { status: "ok", db: "ok", version }, not cacheable', SMOKE, async ({ request }) => {
    const res = await request.get('/api/v1/health');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { status?: string; db?: string; version?: string };
    expect(body.status).toBe('ok');
    expect(body.db).toBe('ok');
    expect(typeof body.version).toBe('string');
    expect(body.version!.length).toBeGreaterThan(0);
    expect(res.headers()['cache-control'] ?? '').toMatch(/no-store/);
  });

  test('AC-35 /api/v1/health reports the deployed commit when EXPECTED_SHA is set', SMOKE, async ({ request }) => {
    const expected = process.env.EXPECTED_SHA;
    test.skip(!expected, 'EXPECTED_SHA is set by regression/release runs against a deployment');
    const body = (await (await request.get('/api/v1/health')).json()) as { version?: string };
    expect(body.version).toBe(expected);
  });

  for (const path of SMOKE_PAGES) {
    test(`AC-34 / NFR-S4 ${path} sends the security headers and a nonce CSP`, SMOKE, async ({ request }) => {
      const res = await request.get(path);
      expect(res.status()).toBe(200);
      const h = res.headers();
      const csp = h['content-security-policy'] ?? '';
      expect(csp).toMatch(/script-src [^;]*'nonce-[A-Za-z0-9+/=_-]{16,}'/);
      expect(csp).toContain("'strict-dynamic'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("base-uri 'self'");
      expect(csp).toContain("form-action 'self'");
      expect(csp).not.toContain('unsafe-eval'); // production build (next start / Vercel)
      expect(h['strict-transport-security']).toBe('max-age=63072000; includeSubDomains');
      expect(h['x-content-type-options']).toBe('nosniff');
      expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(h['x-frame-options']).toBe('DENY');
      const pp = h['permissions-policy'] ?? '';
      for (const f of ['camera=()', 'microphone=()', 'geolocation=()', 'payment=()']) expect(pp).toContain(f);
    });

    test(`NFR-S4 ${path}: a fresh nonce per response, carried by every inline script`, SMOKE, async ({ page, request }) => {
      const nonceOf = (csp: string | undefined) => /'nonce-([^']+)'/.exec(csp ?? '')?.[1];
      const res = await page.goto(path);
      const nonce = nonceOf(res?.headers()['content-security-policy']);
      expect(nonce, 'CSP nonce').toBeTruthy();
      const other = nonceOf((await request.get(path)).headers()['content-security-policy']);
      expect(other).not.toBe(nonce);
      // Browsers hide the nonce attribute from getAttribute(); the IDL property keeps it.
      const inline = await page.evaluate(() =>
        Array.from(document.querySelectorAll('script:not([src])')).map((s) => (s as HTMLScriptElement).nonce),
      );
      expect(inline.length).toBeGreaterThan(0);
      expect(inline.filter((n) => n !== nonce)).toEqual([]);
    });
  }
});

// ---------- 02 step 13: storefront catalogue (fixture-independent, GET only) ----------
type LiveCard = { slug: string; name: string };
type LiveList = { data: LiveCard[]; meta: { total: number } };

/** A product from the live catalogue (whatever the target holds), or null when it is empty. */
async function liveProduct(request: import('@playwright/test').APIRequestContext): Promise<LiveCard | null> {
  const res = await request.get(`${API}/products?pageSize=1`);
  expect(res.status()).toBe(200);
  const body = (await res.json()) as LiveList;
  return body.data[0] ?? null;
}

async function axeZero(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test.describe('smoke: storefront catalogue', () => {
  test('AC-3 /shop returns 200 with one h1 "All products" and the title "All products · Sannidhi"', SMOKE, async ({ page }) => {
    const res = await page.goto('/shop');
    expect(res?.status()).toBe(200);
    await expectOneH1(page, c.allProducts);
    await expect(page).toHaveTitle(`${c.allProducts} · Sannidhi`);
  });

  test('AC-10 a live product page returns 200 with its name as the only h1 and "<name> · Sannidhi"', SMOKE, async ({ page, request }) => {
    const product = await liveProduct(request);
    test.skip(!product, 'the target catalogue has no visible products');
    const res = await page.goto(`/products/${product!.slug}`);
    expect(res?.status()).toBe(200);
    await expectOneH1(page, product!.name);
    await expect(page).toHaveTitle(`${product!.name} · Sannidhi`);
  });

  test('AC-1 home rail tiles (when any) link to /shop/<slug> pages that load', SMOKE, async ({ page, request }) => {
    await page.goto('/');
    const rail = page.getByRole('region', { name: c.shopByCategory });
    const hrefs = (await rail.count()) ? await rail.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? '')) : [];
    for (const href of hrefs.filter((h) => h.startsWith('/shop/')).slice(0, 2)) {
      expect(href).toMatch(/^\/shop\/[a-z0-9]+(-[a-z0-9]+)*$/);
      expect((await request.get(href)).status(), href).toBe(200);
    }
  });

  for (const path of ['/', '/shop']) {
    test(`A11Y-1 ${path} has no axe violations`, SMOKE, async ({ page }) => {
      await page.goto(path);
      await axeZero(page);
    });

    test(`A11Y-17 ${path} renders no Add to cart, cart, wishlist, quantity or rating`, SMOKE, async ({ page }) => {
      await page.goto(path);
      await expectOutOfScopeAbsent(page);
    });

    test(`AC-13 / A11Y-8 ${path} HTML carries no stock numbers`, SMOKE, async ({ request }) => {
      const res = await request.get(path);
      expect(res.status()).toBe(200);
      expect(await res.text()).not.toMatch(STOCK_FIELD);
    });
  }

  test('A11Y-1 a live product page has no axe violations', SMOKE, async ({ page, request }) => {
    const product = await liveProduct(request);
    test.skip(!product, 'the target catalogue has no visible products');
    await page.goto(`/products/${product!.slug}`);
    await axeZero(page);
  });

  test('A11Y-17 a live product page renders no Add to cart, cart, wishlist, quantity or rating', SMOKE, async ({ page, request }) => {
    const product = await liveProduct(request);
    test.skip(!product, 'the target catalogue has no visible products');
    await page.goto(`/products/${product!.slug}`);
    await expectOutOfScopeAbsent(page);
  });

  test('AC-13 / A11Y-8 a live product page and its API JSON carry no stock numbers', SMOKE, async ({ request }) => {
    const product = await liveProduct(request);
    test.skip(!product, 'the target catalogue has no visible products');
    const html = await request.get(`/products/${product!.slug}`);
    expect(html.status()).toBe(200);
    expect(await html.text()).not.toMatch(STOCK_FIELD);
    for (const url of [`${API}/products/${product!.slug}`, `${API}/products?pageSize=24`, `${API}/categories`]) {
      expect(await (await request.get(url)).text(), url).not.toMatch(STOCK_FIELD);
    }
  });

  test('AC-7 an unknown /shop/<slug> returns 404', SMOKE, async ({ request }) => {
    expect((await request.get(`/shop/${randomSlug('zz-missing')}`)).status()).toBe(404);
  });

  test('AC-12 an unknown /products/<slug> returns 404', SMOKE, async ({ request }) => {
    expect((await request.get(`/products/${randomSlug('zz-missing')}`)).status()).toBe(404);
  });

  test('AC-14 GET /api/v1/catalogue/categories: { data: [] } shape, CDN-cacheable', SMOKE, async ({ request }) => {
    const res = await request.get(`${API}/categories`);
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toBe(CACHE);
    const body = (await res.json()) as { data: Record<string, unknown>[] };
    expect(Array.isArray(body.data)).toBe(true);
    for (const cat of body.data) {
      expect(Object.keys(cat).sort()).toEqual(['children', 'id', 'imageUrl', 'name', 'nameTa', 'productCount', 'slug']);
    }
  });

  test('AC-14 GET /api/v1/catalogue/products: { data, meta } shape, CDN-cacheable', SMOKE, async ({ request }) => {
    const res = await request.get(`${API}/products`);
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toBe(CACHE);
    const body = (await res.json()) as { data: Record<string, unknown>[]; meta: Record<string, unknown> };
    expect(Object.keys(body.meta).sort()).toEqual(['facets', 'page', 'pageSize', 'total', 'totalPages']);
    for (const p of body.data) {
      expect(Object.keys(p).sort()).toEqual(['category', 'discountPercent', 'id', 'image', 'mrpPaise', 'name', 'nameTa', 'pricePaise', 'slug', 'stockStatus', 'variantCount']);
    }
  });

  test('AC-14 GET /api/v1/catalogue/products/{slug} for a live product: detail shape, CDN-cacheable', SMOKE, async ({ request }) => {
    const product = await liveProduct(request);
    test.skip(!product, 'the target catalogue has no visible products');
    const res = await request.get(`${API}/products/${product!.slug}`);
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toBe(CACHE);
    const body = (await res.json()) as { data: Record<string, unknown> };
    expect(Object.keys(body.data).sort()).toEqual(['breadcrumb', 'defaultVariantId', 'description', 'id', 'images', 'name', 'nameTa', 'slug', 'specifications', 'variants']);
  });

  test('AC-15 GET /api/v1/catalogue/products?q=a → 400 VALIDATION_FAILED, not cached', SMOKE, async ({ request }) => {
    const res = await request.get(`${API}/products?q=a`);
    expect(res.status()).toBe(400);
    expect(res.headers()['cache-control'] ?? '').toMatch(/no-store/);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('VALIDATION_FAILED');
  });
});
