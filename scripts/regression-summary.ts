// AC-31 · spec §6.7 · Part C §5: summarise a job's test results for the evidence artifact.
// Usage (repo root): tsx scripts/regression-summary.ts --job <name>
// Reads   test-results/unit/junit.xml · test-results/db/*.tap (or db/junit.xml) · test-results/e2e/results.json
//         (e2e/junit.xml only when results.json is missing; never both) · test-results/perf/junit.xml and
//         test-results/perf/perf.json (02 AC-31: one row per speed target, p50/p95/max against the budget).
// Writes  test-results/summary.json, test-results/db/junit.xml (from TAP, when missing) and a markdown table
//         to $GITHUB_STEP_SUMMARY (stdout when unset). Always exits 0: the job's own steps carry pass/fail.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

type SuiteName = 'unit' | 'db' | 'e2e' | 'perf';
type Failure = { name: string; message: string };
type Suite = { suite: SuiteName; passed: number; failed: number; skipped: number; durationMs: number; failures: Failure[] };
type PerfRow = { target: string; n: number; p50: number; p95: number; max: number; budgetMs: number; pass: boolean };
type Perf = { volumeSeedMs: number | null; results: PerfRow[] };
type Summary = { job: string; suites: Suite[]; perf?: Perf };
type Case = { classname: string; name: string; status: 'passed' | 'failed' | 'skipped'; message: string; durationMs: number };

const RESULTS = 'test-results';
const MAX_MESSAGE = 2000;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function read(path: string): string | null {
  try {
    return existsSync(path) ? readFileSync(path, 'utf8') : null;
  } catch {
    return null;
  }
}

function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, '&');
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return m ? unescapeXml(m[1]) : undefined;
}

function clip(s: string): string {
  const t = s.trim();
  return t.length > MAX_MESSAGE ? `${t.slice(0, MAX_MESSAGE)}…` : t;
}

function toSuite(suite: SuiteName, cases: Case[], durationMs?: number): Suite {
  return {
    suite,
    passed: cases.filter((c) => c.status === 'passed').length,
    failed: cases.filter((c) => c.status === 'failed').length,
    skipped: cases.filter((c) => c.status === 'skipped').length,
    durationMs: Math.max(0, Math.round(durationMs ?? cases.reduce((n, c) => n + c.durationMs, 0))),
    failures: cases
      .filter((c) => c.status === 'failed')
      .map((c) => ({ name: c.classname ? `${c.classname} › ${c.name}` : c.name, message: c.message })),
  };
}

// ---------- JUnit ----------
function parseJunit(xml: string): Case[] {
  const cases: Case[] = [];
  const re = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const open = m[1];
    const body = m[3] ?? '';
    const failure = /<(failure|error)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/.exec(body);
    const skipped = /<skipped\b/.test(body);
    const message = failure ? (attr(failure[2], 'message') ?? unescapeXml(failure[4] ?? '')) : '';
    cases.push({
      classname: attr(open, 'classname') ?? '',
      name: attr(open, 'name') ?? '(unnamed)',
      status: failure ? 'failed' : skipped ? 'skipped' : 'passed',
      message: clip(message),
      durationMs: Number(attr(open, 'time') ?? 0) * 1000 || 0,
    });
  }
  return cases;
}

function junitDuration(xml: string): number | undefined {
  const root = /<testsuites\b([^>]*)>/.exec(xml) ?? /<testsuite\b([^>]*)>/.exec(xml);
  const t = root ? Number(attr(root[1], 'time')) : NaN;
  return Number.isFinite(t) ? t * 1000 : undefined;
}

// ---------- TAP (raw pgTAP or pg_prove --verbose) ----------
function parseTap(tap: string, fallbackFile: string): Case[] {
  const cases: Case[] = [];
  let file = fallbackFile;
  let last: Case | null = null;
  for (const line of tap.split(/\r?\n/)) {
    const header = /^(\S+\.(?:sql|pg))\s+\.{2,}/.exec(line);
    if (header) {
      file = header[1];
      last = null;
      continue;
    }
    const t = /^\s*(not ok|ok)\s+(\d+)\b\s*(?:-\s*)?(.*)$/.exec(line);
    if (t) {
      const failed = t[1] === 'not ok';
      let desc = t[3];
      let status: Case['status'] = failed ? 'failed' : 'passed';
      const directive = /\s#\s*(SKIP|TODO)\b(.*)$/i.exec(desc);
      if (directive) {
        desc = desc.slice(0, directive.index);
        if (directive[1].toUpperCase() === 'SKIP') status = 'skipped';
        else status = 'passed'; // TODO tests never fail the run
      }
      last = { classname: file, name: desc.trim() || `test ${t[2]}`, status, message: '', durationMs: 0 };
      cases.push(last);
      continue;
    }
    const diag = /^\s*#\s?(.*)$/.exec(line);
    if (diag && last && last.status === 'failed') {
      last.message = clip(`${last.message}\n${diag[1]}`);
    }
  }
  for (const c of cases) if (c.status === 'failed' && !c.message) c.message = 'not ok';
  return cases;
}

