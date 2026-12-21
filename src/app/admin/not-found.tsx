import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { DeepamIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

export const metadata: Metadata = {
  title: messages.notFound.metaTitle,
};

/** 404 inside the admin shell (Part B §9), with a link back to the admin dashboard. */
export default function AdminNotFound() {
  return (
    <EmptyState
      icon={<DeepamIcon width={32} height={32} />}
      headingLevel={1}
      title={messages.notFound.title}
      text={messages.notFound.text}
      className="py-10"
      action={
        <Link href="/admin" className={cn(buttonBase, buttonVariants.primary)}>
          {messages.accessDenied.adminAction}
        </Link>
      }
    />
  );
}
