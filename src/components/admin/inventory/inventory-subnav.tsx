// Inventory sub-nav (03b spec Part B §1; FR-2, FR-10; A11Y-17): the whole list and the low-stock list with its count.
// When the count could not be read (`lowCount` null) the low-stock link shows no number.
import { SubNav } from '@/components/admin/sub-nav';
import { messages } from '@/lib/i18n/messages/en';

export function InventorySubnav({ current, lowCount }: { current: 'all' | 'low-stock'; lowCount: number | null }) {
  const t = messages.adminInventory.subnav;
  const items = [
    { key: 'all', href: '/admin/inventory', label: t.all },
    { key: 'low-stock', href: '/admin/inventory/low-stock', label: lowCount === null ? t.lowStockNoCount : t.lowStock(lowCount) },
  ];
  return <SubNav label={t.label} items={items} current={current} columns={2} />;
}
