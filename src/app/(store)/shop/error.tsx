'use client';

import { CatalogueError } from '@/components/catalogue/catalogue-error';
import { messages } from '@/lib/i18n/messages/en';

/** Listing / search error boundary (Part B §4): never a stack trace; reference id from Next's digest. */
export default function ShopError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <CatalogueError title={messages.catalogue.listing.errorTitle} text={messages.catalogue.listing.errorText} digest={error.digest} reset={reset} />;
}
