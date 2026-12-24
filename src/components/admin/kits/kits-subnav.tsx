// The kit sections sub-nav (04a spec Part B §1; A11Y-16, A11Y-18): the shared 03b SubNav, 2 × 2 below 640 px, one row
// above. "Price check ({n})" shows the tiers needing attention; plain "Price check" when 0 or unreadable (null).
import { SubNav, type SubNavItem } from '@/components/admin/sub-nav';
import { messages } from '@/lib/i18n/messages/en';

export type KitsSection = 'kits' | 'poojas' | 'types' | 'price-check';

export function KitsSubnav({ current, attentionCount }: { current: KitsSection; attentionCount: number | null }) {
  const t = messages.adminKits.subnav;
  const items: SubNavItem[] = [
    { key: 'kits', href: '/admin/kits', label: t.kits },
    { key: 'poojas', href: '/admin/kits/poojas', label: t.poojas },
    { key: 'types', href: '/admin/kits/types', label: t.types },
    {
      key: 'price-check',
      href: '/admin/kits/price-check',
      label: attentionCount !== null && attentionCount > 0 ? t.priceCheckCount(attentionCount) : t.priceCheck,
    },
  ];
  return <SubNav label={t.label} items={items} current={current} columns={2} />;
}
