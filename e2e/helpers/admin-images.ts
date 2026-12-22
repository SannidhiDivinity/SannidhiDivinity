// 03a image upload helpers (plan steps 16 and 19; spec Part C §4 [D4]). Tester-owned.
// EVERY export here is a write helper (uploads, upload attempts, Storage reads that only make sense next to
// them): tests that call one carry @writes (tests/unit/ci/smoke-tags.test.ts). Each one throws unless the
// Supabase URL is the local stack (127.0.0.1 / localhost), so hosted Storage is never touched (Part A §7:
// the first real dev upload is Raja's manual checklist item).
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { expect, type Page } from '@playwright/test';
import { createAdminClient, magicLinkTokenHash } from '../../tests/fixtures/admin-client';
import { writeRuntimeImages, type RuntimeImages } from '../../tests/fixtures/images/make-images';
import { FIXTURE_USERS, type SignedInPrincipal } from '../../tests/fixtures/users';
import { withUserLock } from './auth';

export const BUCKET = 'product-images';
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);
const IMAGE_DIR = join(process.cwd(), 'tests', 'fixtures', 'images');

/** Throws unless NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) points at the local stack. Returns the URL. */
export function assertLocalSupabase(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
  if (!url) throw new Error('admin-images: NEXT_PUBLIC_SUPABASE_URL is not set');
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  if (!LOCAL_HOSTS.has(host)) throw new Error(`admin-images: refusing Storage on non-local host "${host}" (uploads run on ephemeral stacks only)`);
  return url;
}

/** Absolute path of a committed fixture image (tests/fixtures/images/<name>). */
export function fixtureImage(name: string): string {
  assertLocalSupabase();
  return join(IMAGE_DIR, name);
}

/** The run-time images (6 MB PNG, exactly-5 242 880-byte PNG) in os.tmpdir(). */
export async function runtimeImages(): Promise<RuntimeImages> {
  assertLocalSupabase();
  return writeRuntimeImages();
}

/** Chooses a file on the uploader ("Choose an image") and, for products, fills "Alt text". Does not submit. */
export async function chooseImage(page: Page, file: string, alt?: string): Promise<void> {
  assertLocalSupabase();
  await page.getByLabel('Choose an image', { exact: true }).setInputFiles(file);
  if (alt !== undefined) await page.getByLabel('Alt text', { exact: true }).fill(alt);
}

/**
 * Uploads one product image through the UI and waits until THIS upload has succeeded. "Image added." alone is not
 * enough: an earlier upload's toast stays up for TOAST_DURATION_MS (6 s), so a second call would return before its
 * attach finished. The success-only signal is the uploader reset (image-uploader.tsx onSubmit: alt text and file
 * cleared only after attach succeeds; a failure keeps them), so wait for Alt text to be empty, then for the toast.
 */
export async function uploadProductImage(page: Page, file: string, alt: string): Promise<void> {
  await chooseImage(page, file, alt);
  await page.getByRole('button', { name: 'Upload image', exact: true }).click();
  await expect(page.getByLabel('Alt text', { exact: true })).toHaveValue('', { timeout: 30_000 });
  await expect(page.getByText('Image added.', { exact: true }).last()).toBeVisible({ timeout: 20_000 });
}

/** Service-role Storage listing of one folder (names only), e.g. `products/<productId>`. */
export async function storageNames(folder: string): Promise<string[]> {
  assertLocalSupabase();
  const { data, error } = await createAdminClient().storage.from(BUCKET).list(folder, { limit: 100 });
  if (error) throw new Error(`storage list ${folder}: ${error.message}`);
  return (data ?? []).map((o) => o.name).filter((n) => n !== '.emptyFolderPlaceholder');
}

/** Public URL status of one object (the bucket is public; 02 decision). */
export async function objectStatus(path: string): Promise<number> {
  const url = assertLocalSupabase();
  const res = await fetch(`${url}/storage/v1/object/public/${BUCKET}/${path}`);
  return res.status;
}

/**
 * A Supabase client holding a fresh session of a fixture principal (magic-link token verified directly, no
 * mail sent). Used to probe Storage policies with that principal's JWT (AC-25). Creates one auth session.
 */
export async function storageClientAs(principal: SignedInPrincipal): Promise<SupabaseClient> {
  const url = assertLocalSupabase();
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!anon) throw new Error('admin-images: NEXT_PUBLIC_SUPABASE_ANON_KEY is not set');
  const email = FIXTURE_USERS[principal].email;
  const client = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  await withUserLock(email, async () => {
    const tokenHash = await magicLinkTokenHash(createAdminClient(), email);
    const { error } = await client.auth.verifyOtp({ token_hash: tokenHash, type: 'email' }); // as /auth/confirm (confirmPath)
    if (error) throw new Error(`verifyOtp for ${principal}: ${error.message}`);
  });
  return client;
}
