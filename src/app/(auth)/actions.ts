'use server';
// Sign-out server action (FR-3, AC-6; spec §5.3). The AccountMenu posts the same step to /auth/sign-out
// as a document navigation, so the client router cache is dropped with the session.
import { redirect } from 'next/navigation';
import { messages } from '@/lib/i18n/messages/en';
import { endSession } from '@/server/auth/sign-out';

export type SignOutResult = { error: { code: 'INTERNAL'; message: string } };

export async function signOut(): Promise<SignOutResult> {
  if (!(await endSession())) {
    return { error: { code: 'INTERNAL', message: messages.toast.signOutFailed } };
  }
  redirect('/');
}
