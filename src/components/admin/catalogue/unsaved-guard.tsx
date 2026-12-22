'use client';
// UnsavedGuard (03a spec Part B §0 "Unsaved changes"; A11Y-19). While `dirty`: the browser's beforeunload prompt,
// and in-app link clicks are held behind a ConfirmDialog ("Stay" focused first, "Leave" navigates). In-page anchors
// ("#id" on the same URL, e.g. ErrorSummary / BatchProblems links) never leave the page, so they are not held.
// `title` / `body` override the 03a copy (03b bulk prices: adminCatalogue.bulkPrice.leave).
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { messages } from '@/lib/i18n/messages/en';

export function UnsavedGuard({ dirty, title, body }: { dirty: boolean; title?: string; body?: string }) {
  const router = useRouter();
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const here = window.location;
      if (url.hash !== '' && url.pathname === here.pathname && url.search === here.search) return;
      e.preventDefault();
      e.stopPropagation();
      setTarget(url.pathname + url.search + url.hash);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [dirty]);

  const t = messages.adminCatalogue.unsaved;
  return (
    <ConfirmDialog
      open={target !== null}
      title={title ?? t.title}
      description={body ?? t.body}
      confirmLabel={t.leave}
      cancelLabel={t.stay}
      onConfirm={() => {
        const href = target;
        setTarget(null);
        if (href) router.push(href);
      }}
      onCancel={() => setTarget(null)}
    />
  );
}
