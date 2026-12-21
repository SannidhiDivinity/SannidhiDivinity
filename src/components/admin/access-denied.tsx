import Link from 'next/link';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ShieldCheckIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

/** No-permission content (Part B §8). Says nothing about the section that was refused. */
export function AccessDenied({ isStaff }: { isStaff: boolean }) {
  return (
    <EmptyState
      icon={<ShieldCheckIcon width={32} height={32} />}
      headingLevel={1}
      title={messages.accessDenied.title}
      text={messages.accessDenied.text}
      action={
        <>
          <Link href="/" className={cn(buttonBase, buttonVariants.primary, 'w-full sm:w-auto')}>
            {messages.accessDenied.homeAction}
          </Link>
          {isStaff ? (
            <Link href="/admin" className={cn(buttonBase, buttonVariants.secondary, 'w-full sm:w-auto')}>
              {messages.accessDenied.adminAction}
            </Link>
          ) : null}
        </>
      }
    />
  );
}
