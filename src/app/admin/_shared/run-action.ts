// Shared runner for the 03a admin server actions (spec Part A FR-3, FR-4, FR-11, AC-25; C16). Order is fixed:
// (1) requireActionRole before the form is read, (2) Zod over the form fields, (3) one service call with the
// caller's user-scoped client, (4) ActionResult; revalidatePath (admin paths only) on success. Never throws.
import 'server-only';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { AdminAction } from '@/lib/auth/permissions';
import { messages } from '@/lib/i18n/messages/en';
import { requireActionRole } from '@/server/auth/session';
import type { Db } from '@/server/supabase/server';
import { toActionError, type ActionError, type ActionResult } from './action-result';

export type ActionContext = { userId: string; db: Db };

type Parsed<P> = { ok: true; value: P } | { ok: false; error: ActionError };

const FIELD_COPY = messages.adminCatalogue.fields as Record<string, string>;

/** Zod issues → fieldErrors keyed by form field name (first path segment), one copy line per field. */
export function validationError(error: z.ZodError): ActionError {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? 'form');
    fieldErrors[field] ??= [FIELD_COPY[field] ?? FIELD_COPY.invalid ?? messages.api.errors.validation];
  }
  return { code: 'VALIDATION_FAILED', message: messages.api.errors.validation, fieldErrors };
}

export function parseWith<S extends z.ZodType>(schema: S, values: unknown): Parsed<z.output<S>> {
  const res = schema.safeParse(values);
  return res.success ? { ok: true, value: res.data } : { ok: false, error: validationError(res.error) };
}

/** Two parses of one form (e.g. a refined input schema plus its id/token fields): both values, or every field error. */
export function parseBoth<A, B>(a: Parsed<A>, b: Parsed<B>): Parsed<[A, B]> {
  if (a.ok && b.ok) return { ok: true, value: [a.value, b.value] };
  const fieldErrors = { ...(b.ok ? {} : b.error.fieldErrors), ...(a.ok ? {} : a.error.fieldErrors) };
  return { ok: false, error: { code: 'VALIDATION_FAILED', message: messages.api.errors.validation, fieldErrors } };
}

// ---- form readers

/** The raw string value ('' when absent or a File). */
export function text(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === 'string' ? v : '';
}

/** Blank ('' / whitespace / absent) → null, else the raw string (Zod trims). */
export function optional(fd: FormData, key: string): string | null {
  const v = text(fd, key);
  return v.trim() === '' ? null : v;
}

/** Every value of a repeated field, in order. */
export function list(fd: FormData, key: string): string[] {
  return fd.getAll(key).map((v) => (typeof v === 'string' ? v : ''));
}

/** 'true' / 'false' only; anything else is left as is so Zod refuses it. */
export const ActiveFlag = z.enum(['true', 'false']).transform((v) => v === 'true');

// ---- runner

const hasReplayed = (r: unknown): r is { replayed: boolean } =>
  typeof r === 'object' && r !== null && !Array.isArray(r) && typeof (r as { replayed?: unknown }).replayed === 'boolean';

export async function runAction<P, T>(
  action: AdminAction,
  formData: FormData,
  parse: (fd: FormData) => Parsed<P>,
  call: (ctx: ActionContext, input: P) => Promise<T>,
  paths: (input: P, result: T) => string[],
): Promise<ActionResult<T>> {
  let ctx: ActionContext;
  try {
    const guard = await requireActionRole(action);
    ctx = { userId: guard.userId, db: guard.supabase };
  } catch (e) {
    return { error: toActionError(e) };
  }

  const parsed = parse(formData);
  if (!parsed.ok) return { error: parsed.error };

  let result: T;
  try {
    result = await call(ctx, parsed.value);
  } catch (e) {
    return { error: toActionError(e) };
  }
  for (const p of paths(parsed.value, result)) {
    if (p.startsWith('/admin/')) revalidatePath(p);
  }
  return hasReplayed(result) ? { ok: true, data: result, replayed: result.replayed } : { ok: true, data: result };
}
