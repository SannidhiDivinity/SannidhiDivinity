'use client';

import { useEffect, useRef, useState } from 'react';
import { CloseIcon, MenuIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { MainNav } from './main-nav';
import type { NavItem } from './nav-items';

/**
 * "Menu" button + full-height drawer (< 1024 px). Native modal <dialog>: focus is trapped, the page
 * behind is inert, Escape closes it, and focus returns to the Menu button.
 */
export function MainNavDrawer({ currentPath, items }: { currentPath?: string; items: NavItem[] }) {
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
        className="inline-flex min-h-11 min-w-11 flex-col items-center justify-center rounded-control px-1 text-xs font-medium text-maroon-700 hover:bg-maroon-50 lg:hidden"
      >
        <MenuIcon />
        <span>{messages.header.menu}</span>
      </button>
      <dialog
        ref={dialogRef}
        aria-label={messages.header.menu}
        onClose={handleClose}
        className="m-0 ml-auto h-dvh max-h-none w-[min(20rem,85vw)] max-w-none bg-ivory-50 p-0 text-ink-900 shadow-xl backdrop:bg-ink-900/50 lg:hidden"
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
        <MainNav layout="stacked" currentPath={currentPath} items={items} />
      </dialog>
    </>
  );
}
