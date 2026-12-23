// scripts/dev-db/strip-hosted-types-header.awk (apply-dev-migrations.yml types comparison, 2026-12-23).
// The hosted `supabase gen types --remote` output adds one __InternalSupabase PostgrestVersion block that the
// local generator (src/types/database.ts) leaves out (seen in run 51264522139). The awk script must remove exactly
// that block and nothing else, so any real schema difference still fails the comparison.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const AWK = join(ROOT, 'scripts/dev-db/strip-hosted-types-header.awk');
const LOCAL = readFileSync(join(ROOT, 'src/types/database.ts'), 'utf8');
const HEADER = [
  '  // Allows to automatically instantiate createClient with right options',
  "  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)",
  '  __InternalSupabase: {',
  "    PostgrestVersion: '17.2'",
  '  }',
];
const strip = (input: string): { out: string; ok: boolean } => {
  try {
    return { out: execFileSync('awk', ['-f', AWK], { input, encoding: 'utf8' }), ok: true };
  } catch {
    return { out: '', ok: false };
  }
};
// The hosted output: the local file with its blank "  " line after `export type Database = {` replaced by HEADER.
const hosted = (local: string): string => {
  const lines = local.split('\n');
  const at = lines.findIndex((l) => l === 'export type Database = {');
  expect(lines[at + 1]).toBe('  ');
  return [...lines.slice(0, at + 1), ...HEADER, ...lines.slice(at + 2)].join('\n');
};

describe('strip-hosted-types-header.awk', () => {
  it('turns the hosted output back into exactly src/types/database.ts', () => {
    const r = strip(hosted(LOCAL));
    expect(r.ok).toBe(true);
    expect(r.out).toBe(LOCAL);
  });

  it('leaves the local file unchanged', () => {
    expect(strip(LOCAL).out).toBe(LOCAL);
  });

  it('keeps a real schema difference (a renamed column still differs after stripping)', () => {
    const changed = hosted(LOCAL).replace('"reason_code": string | null', '"reason_kode": string | null');
    const r = strip(changed);
    expect(r.ok).toBe(true);
    expect(r.out).not.toBe(LOCAL);
  });

  it('fails on a partial or reshaped header instead of guessing', () => {
    const partial = hosted(LOCAL).replace("    PostgrestVersion: '17.2'\n", '    Other: 1\n');
    expect(strip(partial).ok).toBe(false);
  });

  it('is wired into apply-dev-migrations.yml before the types diff', () => {
    const wf = readFileSync(join(ROOT, '.github/workflows/apply-dev-migrations.yml'), 'utf8');
    const strip = wf.indexOf('awk -f scripts/dev-db/strip-hosted-types-header.awk evidence/dev-types-raw.ts > evidence/dev-types.ts');
    expect(strip).toBeGreaterThan(-1);
    expect(wf.indexOf('diff -u src/types/database.ts evidence/dev-types.ts')).toBeGreaterThan(strip);
  });
});
