// Harness self-check: fixture identities and target detection (spec Part C §4, zero-growth rules 1–2).
import { describe, expect, it } from 'vitest';
import {
  e2eTarget,
  FIXTURE_USERS,
  grantTargetEmail,
  otpSource,
  PRINCIPALS,
  SIGNED_IN_PRINCIPALS,
  storageStatePath,
} from '../../fixtures/users';
import { assertNotProd } from '../../fixtures/admin-client';

const env = (v: Record<string, string>) => v as unknown as NodeJS.ProcessEnv;

describe('fixture users', () => {
  it('Zero-growth 2 one fixed user per signed-in principal, spec names, @sannidhi.test', () => {
    expect(Object.keys(FIXTURE_USERS).sort()).toEqual([...SIGNED_IN_PRINCIPALS].sort());
    expect(Object.values(FIXTURE_USERS).map((u) => u.email).sort()).toEqual(
      [
        'e2e-customer@sannidhi.test',
        'e2e-store-admin@sannidhi.test',
        'e2e-inventory@sannidhi.test',
        'e2e-fulfilment@sannidhi.test',
        'e2e-priest-coord@sannidhi.test',
        'e2e-prohithar@sannidhi.test',
      ].sort(),
    );
  });

  it('AC-12 each staff fixture holds exactly its own role; the customer holds none', () => {
    for (const u of Object.values(FIXTURE_USERS)) {
      expect(u.roles).toEqual(u.principal === 'customer' ? [] : [u.principal]);
    }
  });

  it('AC-12 seven principals: five roles, customer, anon', () => {
    expect(PRINCIPALS).toHaveLength(7);
    expect(PRINCIPALS).toContain('anon');
  });

  it('Zero-growth 1 grant targets are per worker', () => {
    expect(grantTargetEmail(0)).toBe('e2e-grant-target-0@sannidhi.test');
    expect(grantTargetEmail(3)).toBe('e2e-grant-target-3@sannidhi.test');
    expect(() => grantTargetEmail(-1)).toThrow();
  });

  it('NFR-S3 storage state lives under gitignored test-results/', () => {
    expect(storageStatePath('customer')).toMatch(/test-results[\\/]\.auth[\\/]customer\.json$/);
  });
});

describe('target detection', () => {
  it('Zero-growth 1 E2E_TARGET wins; BASE_URL alone means hosted; nothing means local', () => {
    expect(e2eTarget(env({ E2E_TARGET: 'local', BASE_URL: 'https://x.example.test' }))).toBe('local');
    expect(e2eTarget(env({ BASE_URL: 'https://x.example.test' }))).toBe('hosted');
    expect(e2eTarget(env({}))).toBe('local');
    expect(() => e2eTarget(env({ E2E_TARGET: 'prod' }))).toThrow();
  });

  it('NFR-PR3 hosted never reads Mailpit by default', () => {
    expect(otpSource(env({ E2E_TARGET: 'hosted' }))).toBe('admin-api');
    expect(otpSource(env({ E2E_TARGET: 'local' }))).toBe('mailpit');
    expect(otpSource(env({ E2E_OTP_SOURCE: 'admin-api' }))).toBe('admin-api');
  });

  it('the harness refuses the production project ref', () => {
    expect(() => assertNotProd('https://prodref123.supabase.co', env({ SANNIDHI_PROD_REF: 'prodref123' }))).toThrow();
    expect(() => assertNotProd('https://devref456.supabase.co', env({ SANNIDHI_PROD_REF: 'prodref123' }))).not.toThrow();
  });
});
