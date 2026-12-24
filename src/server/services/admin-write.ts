// Shared write helpers for the 03a admin services (spec Part A FR-4, FR-5, §5.2 token rule, C22).
// - createIdempotent: insert with the id derived from the Idempotency-Key; a retry hits `<table>_pkey` and is
//   re-read: same values → replayed, other values → IDEMPOTENCY_CONFLICT.
// - updateWithToken: optimistic concurrency. The token is the `updated_at` string exactly as PostgREST returned
//   it, sent verbatim to `.eq('updated_at', …)` so Postgres compares it as timestamptz (never through Date,
//   never as text). 0 rows → re-read: the row already holds the submitted values (`replayKeys`; a computed
//   field such as a shown image's new sort_order is left out) → replayed, else CONFLICT.
// Both take the caller's user-scoped client (FR-1): RLS and the catalogue triggers decide every write.
import 'server-only';
import { z } from 'zod';
import { messages } from '@/lib/i18n/messages/en';
import { ExpectedUpdatedAt } from '@/lib/validation/admin-catalogue';
import { AppError, fromAdminPostgrest, internalError, type PostgrestLikeError } from '@/server/http/errors';
import type { Db } from '@/server/supabase/server';

export type Row = Record<string, unknown>;
export type AdminTable = 'categories' | 'products' | 'product_variants' | 'product_images' | 'pooja_types' | 'poojas' | 'kits' | 'store_settings';

// ---- the slice of the PostgREST builder these services use (rows are mapped by hand, so `unknown` is enough)

export type DbResult = { data: unknown; error: PostgrestLikeError | null; count?: number | null };

export interface LooseQuery extends PromiseLike<DbResult> {
  select(columns?: string, options?: { count?: 'exact'; head?: boolean }): LooseQuery;
  eq(column: string, value: unknown): LooseQuery;
  in(column: string, values: readonly unknown[]): LooseQuery;
  or(filters: string): LooseQuery;
  order(column: string, options?: { ascending?: boolean }): LooseQuery;
  range(from: number, to: number): LooseQuery;
  limit(n: number): LooseQuery;
  single(): LooseQuery;
  maybeSingle(): LooseQuery;
}

export interface LooseDb {
  from(table: string): {
    select(columns?: string, options?: { count?: 'exact'; head?: boolean }): LooseQuery;
    insert(values: Row | Row[]): LooseQuery;
    update(values: Row): LooseQuery;
  };
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<DbResult>;
}

/** The typed client seen through the loose builder slice (select strings with embeds are mapped by hand). */
export function loose(db: Db): LooseDb {
  return db as unknown as LooseDb;
}

// ---- errors

export function notFound(): AppError {
  return new AppError('NOT_FOUND', 404, messages.api.errors.notFound);
}

/** Throws VALIDATION_FAILED (400) before any database call when the token is missing or malformed (AC-34). */
export function assertToken(expectedUpdatedAt: unknown): string {
  const parsed = ExpectedUpdatedAt.safeParse(expectedUpdatedAt);
  if (!parsed.success || typeof expectedUpdatedAt !== 'string') {
    throw new AppError('VALIDATION_FAILED', 400, messages.api.errors.validation, {
      fieldErrors: { expectedUpdatedAt: [messages.adminCatalogue.errors.conflict] },
    });
  }
  // The submitted string itself, never the parsed/normalised value (C22).
  return expectedUpdatedAt;
}

const Uuid = z.uuid();

/** An id that is not a uuid can never match a row: report it as not found instead of a 22P02. */
export function assertId(id: unknown): string {
  if (typeof id !== 'string' || !Uuid.safeParse(id).success) throw notFound();
  return id;
}

// ---- value comparison (jsonb arrays/objects compare by value, key order ignored)

export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) return (a ?? null) === (b ?? null);
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => sameValue(v, b[i]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as Row);
    const kb = Object.keys(b as Row);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => Object.hasOwn(b as Row, k) && sameValue((a as Row)[k], (b as Row)[k]));
  }
  return false;
}

function holds(row: Row, values: Row, keys: readonly string[] = Object.keys(values)): boolean {
  return keys.every((k) => sameValue(row[k], values[k]));
}

function isPkeyViolation(error: PostgrestLikeError, table: string): boolean {
  return error.code === '23505' && (error.message ?? '').includes(`"${table}_pkey"`);
}

// ---- FR-4 idempotent create

export async function createIdempotent(
  db: Db,
  table: AdminTable,
  id: string,
  row: Row,
  compareKeys: readonly string[],
): Promise<{ row: Row; replayed: boolean }> {
  const q = loose(db);
  const inserted = await q.from(table).insert({ id, ...row }).select('*').single();
  if (!inserted.error) return { row: inserted.data as Row, replayed: false };
  if (!isPkeyViolation(inserted.error, table)) throw fromAdminPostgrest(inserted.error);

  const again = await q.from(table).select('*').eq('id', id).maybeSingle();
  if (again.error) throw fromAdminPostgrest(again.error);
  if (!again.data) throw internalError(`idempotent create re-read found no row table=${table}`);
  const existing = again.data as Row;
  if (!holds(existing, row, compareKeys)) {
    throw new AppError('IDEMPOTENCY_CONFLICT', 409, messages.catalogue.errors.idempotencyConflict);
  }
  return { row: existing, replayed: true };
}

// ---- FR-5 optimistic update

export type ConflictCurrent = (row: Row) => Record<string, unknown>;

export async function updateWithToken(
  db: Db,
  table: AdminTable,
  id: string,
  patch: Row,
  expectedUpdatedAt: string,
  toCurrent: ConflictCurrent,
  replayKeys: readonly string[] = Object.keys(patch),
): Promise<{ row: Row; replayed: boolean }> {
  const token = assertToken(expectedUpdatedAt);
  const rowId = assertId(id);
  const q = loose(db);
  const updated = await q.from(table).update(patch).eq('id', rowId).eq('updated_at', token).select('*');
  if (updated.error) throw fromAdminPostgrest(updated.error);
  const rows = (updated.data ?? []) as Row[];
  if (rows.length === 1 && rows[0]) return { row: rows[0], replayed: false };

  const current = await q.from(table).select('*, updater:profiles(email)').eq('id', rowId).maybeSingle();
  if (current.error) throw fromAdminPostgrest(current.error);
  if (!current.data) throw notFound();
  const { updater, ...row } = current.data as Row & { updater?: { email?: unknown } | null };
  if (holds(row, patch, replayKeys)) return { row, replayed: true };
  const email = updater && typeof updater.email === 'string' && updater.email ? updater.email : null;
  throw new AppError('CONFLICT', 409, messages.adminCatalogue.errors.conflict, {
    current: toCurrent(row),
    updatedAt: row.updated_at,
    updatedBy: email ? { email } : null,
  });
}
