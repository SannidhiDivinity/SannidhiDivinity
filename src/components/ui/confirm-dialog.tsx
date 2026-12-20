'use client';

import { useEffect, useId, useRef, type ReactNode, type SyntheticEvent } from 'react';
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
  children?: ReactNode;
};

/**
 * Native modal <dialog> (showModal gives focus trap + inert background). Escape fires the native
 * "cancel" event, which calls onCancel. Focus returns to whatever opened the dialog.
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
  children,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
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
      const target = returnFocus.current;
      returnFocus.current = null;
      if (target && target.isConnected) target.focus();
    }
  }, [open]);

  // Unmounting while open: still give focus back.
  useEffect(
    () => () => {
      const target = returnFocus.current;
      if (target && target.isConnected) target.focus();
    },
    [],
  );

  function handleCancel(e: SyntheticEvent<HTMLDialogElement>) {
    e.preventDefault(); // parent owns `open`; it closes the dialog through state
    onCancel();
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={handleCancel}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-card bg-ivory-50 p-0 text-ink-900 shadow-xl backdrop:bg-ink-900/50"
    >
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <h2 id={titleId} className="font-serif text-h3 font-bold text-maroon-700">
          {title}
        </h2>
        {description ? (
          <p id={descId} className="text-ink-600">
            {description}
          </p>
        ) : null}
        {children}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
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
