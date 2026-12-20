import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SignInForm } from '@/components/auth/sign-in-form';
import { Footer } from '@/components/layout/footer';
import { SiteHeader } from '@/components/layout/site-header';
import { Card } from '@/components/ui/card';
import { messages } from '@/lib/i18n/messages/en';
import { getCurrentUser } from '@/server/auth/session';
import { otpResendSeconds } from '@/server/auth/otp-settings';

export const metadata: Metadata = {
  title: messages.signIn.metaTitle,
};

type SignInPageProps = { searchParams: Promise<{ next?: string | string[]; error?: string | string[] }> };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Sign-in (Part B §4). Signed-in visitors go to / (AC-38, C7): the form is never rendered for them. */
export default async function SignInPage({ searchParams }: SignInPageProps) {
  if (await getCurrentUser()) redirect('/');
  const params = await searchParams;
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="flex flex-1 justify-center px-4 py-8 focus:outline-none sm:py-12">
        <Card className="h-fit w-full max-w-[420px] border border-line-soft bg-white">
          <SignInForm
            next={first(params.next)}
            linkInvalid={first(params.error) === 'link_invalid'}
            resendSeconds={otpResendSeconds()}
          />
        </Card>
      </main>
      <Footer />
    </>
  );
}
