'use client';
// Small client helpers for the 03a admin screens. Components that also render in jsdom unit tests (no app router,
// sometimes no ToastProvider) use the optional variants, so a missing provider is a no-op instead of a throw.
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { useContext, useMemo } from 'react';
import { useOptionalToast } from '@/components/ui/toast';

/** router.refresh() when an app router is mounted; a no-op otherwise (unit tests). */
export function useRefresh(): () => void {
  const router = useContext(AppRouterContext);
  return useMemo(() => () => router?.refresh(), [router]);
}

/** router.push(href) when an app router is mounted; a full navigation otherwise. */
export function usePush(): (href: string) => void {
  const router = useContext(AppRouterContext);
  return useMemo(
    () => (href: string) => {
      if (router) router.push(href);
      else window.location.assign(href);
    },
    [router],
  );
}

/** Shows a success toast when a ToastProvider is mounted. */
export function useNotify(): (message: string) => void {
  const toast = useOptionalToast();
  return useMemo(() => (message: string) => toast?.show({ message }), [toast]);
}

/**
 * Moves focus to `selector` once it exists on `pathname` (after a client navigation or a server refresh).
 * Polls briefly so the element can arrive with the next render; gives up after ~3 s.
 */
export function focusWhenReady(selector: string, pathname?: string, ready: () => boolean = () => true): void {
  if (typeof window === 'undefined') return;
  const started = Date.now();
  const tick = () => {
    const onPage = (pathname === undefined || window.location.pathname === pathname) && ready();
    const el = onPage ? document.querySelector<HTMLElement>(selector) : null;
    // A busy button is disabled until its transition ends; wait for it so focus really lands.
    if (el && !el.matches(':disabled')) {
      el.focus();
      if (document.activeElement === el) return;
    }
    if (Date.now() - started < 3000) window.setTimeout(tick, 50);
  };
  tick();
}

/** A fresh random idempotency key in the browser (used when the page's key was already spent). */
export function freshKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
