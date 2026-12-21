import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { DeepamIcon } from '@/components/ui/icons';
import type { AdminPageSection } from '@/lib/auth/permissions';
import { messages } from '@/lib/i18n/messages/en';

type ComingSoonSection = Exclude<AdminPageSection, 'dashboard'>;

/** Placeholder for an admin section built by a later feature (Part B §6, C2). */
export function ComingSoon({ section }: { section: ComingSoonSection }) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-serif text-h1 font-bold text-maroon-700 lg:text-h1-lg">{messages.admin.sections[section]}</h1>
      <Card className="flex flex-col items-center gap-3 py-10 text-center">
        <span aria-hidden="true" className="flex size-16 items-center justify-center rounded-full bg-ivory-50 text-gold-500">
          <DeepamIcon width={32} height={32} />
        </span>
        <Badge>{messages.common.comingSoon}</Badge>
        <p className="max-w-prose text-ink-600">{messages.admin.comingSoonText[section]}</p>
      </Card>
    </div>
  );
}
