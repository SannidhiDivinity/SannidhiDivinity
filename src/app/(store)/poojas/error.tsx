'use client';

import { CatalogueError } from '@/components/catalogue/catalogue-error';
import { messages } from '@/lib/i18n/messages/en';

/** Pooja list error boundary (04a Part B §4). */
export default function PoojasError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <CatalogueError title={messages.kits.poojaList.errorTitle} text={messages.catalogue.listing.errorText} digest={error.digest} reset={reset} />;
}
