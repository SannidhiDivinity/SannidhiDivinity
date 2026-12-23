// apply-dev-migrations.yml verify-only mode and readable types diff (follow-up to PR 16, 2026-12-23).
// versions=none re-runs the read-only post-checks and the types comparison without pushing anything; a types
// mismatch prints the (capped) diff in the log because the evidence artifact cannot always be downloaded.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseYaml, type YamlValue } from '../../fixtures/parse/yaml';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
type Obj = { [key: string]: YamlValue };
type Step = Obj & { name?: string; run?: string; if?: string };
const asObj = (v: YamlValue | undefined): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const steps = (): Step[] =>
  (asObj(asObj(asObj(parseYaml(readFileSync(join(ROOT, '.github/workflows/apply-dev-migrations.yml'), 'utf8'))).jobs).apply)
    .steps ?? []) as Step[];
const step = (re: RegExp): Step => {
  const s = steps().find((x) => re.test(String(x.run ?? '')));
  expect(s, `step matching ${re}`).toBeDefined();
  return s as Step;
};

describe('apply-dev-migrations.yml verify-only mode (versions=none)', () => {
  it('accepts none as versions', () => {
    expect(String(step(/INPUT_VERSIONS" =~/).run)).toMatch(/\|\|\s*\[ "\$INPUT_VERSIONS" = none \]/);
  });

  it('refuses to continue when versions is none but something is pending, and never dry-runs or pushes then', () => {
    const run = String(step(/"\$pending" != "\$INPUT_VERSIONS"/).run);
    expect(run).toMatch(/\[ "\$INPUT_VERSIONS" = none \][\s\S]*\[ -z "\$pending" \] \|\| \{[^}]*exit 1; \}/);
    const elseBranch = run.slice(run.lastIndexOf('else'));
    expect(elseBranch).toContain('supabase db push --remote --dry-run');
  });

  it('skips the push step when versions is none', () => {
    expect(step(/db push --remote --yes/).if).toBe("env.INPUT_VERSIONS != 'none'");
  });

  it('skips the feature pre-checks when versions is none (they describe the database before the migrations)', () => {
    expect(String(step(/CHECK_DIR\/pre\.sql/).run)).toMatch(/if \[ "\$INPUT_VERSIONS" = none \]; then echo '\[\]' > evidence\/pre-checks\.json; else q "\$CHECK_DIR\/pre\.sql"/);
  });

  it('still runs the post-checks and the types comparison in every mode', () => {
    const post = step(/CHECK_DIR\/post\.sql/);
    expect(post.if).toBeUndefined();
    expect(String(post.run)).toMatch(/diff -u src\/types\/database\.ts/);
  });

  it('prints a capped types diff in the log on a mismatch', () => {
    expect(String(step(/types\.diff/).run)).toMatch(/head -c 20000 evidence\/types\.diff/);
  });
});
