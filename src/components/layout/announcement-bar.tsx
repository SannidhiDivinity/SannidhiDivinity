import { Badge } from '@/components/ui/badge';
import { ShieldCheckIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';

/**
 * Maroon trust bar (mockup pattern 1). Only claims that hold today are shown: the shipping
 * threshold is admin-configured and lands with checkout (05); prohithar booking with 06.
 * The Tamil toggle is shown as "Coming soon" until the Tamil UI ships.
 */
export function AnnouncementBar() {
  return (
    <div className="surface-maroon bg-maroon-700 text-small text-ivory-50">
      <div className="mx-auto flex min-h-9 max-w-content flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-1 sm:px-6">
        <p className="flex items-center gap-2">
          <ShieldCheckIcon width={18} height={18} className="shrink-0 text-gold-400" />
          <span>{messages.announcement.authentic}</span>
        </p>
        <p className="flex items-center gap-2">
          <span className="sr-only">{messages.announcement.languageLabel}:</span>
          <span lang="ta" className="text-ivory-50">
            {messages.announcement.tamil}
          </span>
          <Badge tone="onMaroon">{messages.common.comingSoon}</Badge>
          <span aria-hidden="true" className="text-gold-400">
            |
          </span>
          <span className="font-semibold">{messages.announcement.english}</span>
        </p>
      </div>
    </div>
  );
}
