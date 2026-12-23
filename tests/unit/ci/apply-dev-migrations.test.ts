// Manual dev migration workflow `.github/workflows/apply-dev-migrations.yml` (architecture.md decision log,
// 2026-12-23). Static guards only; the real proof is the first dispatched run and its evidence artifact.
// The repository is public, so these lock down who can start it, where it can reach, and what it may print.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseYaml, type YamlValue } from '../../fixtures/parse/yaml';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const PATH = join(ROOT, '.github/workflows/apply-dev-migrations.yml');

type Obj = { [key: string]: YamlValue };
type Step = Obj & { name?: string; uses?: string; run?: string; if?: string };
const asObj = (v: YamlValue | undefined): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const raw = (): string => readFileSync(PATH, 'utf8');
const wf = (): Obj => asObj(parseYaml(raw()));
const jobs = (): Obj => asObj(wf().jobs);
const apply = (): Obj => asObj(jobs().apply);
const steps = (): Step[] => (apply().steps ?? []) as Step[];
const runs = (): string[] => steps().map((s) => (typeof s.run === 'string' ? s.run : '')).filter(Boolean);
const stepIndex = (re: RegExp): number => steps().findIndex((s) => re.test(String(s.run ?? '')));
// Comments are documentation; the guards below look at what runs.
const code = (): string => raw().split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

describe('apply-dev-migrations.yml: who can start it and where it reaches', () => {
  it('runs only on workflow_dispatch (no push, pull_request, schedule or workflow_call)', () => {
    const on = asObj(wf().on);
    expect(Object.keys(on)).toEqual(['workflow_dispatch']);
  });

  it('has exactly one job, which runs only from main', () => {
    expect(Object.keys(jobs())).toEqual(['apply']);
    expect(String(apply().if).replace(/\s+/g, ' ')).toBe("github.ref == 'refs/heads/main'");
  });

  it('uses the dev environment literally, with no target input, and never names staging or prod', () => {
    expect(apply().environment).toBe('dev');
    const inputs = asObj(asObj(asObj(wf().on).workflow_dispatch).inputs);
    expect(Object.keys(inputs).sort()).toEqual(['checks', 'versions']);
    expect(code()).not.toMatch(/staging|prod/i);
  });

  it('grants the token read-only repository access', () => {
    expect(asObj(wf().permissions)).toEqual({ contents: 'read' });
  });

  it('shares the regression-dev concurrency group so it never overlaps a dev regression run', () => {
    const c = asObj(wf().concurrency);
    expect(c.group).toBe('regression-dev');
    expect(c['cancel-in-progress']).toBe(false);
  });
});

