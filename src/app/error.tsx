'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { Footer } from '@/components/layout/footer';
import { Header } from '@/components/layout/header';
import { Button, buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { DeepamIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

/**
 * Error boundary (Part B §9). Shows a short reference id (Next's error digest) for support,
 * never a stack trace. "Try again" re-renders the segment.
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    document.title = messages.meta.titleTemplate.replace('%s', messages.error.metaTitle);
    document.getElementById('error-title')?.focus();
  }, []);

  return (
    <>
      <Header />
      <main id="main" tabIndex={-1} className="flex flex-1 items-center focus:outline-none">
        <div className="mx-auto w-full max-w-content px-4 py-16 sm:px-6">
          <EmptyState
            icon={<DeepamIcon width={32} height={32} />}
            headingLevel={1}
            titleId="error-title"
            title={messages.error.title}
            text={messages.error.text}
            action={
              <>
                <Button onClick={reset}>{messages.error.retry}</Button>
                <Link href="/" className={cn(buttonBase, buttonVariants.secondary)}>
                  {messages.error.homeAction}
                </Link>
              </>
            }
          >
            {error.digest ? <p className="text-small text-ink-600">{messages.error.reference(error.digest)}</p> : null}
          </EmptyState>
        </div>
      </main>
      <Footer />
    </>
  );
}
