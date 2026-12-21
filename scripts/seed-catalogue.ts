// Fixture catalogue on a hosted dev/staging database (02 spec §6.3, plan steps 17/19). Raja runs this by hand,
// once, after the 02 migrations are on that database; no workflow runs it.
// Usage: DB_URL=<target database URL> SANNIDHI_PROD_REF=<prod project ref> \
//          npm run seed:catalogue -- --target <dev|staging|local>
// - `--target` must be dev, staging or local (prod is refused).
// - dev/staging: SANNIDHI_PROD_REF is required (fail closed) and the run is refused when that ref appears in the
//   DB_URL host or user name (direct `db.<ref>.supabase.co` and pooler `postgres.<ref>@…` forms).
//   local: the host must be exactly 127.0.0.1 or localhost.
// - Prints the target and host (never the password or the URL) and asks for a typed `yes`.
// - Then runs `psql -v ON_ERROR_STOP=1 -f supabase/seed.sql` once; the password goes to psql as PGPASSWORD, never
//   in argv. The seed is idempotent (fixed ids, `on conflict do nothing`, idempotency keys), so a re-run is a no-op.
// - Runs nothing else: schema changes are Raja's separate, earlier step.
// Exit codes: 0 seeded · 1 usage, env, refused target or psql failure · 2 not confirmed.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SEED = join(ROOT, 'supabase', 'seed.sql');
const USAGE = 'Usage: DB_URL=… SANNIDHI_PROD_REF=… npm run seed:catalogue -- --target <dev|staging|local>';
const TARGETS = ['dev', 'staging', 'local'] as const;
type Target = (typeof TARGETS)[number];
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

class ExitError extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message);
  }
}

function parseTarget(argv: string[]): Target {
  let target: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--target') target = argv[++i];
    else if (a.startsWith('--target=')) target = a.slice('--target='.length);
  }
  if (target === undefined || target === '') throw new ExitError(`Missing --target.\n${USAGE}`, 1);
  if (target === 'prod') throw new ExitError(`--target prod is refused: the fixture catalogue never goes to prod.\n${USAGE}`, 1);
  if (!(TARGETS as readonly string[]).includes(target)) throw new ExitError(`Unknown --target "${target}".\n${USAGE}`, 1);
  return target as Target;
}

type Db = { host: string; port: string; user: string; database: string; password: string; sslmode: string | null };

function parseDbUrl(raw: string | undefined): Db {
  if (!raw || raw.trim() === '') throw new ExitError('Missing environment variable DB_URL (the target database URL).', 1);
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ExitError('DB_URL is not a valid URL.', 1);
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new ExitError(`DB_URL must use postgres:// or postgresql:// (got ${url.protocol}).`, 1);
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!host) throw new ExitError('DB_URL has no host.', 1);
  return {
    host,
    port: url.port || '5432',
    user: decodeURIComponent(url.username) || 'postgres',
    database: decodeURIComponent(url.pathname.replace(/^\//, '')) || 'postgres',
    password: decodeURIComponent(url.password),
    sslmode: url.searchParams.get('sslmode'),
  };
}

function checkTarget(target: Target, db: Db): void {
  if (target === 'local') {
    if (!LOCAL_HOSTS.has(db.host)) throw new ExitError(`--target local needs host 127.0.0.1 or localhost (got "${db.host}").`, 1);
    return;
  }
  const prodRef = process.env.SANNIDHI_PROD_REF?.trim().toLowerCase();
  if (!prodRef) {
    throw new ExitError('Missing environment variable SANNIDHI_PROD_REF (the prod project ref, so prod can be refused).', 1);
  }
  if (db.host.toLowerCase().includes(prodRef) || db.user.toLowerCase().includes(prodRef)) {
    throw new ExitError('Refusing: DB_URL points at the prod project. The fixture catalogue never goes to prod.', 1);
  }
}

/** First line typed on stdin, or null if stdin closes first. */
function ask(question: string): Promise<string | null> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, terminal: false });
    let answered = false;
    rl.on('line', (line) => {
      answered = true;
      rl.close();
      resolve(line);
    });
    rl.on('close', () => {
      if (!answered) resolve(null);
    });
    process.stdout.write(question);
  });
}

function runPsql(db: Db, target: Target): Promise<number> {
  const env: NodeJS.ProcessEnv = { ...process.env, PGPASSWORD: db.password || undefined };
  delete env.DB_URL;
  delete env.DATABASE_URL;
  if (!env.PGPASSWORD) delete env.PGPASSWORD;
  env.PGSSLMODE = db.sslmode ?? (target === 'local' ? 'disable' : 'require');
  const args = ['-v', 'ON_ERROR_STOP=1', '-h', db.host, '-p', db.port, '-U', db.user, '-d', db.database, '-f', SEED];
  return new Promise((resolve) => {
    const child = spawn('psql', args, { stdio: 'inherit', env });
    child.on('error', (e) => {
      console.error(`seed:catalogue: could not start psql (${e.message}). Install the PostgreSQL client.`);
      resolve(1);
    });
    child.on('close', (code) => resolve(code ?? 1));
  });
}

async function main(): Promise<number> {
  const target = parseTarget(process.argv.slice(2));
  const db = parseDbUrl(process.env.DB_URL);
  checkTarget(target, db);

  console.log(`Target: ${target}`);
  console.log(`Database host: ${db.host} (port ${db.port}, user ${db.user})`);
  console.log('This loads the fixture catalogue (supabase/seed.sql). Re-runs are no-ops.');
  const answer = await ask('Type yes to continue: ');
  if (answer === null || answer.trim() !== 'yes') {
    console.error('seed:catalogue: not confirmed; nothing was run.');
    return 2;
  }

  const code = await runPsql(db, target);
  if (code !== 0) {
    console.error(`seed:catalogue: psql exited with ${code}.`);
    return code;
  }
  console.log(`seed:catalogue: fixture catalogue loaded on ${target} (${db.host}).`);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    if (e instanceof ExitError) {
      console.error(`seed:catalogue: ${e.message}`);
      process.exit(e.code);
    }
    console.error(`seed:catalogue: ${(e as Error).message}`);
    process.exit(1);
  },
);
