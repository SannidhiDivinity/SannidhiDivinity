// AdminPageHeader (03a spec Part B §2, §4; A11Y-6 focus target, A11Y-15 one h1). Back link "‹ {label}", the h1
// (tabIndex -1 so focus can move to it after a navigation), an optional status and primary action, then children.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { messages } from '@/lib/i18n/messages/en';

export type AdminPageHeaderProps = {
  title: string;
  backHref?: string;
  backLabel?: string;
  status?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
};

export function AdminPageHeader({ title, backHref, backLabel, status, action, children }: AdminPageHeaderProps) {
  return (
    <header className="flex flex-col gap-3">
      {backHref && backLabel ? (
        <Link href={backHref} className="inline-flex min-h-11 items-center gap-1 self-start font-medium text-maroon-700 underline underline-offset-4">
          <span aria-hidden="true">{messages.adminCatalogue.back}</span> {backLabel}
        </Link>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <h1
            tabIndex={-1}
            data-page-heading=""
            className="font-serif text-h1 font-bold text-maroon-700 [overflow-wrap:anywhere] focus:outline-none lg:text-h1-lg"
          >
            {title}
          </h1>
          {status ? <div className="flex flex-wrap items-center gap-2">{status}</div> : null}
        </div>
        {action ? <div className="flex shrink-0 max-sm:w-full max-sm:[&>*]:w-full">{action}</div> : null}
      </div>
      {children}
    </header>
  );
}
