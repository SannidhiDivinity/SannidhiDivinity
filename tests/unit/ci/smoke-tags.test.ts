// Step 15 — test-tag guard (spec Part C §3, zero-growth rules 1–2, AC-33, plan "Test tags").
// Lists the real Playwright suite (`playwright test --list --reporter=json`, no browser, no server) and
// checks the tags that decide where a test may run:
//   @smoke      prod-safe: its file uses no role fixture, sign-in, grant-target, service client, Mailpit or
//               non-GET request; never also @writes/@local-mail/@local-only.
//   @writes     required on any test (or test under a hook) that uses a grant-target user, a write helper
//               from e2e/helpers/staff.ts (seedRole, removeRoles, apiGrant, apiRevoke, grantViaUi,
//               confirmRevoke), a literal POST/DELETE/PUT/PATCH to /api/v1/admin/**, or a service-client
//               insert/upsert/update/delete.
//   @local-mail required on any test (or hook) that talks to Mailpit or submits the email form for a code.
//   @local-only always with @writes; runs ONLY in the Playwright project `exclusive`, which depends on
//               mobile-360 and desktop (so it runs alone, after them); those projects never run @local-only.
// Hosted filtering is checked for real: with the zero-growth exclusion (env E2E_GREP_INVERT or CLI
// --grep-invert) no @writes/@local-mail/@local-only test is listed; `--grep @smoke` lists only smoke tests.
// Builder contract (playwright.config.ts): add project `exclusive` (Desktop Chrome 1280×800, grep /@local-only/,
// dependencies ['mobile-360', 'desktop']); mobile-360/desktop grepInvert /@local-only/ merged with E2E_GREP_INVERT.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { API_PROBES } from '../../../e2e/helpers/role-matrix';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const PLAYWRIGHT = join(ROOT, 'node_modules', '.bin', 'playwright');
const HOSTED_EXCLUSION = '@writes|@local-mail|@local-only';

type Spec = { title: string; tags: string[]; file: string; line: number; projects: string[] };
type Listing = { specs: Spec[]; errors: unknown[] };

