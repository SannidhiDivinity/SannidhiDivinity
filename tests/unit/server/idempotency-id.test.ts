// 03a step 7 — idempotent create ids (spec Part A FR-4, §5.3 `idFromKey`; Part C FR-4/FR-5 row; C21 image ids).
// Contract ('@/server/http/idempotency'; may `import 'server-only'`, mocked here):
//   uuidV5(namespace: string, name: string): string
//     RFC 9562 §5.5 UUIDv5: SHA-1 (node:crypto) over the 16 namespace bytes + UTF-8 name; version nibble 5,
//     variant 10xx; lower-case canonical 8-4-4-4-12 text. Throws when namespace is not a UUID.
//   IDEMPOTENCY_NAMESPACE: string — fixed constant UUID chosen for Sannidhi (not nil, not an RFC well-known
//     namespace); never generated at runtime, so a retry after a redeploy maps to the same id.
//   idFromKey(userId: string, key: string): string === uuidV5(IDEMPOTENCY_NAMESPACE, `${userId}:${key}`)
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { IDEMPOTENCY_NAMESPACE, idFromKey, uuidV5 } from '@/server/http/idempotency';

const NS_DNS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const NS_URL = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';
const NS_OID = '6ba7b812-9dad-11d1-80b4-00c04fd430c8';
const NS_X500 = '6ba7b814-9dad-11d1-80b4-00c04fd430c8';
const V5 = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const SA = 'a1000000-0000-4000-8000-0000000000a1';
const IO = 'a1000000-0000-4000-8000-0000000000a2';
const KEY = '5f0c7c2e-3b7a-4c1e-9d55-2f1a0b6c9e01';

describe('uuidV5 (RFC 9562 vectors)', () => {
  it.each([
    // RFC 9562 Appendix A.4 (also RFC 4122 errata): DNS namespace, "www.example.com"
    [NS_DNS, 'www.example.com', '2ed6657d-e927-568b-95e1-2665a8aea6a2'],
    // cross-checked with Python uuid.uuid5
    [NS_DNS, 'python.org', '886313e1-3b8a-5372-9b90-0c9aee199e5d'],
    [NS_URL, 'https://sannidhi.test/x', 'abd84821-126a-55d6-a391-914792fc6da3'],
  ])('uuidV5(%s, %j) = %s', (ns, name, expected) => {
    expect(uuidV5(ns, name)).toBe(expected);
  });

  it('accepts an upper-case namespace and still returns lower-case', () => {
    expect(uuidV5(NS_DNS.toUpperCase(), 'www.example.com')).toBe('2ed6657d-e927-568b-95e1-2665a8aea6a2');
  });

  it('hashes the name as UTF-8 (Tamil text gives a stable v5 id)', () => {
    const a = uuidV5(NS_DNS, 'விளக்கு');
    expect(a).toMatch(V5);
    expect(uuidV5(NS_DNS, 'விளக்கு')).toBe(a);
    expect(a).not.toBe(uuidV5(NS_DNS, 'vilakku'));
  });

  it.each([['not-a-uuid'], [''], ['6ba7b810-9dad-11d1-80b4-00c04fd430c']])('throws for namespace %j', (ns) => {
    expect(() => uuidV5(ns, 'x')).toThrow();
  });
});

describe('idFromKey (FR-4, C21)', () => {
  it('FR-4 IDEMPOTENCY_NAMESPACE is a fixed UUID, not nil and not an RFC well-known namespace', () => {
    expect(IDEMPOTENCY_NAMESPACE).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect([NS_DNS, NS_URL, NS_OID, NS_X500, '00000000-0000-0000-0000-000000000000']).not.toContain(IDEMPOTENCY_NAMESPACE);
  });

  it('FR-4 the namespace is a constant: a fresh module load gives the same value and the same ids', async () => {
    const first = idFromKey(SA, KEY);
    vi.resetModules();
    const again = await import('@/server/http/idempotency');
    expect(again.IDEMPOTENCY_NAMESPACE).toBe(IDEMPOTENCY_NAMESPACE);
    expect(again.idFromKey(SA, KEY)).toBe(first);
  });

  it('FR-4 idFromKey = uuidV5(namespace, `${userId}:${key}`)', () => {
    expect(idFromKey(SA, KEY)).toBe(uuidV5(IDEMPOTENCY_NAMESPACE, `${SA}:${KEY}`));
  });

  it('FR-4 is a v5 UUID and deterministic (a retry with the same key hits the same primary key)', () => {
    const id = idFromKey(SA, KEY);
    expect(id).toMatch(V5);
    expect(idFromKey(SA, KEY)).toBe(id);
  });

  it('FR-4 is distinct per user and per key', () => {
    const ids = new Set([idFromKey(SA, KEY), idFromKey(IO, KEY), idFromKey(SA, `${KEY.slice(0, -1)}2`)]);
    expect(ids.size).toBe(3);
  });

  it('FR-4 the name joins userId and key with ":" (not plain concatenation)', () => {
    // userId is always a UUID (no ':'), so `${userId}:${key}` is unambiguous
    expect(idFromKey(SA, KEY)).not.toBe(uuidV5(IDEMPOTENCY_NAMESPACE, `${SA}${KEY}`));
  });

  it('FR-4 does not return the key itself or the v4 key reshaped', () => {
    expect(idFromKey(SA, KEY)).not.toBe(KEY);
  });
});
