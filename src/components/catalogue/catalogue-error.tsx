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

type CatalogueErrorProps = {
  title: string;
  text: string;
  digest?: string;
  reset: () => void;
};

/** Segment error state for the listing and product pages (Part B §4/§5): retry, store home, reference id. */
export function CatalogueError({ title, text, digest, reset }: CatalogueErrorProps) {
  useEffect(() => {
    document.title = messages.meta.titleTemplate.replace('%s', title);
    document.getElementById('catalogue-error-title')?.focus();
  }, [title]);

  return (
    <>
      <Header currentPath="/shop" />
      <main id="main" tabIndex={-1} className="flex flex-1 items-center focus:outline-none">
        <div className="mx-auto w-full max-w-content px-4 py-16 sm:px-6">
          <EmptyState
            icon={<DeepamIcon width={32} height={32} />}
            headingLevel={1}
            titleId="catalogue-error-title"
            title={title}
            text={text}
            action={
              <>
                <Button onClick={reset}>{messages.error.retry}</Button>
                <Link href="/" className={cn(buttonBase, buttonVariants.secondary)}>
                  {messages.error.homeAction}
                </Link>
              </>
            }
          >
            {digest ? <p className="text-small text-ink-600">{messages.error.reference(digest)}</p> : null}
          </EmptyState>
        </div>
      </main>
      <Footer />
    </>
  );
}
