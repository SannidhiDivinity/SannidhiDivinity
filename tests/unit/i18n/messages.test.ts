// Step 2 — message catalogue (FR-8, product principle 5: Tamil-ready).
// Contract: `export const messages = { … } as const` in src/lib/i18n/messages/en.ts, keyed by screen.
// Where an AC gives text the AC text is used; otherwise the designer copy from spec Part B.
// Later tests (unit + e2e) import these keys instead of repeating strings.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

function get(path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], messages);
}

function leaves(o: unknown, prefix = ''): Array<[string, unknown]> {
  if (o !== null && typeof o === 'object' && !Array.isArray(o)) {
    return Object.entries(o).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
  }
  if (Array.isArray(o)) return o.flatMap((v, i) => leaves(v, `${prefix}[${i}]`));
  return [[prefix, o]];
}

const EXACT: Array<[string, string]> = [
  // brand + document
  ['brand.name', 'Sannidhi'],
  ['brand.homeLinkLabel', 'Sannidhi home'],
  ['brand.tagline', 'Traditional Products · Pooja Kits · Prohithar Services'],
  ['meta.titleTemplate', '%s · Sannidhi'],
  ['common.skipToContent', 'Skip to content'],
  ['common.loading', 'Loading…'],
  ['common.comingSoon', 'Coming soon'],
  ['common.dismiss', 'Dismiss'],
  // storefront header / nav / home / footer (Part B §3, mockup patterns)
  ['header.signIn', 'Sign in'],
  ['header.menu', 'Menu'],
  ['header.closeMenu', 'Close menu'],
  ['header.mainNavLabel', 'Main'],
  ['nav.home', 'Home'],
  ['home.heroTitle', 'Everything for your pooja, in one trusted place'],
  ['home.heroCta', 'Sign in to get updates'],
  ['home.catalogueTitle', 'Our catalogue is on its way'],
  ['home.catalogueText', 'Pooja items, kits and priest booking are coming soon to Chennai.'],
  ['footer.copyright', '© 2026 Sannidhi'],
  // 404 / error (Part B §9)
  ['notFound.title', "We couldn't find that page"],
  ['notFound.text', 'It may have moved, or the link may be wrong.'],
  ['notFound.homeAction', 'Go to store home'],
  ['error.title', 'Something went wrong'],
  ['error.text', 'Please try again. If it keeps happening, contact the store.'],
  ['error.retry', 'Try again'],
  ['error.homeAction', 'Go to store home'],
  // sign-in (Part B §4; AC-4 / C5 single code message)
  ['signIn.emailHeading', 'Sign in or create an account'],
  ['signIn.emailLabel', 'Email address'],
  ['signIn.emailHelper', "We'll email you a 6-digit code and a sign-in link. No password needed."],
  ['signIn.sendCode', 'Send code'],
  ['signIn.sending', 'Sending…'],
  ['signIn.codeHeading', 'Check your email'],
  ['signIn.codeLabel', '6-digit code'],
  ['signIn.submitCode', 'Sign in'],
  ['signIn.signingIn', 'Signing in…'],
  ['signIn.resendCode', 'Resend code'],
  ['signIn.useDifferentEmail', 'Use a different email'],
  ['signIn.codeResent', 'New code sent.'],
  ['signIn.errors.invalidEmail', 'Enter an email address like name@example.com.'],
  ['signIn.errors.rateLimited', 'Too many attempts. Please wait a minute, then try again.'],
  ['signIn.errors.server', 'Something went wrong on our side. Please try again.'],
  ['signIn.errors.linkInvalid', 'That sign-in link has expired or was already used. Enter your email to get a new one.'],
  // toasts + account menu (Part B §3, §5)
  ['toast.signedIn', "You're signed in."],
  ['toast.signedOut', "You've signed out."],
  ['toast.signOutFailed', "Couldn't sign you out. Try again."],
  ['accountMenu.label', 'Account menu'],
  ['accountMenu.admin', 'Admin'],
  ['accountMenu.signOut', 'Sign out'],
  ['accountMenu.signingOut', 'Signing out…'],
  // access denied (Part B §8)
  ['accessDenied.title', "You don't have access to this page"],
  ['accessDenied.text', 'If you work at Sannidhi and need access, ask a store admin to give you a role.'],
  ['accessDenied.homeAction', 'Go to store home'],
  ['accessDenied.adminAction', 'Go to admin dashboard'],
  // admin shell (Part B §6; C2)
  ['admin.navLabel', 'Admin'],
  ['admin.backToStore', 'Back to store'],
  ['admin.dashboardEmpty', 'Tools for your role will appear here as they are built.'],
  ['admin.sections.dashboard', 'Dashboard'],
  ['admin.sections.staff', 'Staff & roles'],
  ['admin.sections.catalogue', 'Catalogue'],
  ['admin.sections.inventory', 'Inventory'],
  ['admin.sections.kits', 'Poojas & kits'],
  ['admin.sections.orders', 'Orders'],
  ['admin.sections.bookings', 'Priest bookings'],
  // staff & roles (Part B §7; AC-17 text; C3)
  ['staff.title', 'Staff & roles'],
  ['staff.emailLabel', "Staff member's email"],
  ['staff.roleLabel', 'Role'],
  ['staff.grant', 'Grant role'],
  ['staff.currentStaff', 'Current staff'],
  ['staff.revoke', 'Revoke'],
  ['staff.confirmRevoke', 'Revoke role'],
  ['staff.cancel', 'Cancel'],
  ['staff.revokeBody', 'They will lose access to these admin sections immediately.'],
  ['staff.selfRevoke', 'You are revoking your own access.'],
  ['staff.reasonLabel', 'Reason (required)'],
  ['staff.reasonHelper', 'Saved in the audit log.'],
  ['staff.roles.store_admin', 'Store admin'],
  ['staff.roles.inventory_operator', 'Inventory operator'],
  ['staff.roles.fulfilment_operator', 'Fulfilment operator'],
  ['staff.roles.priest_coordinator', 'Priest coordinator'],
  ['staff.roles.prohithar', 'Prohithar (priest)'],
  ['staff.errors.invalidEmail', 'Enter an email address like name@example.com.'],
  ['staff.errors.userNotFound', 'No account with that email. Ask them to sign in once first.'],
  ['staff.errors.chooseRole', 'Choose a role.'],
  ['staff.errors.reasonTooShort', 'Enter a reason of at least 5 characters.'],
  ['staff.errors.server', "Couldn't save the change. Nothing was changed. Try again."],
];

