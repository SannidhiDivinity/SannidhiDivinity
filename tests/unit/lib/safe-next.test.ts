// Step 8 — safeNext (FR-2, AC-5 open-redirect safe).
// Contract: `export function safeNext(v?: string | null): string` from '@/lib/auth/safe-next'.
// Returns v only when it matches ^/(?!/|\\) and is at most 512 characters; otherwise '/'.
// Also returns '/' for values holding ASCII control characters (tab, CR, LF, …): browsers strip
// them from Location headers, so '/\t/evil.example' would become '//evil.example'.
import { describe, expect, it } from 'vitest';
import { safeNext } from '@/lib/auth/safe-next';

describe('safeNext (AC-5, FR-2)', () => {
  it.each([
    ['/', '/'],
    ['/admin', '/admin'],
    ['/admin/staff', '/admin/staff'],
    ['/admin/staff?role=store_admin#list', '/admin/staff?role=store_admin#list'],
    ['/sign-in?next=%2Fadmin', '/sign-in?next=%2Fadmin'],
  ])('AC-5 keeps the same-origin path %j', (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });

  it.each([undefined, null, ''])('AC-5 defaults %j to /', (input) => {
    expect(safeNext(input)).toBe('/');
  });

  it.each([
    'https://evil.example',
    'http://evil.example/admin',
    '//evil.example',
    '///evil.example',
    '/\\evil.example',
    '\\\\evil.example',
    '\\/evil.example',
    'evil.example',
    'admin',
    'javascript:alert(1)',
    'data:text/html,hi',
    ' /admin',
    '%2F%2Fevil.example',
  ])('AC-5 rejects %j and returns /', (input) => {
    expect(safeNext(input)).toBe('/');
  });

  it.each(['/\t/evil.example', '/\n/evil.example', '/\r\n/evil.example', '/admin\u0000'])(
    'AC-5 rejects control characters that browsers strip (%j)',
    (input) => {
      expect(safeNext(input)).toBe('/');
    },
  );

  it('FR-2 accepts a path of exactly 512 characters', () => {
    const path = '/' + 'a'.repeat(511);
    expect(safeNext(path)).toBe(path);
  });

  it('FR-2 rejects a path longer than 512 characters', () => {
    expect(safeNext('/' + 'a'.repeat(512))).toBe('/');
  });
});
