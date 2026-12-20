import type { Metadata } from 'next';
import Link from 'next/link';
import { Footer } from '@/components/layout/footer';
import { SiteHeader } from '@/components/layout/site-header';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { DeepamIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

export const metadata: Metadata = {
  title: messages.notFound.metaTitle,
};

/** 404 (Part B §9): storefront header + EmptyState, HTTP 404. */
export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="flex flex-1 items-center focus:outline-none">
        <div className="mx-auto w-full max-w-content px-4 py-16 sm:px-6">
          <EmptyState
            icon={<DeepamIcon width={32} height={32} />}
            headingLevel={1}
            title={messages.notFound.title}
            text={messages.notFound.text}
            action={
              <Link href="/" className={cn(buttonBase, buttonVariants.primary)}>
                {messages.notFound.homeAction}
              </Link>
            }
          />
        </div>
      </main>
      <Footer />
    </>
  );
}
