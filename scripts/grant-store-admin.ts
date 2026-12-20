// First store_admin (spec AC-28, AC-29, FR-10). Usage:
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run grant:admin -- --email <email> [--yes]
//   (or: npx tsx --env-file=.env.local scripts/grant-store-admin.ts --email <email>)
// Uses its own service-role requests to PostgREST (never the app's admin client). Prints the target URL,
// never the key; asks for a typed "yes" unless --yes. Grants with insert … on conflict do nothing, no
// granted_by (the audit trigger records actor null, source 'service_role'). Re-running is a no-op.
// Exit codes: 0 granted or already held · 1 usage, env, unknown email or API error · 2 not confirmed.
import { createInterface } from 'node:readline';
import { z } from 'zod';

const USAGE = 'Usage: npm run grant:admin -- --email <email> [--yes]';
const Email = z.string().trim().toLowerCase().pipe(z.email().max(254));

class ExitError extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message);
  }
}

function parseArgs(argv: string[]): { email: string; yes: boolean } {
  let email: string | undefined;
  let yes = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--yes' || a === '-y') yes = true;
    else if (a === '--email') email = argv[++i];
    else if (a.startsWith('--email=')) email = a.slice('--email='.length);
  }
  if (email === undefined) throw new ExitError(`Missing --email.\n${USAGE}`, 1);
  const parsed = Email.safeParse(email);
  if (!parsed.success) throw new ExitError(`--email is not a valid email address.\n${USAGE}`, 1);
  return { email: parsed.data, yes };
}

function readEnv(): { url: string; key: string } {
  const url = process.env.SUPABASE_URL?.trim();
  if (!url) throw new ExitError('Missing environment variable SUPABASE_URL.', 1);
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY)?.trim();
  if (!key) throw new ExitError('Missing environment variable SUPABASE_SERVICE_ROLE_KEY.', 1);
  return { url: url.replace(/\/+$/, ''), key };
}

/** First line typed on stdin, or null if stdin closes first (never hangs, never exits 0 by accident). */
function ask(question: string): Promise<string | null> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: false });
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

type ApiError = { message?: string; code?: string };

async function api(url: string, key: string, path: string, init: RequestInit = {}): Promise<unknown> {
  const headers = new Headers(init.headers);
  headers.set('apikey', key);
  // Legacy service_role keys are JWTs and go in Authorization too; new secret keys go in apikey only.
  if (key.split('.').length === 3) headers.set('authorization', `Bearer ${key}`);
  headers.set('accept', 'application/json');
  let res: Response;
  try {
    res = await fetch(`${url}/rest/v1/${path}`, { ...init, headers });
  } catch {
    throw new ExitError(`Could not reach ${url}.`, 1);
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const err = (body ?? {}) as ApiError;
    const detail = [err.code, err.message].filter(Boolean).join(' ');
    throw new ExitError(`Supabase API error (HTTP ${res.status})${detail ? `: ${detail}` : ''}.`, 1);
  }
  return body;
}

async function main(): Promise<number> {
  const { email, yes } = parseArgs(process.argv.slice(2));
  const { url, key } = readEnv();

  console.log(`Target Supabase project: ${url}`);
  console.log(`Grant store_admin to: ${email}`);
  if (!yes) {
    const answer = await ask('Type "yes" to continue: ');
    if (answer === null || answer.trim() !== 'yes') {
      console.error('\nNot confirmed. Nothing was changed.');
      return 2;
    }
  }

  // Exact match on the normalised email (no ilike: "_" and "%" would be wildcards).
  const people = (await api(url, key, `profiles?select=id&email=eq.${encodeURIComponent(email)}&limit=2`)) as { id: string }[] | null;
  if (!people || people.length !== 1) {
    throw new ExitError('No account with that email. Sign in once first, then run this again.', 1);
  }

  const inserted = (await api(url, key, 'staff_roles?on_conflict=user_id,role&select=id', {
    method: 'POST',
    headers: { 'content-type': 'application/json', prefer: 'resolution=ignore-duplicates,return=representation' },
    body: JSON.stringify({ user_id: people[0].id, role: 'store_admin' }),
  })) as { id: string }[] | null;

  if (!inserted || inserted.length === 0) {
    console.log(`${email} is already store_admin. Nothing to do.`);
  } else {
    console.log(`Granted store_admin to ${email}.`);
  }
  return 0;
}

function redact(message: string): string {
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY)?.trim();
  return key ? message.split(key).join('[redacted]') : message;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((e: unknown) => {
    // Never a stack trace or the key: only our own message, or the error's type.
    const message = e instanceof ExitError ? e.message : `Unexpected error (${e instanceof Error ? e.name : typeof e}).`;
    console.error(redact(message));
    process.exitCode = e instanceof ExitError ? e.code : 1;
  });
