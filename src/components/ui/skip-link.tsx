'use client';

import type { MouseEvent } from 'react';
import { messages } from '@/lib/i18n/messages/en';

/** First focusable element on every page; moves focus to <main id="main">. */
export function SkipLink({ targetId = 'main' }: { targetId?: string }) {
  function onClick(e: MouseEvent<HTMLAnchorElement>) {
    const target = document.getElementById(targetId);
    if (!target) return;
    e.preventDefault();
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus();
    target.scrollIntoView();
  }
  return (
    <a
      href={`#${targetId}`}
      onClick={onClick}
      className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-control focus:bg-maroon-700 focus:px-4 focus:text-white"
    >
      {messages.common.skipToContent}
    </a>
  );
}