describe('FR-8 message catalogue (en.ts)', () => {
  it.each(EXACT)('FR-8 messages.%s', (path, expected) => {
    expect(get(path)).toBe(expected);
  });

  it('AC-4 one message for a wrong or expired code (C5)', () => {
    expect(get('signIn.errors.codeInvalid')).toMatch(/^That code is wrong or has expired\.?$/);
  });

  it('AC-21 last store admin text exists for the staff page', () => {
    expect(String(get('staff.errors.lastAdmin'))).toMatch(/^Last store admin/);
  });

  // Step 14 — Staff & roles copy (Part B §7; C4). Formatters take (role label, email) unless noted.
  it('Part B §7 staff.granted / staff.revoked toast text', () => {
    const granted = get('staff.granted') as (r: string, e: string) => string;
    const revoked = get('staff.revoked') as (r: string, e: string) => string;
    expect(granted('Inventory operator', 'x@example.test')).toBe('Granted Inventory operator to x@example.test.');
    expect(revoked('Store admin', 'x@example.test')).toBe('Revoked Store admin from x@example.test.');
  });

  it('C4 staff.alreadyHolds(email, role label) is an info note with the right article', () => {
    const f = get('staff.alreadyHolds') as (e: string, r: string) => string;
    expect(f('x@example.test', 'Inventory operator')).toBe('x@example.test is already an Inventory operator.');
    expect(f('x@example.test', 'Store admin')).toBe('x@example.test is already a Store admin.');
    expect(f('x@example.test', 'Fulfilment operator')).toBe('x@example.test is already a Fulfilment operator.');
    expect(f('x@example.test', 'Prohithar (priest)')).toBe('x@example.test is already a Prohithar (priest).');
  });

  it('Part B §7 revoke dialog title and per-row Revoke button name', () => {
    const title = get('staff.revokeTitle') as (r: string, e: string) => string;
    const label = get('staff.revokeLabel') as (r: string, e: string) => string;
    expect(title('Store admin', 'x@example.test')).toBe('Revoke Store admin from x@example.test?');
    expect(label('Store admin', 'x@example.test')).toBe('Revoke Store admin from x@example.test');
  });

  it('Part B §7 "Current staff (N)" heading, only-staff note and audit heading', () => {
    const count = get('staff.currentStaffCount') as (n: number) => string;
    expect(count(3)).toBe('Current staff (3)');
    expect(get('staff.onlyStaff')).toBe("You're the only staff member. Grant a role to add someone.");
    expect(typeof get('staff.auditTitle')).toBe('string');
    expect(String(get('staff.auditTitle')).length).toBeGreaterThan(0);
  });

  it('FR-8 admin.sections.priests has a label (C2)', () => {
    expect(typeof get('admin.sections.priests')).toBe('string');
    expect(String(get('admin.sections.priests')).length).toBeGreaterThan(0);
  });

  it('FR-8 every leaf is a non-empty, trimmed string or a formatter function', () => {
    const bad = leaves(messages).filter(
      ([, v]) => !(typeof v === 'function' || (typeof v === 'string' && v.length > 0 && v === v.trim())),
    );
    expect(bad).toEqual([]);
  });

  it('FR-8 voice: no exclamation marks, and the brand is never misspelt "Sanidhi"', () => {
    const strings = leaves(messages).filter(([, v]) => typeof v === 'string') as Array<[string, string]>;
    expect(strings.filter(([, v]) => v.includes('!'))).toEqual([]);
    expect(strings.filter(([, v]) => /\bSanidhi\b/.test(v))).toEqual([]);
  });

  it('FR-8 customer-visible copy is not hard-coded in components or pages', () => {
    const catalogue = join(ROOT, 'src/lib/i18n');
    const files: string[] = [];
    const walk = (dir: string) => {
      if (!existsSync(dir)) return;
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
          if (p !== catalogue) walk(p);
        } else if (/\.tsx?$/.test(name)) files.push(p);
      }
    };
    walk(join(ROOT, 'src'));
    const longStrings = (leaves(messages).filter(([, v]) => typeof v === 'string') as Array<[string, string]>)
      .map(([, v]) => v)
      .filter((v) => v.length >= 12 && !v.includes('%s'));
    const offenders: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const s of longStrings) if (text.includes(s)) offenders.push(`${relative(ROOT, file)}: "${s}"`);
    }
    expect(offenders).toEqual([]);
  });
});
