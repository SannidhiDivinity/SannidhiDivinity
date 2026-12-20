// Smoke suite (spec Part C §3) — read-only, prod-safe: no sign-in, no fixture users, no service-role
// key, GET only. Every test carries the @smoke tag.
// Step 4 covers items 1, 5 and 6 for `/`. Step 11 adds `/sign-in` to SMOKE_PAGES and item 3 (anon /admin
// redirect, /sign-in step 1 rendered without submitting); step 15 adds item 2 (health, AC-35 EXPECTED_SHA)
// and item 4 (NFR-S4 security headers, nonce on inline scripts).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';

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
    await expect(page.getByRole('heading', { level: 2, name: messages.home.catalogueTitle })).toBeVisible();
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
      expect(h['strict-transport-security']).toBe('max-age=63072000; includeSubDomains; preload');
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
