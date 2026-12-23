// Removes secrets and session tokens from hosted test output before anyone else can read it: Playwright errors print
// every request header, and evidence artifacts and job logs are readable by more people than the secrets are.
// Usage (repo root): tsx scripts/redact-evidence.ts <dir>...   rewrites the files in place
//                    <command> | tsx scripts/redact-evidence.ts --stream
// Exits non-zero on any error; the workflow then deletes the evidence instead of uploading it.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const MASK = '[redacted]';
const SECRET_ENV = ['VERCEL_AUTOMATION_BYPASS_SECRET', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY'];
const secrets = SECRET_ENV.map((name) => process.env[name] ?? '').filter((value) => value !== '');
// None of these can match a quote or a backslash, so JSON, XML and HTML stay valid.
const PATTERNS: [RegExp, string][] = [
  [/(sb-[\w-]+-auth-token[\w.-]*=)[^;\s\\"'<>&]+/g, `$1${MASK}`],
  [/(token_hash=)[^;\s\\"'<>&]+/g, `$1${MASK}`],
  [/eyJ[\w-]+\.[\w-]+\.[\w-]*/g, MASK],
];
// How Playwright's html reporter embeds its data in index.html.
const EMBEDDED_ZIP = /(<template id="playwrightReportBase64">data:application\/zip;base64,)([^<]*)/;

function redact(text: string): string {
  const withoutSecrets = secrets.reduce((out, secret) => out.replaceAll(secret, MASK), text);
  return PATTERNS.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), withoutSecrets);
}

function redactZip(base64: string): string {
  const work = mkdtempSync(join(tmpdir(), 'redact-evidence-'));
  try {
    const content = join(work, 'content');
    writeFileSync(join(work, 'in.zip'), Buffer.from(base64, 'base64'));
    execFileSync('unzip', ['-q', join(work, 'in.zip'), '-d', content]);
    redactDir(content);
    execFileSync('zip', ['-q', '-r', join(work, 'out.zip'), '.'], { cwd: content });
    return readFileSync(join(work, 'out.zip')).toString('base64');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function redactDir(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      redactDir(path);
    } else if (entry.name.endsWith('.zip')) {
      rmSync(path); // a trace: full of request headers, and hosted runs should not record any
    } else {
      // latin1 maps bytes one to one, so images and UTF-8 text come back unchanged.
      const before = readFileSync(path, 'latin1');
      let after = redact(before);
      if (entry.name.endsWith('.html')) {
        after = after.replace(EMBEDDED_ZIP, (_match, prefix: string, base64: string) => prefix + redactZip(base64));
      }
      if (after !== before) writeFileSync(path, after, 'latin1');
    }
  }
}

const args = process.argv.slice(2);
if (args.includes('--stream')) {
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) console.log(redact(line));
} else {
  for (const dir of args) if (existsSync(dir)) redactDir(dir);
}
