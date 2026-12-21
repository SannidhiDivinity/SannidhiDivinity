'use client';

import { CatalogueError } from '@/components/catalogue/catalogue-error';
import { messages } from '@/lib/i18n/messages/en';

/** Product page error boundary (Part B §5). */
export default function ProductError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <CatalogueError title={messages.catalogue.product.errorTitle} text={messages.catalogue.listing.errorText} digest={error.digest} reset={reset} />;
}
