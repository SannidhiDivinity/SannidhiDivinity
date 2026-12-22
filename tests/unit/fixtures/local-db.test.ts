// 02 step 4 — host guard used by DBM (`tests/db/**`) and perf tests (zero-growth rule 1, plan Tags line).
import { describe, expect, it } from 'vitest';
import { assertLocalDbUrl, NonLocalDatabaseError } from '../../fixtures/local-db';

describe('assertLocalDbUrl (DBM/perf host guard)', () => {
  it.each([
    'postgresql://postgres@127.0.0.1:54322/postgres',
    'postgres://postgres@localhost:5432/postgres',
  ])('accepts a local URL %s', (url) => {
    expect(assertLocalDbUrl(url)).toBe(url);
  });

  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['garbage', 'not a url'],
    ['http scheme', 'http://127.0.0.1:54322/postgres'],
    ['hosted pooler', 'postgresql://postgres.example@aws-0-ap-south-1.pooler.supabase.com:6543/postgres'],
    ['hosted direct', 'postgresql://postgres@db.example.supabase.co:5432/postgres'],
    ['lookalike host', 'postgresql://postgres@127.0.0.1.example.test:5432/postgres'],
    ['private LAN', 'postgresql://postgres@10.0.0.5:5432/postgres'],
  ])('refuses %s', (_label, url) => {
    expect(() => assertLocalDbUrl(url)).toThrow(NonLocalDatabaseError);
  });

  it('never echoes a password from the URL in its error', () => {
    // built at runtime so no credential-shaped URL literal sits in the repo
    const u = new URL('postgresql://db.example.supabase.co:5432/postgres');
    u.username = 'postgres';
    u.password = 'placeholder-pw';
    let message = '';
    try {
      assertLocalDbUrl(u.toString());
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('db.example.supabase.co');
    expect(message).not.toContain('placeholder-pw');
  });
});
