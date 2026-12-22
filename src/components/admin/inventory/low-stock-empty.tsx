// Low-stock list empty and no-result states (03b spec Part B §6). The page keeps its own h1; these use h2.
import Link from 'next/link';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { DeepamIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

export function LowStockEmpty({ show = null }: { show?: 'out' | 'low' | null }) {
  const t = messages.adminInventory.lowStock;
  if (show === 'out' || show === 'low') {
    return (
      <EmptyState
        title={show === 'out' ? t.noOutTitle : t.noLowTitle}
        action={
          <Link href="/admin/inventory/low-stock" className={cn(buttonBase, buttonVariants.secondary)}>
            {t.showBothButton}
          </Link>
        }
      />
    );
  }
  return (
    <EmptyState
      icon={<DeepamIcon width={32} height={32} />}
      title={t.emptyTitle}
      text={t.emptyText}
      action={
        <Link href="/admin/inventory" className={cn(buttonBase, buttonVariants.secondary)}>
          {t.seeAll}
        </Link>
      }
    />
  );
}
