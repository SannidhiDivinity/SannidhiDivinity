// Host guard for every test that writes to a database directly (DBM `tests/db/**`, perf `tests/perf/**`).
// Zero-growth rule 1: data-writing tests run only on ephemeral/local stacks. The guard runs BEFORE any
// connection is opened, so a hosted URL can never be reached. Pure: no `pg` import here.
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

export class NonLocalDatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NonLocalDatabaseError';
  }
}

/**
 * Returns the URL when it points at 127.0.0.1/localhost over postgres(ql)://, else throws.
 * The error message names the host only (never the full URL, which may hold a password).
 */
export function assertLocalDbUrl(url: string | undefined): string {
  if (!url || url.trim() === '') {
    throw new NonLocalDatabaseError('DB_URL is not set: DB tests need the local/ephemeral stack URL');
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new NonLocalDatabaseError('DB_URL is not a valid URL');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new NonLocalDatabaseError(`DB_URL must use postgres:// or postgresql:// (got ${parsed.protocol})`);
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!LOCAL_HOSTS.has(host)) {
    throw new NonLocalDatabaseError(`refusing to touch non-local database host "${host}" (only 127.0.0.1/localhost)`);
  }
  return url;
}
