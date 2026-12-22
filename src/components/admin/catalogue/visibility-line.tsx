// VisibilityLine (03a spec Part B §2, AC-36, A11Y-10): whether the product shows on the shop, computed on the
// server (getProductAdmin). Icon plus text; live and hidden use different icons.
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { EyeIcon, EyeOffIcon } from '@/components/ui/icons';
import type { ProductVisibility } from '@/server/services/admin-catalogue';

const t = messages.adminCatalogue.visibility;

export function VisibilityLine({ visibility, className }: { visibility: ProductVisibility; className?: string }) {
  const live = visibility === 'live';
  const Icon = live ? EyeIcon : EyeOffIcon;
  return (
    <p className={cn('flex items-center gap-1.5 text-small font-medium', live ? 'text-success' : 'text-ink-600', className)}>
      <Icon width={18} height={18} className="shrink-0" />
      <span>{t[visibility]}</span>
    </p>
  );
}
