'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { AlertIcon, CheckCircleIcon, CloseIcon } from './icons';

export type ToastTone = 'success' | 'info' | 'error';
export type ToastInput = { message: string; tone?: ToastTone };
type ToastItem = { id: number; message: string; tone: ToastTone };
type ToastApi = { show(toast: ToastInput): void };

/** Success/info toasts stay at least this long (A11Y-11: ≥ 5 s); errors stay until dismissed. */
export const TOAST_DURATION_MS = 6000;

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}

/** The toast API when a <ToastProvider> is mounted, else null (components that also render without one). */
export function useOptionalToast(): ToastApi | null {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      show({ message, tone = 'success' }) {
        const id = nextId.current++;
        setToasts((list) => [...list, { id, message, tone }]);
      },
    }),
    [],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {/* One polite live region, present before any toast so screen readers pick up additions. */}
      <div
        role="status"
        aria-live="polite"
        aria-label={messages.common.notifications}
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4 sm:items-end"
      >
        {toasts.map((t) => (
          <Toast key={t.id} item={t} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function Toast({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  const [paused, setPaused] = useState(false);
  const remaining = useRef(TOAST_DURATION_MS);
  const persistent = item.tone === 'error';

  useEffect(() => {
    if (persistent || paused) return;
    const started = Date.now();
    const timer = setTimeout(() => onDismiss(item.id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - started));
    };
  }, [paused, persistent, item.id, onDismiss]);

  const Icon = item.tone === 'error' ? AlertIcon : CheckCircleIcon;
  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={cn(
        'pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-control border-l-4 bg-white p-3 text-ink-900 shadow-lg',
        item.tone === 'error' ? 'border-error' : item.tone === 'info' ? 'border-info' : 'border-success',
      )}
    >
      <Icon
        width={20}
        height={20}
        className={cn('mt-0.5 shrink-0', item.tone === 'error' ? 'text-error' : item.tone === 'info' ? 'text-info' : 'text-success')}
      />
      <p className="flex-1 pt-0.5 text-body">{item.message}</p>
      <button
        type="button"
        onClick={() => onDismiss(item.id)}
        aria-label={messages.common.dismiss}
        className="-m-1 inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-600 hover:bg-ivory-100"
      >
        <CloseIcon width={20} height={20} />
      </button>
    </div>
  );
}
