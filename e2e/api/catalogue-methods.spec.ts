// Public catalogue API method guard (02 plan step 11): AC-15 non-GET → 405.
// Untagged and hosted-safe: the three routes export only GET, so these requests (sent with no body) are refused
// by Next before any handler runs and write nothing. Kept out of any @smoke file (01 rule: a file holding @smoke
// tests sends no non-GET request). The method is passed as a variable on purpose: these are not admin writes.
import { expect, test } from '@playwright/test';

const PATHS = ['/api/v1/catalogue/categories', '/api/v1/catalogue/products', '/api/v1/catalogue/products/brass-kuthu-vilakku'];
const METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'] as const;

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'desktop', 'API behaviour is viewport-independent; runs once, on desktop');
});

for (const path of PATHS) {
  test(`AC-15 ${path} answers 405 to POST, PUT, PATCH and DELETE`, async ({ request }) => {
    for (const method of METHODS) {
      const res = await request.fetch(path, { method });
      expect(res.status(), `${method} ${path}`).toBe(405);
      expect(res.headers()['cache-control'] ?? '', `${method} ${path}`).not.toMatch(/s-maxage/);
    }
  });

  test(`AC-15 ${path} still answers GET (guard is not vacuous)`, async ({ request }) => {
    expect((await request.get(path)).status()).toBe(200);
  });
}
