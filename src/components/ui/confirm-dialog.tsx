'use client';

import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type SyntheticEvent } from 'react';
import { Button } from './button';

export type ConfirmDialogProps = {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  confirmLoading?: boolean;
  confirmLoadingText?: string;
  onConfirm(): void;
  onCancel(): void;
  /** Escape handler; defaults to onCancel. Lets "Go back" and Escape move focus differently. */
  onEscape?(): void;
  children?: ReactNode;
};

/**
 * Native modal <dialog> (showModal gives focus trap + inert background). Escape fires the native
 * "cancel" event, which calls onEscape (or onCancel when not given). Focus returns to whatever opened the dialog.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  confirmLoading = false,
  confirmLoadingText,
  onConfirm,
  onCancel,
  onEscape,
  children,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.hasAttribute('open')) {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
    } else if (!open && dialog.hasAttribute('open')) {
      dialog.close();
      headingRef.current?.removeAttribute('tabindex');
      const target = returnFocus.current;
      returnFocus.current = null;
      if (target && target.isConnected) target.focus();
    }
  }, [open]);

  // The confirm button is natively disabled while loading, so the browser would drop focus to <body>
  // for the whole save (A11Y-11: focus stays inside the dialog). Park it on the title in the same commit.
  // Focus fix-up may run only at the next rendering step, so a focused-but-disabled control counts as lost.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !confirmLoading || !dialog || !dialog.hasAttribute('open')) return;
    const active = document.activeElement;
    const lost = !(active instanceof HTMLElement) || !dialog.contains(active) || active.matches(':disabled');
    const heading = headingRef.current;
    if (!lost || !heading) return;
    // tabindex is added only now (and removed on close): a static one would make the title showModal's
    // initial focus target instead of the first control.
    heading.setAttribute('tabindex', '-1');
    heading.focus();
  }, [open, confirmLoading]);

  // Unmounting while open: still give focus back.
  useEffect(
    () => () => {
      const target = returnFocus.current;
      if (target && target.isConnected) target.focus();
    },
    [],
  );

  // A native modal keeps the page inert, but Tab from the last control leaves for the browser UI:
  // wrap it so focus cycles inside the dialog (A11Y-6).
  function handleKeyDown(e: KeyboardEvent<HTMLDialogElement>) {
    if (e.key !== 'Tab' || !ref.current) return;
    const focusables = Array.from(
      ref.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
    ).filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !ref.current.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !ref.current.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  }

  function handleCancel(e: SyntheticEvent<HTMLDialogElement>) {
    e.preventDefault(); // parent owns `open`; it closes the dialog through state
    (onEscape ?? onCancel)();
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={handleCancel}
      onKeyDown={handleKeyDown}
      // < 640 px: full-width bottom sheet that scrolls if the keyboard covers it (Part B §7).
      className={
        'm-auto w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-card bg-ivory-50 p-0 text-ink-900 shadow-xl ' +
        'backdrop:bg-ink-900/50 max-sm:mx-0 max-sm:mb-0 max-sm:max-h-[90dvh] max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none'
      }
    >
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <h2 ref={headingRef} id={titleId} className="font-serif text-h3 font-bold text-maroon-700 focus:outline-none">
          {title}
        </h2>
        {description ? (
          <p id={descId} className="text-ink-600">
            {description}
          </p>
        ) : null}
        {children}
        {/* Stacked on mobile with the confirm (destructive) button last; a row from 640 px. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'primary'}
            loading={confirmLoading}
            loadingText={confirmLoadingText}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
