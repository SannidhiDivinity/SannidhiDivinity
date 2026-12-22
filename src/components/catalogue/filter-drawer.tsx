'use client';

import { useId, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { CloseIcon, FilterIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';

const f = messages.catalogue.filters;
const TABBABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])';

type FilterDrawerProps = {
  /** Active filters (price, in stock, …) for the trigger label "Filters (n)". */
  activeCount: number;
  /** Current result count for "Show N products". */
  total: number;
  children: ReactNode;
};

/**
 * "Filters" button + left sheet below 1024 px (Part B §2/§4, A11Y-4, C10). Native modal <dialog>: focus trap and
 * inert page come from showModal(). Escape and the close button discard unapplied choices; "Show N products"
 * submits the filter form inside and closes. Focus returns to the trigger either way.
 */
export function FilterDrawer({ activeCount, total, children }: FilterDrawerProps) {
  const [open, setOpen] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const appliedRef = useRef(false);
  const headingId = useId();

  function openDrawer() {
    const d = dialogRef.current;
    if (!d) return;
    appliedRef.current = false;
    if (!d.open) d.showModal();
    setOpen(true);
    headingRef.current?.focus();
  }

  function closeDrawer() {
    const d = dialogRef.current;
    if (d?.open) d.close();
    else handleClosed();
  }

  /** Runs on the dialog's native "close" (Escape, close button, apply). */
  function handleClosed() {
    setOpen(false);
    if (!appliedRef.current) setResetKey((k) => k + 1); // drop choices that were not applied
    triggerRef.current?.focus();
  }

  function onShowProducts() {
    const form = dialogRef.current?.querySelector('form');
    if (form) form.requestSubmit();
    else {
      appliedRef.current = true;
      closeDrawer();
    }
  }

  /** The filter form (FilterPanel) marks itself valid/invalid before this bubbling handler runs. */
  function onSubmit(e: FormEvent<HTMLDialogElement>) {
    const form = e.target as HTMLFormElement;
    if (form.dataset.valid === 'false') return;
    appliedRef.current = true;
    closeDrawer();
  }

  /** A facet or preset link navigates: close the sheet as the page changes. */
  function onClick(e: MouseEvent<HTMLDialogElement>) {
    if ((e.target as HTMLElement).closest('a[href]')) {
      appliedRef.current = true;
      closeDrawer();
    }
  }

  /** Keep Tab inside the sheet: the last control wraps to the first and back (A11Y-4). */
  function onKeyDown(e: KeyboardEvent<HTMLDialogElement>) {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const tabbable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(TABBABLE)).filter(
      (el) => el.getClientRects().length > 0,
    );
    if (tabbable.length === 0) return;
    const firstEl = tabbable[0];
    const lastEl = tabbable[tabbable.length - 1];
    const active = document.activeElement;
    const inList = tabbable.includes(active as HTMLElement);
    if (e.shiftKey && (active === firstEl || !inList)) {
      e.preventDefault();
      lastEl.focus();
    } else if (!e.shiftKey && active === lastEl) {
      e.preventDefault();
      firstEl.focus();
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={openDrawer}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border-[1.5px] border-gold-400 bg-ivory-50 px-4 font-semibold text-maroon-700 hover:bg-ivory-100"
      >
        <FilterIcon width={20} height={20} />
        <span>{activeCount > 0 ? f.withCount(activeCount) : f.title}</span>
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={headingId}
        onClose={handleClosed}
        onSubmit={onSubmit}
        onClick={onClick}
        onKeyDown={onKeyDown}
        className="m-0 h-dvh max-h-none w-[min(22.5rem,100vw)] max-w-none bg-ivory-50 p-0 text-ink-900 shadow-xl backdrop:bg-ink-900/50"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-line-soft px-4 py-2">
            <h2 ref={headingRef} id={headingId} tabIndex={-1} className="font-serif text-h2 font-bold text-maroon-700 focus:outline-none">
              {f.title}
            </h2>
            <button
              type="button"
              aria-label={f.close}
              onClick={closeDrawer}
              className="inline-flex size-11 items-center justify-center rounded-control text-maroon-700 hover:bg-maroon-50"
            >
              <CloseIcon />
            </button>
          </div>
          <div key={resetKey} className="flex-1 overflow-y-auto px-4 py-4">
            {children}
          </div>
          <div className="border-t border-line-soft px-4 py-3">
            <Button type="button" onClick={onShowProducts} className="w-full">
              {f.showProducts(total)}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
