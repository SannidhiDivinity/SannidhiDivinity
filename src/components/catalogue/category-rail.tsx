'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeftIcon, ChevronRightIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import type { CategoryDto } from '@/lib/validation/catalogue';
import { cn } from '@/lib/cn';
import { CategoryTile } from './category-tile';

const r = messages.catalogue.rail;

const arrowClass =
  'absolute top-10 z-10 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white text-maroon-700 shadow-sm ring-1 ring-line-strong hover:bg-ivory-100 lg:top-12';

/**
 * Horizontally scrolling category tiles (Part B §2, ui-reference pattern 8). The list scrolls inside its own
 * container (never the page). Previous/Next buttons (every width, 44 px targets) appear only when there is more to
 * scroll that way; scrolling is instant under reduced motion. The scroll padding matches the list padding, so snapping
 * leaves the rail at its start on load.
 */
export function CategoryRail({ categories }: { categories: CategoryDto[] }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 1);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => measure());
    if (observer) observer.observe(el);
    else measure();
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure]);

  if (categories.length === 0) return null;

  function scrollByView(direction: 1 | -1) {
    const el = scroller.current;
    if (!el) return;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: direction * Math.max(el.clientWidth * 0.8, 120), behavior: reduce ? 'auto' : 'smooth' });
  }

  return (
    <div className="relative">
      <div ref={scroller} onScroll={measure} className="snap-x scroll-px-1 overflow-x-auto overscroll-x-contain pb-2 [scrollbar-width:thin]">
        <ul className="flex w-max gap-3 px-1 lg:gap-5">
          {categories.map((c) => (
            <li key={c.id} className="snap-start">
              <CategoryTile category={c} />
            </li>
          ))}
        </ul>
      </div>
      {canPrev ? (
        <button type="button" aria-label={r.previous} onClick={() => scrollByView(-1)} className={cn(arrowClass, 'left-1 lg:-left-3')}>
          <ChevronLeftIcon />
        </button>
      ) : null}
      {canNext ? (
        <button type="button" aria-label={r.next} onClick={() => scrollByView(1)} className={cn(arrowClass, 'right-1 lg:-right-3')}>
          <ChevronRightIcon />
        </button>
      ) : null}
    </div>
  );
}
