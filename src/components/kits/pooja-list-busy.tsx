'use client';

import { useRouter } from 'next/navigation';
import { createContext, useContext, useTransition, type MouseEvent, type ReactNode } from 'react';
import { messages } from '@/lib/i18n/messages/en';

const PendingContext = createContext(false);

function isPlainLeftClick(e: MouseEvent): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.defaultPrevented;
}

/**
 * /poojas busy state (04a spec Part B §4, A11Y-21; the 02 listing-busy pattern). Same-page links (type chips,
 * pagination) navigate inside one transition so PoojaListResults can say it is loading. A page change scrolls to the
 * top; a type change keeps the scroll position. Without JavaScript the links work unchanged.
 */
export function PoojaListNav({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function onClickCapture(e: MouseEvent<HTMLDivElement>) {
    if (!isPlainLeftClick(e)) return;
    const anchor = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!anchor || (anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return;
    const url = new URL(anchor.href, window.location.href);
    if (url.origin !== window.location.origin || url.pathname !== '/poojas') return;
    const here = new URL(window.location.href);
    const pageChange = (url.searchParams.get('page') ?? '1') !== (here.searchParams.get('page') ?? '1');
    e.preventDefault();
    startTransition(() => router.push(`${url.pathname}${url.search}`, { scroll: pageChange }));
  }

  return (
    <PendingContext.Provider value={pending}>
      <div onClickCapture={onClickCapture} className="contents">
        {children}
      </div>
    </PendingContext.Provider>
  );
}

/**
 * The pooja grid region: while a navigation is in flight it is aria-busy and shows the static text "Loading…" above
 * the old results. No motion and no faded text (P8: never opacity on text for busy states).
 */
export function PoojaListResults({ children }: { children: ReactNode }) {
  const pending = useContext(PendingContext);
  return (
    <div aria-busy={pending || undefined} className="flex flex-col gap-4">
      {pending ? <p className="text-small font-semibold text-ink-600">{messages.common.loading}</p> : null}
      {children}
    </div>
  );
}
