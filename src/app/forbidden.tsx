import type { Metadata } from 'next';
import { AccessDenied } from '@/components/admin/access-denied';
import { Footer } from '@/components/layout/footer';
import { SiteHeader } from '@/components/layout/site-header';
import { messages } from '@/lib/i18n/messages/en';
import { getAccountSummary } from '@/server/auth/account';

export const metadata: Metadata = {
  title: messages.accessDenied.metaTitle,
};

/** HTTP 403 page rendered by forbidden() (AC-11, Part B §8): storefront header, store home, admin for staff. */
export default async function Forbidden() {
  const account = await getAccountSummary();
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="flex flex-1 items-center focus:outline-none">
        <div className="mx-auto w-full max-w-content px-4 py-16 sm:px-6">
          <AccessDenied isStaff={account?.isStaff ?? false} />
        </div>
      </main>
      <Footer />
    </>
  );
}
