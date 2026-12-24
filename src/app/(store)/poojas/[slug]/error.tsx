'use client';

import { CatalogueError } from '@/components/catalogue/catalogue-error';
import { messages } from '@/lib/i18n/messages/en';

/** Pooja page error boundary (04a Part B §5). */
export default function PoojaError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <CatalogueError title={messages.kits.pooja.errorTitle} text={messages.catalogue.listing.errorText} digest={error.digest} reset={reset} />;
}