function casesToJunit(suiteName: string, cases: Case[]): string {
  const failures = cases.filter((c) => c.status === 'failed').length;
  const skipped = cases.filter((c) => c.status === 'skipped').length;
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="${escapeXml(suiteName)}" tests="${cases.length}" failures="${failures}" errors="0" skipped="${skipped}">`,
    `  <testsuite name="${escapeXml(suiteName)}" tests="${cases.length}" failures="${failures}" errors="0" skipped="${skipped}">`,
  ];
  for (const c of cases) {
    const open = `    <testcase classname="${escapeXml(c.classname)}" name="${escapeXml(c.name)}" time="0"`;
    if (c.status === 'failed') {
      lines.push(`${open}><failure message="${escapeXml(c.message.split('\n')[0] ?? '')}">${escapeXml(c.message)}</failure></testcase>`);
    } else if (c.status === 'skipped') {
      lines.push(`${open}><skipped/></testcase>`);
    } else {
      lines.push(`${open}/>`);
    }
  }
  lines.push('  </testsuite>', '</testsuites>', '');
  return lines.join('\n');
}

// ---------- Playwright JSON ----------
type PwResult = { status?: string; duration?: number; error?: { message?: string } };
type PwTest = { projectName?: string; status?: string; results?: PwResult[] };
type PwSpec = { title?: string; file?: string; tests?: PwTest[] };
type PwSuite = { title?: string; file?: string; specs?: PwSpec[]; suites?: PwSuite[] };
type PwReport = { suites?: PwSuite[]; stats?: { duration?: number } };

function parsePlaywright(report: PwReport): Case[] {
  const cases: Case[] = [];
  const visit = (suite: PwSuite, file: string) => {
    const f = suite.file ?? file;
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const results = test.results ?? [];
        const status: Case['status'] =
          test.status === 'expected' || test.status === 'flaky'
            ? 'passed'
            : test.status === 'skipped'
              ? 'skipped'
              : 'failed';
        const lastError = [...results].reverse().find((r) => r.error?.message)?.error?.message ?? '';
        cases.push({
          classname: f,
          name: `${spec.title ?? '(untitled)'}${test.projectName ? ` [${test.projectName}]` : ''}`,
          status,
          message: status === 'failed' ? clip(lastError.replace(/\u001b\[[0-9;]*m/g, '') || String(test.status)) : '',
          durationMs: results.reduce((n, r) => n + (r.duration ?? 0), 0),
        });
      }
    }
    for (const child of suite.suites ?? []) visit(child, f);
  };
  for (const s of report.suites ?? []) visit(s, s.file ?? s.title ?? '');
  return cases;
}

// ---------- collect ----------
function listFiles(dir: string, pattern: RegExp): string[] {
  try {
    return existsSync(dir) ? readdirSync(dir).filter((n) => pattern.test(n)).sort().map((n) => join(dir, n)) : [];
  } catch {
    return [];
  }
}

function collect(): Suite[] {
  const suites: Suite[] = [];

  try {
    const xml = read(join(RESULTS, 'unit/junit.xml'));
    if (xml !== null) suites.push(toSuite('unit', parseJunit(xml), junitDuration(xml)));
  } catch (e) {
    console.error(`regression-summary: could not read unit results (${(e as Error).message})`);
  }

  try {
    const tapFiles = listFiles(join(RESULTS, 'db'), /\.tap$/);
    const dbJunitPath = join(RESULTS, 'db/junit.xml');
    if (tapFiles.length > 0) {
      const cases = tapFiles.flatMap((p) => parseTap(read(p) ?? '', p));
      if (!existsSync(dbJunitPath)) writeFileSync(dbJunitPath, casesToJunit('pgTAP', cases));
      suites.push(toSuite('db', cases));
    } else {
      const xml = read(dbJunitPath);
      if (xml !== null) suites.push(toSuite('db', parseJunit(xml), junitDuration(xml)));
    }
  } catch (e) {
    console.error(`regression-summary: could not read db results (${(e as Error).message})`);
  }

  try {
    const json = read(join(RESULTS, 'e2e/results.json'));
    let done = false;
    if (json !== null) {
      try {
        const report = JSON.parse(json) as PwReport;
        suites.push(toSuite('e2e', parsePlaywright(report), report.stats?.duration));
        done = true;
      } catch {
        console.error('regression-summary: e2e/results.json is not valid JSON; trying e2e/junit.xml');
      }
    }
    if (!done) {
      const xml = read(join(RESULTS, 'e2e/junit.xml'));
      if (xml !== null) suites.push(toSuite('e2e', parseJunit(xml), junitDuration(xml)));
    }
  } catch (e) {
    console.error(`regression-summary: could not read e2e results (${(e as Error).message})`);
  }

  try {
    const xml = read(join(RESULTS, 'perf/junit.xml'));
    if (xml !== null) suites.push(toSuite('perf', parseJunit(xml), junitDuration(xml)));
  } catch (e) {
    console.error(`regression-summary: could not read perf results (${(e as Error).message})`);
  }

  return suites;
}

function collectPerf(): Perf | undefined {
  try {
    const json = read(join(RESULTS, 'perf/perf.json'));
    if (json === null) return undefined;
    const data = JSON.parse(json) as { volumeSeedMs?: number | null; results?: Partial<PerfRow>[] };
    const results = (Array.isArray(data.results) ? data.results : []).map((r) => ({
      target: String(r.target ?? '(unnamed)'),
      n: Number(r.n ?? 0),
      p50: Number(r.p50 ?? NaN),
      p95: Number(r.p95 ?? NaN),
      max: Number(r.max ?? NaN),
      budgetMs: Number(r.budgetMs ?? NaN),
      pass: r.pass === true,
    }));
    return { volumeSeedMs: typeof data.volumeSeedMs === 'number' ? data.volumeSeedMs : null, results };
  } catch (e) {
    console.error(`regression-summary: could not read perf/perf.json (${(e as Error).message})`);
    return undefined;
  }
}

function cell(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
}

function perfMarkdown(perf: Perf | undefined): string[] {
  if (!perf) return [];
  const lines = ['', '#### Catalogue speed (p95 budget per target)', ''];
  if (perf.volumeSeedMs !== null) lines.push(`Volume seed: ${(perf.volumeSeedMs / 1000).toFixed(1)} s`, '');
  if (perf.results.length === 0) {
    lines.push('No speed results were recorded.');
    return lines;
  }
  lines.push('| Target | n | p50 (ms) | p95 (ms) | max (ms) | Budget (ms) | Result |', '|---|---|---|---|---|---|---|');
  for (const r of perf.results) {
    lines.push(`| ${cell(r.target)} | ${r.n} | ${r.p50} | ${r.p95} | ${r.max} | ${r.budgetMs} | ${r.pass ? 'pass' : 'FAIL'} |`);
  }
  return lines;
}

function markdown(summary: Summary): string {
  const lines = [`### Test results — job \`${summary.job}\``, ''];
  if (summary.suites.length === 0) {
    lines.push('No test results were found.', ...perfMarkdown(summary.perf), '');
    return lines.join('\n');
  }
  lines.push('| Suite | Passed | Failed | Skipped | Duration (s) |', '|---|---|---|---|---|');
  for (const s of summary.suites) {
    lines.push(`| ${s.suite} | ${s.passed} | ${s.failed} | ${s.skipped} | ${(s.durationMs / 1000).toFixed(1)} |`);
  }
  const failures = summary.suites.flatMap((s) => s.failures.map((f) => ({ suite: s.suite, ...f })));
  if (failures.length > 0) {
    lines.push('', '#### Failures', '');
    for (const f of failures.slice(0, 50)) lines.push(`- **${f.suite}** ${cell(f.name)} — ${cell(f.message.slice(0, 300))}`);
    if (failures.length > 50) lines.push(`- …and ${failures.length - 50} more (see summary.json)`);
  }
  lines.push(...perfMarkdown(summary.perf));
  lines.push('');
  return lines.join('\n');
}

function main(): void {
  const job = arg('job') ?? 'unknown';
  let suites: Suite[] = [];
  try {
    suites = collect();
  } catch (e) {
    console.error(`regression-summary: ${(e as Error).message}`);
  }
  const perf = collectPerf();
  const summary: Summary = perf ? { job, suites, perf } : { job, suites };
  try {
    mkdirSync(RESULTS, { recursive: true });
    writeFileSync(join(RESULTS, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  } catch (e) {
    console.error(`regression-summary: could not write summary.json (${(e as Error).message})`);
  }
  const md = markdown(summary);
  const target = process.env.GITHUB_STEP_SUMMARY;
  try {
    if (target) appendFileSync(target, `${md}\n`);
    else process.stdout.write(`${md}\n`);
  } catch {
    process.stdout.write(`${md}\n`);
  }
}

try {
  main();
} catch (e) {
  console.error(`regression-summary: ${(e as Error).message}`);
}
process.exit(0);
