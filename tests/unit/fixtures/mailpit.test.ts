// Harness self-check: the Mailpit parser extracts the code and the /auth/confirm link from the email
// template's text and HTML (supabase/templates/magic-link.html), so @local-mail failures point at the app,
// not at the harness.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mailpitUrl, parseSignInEmail } from '../../fixtures/mailpit';

const TEMPLATE = readFileSync(new URL('../../../supabase/templates/magic-link.html', import.meta.url), 'utf8');

function render(template: string): string {
  return template
    .replace(/\{\{\s*\.Token\s*\}\}/g, '482913')
    .replace(/\{\{\s*\.SiteURL\s*\}\}/g, 'http://127.0.0.1:3000')
    .replace(/\{\{\s*\.TokenHash\s*\}\}/g, 'pkce_abc123def456')
    .replace(/&type=/g, '&amp;type=') // how HTML mail encodes the query separator
    .replace(/\{\{[^}]*\}\}/g, '');
}

describe('mailpit fixture', () => {
  it('AC-1 parses the 6-digit code and the confirm link from the rendered template HTML', () => {
    const mail = parseSignInEmail('', render(TEMPLATE));
    expect(mail.code).toBe('482913');
    expect(mail.link).toBe('http://127.0.0.1:3000/auth/confirm?token_hash=pkce_abc123def456&type=email');
  });

  it('AC-1 parses a plain-text body too', () => {
    const mail = parseSignInEmail(
      'Your code is 123456\nOr open http://127.0.0.1:3000/auth/confirm?token_hash=x1&type=email\n',
      '',
    );
    expect(mail).toMatchObject({ code: '123456', link: 'http://127.0.0.1:3000/auth/confirm?token_hash=x1&type=email' });
  });

  it('AC-1 an email without a code or link is an error', () => {
    expect(() => parseSignInEmail('hello', '')).toThrow(/code/);
    expect(() => parseSignInEmail('code 123456', '')).toThrow(/link/);
  });

  it('NFR-PR3 defaults to the Supabase CLI mail catcher and honours MAILPIT_URL', () => {
    expect(mailpitUrl({} as unknown as NodeJS.ProcessEnv)).toBe('http://127.0.0.1:54324');
    expect(mailpitUrl({ MAILPIT_URL: 'http://127.0.0.1:9999/' } as unknown as NodeJS.ProcessEnv)).toBe('http://127.0.0.1:9999');
  });
});

describe('mailpit fixture: code extraction ignores hex colours', () => {
  it('AC-1 "#800014" in a style is not taken for the code', () => {
    const mail = parseSignInEmail('', '<p style="color:#800014">Code</p><p>654321</p><a href="http://127.0.0.1:3000/auth/confirm?token_hash=h&amp;type=email">x</a>');
    expect(mail.code).toBe('654321');
  });
});
