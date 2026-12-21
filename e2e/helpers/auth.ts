// Sign-in helpers for e2e specs. Hosted-safe: they never submit the email form, so no mail is sent
// (NFR-PR3); a token comes from the admin API's generateLink and is opened at /auth/confirm (AC-3).
// Tests that submit the email form use tests/fixtures/mailpit.ts and carry @local-mail.
import { closeSync, mkdirSync, openSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n/messages/en';
import { confirmPath, createAdminClient, magicLinkTokenHash } from '../../tests/fixtures/admin-client';
import { AUTH_DIR, ANON_STATE, storageStatePath, type Principal } from '../../tests/fixtures/users';

/** Storage state for a principal: the session saved by global setup, or none for anon. */
export function stateFor(principal: Principal) {
  return principal === 'anon' ? { ...ANON_STATE, cookies: [], origins: [] } : storageStatePath(principal);
}

/**
 * A new magic-link token for a user overwrites the previous one, so parallel workers (and both projects)
 * must not generate links for the same user at once. A lock file per email serialises generate + open.
 */
export async function withUserLock<T>(email: string, fn: () => Promise<T>): Promise<T> {
  mkdirSync(AUTH_DIR, { recursive: true });
  const lock = join(AUTH_DIR, `${email}.lock`);
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      closeSync(openSync(lock, 'wx'));
      break;
    } catch {
      if (Date.now() > deadline) throw new Error(`timed out waiting for sign-in lock ${lock}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  try {
    return await fn();
  } finally {
    try {
      unlinkSync(lock);
    } catch {
      /* already gone */
    }
  }
}

/** A fresh /auth/confirm path for an existing fixture user (no email sent). */
export async function confirmPathFor(email: string): Promise<string> {
  return confirmPath(await magicLinkTokenHash(createAdminClient(), email));
}

/**
 * Signs `email` in inside this page's context by opening a magic link, as a user would from the email.
 * Returns the URL the app redirected to. Creates a NEW session (not the shared storageState one), so the
 * caller may sign it out without affecting other tests.
 */
export async function signInWithLink(page: Page, email: string): Promise<URL> {
  return withUserLock(email, async () => {
    await page.goto(await confirmPathFor(email));
    await page.waitForLoadState('domcontentloaded');
    return new URL(page.url());
  });
}

/** Supabase SSR auth cookies (sb-<ref>-auth-token, possibly chunked .0/.1). */
export async function authCookies(context: BrowserContext) {
  return (await context.cookies()).filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name));
}

export function accountMenuButton(page: Page) {
  return page.getByRole('banner').getByRole('button', { name: messages.accountMenu.label });
}

/** Opens the AccountMenu (Part B §5) and returns the menu. */
export async function openAccountMenu(page: Page) {
  const button = accountMenuButton(page);
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  return menu;
}

/** Signs out through the AccountMenu, as a user would (AC-6). */
export async function signOutViaMenu(page: Page) {
  const menu = await openAccountMenu(page);
  await menu.getByRole('menuitem', { name: messages.accountMenu.signOut }).click();
  await page.waitForURL((url) => url.pathname === '/');
}
