// StatusBadge (03a spec Part B §2, A11Y-10): "Active" / "Inactive" text plus a decorative icon; never colour alone.
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { CheckCircleIcon, PauseCircleIcon } from '@/components/ui/icons';

const t = messages.adminCatalogue.status;

export function StatusBadge({ active, className }: { active: boolean; className?: string }) {
  const Icon = active ? CheckCircleIcon : PauseCircleIcon;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap',
        active ? 'bg-success-bg text-success' : 'border border-line-soft bg-ivory-100 text-ink-600',
        className,
      )}
    >
      <Icon width={16} height={16} />
      {active ? t.active : t.inactive}
    </span>
  );
}
