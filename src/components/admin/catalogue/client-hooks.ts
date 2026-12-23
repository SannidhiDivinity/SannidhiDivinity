'use client';
// Small client helpers for the 03a admin screens. Components that also render in jsdom unit tests (no app router,
// sometimes no ToastProvider) use the optional variants, so a missing provider is a no-op instead of a throw.
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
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

/** Stops a pending focusWhenReady poll; safe to call more than once. */
export type CancelFocus = () => void;

/**
 * Moves focus to `selector` once it exists on `pathname` (after a client navigation or a server refresh).
 * Polls briefly so the element can arrive with the next render; gives up after ~3 s. Returns a cancel function
 * that clears the pending tick and stops any further rescheduling. Components should call it through
 * useFocusWhenReady(), which cancels on unmount, so no tick outlives its component.
 */
export function focusWhenReady(selector: string, pathname?: string, ready: () => boolean = () => true): CancelFocus {
  if (typeof window === 'undefined') return () => {};
  const started = Date.now();
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    cancelled = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const tick = () => {
    timer = undefined;
    if (cancelled) return;
    const onPage = (pathname === undefined || window.location.pathname === pathname) && ready();
    const el = onPage ? document.querySelector<HTMLElement>(selector) : null;
    // A busy button is disabled until its transition ends; wait for it so focus really lands.
    if (el && !el.matches(':disabled')) {
      el.focus();
      if (document.activeElement === el) return;
    }
    if (!cancelled && Date.now() - started < 3000) timer = setTimeout(tick, 50);
  };
  tick();
  return cancel;
}

type FocusRequest = { cancel: CancelFocus; pathname?: string };

/**
 * focusWhenReady bound to the calling component's lifetime: every pending poll is cancelled on unmount.
 * One exception keeps the post-navigation focus (03a H3/H6): a poll aimed at another page (`pathname`) survives the
 * unmount only when the browser is already on that page, because the form that started it is unmounted by the very
 * navigation it waits for; it still ends after ~3 s at most.
 */
export function useFocusWhenReady(): typeof focusWhenReady {
  const pending = useRef<Set<FocusRequest>>(new Set());
  useEffect(() => {
    const requests = pending.current;
    return () => {
      for (const request of requests) {
        const handedOver = request.pathname !== undefined && typeof window !== 'undefined' && window.location.pathname === request.pathname;
        if (!handedOver) request.cancel();
      }
      requests.clear();
    };
  }, []);
  return useCallback((selector: string, pathname?: string, ready?: () => boolean) => {
    // Finished polls stay in the set until unmount; cancelling one is a no-op, and the set is cleared then.
    const request: FocusRequest = { cancel: focusWhenReady(selector, pathname, ready), pathname };
    pending.current.add(request);
    return request.cancel;
  }, []);
}

/** A fresh random idempotency key in the browser (used when the page's key was already spent). */
export function freshKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
