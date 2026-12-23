// Dev regression fixes (2026-12-23): how the deployed site and the e2e suite that runs against it are configured.
// Static checks only: the real proof is a regression.yml run against the deployed URL.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

async function playwrightUse(bypassSecret: string) {
  vi.resetModules();
  vi.stubEnv('VERCEL_AUTOMATION_BYPASS_SECRET', bypassSecret);
  return (await import('../../../playwright.config')).default.use;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('playwright.config.ts against a protected Vercel deployment', () => {
  // x-vercel-set-bypass-cookie makes Vercel answer the first request with its own 307 to the same URL, which hides
  // the app's redirects and 401s from every request made with maxRedirects: 0.
  it('sends the bypass header and never asks Vercel for the bypass-cookie redirect', async () => {
    expect((await playwrightUse('test-value'))?.extraHTTPHeaders).toEqual({ 'x-vercel-protection-bypass': 'test-value' });
  });

  // Traces record request headers; the secret must stay out of the uploaded evidence.
  it('records no traces while the bypass secret is in the request headers', async () => {
    expect((await playwrightUse('test-value'))?.trace).toBe('off');
  });

  it('local and CI runs send no extra headers and keep traces of failures', async () => {
    const use = await playwrightUse('');
    expect(use?.extraHTTPHeaders).toBeUndefined();
    expect(use?.trace).toBe('retain-on-failure');
  });
});

describe('vercel.json', () => {
  it('runs server code in Mumbai only, next to the database (ap-south-1)', () => {
    const config = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as { regions?: string[] };
    expect(config.regions).toEqual(['bom1']);
  });
});
