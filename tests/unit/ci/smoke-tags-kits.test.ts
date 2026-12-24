// 04a step 15 — test-tag guard for the kit specs (spec Part C §1 "Tag guard": the 03a guard in smoke-tags.test.ts
// matches only /admin/(catalogue|inventory) specs, so this NEW file applies the same rules to the 04a specs instead of
// editing an approved test; plan step 15, P11, P12; zero-growth rules 1–2, AC-33).
// Lists the real Playwright suite (`playwright test --list --reporter=json`, no browser, no server), like
// smoke-tags.test.ts, and checks:
//   * kit specs = e2e/**/kits-*.spec.ts, e2e/**/admin-kits-*.spec.ts, e2e/**/poojas*.spec.ts, plus any test whose
//     source names an /admin/kits path or `kitPaths.`;
//   * WRITE helpers = `KIT_WRITE_HELPERS` exported by e2e/helpers/admin-kits.ts (every exported helper there whose body
//     queries the database or submits must be listed) plus the fixture seed `seedKitScenario`; a test that calls one,
//     in its body or an enclosing hook, carries @writes;
//   * a kit-spec test that submits (button click / Enter / requestSubmit / setInputFiles / a Next-Action header)
//     carries @writes, unless it asserts no action ran (`expectNoActionCall(`, spec Part C §1: open + cancel is
//     hosted-safe);
//   * @smoke kit tests (e2e/smoke/kits-gate.spec.ts) are anon GETs only: the file uses no fixture user, no SQL and no
//     non-GET request, and imports neither tests/fixtures/kits nor tests/fixtures/admin-kits nor e2e/helpers/admin-kits
//     (prod has no fixture kits); they never also carry @writes / @local-only;
//   * the hosted filter (E2E_GREP_INVERT) lists no kit test that writes.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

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
  const json = JSON.parse(out.slice(out.indexOf('{'))) as { suites: Suite[]; errors: unknown[] };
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

const sources = new Map<string, string[]>();
function lines(file: string): string[] {
  if (!sources.has(file)) sources.set(file, readFileSync(join(ROOT, 'e2e', file), 'utf8').split('\n'));
  return sources.get(file)!;
}
function hookStarts(file: string): { line: number; end: number }[] {
  const src = lines(file);
  const out: { line: number; end: number }[] = [];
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
    out.push({ line: i + 1, end });
  });
  return out;
}
/** Source of one test: from its line to the next test or hook in the same file. */
function slice(spec: Spec, all: Spec[]): string {
  const src = lines(spec.file);
  const bounds = [...all.filter((s) => s.file === spec.file).map((s) => s.line), ...hookStarts(spec.file).map((h) => h.line)]
    .filter((l) => l > spec.line)
    .sort((a, b) => a - b);
  return src.slice(spec.line - 1, (bounds[0] ?? src.length + 1) - 1).join('\n');
}
/** Text of the hooks whose block encloses this test. */
function enclosingHookText(spec: Spec, all: Spec[]): string {
  const src = lines(spec.file);
  const hs = hookStarts(spec.file);
  const starts = [...all.filter((s) => s.file === spec.file).map((s) => s.line), ...hs.map((h) => h.line)].sort((a, b) => a - b);
  return hs
    .filter((h) => spec.line > h.line && spec.line < h.end)
    .map((h) => src.slice(h.line - 1, (starts.find((l) => l > h.line) ?? src.length + 1) - 1).join('\n'))
    .join('\n');
}

