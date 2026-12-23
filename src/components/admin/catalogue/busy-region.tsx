'use client';
// BusyRegion (03a spec Part B §3 "Loading", A11Y-16): while a filter or page change of an admin list is in flight
// the old rows stay (dimmed), the region carries aria-busy="true" and shows the text "Loading…" (no motion).
// Like the 02 storefront listing (listing-busy.tsx), the GET filter form and the pagination links inside the region
// navigate client-side inside a transition, so the busy state lasts exactly as long as the navigation. Without JS
// the form (method=get, action) and the links work unchanged.
// FilterFormSync keeps the (uncontrolled) filter fields equal to the URL state after a client-side navigation
// (Back/Forward, the clear-filters link, pagination), so a typed search term never outlives the list it described.
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useTransition, type ReactNode } from 'react';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

type BusyRegionProps = {
  label: string;
  /** id of the GET filter form whose submit starts a change. */
  formId: string;
  className?: string;
  children: ReactNode;
};

/** The list URL for a GET filter form: empty values dropped, page reset to 1 (omitted). */
export function filterFormHref(form: HTMLFormElement): string {
  const action = new URL(form.getAttribute('action') || window.location.pathname, window.location.href);
  const params = new URLSearchParams();
  for (const [name, value] of new FormData(form)) {
    if (typeof value !== 'string' || name === 'page') continue;
    const v = value.trim();
    if (v !== '') params.append(name, v);
  }
  const qs = params.toString();
  return `${action.pathname}${qs ? `?${qs}` : ''}`;
}

export function BusyRegion({ label, formId, className, children }: BusyRegionProps) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const form = document.getElementById(formId);
    const region = ref.current;
    const onSubmit = (e: Event) => {
      if (e.defaultPrevented || !(form instanceof HTMLFormElement)) return;
      e.preventDefault();
      const href = filterFormHref(form);
      startTransition(() => router.push(href, { scroll: false }));
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('nav a[href]') as HTMLAnchorElement | null;
      if (!a || !region?.contains(a) || (a.target && a.target !== '_self')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      e.preventDefault();
      startTransition(() => router.push(`${url.pathname}${url.search}`));
    };
    form?.addEventListener('submit', onSubmit);
    region?.addEventListener('click', onClick);
    return () => {
      form?.removeEventListener('submit', onSubmit);
      region?.removeEventListener('click', onClick);
    };
  }, [formId, router]);

  return (
    <section ref={ref} aria-label={label} aria-busy={busy ? 'true' : undefined} className={cn('relative', className)}>
      {busy ? (
        <>
          {/* 02 pattern: a 2 px gold bar; static here, so nothing moves under reduced motion. */}
          <div aria-hidden="true" className="h-0.5 w-full rounded-full bg-gold-400" />
          <p className="font-semibold text-ink-900">{messages.common.loading}</p>
        </>
      ) : null}
      <div className={cn('flex flex-col gap-4', busy && 'opacity-60')}>{children}</div>
    </section>
  );
}

type FilterFormSyncProps = {
  /** id of the GET filter form to keep in step with the URL. */
  formId: string;
  /** The URL state of the rendered list, by field name ('' when the parameter is absent). */
  values: Record<string, string>;
};

/**
 * After a client-side navigation the server re-renders the form with new defaultValues, but a field the user has
 * typed in keeps its own value. When the URL state changes, set every named field to its URL value, except the one
 * that has focus (never overwrite what someone is typing). Renders nothing; without JS the server HTML is correct.
 */
export function FilterFormSync({ formId, values }: FilterFormSyncProps) {
  const key = JSON.stringify(values);
  useEffect(() => {
    const form = document.getElementById(formId);
    if (!(form instanceof HTMLFormElement)) return;
    const next = JSON.parse(key) as Record<string, string>;
    for (const [name, value] of Object.entries(next)) {
      const field = form.elements.namedItem(name);
      if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) continue;
      if (field === document.activeElement || field.value === value) continue;
      // A select only takes a value it offers (an unknown id would leave it with no selection).
      if (field instanceof HTMLSelectElement && ![...field.options].some((o) => o.value === value)) continue;
      field.value = value;
    }
  }, [formId, key]);
  return null;
}
