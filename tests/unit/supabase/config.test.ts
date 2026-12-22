// Step 6 — supabase/config.toml, email template and seed (spec §6.4, FR-1, NFR-PR3, plan step 6).
// Local stack only: the hosted dev project is configured by Raja (spec §7), never from this file.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseToml, type TomlTable, type TomlValue } from '../../fixtures/parse/toml';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const CONFIG = join(ROOT, 'supabase/config.toml');
const TEMPLATE_PATH = './supabase/templates/magic-link.html';

const config = (): TomlTable => parseToml(readFileSync(CONFIG, 'utf8'));
const at = (path: string): TomlValue | undefined =>
  path.split('.').reduce<TomlValue | undefined>((cur, k) => {
    if (cur && typeof cur === 'object' && !Array.isArray(cur)) return (cur as TomlTable)[k];
    return undefined;
  }, config());

describe('toml-lite helper (self-check)', () => {
  it('parses tables, dotted keys, arrays and comments', () => {
    const t = parseToml('a = 1 # c\n[x.y]\nb = "s#t"\nc = [\n  "p",\n  "q",\n]\nd = true\n');
    expect(t).toEqual({ a: 1, x: { y: { b: 's#t', c: ['p', 'q'], d: true } } });
  });
});

describe('supabase/config.toml (spec §6.4)', () => {
  it('PLAN-6 config.toml exists', () => {
    expect(existsSync(CONFIG)).toBe(true);
  });

  it('FR-1 auth site URL and redirect URLs point at the local app', () => {
    expect(at('auth.site_url')).toBe('http://127.0.0.1:3000');
    const urls = at('auth.additional_redirect_urls');
    expect(urls).toEqual(expect.arrayContaining(['http://127.0.0.1:3000/**', 'http://localhost:3000/**']));
    expect(at('auth.enable_signup')).toBe(true);
  });

  it('AC-1 email sign-up on, 6-digit OTP valid for 600 s, no confirmation step', () => {
    expect(at('auth.email.enable_signup')).toBe(true);
    expect(at('auth.email.otp_length')).toBe(6);
    expect(at('auth.email.otp_expiry')).toBe(600);
    expect(at('auth.email.enable_confirmations')).toBe(false);
  });

  it('PLAN-6 local resend interval is 1 s (CI resend countdown is 2 s, must stay >= this)', () => {
    expect(at('auth.email.max_frequency')).toBe('1s');
  });

  it('PLAN-6 local auth rate limits are raised to >= 1000 so the e2e suite is not throttled', () => {
    for (const key of ['email_sent', 'sign_in_sign_ups', 'token_verifications']) {
      const v = at(`auth.rate_limit.${key}`);
      expect(typeof v, key).toBe('number');
      expect(v as number, key).toBeGreaterThanOrEqual(1000);
    }
  });

  it('FR-1 phone sign-up is off (phone OTP deferred)', () => {
    expect(at('auth.sms.enable_signup')).toBe(false);
  });

  it('FR-1 no external (social) provider is enabled', () => {
    const external = at('auth.external');
    const enabled = external && typeof external === 'object' && !Array.isArray(external)
      ? Object.entries(external as TomlTable).filter(([, v]) => (v as TomlTable)?.enabled === true).map(([k]) => k)
      : [];
    expect(enabled).toEqual([]);
  });

  it('NFR-PR3 the local mail catcher is enabled (Mailpit/Inbucket) so .test addresses never get real mail', () => {
    // Supabase CLI 3.x renamed [inbucket] to [local_smtp] (Raja approved this test change, 2026-12-20).
    const mail = (at('local_smtp') ?? at('inbucket') ?? at('mailpit')) as TomlTable | undefined;
    expect(mail, '[local_smtp], [inbucket] or [mailpit] section').toBeDefined();
    expect(mail?.enabled).toBe(true);
    expect(at('auth.email.smtp.enabled') === true).toBe(false);
  });

  it('PLAN-6 both magic-link and confirmation emails use templates/magic-link.html', () => {
    expect(at('auth.email.template.magic_link.content_path')).toBe(TEMPLATE_PATH);
    expect(at('auth.email.template.confirmation.content_path')).toBe(TEMPLATE_PATH);
  });
});

describe('supabase/templates/magic-link.html', () => {
  const template = () => readFileSync(join(ROOT, 'supabase/templates/magic-link.html'), 'utf8');

  it('AC-1 shows the 6-digit code', () => {
    expect(template()).toMatch(/\{\{\s*\.Token\s*\}\}/);
  });

  it('AC-3 links to /auth/confirm with token_hash and type=email (C1)', () => {
    const html = template().replace(/&amp;/g, '&');
    expect(html).toMatch(
      /\{\{\s*\.SiteURL\s*\}\}\/auth\/confirm\?token_hash=\{\{\s*\.TokenHash\s*\}\}&type=email/,
    );
  });

  it('AC-3 does not use the hosted verify URL ({{ .ConfirmationURL }}) or /auth/callback', () => {
    expect(template()).not.toMatch(/ConfirmationURL/);
    expect(template()).not.toMatch(/\/auth\/callback/);
  });

  it('D1 names the brand Sannidhi', () => {
    expect(template()).toContain('Sannidhi');
  });
});

describe('supabase/seed.sql', () => {
  // 01 asserted an empty seed; 02 makes it the fixture catalogue (Raja approved this test change,
  // 2026-12-21; 02 spec §6.1, AC-29). Its content checks live in seed-fixture.test.ts and
  // supabase/tests/17_fixture_contract.test.sql, so only existence is checked here (no duplication).
  it('PLAN-6 exists', () => {
    expect(existsSync(join(ROOT, 'supabase/seed.sql'))).toBe(true);
  });
});

// 02 step 6 — local Storage on (spec §7: needed to try real uploads in 03; fixtures stay static SVGs).
// 03a [D4] (Raja approved this test change, 2026-12-22): CI's e2e stack now starts storage-api so upload e2e
// uses real local Storage; imgproxy stays excluded. Mirrors workflows.test.ts 03a step 1(c).
describe('supabase/config.toml 02 storage', () => {
  it('AC-28 [storage] is enabled for the local stack', () => {
    expect(at('storage.enabled')).toBe(true);
  });

  it('AC-28 the CI e2e stack starts storage-api and keeps imgproxy excluded (03a D4)', () => {
    const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    const e2eJob = /\n  e2e:\n[\s\S]*?(?=\n  [\w-]+:\n|$)/.exec(ci)?.[0] ?? '';
    const start = /supabase start\b[^\n]*/.exec(e2eJob)?.[0] ?? '';
    const excluded = (/(?:-x|--exclude)[\s=]+([\w,-]+)/.exec(start)?.[1] ?? '').split(',');
    expect(start, 'supabase start in the e2e job').not.toBe('');
    expect(excluded).not.toContain('storage-api');
    expect(excluded).toContain('imgproxy');
  });
});
