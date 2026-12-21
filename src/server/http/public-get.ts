// Public, read-only GET handlers (spec Part A §5.1): success is CDN-cacheable for 60 s, every error is no-store.
// Zod issues become 400 VALIDATION_FAILED with details.fieldErrors keyed by the offending field (an unknown
// query parameter is keyed by its own name). Field messages come from en.ts.
import type { z } from 'zod';
import { messages } from '@/lib/i18n/messages/en';
import { withErrors } from '@/server/http/respond';
import { validationError } from '@/server/http/validation';

export const PUBLIC_CACHE = 'public, s-maxage=60, stale-while-revalidate=300';
const NO_STORE = 'no-store';

const FIELD_MESSAGES: Record<string, string> = {
  q: messages.catalogue.api.queryLength,
};

export function publicFieldErrors(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const add = (field: string, message: string) => {
    if (!out[field]) out[field] = [message];
  };
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) add(key, messages.catalogue.api.unknownParam);
      continue;
    }
    const field = issue.path[0];
    if (typeof field !== 'string') continue;
    add(field, FIELD_MESSAGES[field] ?? messages.catalogue.api.invalidValue);
  }
  return out;
}

/** Parses with the schema; on failure throws 400 VALIDATION_FAILED with field errors. */
export function parsePublic<S extends z.ZodType>(schema: S, value: unknown, rename?: string): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  // A bare schema (e.g. the path slug) has no path: key its issues by the given name.
  const fieldErrors = rename ? { [rename]: [messages.catalogue.api.invalidValue] } : publicFieldErrors(parsed.error);
  throw validationError(fieldErrors);
}

export function publicJson(body: unknown): Response {
  return Response.json(body, { status: 200, headers: { 'Cache-Control': PUBLIC_CACHE } });
}

/** withErrors + Cache-Control: no-store on every non-2xx response. */
export function publicGet<A extends unknown[]>(handler: (...args: A) => Promise<Response>): (...args: A) => Promise<Response> {
  const wrapped = withErrors(handler);
  return async (...args: A) => {
    const res = await wrapped(...args);
    if (!res.ok) res.headers.set('Cache-Control', NO_STORE);
    return res;
  };
}
