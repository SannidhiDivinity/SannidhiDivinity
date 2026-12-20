// Who is signed in, for the storefront header and the 403 page (Part B §5, §8).
// One getClaims() + one is_staff() call per request (React cache dedupes callers in a render).
// Failures render the signed-out header; they never grant anything (admin pages check roles themselves).
import 'server-only';
import { cache } from 'react';
import { createClient } from '@/server/supabase/server';

export type AccountSummary = { email: string; isStaff: boolean };

export const getAccountSummary = cache(async (): Promise<AccountSummary | null> => {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (error || !claims || typeof claims.sub !== 'string' || !claims.sub) return null;
    const email = typeof claims.email === 'string' ? claims.email : '';
    const staff = await supabase.rpc('is_staff');
    return { email, isStaff: !staff.error && staff.data === true };
  } catch {
    return null;
  }
});