function list(args: string[] = [], env: Record<string, string> = {}): Listing {
  const cleanEnv: NodeJS.ProcessEnv = { ...process.env, ...env };
  delete cleanEnv.BASE_URL;
  delete cleanEnv.CI;
  if (!('E2E_GREP_INVERT' in env)) delete cleanEnv.E2E_GREP_INVERT;
  const out = execFileSync(PLAYWRIGHT, ['test', '--list', '--reporter=json', ...args], {
    cwd: ROOT,
    env: cleanEnv,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const json = JSON.parse(out.slice(out.indexOf('{'))) as {
    suites: Suite[];
    errors: unknown[];
  };
  type Suite = { specs?: RawSpec[]; suites?: Suite[] };
  type RawSpec = { title: string; tags: string[]; file: string; line: number; tests: { projectName: string }[] };
  const specs: Spec[] = [];
  const walk = (s: Suite) => {
    for (const sp of s.specs ?? []) {
      specs.push({ title: sp.title, tags: sp.tags.map((t) => (t.startsWith('@') ? t : `@${t}`)), file: sp.file, line: sp.line, projects: sp.tests.map((t) => t.projectName) });
    }
    for (const c of s.suites ?? []) walk(c);
  };
  json.suites.forEach(walk);
  return { specs, errors: json.errors };
}

const has = (s: Spec, tag: string) => s.tags.includes(tag);
const where = (s: Spec) => `${s.file}:${s.line} "${s.title}"`;

// ---------- static source rules ----------
const WRITE_PATTERNS: RegExp[] = [
  /\bgrantTarget(Email|User)\(/,
  /\b(seedRole|removeRoles|apiGrant|apiRevoke|grantViaUi|confirmRevoke)\(/,
  /\.(post|delete|put|patch)\(\s*(['"`]\/api\/v1\/admin|`?\$?\{?STAFF_API)/,
  /method:\s*['"](POST|DELETE|PUT|PATCH)['"]/,
  /\.(insert|upsert|update)\(/,
  /\.delete\(\)/,
];
const MAIL_PATTERNS: RegExp[] = [/\b(requestCode|waitForSignInEmail|messagesTo|deleteMessagesTo)\(/];
const SMOKE_FORBIDDEN: RegExp[] = [
  /\bstorageStatePath\(|\bstateFor\(|\bFIXTURE_USERS\b|\bgrantTarget/,
  /\bsignInWithLink\(|\bconfirmPathFor\(|\bcontextSignedInAs\(/,
  /\bcreateAdminClient\b|\badminDb\(|\badmin-client\b/,
  /\.(post|delete|put|patch)\(/,
  /method:\s*['"](POST|DELETE|PUT|PATCH)['"]/,
  /\b(requestCode|waitForSignInEmail|messagesTo|deleteMessagesTo)\(|\bmailpit\b/,
];

const sources = new Map<string, string[]>();
function lines(file: string): string[] {
  if (!sources.has(file)) sources.set(file, readFileSync(join(ROOT, 'e2e', file), 'utf8').split('\n'));
  return sources.get(file)!;
}

type Hook = { line: number; end: number; text: string };
function hooks(file: string): Hook[] {
  const src = lines(file);
  const out: Hook[] = [];
  src.forEach((l, i) => {
    const m = /^(\s*)test\.(beforeEach|afterEach|beforeAll|afterAll)\(/.exec(l);
    if (!m) return;
    const indent = m[1].length;
    let end = src.length;
    for (let j = i + 1; j < src.length; j++) {
      const close = /^(\s*)\}\)?;?\s*$/.exec(src[j]);
      if (close && close[1].length < indent) {
        end = j + 1;
        break;
      }
    }
    out.push({ line: i + 1, end, text: '' });
  });
  return out;
}

/** Source of one test: from its line to the next test or hook in the same file. */
function slice(spec: Spec, all: Spec[]): string {
  const src = lines(spec.file);
  const bounds = [...all.filter((s) => s.file === spec.file).map((s) => s.line), ...hooks(spec.file).map((h) => h.line)]
    .filter((l) => l > spec.line)
    .sort((a, b) => a - b);
  const end = bounds[0] ?? src.length + 1;
  return src.slice(spec.line - 1, end - 1).join('\n');
}

/** Text of the hooks whose block encloses this test. */
function enclosingHookText(spec: Spec, all: Spec[]): string {
  const src = lines(spec.file);
  const hs = hooks(spec.file);
  const starts = [...all.filter((s) => s.file === spec.file).map((s) => s.line), ...hs.map((h) => h.line)].sort((a, b) => a - b);
  return hs
    .filter((h) => spec.line > h.line && spec.line < h.end)
    .map((h) => {
      const next = starts.find((l) => l > h.line) ?? src.length + 1;
      return src.slice(h.line - 1, next - 1).join('\n');
    })
    .join('\n');
}

let full: Listing;

beforeAll(() => {
  full = list();
}, 60_000);

describe('Playwright suite listing', () => {
  it('PLAN-15 lists without errors and finds the staff, API, a11y and smoke specs', () => {
    expect(full.errors).toEqual([]);
    const files = new Set(full.specs.map((s) => s.file));
    for (const f of [
      'smoke/smoke.spec.ts',
      'api/staff-roles.spec.ts',
      'api/last-admin-concurrency.spec.ts',
      'admin/role-revoked-live.spec.ts',
      'admin/staff-roles.spec.ts',
      'a11y/axe.spec.ts',
      'a11y/labels.spec.ts',
      'a11y/motion.spec.ts',
    ]) {
      expect(files, f).toContain(f);
    }
  });

  it('Part C §5 every test title starts with its AC / A11Y / NFR / FR / C / Part / Zero-growth id', () => {
    const id = /^(AC-\d+|A11Y-\d+|NFR-[A-Z]+\d+|FR-\d+|C\d+|PLAN-\d+|Part [ABC] §\d+|Zero-growth \d+)\b/;
    expect(full.specs.filter((s) => !id.test(s.title)).map(where)).toEqual([]);
  });
});

describe('@smoke (prod-safe: anon GETs only)', () => {
  it('AC-34 there are smoke tests for /, health, the anon /admin redirect and the security headers', () => {
    const smoke = full.specs.filter((s) => has(s, '@smoke')).map((s) => s.title).join('\n');
    expect(smoke).toMatch(/\/api\/v1\/health/);
    expect(smoke).toMatch(/\/admin as anon/);
    expect(smoke).toMatch(/security headers/);
  });

  it('AC-33 a @smoke test never also carries @writes, @local-mail or @local-only', () => {
    const bad = full.specs.filter((s) => has(s, '@smoke') && (has(s, '@writes') || has(s, '@local-mail') || has(s, '@local-only')));
    expect(bad.map(where)).toEqual([]);
  });

  it('AC-33 files holding @smoke tests use no role fixture, sign-in, service client, Mailpit or non-GET request', () => {
    const files = [...new Set(full.specs.filter((s) => has(s, '@smoke')).map((s) => s.file))];
    expect(files.length).toBeGreaterThan(0);
    const hits: string[] = [];
    for (const f of files) {
      const text = lines(f)
        .filter((l) => !/^\s*\/\//.test(l))
        .join('\n');
      for (const p of SMOKE_FORBIDDEN) if (p.test(text)) hits.push(`${f}: ${p}`);
    }
    expect(hits).toEqual([]);
  });
});

// 02 step 13 (plan "Tester annotation"): prod has no fixture catalogue, so a file holding @smoke tests must not
// depend on it, directly or through an e2e helper; and the fixture-independent storefront smoke set exists.
describe('@smoke storefront set (02: fixture-independent)', () => {
  const FIXTURE_IMPORT = /from\s+['"][^'"]*tests\/fixtures\/catalogue(\.ts)?['"]/;
  const localImports = (file: string): string[] =>
    lines(file)
      .map((l) => /from\s+['"](\.{1,2}\/[^'"]+)['"]/.exec(l)?.[1])
      .filter((p): p is string => !!p)
      .map((p) => join(file, '..', p).replace(/\\/g, '/'))
      .filter((p) => !p.startsWith('..'))
      .map((p) => (p.endsWith('.ts') ? p : `${p}.ts`));

  it('PLAN-13 a file holding @smoke tests does not import tests/fixtures/catalogue (nor via an e2e helper)', () => {
    const files = [...new Set(full.specs.filter((s) => has(s, '@smoke')).map((s) => s.file))];
    expect(files.length).toBeGreaterThan(0);
    const hits: string[] = [];
    for (const f of files) {
      for (const file of [f, ...localImports(f)]) {
        if (lines(file).some((l) => FIXTURE_IMPORT.test(l))) hits.push(file);
      }
    }
    expect(hits).toEqual([]);
  });

  it('PLAN-13 the guard catches a fixture import', () => {
    expect(FIXTURE_IMPORT.test("import { KUMKUM } from '../../tests/fixtures/catalogue';")).toBe(true);
    expect(FIXTURE_IMPORT.test("import { c } from '../helpers/catalogue';")).toBe(false);
  });

  it('PLAN-13 @smoke covers /shop, a live product page, catalogue 404s, the three catalogue GETs and q=a → 400', () => {
    const smoke = full.specs.filter((s) => has(s, '@smoke')).map((s) => s.title).join('\n');
    expect(smoke).toMatch(/\/shop returns 200/);
    expect(smoke).toMatch(/live product page/);
    expect(smoke).toMatch(/unknown \/shop\/<slug> returns 404/);
    expect(smoke).toMatch(/unknown \/products\/<slug> returns 404/);
    expect(smoke).toMatch(/GET \/api\/v1\/catalogue\/categories/);
    expect(smoke).toMatch(/GET \/api\/v1\/catalogue\/products:/);
    expect(smoke).toMatch(/GET \/api\/v1\/catalogue\/products\/\{slug\}/);
    expect(smoke).toMatch(/q=a → 400/);
    expect(smoke).toMatch(/A11Y-17/);
  });

  it('PLAN-13 the storefront catalogue specs are hosted-safe: no @writes, @local-mail or @local-only', () => {
    const bad = full.specs.filter((s) => s.file.startsWith('catalogue/') && (has(s, '@writes') || has(s, '@local-mail') || has(s, '@local-only')));
    expect(bad.map(where)).toEqual([]);
    expect(full.specs.filter((s) => s.file.startsWith('catalogue/')).length).toBeGreaterThan(0);
  });
});

describe('@writes / @local-mail (zero-growth rule 1: never on hosted)', () => {
  it('Zero-growth 1 every test that writes (in its body or an enclosing hook) carries @writes', () => {
    const missing = full.specs.filter((s) => {
      const text = `${slice(s, full.specs)}\n${enclosingHookText(s, full.specs)}`;
      return WRITE_PATTERNS.some((p) => p.test(text)) && !has(s, '@writes');
    });
    expect(missing.map(where)).toEqual([]);
  });

  it('NFR-PR3 every test that uses Mailpit or requests a code by email carries @local-mail', () => {
    const missing = full.specs.filter((s) => {
      const text = `${slice(s, full.specs)}\n${enclosingHookText(s, full.specs)}`;
      return MAIL_PATTERNS.some((p) => p.test(text)) && !has(s, '@local-mail');
    });
    expect(missing.map(where)).toEqual([]);
  });

  it('AC-12 the hosted role-matrix API probes stop before any write (400 / 404 for POST / DELETE)', () => {
    for (const probe of Object.values(API_PROBES)) {
      if (probe.method === 'GET') expect(probe.allowStatus).toBe(200);
      else expect([400, 404]).toContain(probe.allowStatus);
    }
  });

  it('Zero-growth 1 the write-heavy step 13–14 specs are tagged (guard is not vacuous)', () => {
    const tagged = (file: string) => full.specs.filter((s) => s.file === file && has(s, '@writes')).length;
    expect(tagged('api/staff-roles.spec.ts')).toBeGreaterThan(5);
    expect(tagged('admin/role-revoked-live.spec.ts')).toBeGreaterThan(0);
    expect(tagged('admin/staff-roles.spec.ts')).toBeGreaterThan(3);
  });
});

describe('@local-only runs alone (project `exclusive`)', () => {
  it('AC-21 @local-only tests also carry @writes', () => {
    const bad = full.specs.filter((s) => has(s, '@local-only') && !has(s, '@writes'));
    expect(bad.map(where)).toEqual([]);
  });

  it('AC-21 the last-admin race and last-admin UI tests are @local-only', () => {
    const lo = full.specs.filter((s) => has(s, '@local-only')).map((s) => s.file);
    expect(lo).toContain('api/last-admin-concurrency.spec.ts');
    expect(lo).toContain('admin/staff-roles.spec.ts');
  });

  it('AC-21 @local-only tests are listed only under `exclusive`, and `exclusive` lists nothing else', () => {
    const local = full.specs.filter((s) => has(s, '@local-only'));
    expect(local.length).toBeGreaterThan(0);
    for (const s of local) expect(s.projects, where(s)).toEqual(['exclusive']);
    const leaked = full.specs.filter((s) => s.projects.includes('exclusive') && !has(s, '@local-only'));
    expect(leaked.map(where)).toEqual([]);
  });

  it('AC-21 playwright.config.ts: `exclusive` depends on mobile-360 and desktop (runs after them, alone)', async () => {
    const cfg = (await import('../../../playwright.config')).default as { projects?: { name?: string; dependencies?: string[] }[] };
    const exclusive = cfg.projects?.find((p) => p.name === 'exclusive');
    expect(exclusive, 'project `exclusive`').toBeDefined();
    expect([...(exclusive?.dependencies ?? [])].sort()).toEqual(['desktop', 'mobile-360']);
  });
});

describe('hosted and prod filtering (AC-33, zero-growth rules 1–2)', () => {
  const forbidden = (s: Spec) => has(s, '@writes') || has(s, '@local-mail') || has(s, '@local-only');

  it('Zero-growth 2 E2E_GREP_INVERT (regression.yml env) excludes every @writes/@local-mail/@local-only test', () => {
    const hosted = list([], { E2E_GREP_INVERT: HOSTED_EXCLUSION });
    expect(hosted.errors).toEqual([]);
    expect(hosted.specs.length).toBeGreaterThan(0);
    expect(hosted.specs.filter(forbidden).map(where)).toEqual([]);
    expect(hosted.specs.filter((s) => s.projects.includes('exclusive')).map(where)).toEqual([]);
  }, 60_000);

  it('Zero-growth 2 CLI --grep-invert does the same', () => {
    const hosted = list(['--grep-invert', HOSTED_EXCLUSION]);
    expect(hosted.specs.length).toBeGreaterThan(0);
    expect(hosted.specs.filter(forbidden).map(where)).toEqual([]);
  }, 60_000);

  it('AC-33 prod: --grep @smoke lists only @smoke tests', () => {
    const prod = list(['--grep', '@smoke']);
    expect(prod.specs.length).toBeGreaterThan(0);
    expect(prod.specs.filter((s) => !has(s, '@smoke')).map(where)).toEqual([]);
  }, 60_000);
});

// ---------------------------------------------------------------------------------------------------------
// 03a step 1(d) — admin catalogue / inventory writes (spec Part C §1 tags, §6 item 4; zero-growth rule 1).
// Additive; Raja approved this test change, 2026-12-22.
// Contract (tester-owned helpers, written in plan steps 15, 16 and 19):
//   e2e/helpers/admin-images.ts   every exported function is a write helper (uploads or upload attempts).
//   e2e/helpers/admin-catalogue.ts exports `ADMIN_WRITE_HELPERS = [...] as const` naming its write helpers;
//                                  every exported function whose body seeds, writes or submits must be listed.
//   `seedAdminScenario` (tests/fixtures/admin-catalogue.ts) is always a write helper.
// A test that calls any of these, or submits a form (submit-like interaction) in an /admin/catalogue* or
// /admin/inventory* spec or test, carries @writes. A test that only opens a confirm dialog and cancels it is
// exempt when it calls `expectNoActionCall(` (spec Part C §1: hosted-safe only if no action call is asserted).
// ---------------------------------------------------------------------------------------------------------
describe('03a @writes: admin catalogue and inventory (Part C §6 item 4)', () => {
  const helperSource = (rel: string): string | null => {
    const p = join(ROOT, 'e2e', rel);
    return existsSync(p) ? readFileSync(p, 'utf8') : null;
  };
  const exportedFunctions = (src: string): string[] =>
    [...src.matchAll(/^export\s+(?:async\s+)?function\s+(\w+)|^export\s+const\s+(\w+)\s*=\s*(?:async\s*)?\(/gm)].map(
      (m) => m[1] ?? m[2],
    );
  /** Body of one exported function: from its export line to the next top-level export. */
  const exportBody = (src: string, name: string): string => {
    const lines = src.split('\n');
    const start = lines.findIndex((l) => new RegExp(`^export\\s+(?:async\\s+)?(?:function\\s+${name}\\b|const\\s+${name}\\s*=)`).test(l));
    if (start < 0) return '';
    const next = lines.findIndex((l, i) => i > start && /^export\s/.test(l));
    return lines.slice(start, next < 0 ? lines.length : next).join('\n');
  };
  const listedWriteHelpers = (src: string): string[] =>
    [...(/export\s+const\s+ADMIN_WRITE_HELPERS\s*=\s*\[([^\]]*)\]/.exec(src)?.[1] ?? '').matchAll(/['"](\w+)['"]/g)].map((m) => m[1]);

  const ADMIN_SPEC = /^(admin\/(catalogue|inventory)-|a11y\/admin-catalogue-)/;
  const ADMIN_PATH = /['"`]\/admin\/(catalogue|inventory)\b/;
  const SUBMIT_PATTERNS: RegExp[] = [
    /getByRole\(\s*['"]button['"][^;]*?\.(click|dblclick|tap|press)\(/,
    /\.press\(\s*['"](Enter|NumpadEnter)['"]/,
    /\.(requestSubmit|submit)\(/,
    /\.setInputFiles\(/,
    /['"]next-action['"]/i,
  ];
  const STORE_WRITES: RegExp[] = [...WRITE_PATTERNS, /\bseedAdminScenario\(/, /\.query\(/, /\.(upload|uploadToSignedUrl|createSignedUploadUrl)\(/];
  const NO_ACTION_ASSERTED = /\bexpectNoActionCall\(/;

  const writeHelperNames = (): string[] => {
    const names = new Set<string>(['seedAdminScenario']);
    const images = helperSource('helpers/admin-images.ts');
    if (images) for (const n of exportedFunctions(images)) names.add(n);
    const cat = helperSource('helpers/admin-catalogue.ts');
    if (cat) for (const n of listedWriteHelpers(cat)) names.add(n);
    return [...names];
  };
  const helperCall = (): RegExp => new RegExp(`\\b(${writeHelperNames().join('|')})\\(`);
  const submits = (text: string): boolean => SUBMIT_PATTERNS.some((p) => p.test(text)) && !NO_ACTION_ASSERTED.test(text);
  const testText = (s: Spec): string => `${slice(s, full.specs)}\n${enclosingHookText(s, full.specs)}`;

  it('Zero-growth 1 every test that calls an admin catalogue/image write helper or seedAdminScenario carries @writes', () => {
    const call = helperCall();
    const missing = full.specs.filter((s) => call.test(testText(s)) && !has(s, '@writes'));
    expect(missing.map(where)).toEqual([]);
  });

  it('Zero-growth 1 every test that submits an /admin/catalogue* or /admin/inventory* form carries @writes', () => {
    const missing = full.specs.filter((s) => {
      const text = testText(s);
      const admin = ADMIN_SPEC.test(s.file) || ADMIN_PATH.test(text);
      return admin && submits(text) && !has(s, '@writes');
    });
    expect(missing.map(where)).toEqual([]);
  });

  it('Zero-growth 1 e2e/helpers/admin-catalogue.ts lists every exported helper that seeds, writes or submits', () => {
    const cat = helperSource('helpers/admin-catalogue.ts');
    if (!cat) return; // written in plan step 15
    const listed = new Set(listedWriteHelpers(cat));
    const unlisted = exportedFunctions(cat).filter((n) => {
      const body = exportBody(cat, n);
      return (STORE_WRITES.some((p) => p.test(body)) || SUBMIT_PATTERNS.some((p) => p.test(body))) && !listed.has(n);
    });
    expect(unlisted).toEqual([]);
  });

  it('Zero-growth 1 the 03a guard is not vacuous: it catches helper calls and form submits', () => {
    expect(helperCall().test('await seedAdminScenario(runId);')).toBe(true);
    expect(submits("await page.getByRole('button', { name: messages.adminCatalogue.save }).click();")).toBe(true);
    expect(submits("await page.getByLabel('Quantity').press('Enter');")).toBe(true);
    expect(submits("await page.locator('input[type=file]').setInputFiles(file);")).toBe(true);
    expect(submits("headers: { 'Next-Action': id }")).toBe(true);
    expect(submits("await page.getByRole('button', { name: x }).click();\nawait expectNoActionCall(page);")).toBe(false);
    expect(submits("await page.goto('/admin/catalogue?q=a');")).toBe(false);
    expect(ADMIN_SPEC.test('admin/catalogue-readonly.spec.ts')).toBe(true);
    expect(ADMIN_SPEC.test('a11y/admin-catalogue-forms.spec.ts')).toBe(true);
    expect(ADMIN_PATH.test("await page.goto('/admin/inventory/variants/x/receive');")).toBe(true);
    const fake = "export const ADMIN_WRITE_HELPERS = ['saveProduct', 'seed'] as const;\nexport async function saveProduct(page) {}\n";
    expect(listedWriteHelpers(fake)).toEqual(['saveProduct', 'seed']);
    expect(exportedFunctions(fake)).toEqual(['saveProduct']);
  });
});
