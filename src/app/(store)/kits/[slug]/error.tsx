'use client';

import { CatalogueError } from '@/components/catalogue/catalogue-error';
import { messages } from '@/lib/i18n/messages/en';

/** Kit page error boundary (04a Part B §7.5). */
export default function KitError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <CatalogueError title={messages.kits.kit.errorTitle} text={messages.catalogue.listing.errorText} digest={error.digest} reset={reset} />;
}
