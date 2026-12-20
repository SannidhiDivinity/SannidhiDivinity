// AC-10, AC-11, AC-12 — role × protected-route matrix: 8 admin pages × 7 principals + 3 staff-roles API
// operations × 7 principals = 77 cases, one test each, from the literal table in e2e/helpers/role-matrix.ts.
// Read-only: no grant, revoke or audit row (API probes are designed to stop before any write), so this runs
// on hosted dev/staging with the fixed fixture users. Desktop project only (access is viewport-independent);
// the 360 px nav check lives in e2e/admin/admin-shell.spec.ts.
// The 21 API cases need the step 13 routes.
import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { FIXTURE_USERS, localPart, PRINCIPALS, type Principal } from '../../tests/fixtures/users';
import { stateFor } from '../helpers/auth';
import {
  allowedPaths,
  API_PROBES,
  apiCases,
  EXPECTED_CASE_COUNT,
  PAGE_ROWS,
  pageCases,
  SECTION_OF,
} from '../helpers/role-matrix';

const sectionLabel = (path: string) => messages.admin.sections[SECTION_OF[path]];

function desktopOnly() {
  test.skip(test.info().project.name !== 'desktop', 'role × route access is viewport-independent; runs on desktop');
}

/** Section labels listed in the Admin nav (each item's accessible name starts with its label). */
async function navSections(page: Page): Promise<string[]> {
  const nav = page.getByRole('navigation', { name: messages.admin.navLabel });
  await expect(nav).toBeVisible();
  const names = (await nav.getByRole('link').allInnerTexts()).map((n) => n.trim());
  return Object.keys(SECTION_OF).filter((p) => names.some((n) => n === sectionLabel(p) || n.startsWith(`${sectionLabel(p)}\n`) || n.startsWith(`${sectionLabel(p)} `)));
}

test('AC-12 the matrix has 77 cases: every page and API op × every principal', () => {
  const pages = pageCases();
  const apis = apiCases();
  expect(pages.length + apis.length).toBe(EXPECTED_CASE_COUNT);
  expect(new Set(pages.map((c) => c.path)).size).toBe(PAGE_ROWS.length);
  expect(PAGE_ROWS.map(([p]) => p).sort()).toEqual(Object.keys(SECTION_OF).sort());
  for (const principal of PRINCIPALS) {
    expect(pages.filter((c) => c.principal === principal)).toHaveLength(8);
    expect(apis.filter((c) => c.principal === principal)).toHaveLength(3);
  }
});

for (const principal of PRINCIPALS) {
  test.describe(`as ${principal}`, () => {
    test.use({ storageState: stateFor(principal) });

    for (const c of pageCases().filter((x) => x.principal === principal)) {
      const label = c.expect === 'allow' ? '200' : c.expect === 'deny' ? '403 Access denied' : '307 → /sign-in';
      test(`AC-12 ${c.path} as ${principal} → ${label}`, async ({ page }) => {
        desktopOnly();
        if (c.expect === 'sign-in') {
          // AC-10: anon pages redirect with the path as next.
          const res = await page.request.get(c.path, { maxRedirects: 0 });
          expect(res.status()).toBe(307);
          const to = new URL(res.headers()['location'], 'http://placeholder.test');
          expect(to.pathname + to.search).toBe(`/sign-in?next=${encodeURIComponent(c.path)}`);
          return;
        }

        const res = await page.goto(c.path);
        const h1 = page.getByRole('heading', { level: 1 });
        if (c.expect === 'allow') {
          expect(res?.status()).toBe(200);
          if (c.path === '/admin') {
            await expect(h1).toContainText(localPart(FIXTURE_USERS[principal as Exclude<Principal, 'anon'>].email));
          } else {
            await expect(h1).toHaveText(sectionLabel(c.path));
          }
          // AC-12: the Admin nav lists exactly the allowed sections.
          expect((await navSections(page)).sort()).toEqual(allowedPaths(principal).sort());
          return;
        }

        // deny (AC-11 / AC-12): 403 Access denied, no section content.
        expect(res?.status()).toBe(403);
        await expect(h1).toHaveText(messages.accessDenied.title);
        await expect(page.getByRole('heading', { name: sectionLabel(c.path), exact: true })).toHaveCount(0);
        await expect(page).toHaveTitle(`${messages.accessDenied.metaTitle} · Sannidhi`);
        if (principal === 'customer') {
          await expect(page.getByRole('navigation', { name: messages.admin.navLabel })).toHaveCount(0);
        }
      });
    }

    for (const c of apiCases().filter((x) => x.principal === principal)) {
      const probe = API_PROBES[c.op];
      const label =
        c.expect === 'allow' ? `${probe.allowStatus} (passes the role check)` : c.expect === 'forbidden' ? '403 FORBIDDEN' : '401 UNAUTHENTICATED';
      test(`AC-12 ${c.op} as ${principal} → ${label}`, async ({ page, baseURL }) => {
        desktopOnly();
        const res = await page.request.fetch(probe.path, {
          method: probe.method,
          data: probe.body,
          headers: { origin: new URL(baseURL!).origin, 'content-type': 'application/json' },
          maxRedirects: 0,
        });
        const body = (await res.json().catch(() => null)) as { data?: unknown; error?: { code?: string } } | null;
        if (c.expect === 'allow') {
          expect(res.status()).toBe(probe.allowStatus);
          if (probe.allowCode) expect(body?.error?.code).toBe(probe.allowCode);
          else expect(Array.isArray(body?.data)).toBe(true);
        } else if (c.expect === 'forbidden') {
          expect(res.status()).toBe(403);
          expect(body?.error?.code).toBe('FORBIDDEN');
        } else {
          expect(res.status()).toBe(401);
          expect(body?.error?.code).toBe('UNAUTHENTICATED');
        }
      });
    }
  });
}
