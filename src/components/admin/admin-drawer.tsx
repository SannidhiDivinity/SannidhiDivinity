'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CloseIcon, MenuIcon } from '@/components/ui/icons';
import type { AdminPageSection } from '@/lib/auth/permissions';
import { messages } from '@/lib/i18n/messages/en';
import { AdminNav } from './admin-nav';

/**
 * Admin "Menu" button + drawer below 1024 px (Part B §6). Native modal <dialog>: focus trapped, page
 * behind inert, Escape and "Close menu" return focus to "Menu". Following a link closes it.
 */
export function AdminDrawer({ sections }: { sections: readonly AdminPageSection[] }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function handleClose() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 min-w-11 flex-col items-center justify-center rounded-control px-1 text-xs font-medium text-ivory-50 hover:bg-maroon-700 lg:hidden"
      >
        <MenuIcon />
        <span>{messages.header.menu}</span>
      </button>
      <dialog
        ref={dialogRef}
        aria-label={messages.admin.navLabel}
        onClose={handleClose}
        className="m-0 ml-auto h-dvh max-h-none w-[min(20rem,85vw)] max-w-none bg-ivory-100 p-0 text-ink-900 shadow-xl backdrop:bg-ink-900/50 lg:hidden"
      >
        <div className="flex items-center justify-end border-b border-line-soft p-2">
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={messages.header.closeMenu}
            className="inline-flex size-11 items-center justify-center rounded-control text-maroon-700 hover:bg-maroon-50"
          >
            <CloseIcon />
          </button>
        </div>
        {/* Following a link closes the drawer (the admin layout stays mounted across sections). */}
        <div
          className="flex flex-col gap-4 p-2"
          onClick={(e) => {
            if ((e.target as Element).closest('a')) setOpen(false);
          }}
        >
          <AdminNav sections={sections} />
          <Link href="/" className="flex min-h-11 items-center px-3 font-medium text-maroon-700 underline underline-offset-4">
            {messages.admin.backToStore}
          </Link>
        </div>
      </dialog>
    </>
  );
}
