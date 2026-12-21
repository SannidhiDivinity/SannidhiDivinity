// Request parsing for /api/v1/** (spec §5.1): Zod issues become 400 VALIDATION_FAILED with
// details.fieldErrors; malformed JSON is a 400, never a 500. Field messages come from en.ts.
import type { z } from 'zod';
import { messages } from '@/lib/i18n/messages/en';
import { IdempotencyKey } from '@/lib/validation/staff-roles';
import { AppError } from '@/server/http/errors';

const FIELD_MESSAGES: Record<string, string> = {
  email: messages.staff.errors.invalidEmail,
  role: messages.staff.errors.chooseRole,
  reason: messages.staff.errors.reasonTooShort,
};

export function validationError(fieldErrors?: Record<string, string[]>): AppError {
  return new AppError(
    'VALIDATION_FAILED',
    400,
    messages.api.errors.validation,
    fieldErrors && Object.keys(fieldErrors).length > 0 ? { fieldErrors } : undefined,
  );
}

/** One copy message per field (from en.ts); unknown keys and body-level problems carry no field. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (typeof field !== 'string' || !(field in FIELD_MESSAGES)) continue;
    out[field] = [FIELD_MESSAGES[field]];
  }
  return out;
}

export function parseWith<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw validationError(fieldErrorsOf(parsed.error));
  return parsed.data;
}

export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.trim() === '') throw validationError();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw validationError();
  }
}

/** Idempotency-Key is accepted (≤ 255 chars) but unused in 01: grant and revoke are idempotent. */
export function checkIdempotencyKey(req: Request): void {
  const key = req.headers.get('idempotency-key');
  if (key !== null && !IdempotencyKey.safeParse(key).success) throw validationError();
}
