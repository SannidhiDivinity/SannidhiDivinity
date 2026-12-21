// Step 9 — sign-in input validation (spec §5.2, AC-4, FR-2).
// Contract ('@/lib/validation/auth'): RequestOtpInput, VerifyOtpInput (zod v4 schemas, exactly as spec §5.2).
import { describe, expect, it } from 'vitest';
import { RequestOtpInput, VerifyOtpInput } from '@/lib/validation/auth';

describe('RequestOtpInput (AC-1, AC-4)', () => {
  it('AC-1 trims and lower-cases the email', () => {
    const r = RequestOtpInput.safeParse({ email: '  Asha.Test@Example.TEST ' });
    expect(r.success).toBe(true);
    expect(r.data?.email).toBe('asha.test@example.test');
  });

  it.each(['', 'not-an-email', 'a@', '@example.test', 'a b@example.test'])('AC-4 rejects malformed email %j', (email) => {
    const r = RequestOtpInput.safeParse({ email });
    expect(r.success).toBe(false);
    expect(r.error?.issues.some((i) => i.path[0] === 'email')).toBe(true);
  });

  it('AC-4 rejects an email longer than 254 characters', () => {
    const email = `${'a'.repeat(64)}@${'b'.repeat(180)}.example.test`;
    expect(email.length).toBeGreaterThan(254);
    expect(RequestOtpInput.safeParse({ email }).success).toBe(false);
  });

  it('FR-2 next is optional and at most 512 characters', () => {
    expect(RequestOtpInput.safeParse({ email: 'a@example.test' }).success).toBe(true);
    expect(RequestOtpInput.safeParse({ email: 'a@example.test', next: '/admin' }).data?.next).toBe('/admin');
    expect(RequestOtpInput.safeParse({ email: 'a@example.test', next: '/' + 'a'.repeat(511) }).success).toBe(true);
    expect(RequestOtpInput.safeParse({ email: 'a@example.test', next: '/' + 'a'.repeat(512) }).success).toBe(false);
  });
});

describe('VerifyOtpInput (AC-2, AC-4)', () => {
  it('AC-2 accepts a 6-digit code and normalises the email', () => {
    const r = VerifyOtpInput.safeParse({ email: ' A@Example.TEST', token: '012345' });
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ email: 'a@example.test', token: '012345' });
  });

  it.each(['12345', '1234567', 'abcdef', '12 345', ' 123456', '123456 ', '', '１２３４５６'])(
    'AC-4 rejects code %j',
    (token) => {
      const r = VerifyOtpInput.safeParse({ email: 'a@example.test', token });
      expect(r.success).toBe(false);
      expect(r.error?.issues.some((i) => i.path[0] === 'token')).toBe(true);
    },
  );

  it('AC-4 rejects a malformed email at the code step', () => {
    expect(VerifyOtpInput.safeParse({ email: 'nope', token: '123456' }).success).toBe(false);
  });
});
