'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

type AccountMenuProps = {
  email: string;
  /** Decided on the server (is_staff()); hiding the link is not the control, admin pages check roles. */
  isStaff: boolean;
  /** Visual tone: light header (storefront) or maroon admin bar. */
  tone?: 'light' | 'dark';
};

/**
 * AccountMenu (Part B §5): menu button with the user's initial. Enter/Space/ArrowDown open it and focus
 * the first item; arrows move; Escape, Tab and a click outside close it; Escape returns focus.
 * A 240 px dropdown, right-aligned, at every width (it leaves the page beside it clickable to close it).
 * "Sign out" posts to /auth/sign-out (same step as the signOut() server action).
 */
export function AccountMenu({ email, isStaff, tone = 'light' }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const initial = (email.trim()[0] ?? '?').toUpperCase();

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    function onPointerDown(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }

  function onButtonKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
    }
  }

  function onMenuKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLElement);
    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        close(true);
        break;
      case 'ArrowDown':
        e.preventDefault();
        list[(index + 1) % list.length]?.focus();
        break;
      case 'ArrowUp':
        e.preventDefault();
        list[(index - 1 + list.length) % list.length]?.focus();
        break;
      case 'Home':
        e.preventDefault();
        list[0]?.focus();
        break;
      case 'End':
        e.preventDefault();
        list[list.length - 1]?.focus();
        break;
      case 'Tab':
        setOpen(false);
        break;
    }
  }

  const itemClass =
    'flex min-h-11 w-full items-center px-4 text-left text-body font-medium text-ink-900 hover:bg-maroon-50 focus:bg-maroon-50 focus:outline-none';

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onButtonKeyDown}
        className={cn(
          'inline-flex min-h-11 min-w-11 items-center justify-center rounded-control px-1',
          tone === 'light' ? 'hover:bg-maroon-50' : 'hover:bg-maroon-700',
        )}
      >
        <span
          aria-hidden="true"
          className="flex size-9 items-center justify-center rounded-full bg-gold-400 font-serif text-body font-bold text-ink-900"
        >
          {initial}
        </span>
        <span className="sr-only">{messages.accountMenu.label}</span>
      </button>
      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={messages.accountMenu.label}
          onKeyDown={onMenuKeyDown}
          className="absolute right-0 z-40 mt-1 w-60 max-w-[calc(100vw-1rem)] rounded-card border border-line-soft bg-white py-1 shadow-lg"
        >
          <p role="none" className="truncate border-b border-line-soft px-4 py-2 text-small text-ink-600">
            {messages.accountMenu.signedInAs(email)}
          </p>
          {isStaff ? (
            <Link href="/admin" role="menuitem" tabIndex={-1} onClick={() => setOpen(false)} className={itemClass}>
              {messages.accountMenu.admin}
            </Link>
          ) : null}
          {/* A document form post (not a fetch): the response clears the session cookies and the browser
              loads a fresh page, so nothing signed-in stays in the client router cache. On failure the
              server returns here with a "Couldn't sign you out" error toast. */}
          <form method="post" action="/auth/sign-out" onSubmit={() => setPending(true)}>
            <button type="submit" role="menuitem" tabIndex={-1} aria-busy={pending || undefined} className={itemClass}>
              {pending ? messages.accountMenu.signingOut : messages.accountMenu.signOut}
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
