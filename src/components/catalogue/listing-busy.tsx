'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useMemo, useTransition, type MouseEvent, type ReactNode } from 'react';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

type Navigate = (href: string, options?: { scroll?: boolean }) => void;
type ListingNav = { navigate: Navigate; pending: boolean };

const ListingNavContext = createContext<ListingNav | null>(null);

/**
 * Client navigation for listing controls (sort, filters). Inside a ListingNavProvider the navigation runs in a
 * transition so the results show the loading state (Part B §4); elsewhere (unit tests, other pages) it is a plain
 * router.push with the same arguments.
 */
export function useListingNavigate(): Navigate {
  const router = useRouter();
  const ctx = useContext(ListingNavContext);
  return ctx?.navigate ?? ((href, options) => router.push(href, options));
}

function isPlainLeftClick(e: MouseEvent): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.defaultPrevented;
}

/**
 * Wraps a listing page. Same-page listing links (pagination, filter chips, facets, sub-category chips) and the
 * sort/filter controls navigate inside one transition; while it is pending, ListingResults is aria-busy and says
 * "Loading…". A page change scrolls to the top (the h1); a filter or sort change keeps the scroll position.
 * Without JavaScript the links and GET forms work unchanged.
 */
export function ListingNavProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const navigate = useCallback<Navigate>(
    (href, options) => startTransition(() => router.push(href, options)),
    [router],
  );

  function onClickCapture(e: MouseEvent<HTMLDivElement>) {
    if (!isPlainLeftClick(e)) return;
    const anchor = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!anchor || (anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return;
    const url = new URL(anchor.href, window.location.href);
    if (url.origin !== window.location.origin || !/^\/shop(\/|$)/.test(url.pathname)) return;
    const here = new URL(window.location.href);
    const pageChange = url.pathname === here.pathname && (url.searchParams.get('page') ?? '1') !== (here.searchParams.get('page') ?? '1');
    e.preventDefault();
    navigate(`${url.pathname}${url.search}`, { scroll: pageChange });
  }

  const value = useMemo(() => ({ navigate, pending }), [navigate, pending]);
  return (
    <ListingNavContext.Provider value={value}>
      <div onClickCapture={onClickCapture} className="contents">
        {children}
      </div>
    </ListingNavContext.Provider>
  );
}

/** The results column: old results stay, dimmed and aria-busy, while a listing navigation is in flight. */
export function ListingResults({ children, className }: { children: ReactNode; className?: string }) {
  const pending = useContext(ListingNavContext)?.pending ?? false;
  return (
    <div aria-busy={pending || undefined} className={cn('relative', className)}>
      {pending ? (
        <>
          <div aria-hidden="true" className="absolute inset-x-0 -top-2 h-0.5 overflow-hidden rounded-full bg-gold-400">
            <div className="h-full w-1/3 animate-pulse bg-gold-500" />
          </div>
          <p className="sr-only">{messages.common.loading}</p>
        </>
      ) : null}
      <div className={cn('flex flex-col gap-4 transition-opacity duration-150', pending && 'opacity-60')}>{children}</div>
    </div>
  );
}
