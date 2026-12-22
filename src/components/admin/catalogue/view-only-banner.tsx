// View-only banner for inventory operators on catalogue pages (03a spec Part B §0; A11Y-13).
import { messages } from '@/lib/i18n/messages/en';

export function ViewOnlyBanner() {
  return (
    <p role="note" className="rounded-control border-l-4 border-info bg-ivory-100 p-3 text-body text-ink-900">
      {messages.adminCatalogue.viewOnly}
    </p>
  );
}
