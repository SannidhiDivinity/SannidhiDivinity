'use client';
// History summary line (03b spec Part B §5, §10; A11Y-8): "Showing a–b of n changes" in a polite status region.
// After a page change (Previous / Next) focus moves here, so a keyboard or screen-reader user lands on the new rows'
// summary instead of the pagination link that may no longer exist. A filter change (the key differs) keeps focus on
// the control used, and a fresh visit takes no focus. Programmatically focusable only (tabIndex -1).
// The last page seen per list survives the re-mount a client-side navigation may cause (module state).
import { useEffect, useRef } from 'react';

let lastSeen: { key: string; page: number } | null = null;

export function HistorySummary({ listKey, page, children }: { listKey: string; page: number; children: string }) {
  const ref = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const prev = lastSeen;
    lastSeen = { key: listKey, page };
    if (prev && prev.key === listKey && prev.page !== page) ref.current?.focus();
  }, [listKey, page]);

  return (
    <p ref={ref} role="status" tabIndex={-1} className="text-ink-600 focus:outline-none">
      {children}
    </p>
  );
}