describe('apply-dev-migrations.yml: no injection and no leaks', () => {
  it('never expands inputs or secrets inside a run script (they reach the shell only through env)', () => {
    for (const r of runs()) {
      expect(r).not.toMatch(/\$\{\{\s*(inputs|github\.event\.inputs|secrets)\./);
    }
  });

  it('reads secrets only in the job env', () => {
    const lines = code().split('\n').filter((l) => l.includes('secrets.'));
    expect(lines.map((l) => l.trim().split(':')[0]).sort()).toEqual(['SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD']);
  });

  it('never prints a secret, a connection string or a shell trace', () => {
    const all = runs().join('\n');
    expect(all).not.toMatch(/set\s+-[a-z]*x/);
    expect(all).not.toMatch(/(echo|printf|cat)[^\n]*\$\{?SUPABASE_(DB_PASSWORD|ACCESS_TOKEN)/);
    expect(all).not.toMatch(/postgres(ql)?:\/\/|--db-url|--password|\s-p\s+"?\$/);
  });

  it('never resets, repairs, seeds, pulls or includes unlisted migrations', () => {
    const all = runs().join('\n');
    expect(all).not.toMatch(/db\s+reset|migration\s+repair|db\s+pull|--include-all|--include-seed|--include-roles|seed/);
    expect(all).not.toMatch(/\bpsql\b/);
  });
});

describe('apply-dev-migrations.yml: fails closed around the push', () => {
  it('pushes exactly once, after the versions check, the dry run and the read-only pre-checks', () => {
    const pushes = runs().filter((r) => /db\s+push\s+--remote\s+--yes/.test(r));
    expect(pushes).toHaveLength(1);
    const push = stepIndex(/db\s+push\s+--remote\s+--yes/);
    expect(stepIndex(/"\$pending" != "\$INPUT_VERSIONS"/)).toBeGreaterThanOrEqual(0);
    expect(stepIndex(/"\$pending" != "\$INPUT_VERSIONS"/)).toBeLessThan(push);
    expect(stepIndex(/db push --remote --dry-run/)).toBeLessThan(push);
    expect(stepIndex(/CHECK_DIR\/pre\.sql/)).toBeLessThan(push);
    expect(stepIndex(/CHECK_DIR\/post\.sql/)).toBeGreaterThan(push);
  });

  it('validates the inputs against strict patterns before linking', () => {
    const v = stepIndex(/INPUT_VERSIONS" =~/);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(stepIndex(/supabase link/));
    expect(runs()[0]).toContain('^[0-9]{14}( [0-9]{14})*$');
  });

  it('runs every query with --read-only, and no step other than the push changes the database', () => {
    const all = runs().join('\n');
    const queries = all.match(/supabase db query[^\n]*/g) ?? [];
    expect(queries.length).toBeGreaterThan(0);
    for (const q of queries) expect(q).toContain('--read-only');
    expect(all.match(/db\s+push/g)?.length).toBe(2); // the dry run and the apply
  });

  it('compares row counts and ledger drift before and after, and checks the generated types', () => {
    const all = runs().join('\n');
    expect(all).toContain('row-counts-before.json');
    expect(all).toMatch(/diff evidence\/row-counts-before\.json evidence\/row-counts-after\.json/);
    expect(all).toContain('ledger-drift-before.json');
    expect(all).toContain('ledger-drift-after.json');
    expect(all).toMatch(/diff -u src\/types\/database\.ts/);
  });

  it('uploads its evidence for 90 days even when it fails', () => {
    const up = steps().find((s) => String(s.uses ?? '').startsWith('actions/upload-artifact@v4'));
    expect(up?.if).toBe('always()');
    expect(asObj(up?.with).name).toBe('evidence-apply-dev-${{ github.run_id }}');
    expect(asObj(up?.with)['retention-days']).toBe(90);
  });
});

describe('dev check SQL is a single read-only SELECT', () => {
  const files = [
    'scripts/dev-db/row-counts.sql',
    'scripts/dev-db/ledger-drift.sql',
    ...readdirSync(join(ROOT, 'sdlc/features'), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .flatMap((d) => {
        try {
          return readdirSync(join(ROOT, 'sdlc/features', d.name, 'dev-checks')).map(
            (f) => `sdlc/features/${d.name}/dev-checks/${f}`,
          );
        } catch {
          return [];
        }
      }),
  ];

  it('the 03b pre and post checks exist', () => {
    expect(files).toContain('sdlc/features/03b-stock-ops-pricing/dev-checks/pre.sql');
    expect(files).toContain('sdlc/features/03b-stock-ops-pricing/dev-checks/post.sql');
  });

  it.each(files)('%s has one statement, starts with select/with, and calls no write function', (f) => {
    const sql = readFileSync(join(ROOT, f), 'utf8')
      .split('\n')
      .filter((l) => !/^\s*--/.test(l))
      .join('\n')
      .trim();
    expect(sql).toMatch(/^(select|with)\b/i);
    expect(sql.replace(/;\s*$/, '')).not.toContain(';');
    expect(sql).not.toMatch(/\b(insert|update|delete|truncate|alter|create|drop|grant|revoke|do)\b\s/i);
    expect(sql).not.toMatch(/\b(adjust_stock|bulk_price_apply|receive_stock|reserve_stock|release_stock)\s*\(/i);
  });
});
