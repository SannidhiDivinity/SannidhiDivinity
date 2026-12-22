import { useId } from 'react';
import { SearchIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

const s = messages.catalogue.search;

/**
 * Header product search (Part B §2, C2): a GET form to /shop, so it works without JavaScript.
 * Visually hidden label; the placeholder is never the only label. No live suggestions in 02.
 */
export function SearchBox({ defaultValue, className }: { defaultValue?: string; className?: string }) {
  const id = useId();
  return (
    <form role="search" action="/shop" method="get" className={cn('flex w-full', className)}>
      <label htmlFor={id} className="sr-only">
        {s.label}
      </label>
      <input
        id={id}
        type="search"
        name="q"
        defaultValue={defaultValue}
        placeholder={s.placeholder}
        enterKeyHint="search"
        autoComplete="off"
        className="min-h-11 w-full min-w-0 rounded-l-control border border-r-0 border-line-strong bg-white px-3 text-body text-ink-900 placeholder:text-ink-600"
      />
      <button
        type="submit"
        aria-label={s.submit}
        className="inline-flex min-h-11 min-w-12 shrink-0 items-center justify-center rounded-r-control bg-maroon-700 text-white hover:bg-maroon-600"
      >
        <SearchIcon width={22} height={22} />
      </button>
    </form>
  );
}
