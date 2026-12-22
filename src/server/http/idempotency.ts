// Idempotent create ids (03a spec Part A FR-4, §5.3; C21 image ids). A form's Idempotency-Key maps to one
// primary key per user, so a retried submit hits the same row instead of creating a second one.
import 'server-only';
import { createHash } from 'node:crypto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Fixed Sannidhi namespace. Never change it: existing keys would map to new ids after a deploy. */
export const IDEMPOTENCY_NAMESPACE = '9a9def85-dfdf-4827-9882-81b08f0f5ffc';

/** RFC 9562 §5.5 UUIDv5 (SHA-1 over namespace bytes + UTF-8 name), lower-case canonical text. */
export function uuidV5(namespace: string, name: string): string {
  if (!UUID.test(namespace)) throw new TypeError('uuidV5: namespace must be a UUID');
  const ns = Buffer.from(namespace.replaceAll('-', ''), 'hex');
  const hash = createHash('sha1').update(ns).update(Buffer.from(name, 'utf8')).digest();
  const bytes = hash.subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** FR-4: the create id for `key` submitted by `userId` (a UUID, so ':' is an unambiguous separator). */
export function idFromKey(userId: string, key: string): string {
  return uuidV5(IDEMPOTENCY_NAMESPACE, `${userId}:${key}`);
}
