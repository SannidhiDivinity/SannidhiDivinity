'use client';
// BusyRegion (03a spec Part B §3 "Loading", A11Y-16): while a filter or page change of an admin list is in flight
// the old rows stay, the region carries aria-busy="true" and shows the text "Loading…" (no spinner, no motion).
// Progressive: the GET filter form and the pagination links work without JS; this only listens to them.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { messages } from '@/lib/i18n/messages/en';

type BusyRegionProps = {
  label: string;
  /** id of the GET filter form whose submit starts a change. */
  formId: string;
  /** The canonical list URL of the rendered rows; a new value (client navigation done) clears the busy state. */
  resetKey: string;
  className?: string;
  children: ReactNode;
};

export function BusyRegion({ label, formId, resetKey, className, children }: BusyRegionProps) {
  // Busy only for the rows it was set on: once new rows (a new resetKey) render, it is no longer busy.
  const [busyFor, setBusyFor] = useState<string | null>(null);
  const busy = busyFor === resetKey;
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const form = document.getElementById(formId);
    const region = ref.current;
    const onSubmit = (e: Event) => {
      if (!e.defaultPrevented) setBusyFor(resetKey);
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('nav a[href]');
      if (a && region?.contains(a)) setBusyFor(resetKey);
    };
    // A page restored from the back/forward cache must not stay busy.
    const onShow = () => setBusyFor(null);
    form?.addEventListener('submit', onSubmit);
    region?.addEventListener('click', onClick);
    window.addEventListener('pageshow', onShow);
    return () => {
      form?.removeEventListener('submit', onSubmit);
      region?.removeEventListener('click', onClick);
      window.removeEventListener('pageshow', onShow);
    };
  }, [formId, resetKey]);

  return (
    <section ref={ref} aria-label={label} aria-busy={busy ? 'true' : undefined} className={className}>
      {busy ? <p className="font-semibold text-ink-900">{messages.common.loading}</p> : null}
      {children}
    </section>
  );
}