const KIT_SPEC = /(^|\/)(kits-[^/]*|admin-kits-[^/]*|poojas[^/]*)\.spec\.ts$/;
const KIT_PATH = /['"`]\/admin\/kits\b|\bkitPaths\./;
const SUBMIT_PATTERNS: RegExp[] = [
  /getByRole\(\s*['"]button['"][^;]*?\.(click|dblclick|tap|press)\(/,
  /\.press\(\s*['"](Enter|NumpadEnter)['"]/,
  /\.(requestSubmit|submit)\(/,
  /\.setInputFiles\(/,
  /['"]next-action['"]/i,
];
const STORE_WRITES: RegExp[] = [/\.query\(/, /\.(insert|upsert|update)\(/, /\.delete\(\)/, /\bkitSql\(/, /\basStoreAdmin\(/];
const NO_ACTION_ASSERTED = /\bexpectNoActionCall\(/;
const SMOKE_FORBIDDEN: RegExp[] = [
  /\bstorageStatePath\(|\bcontextAs\(|\bFIXTURE_USERS\b|\bgrantTarget/,
  /\bcreateAdminClient\b|\badmin-client\b|\bpg\b|\bkitSql\(|\bsql\(/,
  /\.(post|delete|put|patch)\(/,
  /method:\s*['"](POST|DELETE|PUT|PATCH)['"]/,
];
const FIXTURE_IMPORT = /from\s+['"][^'"]*(tests\/fixtures\/(kits|admin-kits|catalogue)|helpers\/admin-kits)(\.ts)?['"]/;

const helperSource = (rel: string): string | null => {
  const p = join(ROOT, 'e2e', rel);
  return existsSync(p) ? readFileSync(p, 'utf8') : null;
};
const exportedFunctions = (src: string): string[] =>
  [...src.matchAll(/^export\s+(?:async\s+)?function\s+(\w+)|^export\s+const\s+(\w+)\s*=\s*(?:async\s*)?\(/gm)].map((m) => m[1] ?? m[2]);
const exportBody = (src: string, name: string): string => {
  const ls = src.split('\n');
  const start = ls.findIndex((l) => new RegExp(`^export\\s+(?:async\\s+)?(?:function\\s+${name}\\b|const\\s+${name}\\s*=)`).test(l));
  if (start < 0) return '';
  const next = ls.findIndex((l, i) => i > start && /^export\s/.test(l));
  return ls.slice(start, next < 0 ? ls.length : next).join('\n');
};
const listedWriteHelpers = (src: string): string[] =>
  [...(/export\s+const\s+KIT_WRITE_HELPERS\s*=\s*\[([^\]]*)\]/.exec(src)?.[1] ?? '').matchAll(/['"](\w+)['"]/g)].map((m) => m[1]);
const writeHelperNames = (): string[] => {
  const names = new Set<string>(['seedKitScenario']);
  const src = helperSource('helpers/admin-kits.ts');
  if (src) for (const n of listedWriteHelpers(src)) names.add(n);
  return [...names];
};
const helperCall = (): RegExp => new RegExp(`\\b(${writeHelperNames().join('|')})\\(`);
const submits = (text: string): boolean => SUBMIT_PATTERNS.some((p) => p.test(text)) && !NO_ACTION_ASSERTED.test(text);

let full: Listing;
beforeAll(() => {
  full = list();
}, 90_000);

const testText = (s: Spec): string => `${slice(s, full.specs)}\n${enclosingHookText(s, full.specs)}`;
const isKitTest = (s: Spec): boolean => KIT_SPEC.test(s.file) || KIT_PATH.test(testText(s));

describe('04a kit specs are listed', () => {
  it('PLAN-15 the suite lists without errors and holds the step 15–17 kit specs', () => {
    expect(full.errors).toEqual([]);
    const files = new Set(full.specs.map((s) => s.file));
    for (const f of ['admin/kits-access.spec.ts', 'smoke/kits-gate.spec.ts', 'admin/kits-poojas.spec.ts', 'admin/kits-kit.spec.ts']) expect(files, f).toContain(f);
  });

  it('PLAN-15 e2e/helpers/admin-kits.ts exports KIT_WRITE_HELPERS with the Part C §3.2 names', () => {
    const src = helperSource('helpers/admin-kits.ts');
    expect(src).not.toBeNull();
    const listed = listedWriteHelpers(src!);
    for (const n of ['seedKitScenario', 'saveTierViaSql', 'setTierActiveViaSql', 'kitAudit', 'deactivateAllKitsLocalOnly']) expect(listed).toContain(n);
  });
});

describe('@writes for kit specs (zero-growth rule 1)', () => {
  it('Zero-growth 1 every test that calls a kit write helper (body or enclosing hook) carries @writes', () => {
    const call = helperCall();
    const missing = full.specs.filter((s) => call.test(testText(s)) && !has(s, '@writes'));
    expect(missing.map(where)).toEqual([]);
  });

  it('Zero-growth 1 every kit-spec test that submits a form carries @writes (open + cancel with expectNoActionCall is exempt)', () => {
    const missing = full.specs.filter((s) => isKitTest(s) && submits(testText(s)) && !has(s, '@writes'));
    expect(missing.map(where)).toEqual([]);
  });

  it('Zero-growth 1 e2e/helpers/admin-kits.ts lists every exported helper that queries the database or submits', () => {
    const src = helperSource('helpers/admin-kits.ts');
    expect(src).not.toBeNull();
    const listed = new Set(listedWriteHelpers(src!));
    const unlisted = exportedFunctions(src!).filter((n) => {
      const body = exportBody(src!, n);
      return (STORE_WRITES.some((p) => p.test(body)) || SUBMIT_PATTERNS.some((p) => p.test(body)) || helperCall().test(body.split('\n').slice(1).join('\n'))) && !listed.has(n);
    });
    expect(unlisted).toEqual([]);
  });

  it('Zero-growth 1 the write-heavy step 16–17 specs are tagged (guard is not vacuous)', () => {
    const tagged = (file: string) => full.specs.filter((s) => s.file === file && has(s, '@writes')).length;
    expect(tagged('admin/kits-poojas.spec.ts')).toBeGreaterThan(3);
    expect(tagged('admin/kits-kit.spec.ts')).toBeGreaterThan(3);
  });

  it('AC-33 kits-access.spec.ts is hosted-safe: GET only, no @writes and no write helper', () => {
    const access = full.specs.filter((s) => s.file === 'admin/kits-access.spec.ts');
    expect(access.length).toBeGreaterThan(0);
    expect(access.filter((s) => has(s, '@writes') || has(s, '@local-only')).map(where)).toEqual([]);
    const call = helperCall();
    expect(access.filter((s) => call.test(testText(s)) || submits(testText(s))).map(where)).toEqual([]);
  });

  it('Zero-growth 1 the guard is not vacuous: it catches helper calls, submits and kit paths', () => {
    expect(helperCall().test('s = await seedKitScenario();')).toBe(true);
    expect(helperCall().test('await kitAudit(kit.id);')).toBe(true);
    expect(submits("await page.getByRole('button', { name: KIT.createKit }).click();")).toBe(true);
    expect(submits("await page.getByRole('button', { name: KIT.activateKit }).click();\nawait expectNoActionCall(page, fn);")).toBe(false);
    expect(KIT_SPEC.test('admin/kits-kit.spec.ts')).toBe(true);
    expect(KIT_SPEC.test('a11y/admin-kits-forms.spec.ts')).toBe(true);
    expect(KIT_SPEC.test('catalogue/poojas.spec.ts')).toBe(true);
    expect(KIT_SPEC.test('admin/catalogue-products.spec.ts')).toBe(false);
    expect(KIT_PATH.test("await page.goto('/admin/kits/types');")).toBe(true);
    expect(KIT_PATH.test('await page.goto(kitPaths.kitNew);')).toBe(true);
    const fake = "export const KIT_WRITE_HELPERS = ['seedKitScenario', 'kitSql'] as const;\nexport async function kitSql() {}\n";
    expect(listedWriteHelpers(fake)).toEqual(['seedKitScenario', 'kitSql']);
    expect(exportedFunctions(fake)).toEqual(['kitSql']);
  });
});

describe('@smoke kit gate (prod-safe: anon GETs only, no fixture kits)', () => {
  const smokeKitFiles = () => [...new Set(full.specs.filter((s) => has(s, '@smoke') && isKitTest(s)).map((s) => s.file))];
  const localImports = (file: string): string[] =>
    lines(file)
      .map((l) => /from\s+['"](\.{1,2}\/[^'"]+)['"]/.exec(l)?.[1])
      .filter((p): p is string => !!p)
      .map((p) => join(file, '..', p).replace(/\\/g, '/'))
      .filter((p) => !p.startsWith('..'))
      .map((p) => (p.endsWith('.ts') ? p : `${p}.ts`));

  it('AC-27 smoke covers the anon gate of every /admin/kits route kind', () => {
    const titles = full.specs.filter((s) => has(s, '@smoke') && s.file === 'smoke/kits-gate.spec.ts').map((s) => s.title).join('\n');
    for (const p of [
      '/admin/kits ',
      '/admin/kits/new',
      '/admin/kits/<id> ',
      '/admin/kits/<id>/tiers/new',
      '/admin/kits/<id>/tiers/<tierId>',
      '/admin/kits/price-check',
      '/admin/kits/poojas ',
      '/admin/kits/poojas/new',
      '/admin/kits/poojas/<id>',
      '/admin/kits/types',
    ]) {
      expect(titles, p).toContain(p);
    }
  });

  it('AC-33 a @smoke kit test never also carries @writes / @local-only', () => {
    const bad = full.specs.filter((s) => has(s, '@smoke') && isKitTest(s) && (has(s, '@writes') || has(s, '@local-only')));
    expect(bad.map(where)).toEqual([]);
  });

  it('AC-33 @smoke kit files use no fixture user, SQL or non-GET request', () => {
    const files = smokeKitFiles();
    expect(files).toContain('smoke/kits-gate.spec.ts');
    const hits: string[] = [];
    for (const f of files) {
      const text = lines(f)
        .filter((l) => !/^\s*\/\//.test(l))
        .join('\n');
      for (const p of SMOKE_FORBIDDEN) if (p.test(text)) hits.push(`${f}: ${p}`);
    }
    expect(hits).toEqual([]);
  });

  it('PLAN-13 @smoke kit files import no fixture kits or catalogue (directly or via an e2e helper)', () => {
    const hits: string[] = [];
    for (const f of smokeKitFiles()) {
      for (const file of [f, ...localImports(f)]) if (lines(file).some((l) => FIXTURE_IMPORT.test(l))) hits.push(file);
    }
    expect(hits).toEqual([]);
    expect(FIXTURE_IMPORT.test("import { KIT_A } from '../../tests/fixtures/kits';")).toBe(true);
    expect(FIXTURE_IMPORT.test("import { kitPaths } from '../helpers/admin-kits';")).toBe(true);
    expect(FIXTURE_IMPORT.test("import { expect, test } from '@playwright/test';")).toBe(false);
  });
});

describe('hosted filtering of kit specs (AC-33, zero-growth rule 2)', () => {
  it('Zero-growth 2 with E2E_GREP_INVERT no kit test that writes or submits is listed', () => {
    const hosted = list([], { E2E_GREP_INVERT: HOSTED_EXCLUSION });
    expect(hosted.errors).toEqual([]);
    const call = helperCall();
    const leaked = hosted.specs.filter((s) => {
      if (!isKitTest(s)) return false;
      const text = `${slice(s, hosted.specs)}\n${enclosingHookText(s, hosted.specs)}`;
      return call.test(text) || submits(text);
    });
    expect(leaked.map(where)).toEqual([]);
    expect(hosted.specs.filter(isKitTest).length).toBeGreaterThan(0);
  }, 90_000);
});
