// Shared sign-out step for the signOut() server action and POST /auth/sign-out (FR-3, AC-6).
// Scope 'local': this browser's session only; other devices (and the e2e fixture sessions) stay signed in.
import 'server-only';
import { cookies } from 'next/headers';
import { flashCookie } from '@/lib/flash';
import { createClient } from '@/server/supabase/server';

/** Ends this browser's session and sets the signed-out flash. Returns false on failure. */
export async function endSession(): Promise<boolean> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) {
    console.error(`[auth] signOut failed status=${(error as { status?: number }).status ?? 'none'}`);
    return false;
  }
  (await cookies()).set(flashCookie('signedOut'));
  return true;
}
