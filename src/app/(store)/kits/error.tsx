'use client';

import { CatalogueError } from '@/components/catalogue/catalogue-error';
import { messages } from '@/lib/i18n/messages/en';

/** Kit list error boundary (04a Part B §6). */
export default function KitsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <CatalogueError title={messages.kits.kitList.errorTitle} text={messages.catalogue.listing.errorText} digest={error.digest} reset={reset} />;
}
