'use client';
// ImageList (03a spec Part A AC-17, AC-38; Part B §6; A11Y-8). The active images in order as an <ol>; position 1
// is the main image. Reordering uses per-position buttons (no drag): each move is one moveImageAction call with
// the order the page showed, announced politely. Inactive images are listed separately (store admin only).
import Image from 'next/image';
import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { moveImageAction, setImageActiveAction, updateImageAltAction } from '@/app/admin/catalogue/actions';
import type { ActionError } from '@/app/admin/_shared/action-result';
import { catalogueImageUrl } from '@/lib/catalogue/image-url';
import { messages } from '@/lib/i18n/messages/en';
import { supabaseUrl } from '@/lib/supabase/env';
import { cn } from '@/lib/cn';
import { Badge } from '@/components/ui/badge';
import { Button, buttonBase, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AlertIcon, ChevronDownIcon, ChevronUpIcon, StarIcon } from '@/components/ui/icons';
import { Textarea } from '@/components/ui/textarea';
import { useOptionalToast } from '@/components/ui/toast';
import type { AdminImage, AdminImageDetail } from '@/server/services/admin-catalogue';
import { useFocusWhenReady, useRefresh } from './client-hooks';

const t = messages.adminCatalogue.images;
type Direction = 'up' | 'down' | 'main';

const moveButton = cn(buttonBase, buttonVariants.ghost, 'min-h-11 min-w-11 px-2');

function Thumb({ image }: { image: AdminImage }) {
  return (
    <Image
      src={catalogueImageUrl(image.storagePath, supabaseUrl() ?? '')}
      alt={image.altText}
      width={image.width || 800}
      height={image.height || 800}
      sizes="160px"
      unoptimized
      className="aspect-square w-full rounded-control bg-white object-contain"
    />
  );
}

function ErrorLine({ error }: { error: ActionError }) {
  return (
    <p role="alert" className="flex items-start gap-2 font-medium text-error">
      <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
      {error.message}
    </p>
  );
}

function AltEditor({ productId, image, onDone }: { productId: string; image: AdminImage; onDone: (saved: boolean) => void }) {
  const [error, setError] = useState<ActionError | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const refresh = useRefresh();
  const m = messages.adminCatalogue;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const alt = String(fd.get('altText') ?? '').trim();
    // Part B §6 copy for the two length rules; the server re-checks (AltText 3–200).
    if (alt.length < 3 || alt.length > 200) {
      setFieldError(alt.length < 3 ? m.imageManager.altShort : m.imageManager.altLong);
      return;
    }
    setFieldError(null);
    fd.set('id', image.id);
    fd.set('productId', productId);
    fd.set('expectedUpdatedAt', image.updatedAt);
    startTransition(async () => {
      try {
        const res = await updateImageAltAction(null, fd);
        if ('error' in res && res.error) {
          if (res.error.code === 'CONFLICT') {
            setError({ code: 'CONFLICT', message: m.conflict.reload });
            refresh();
          } else setError(res.error);
        } else onDone(true);
      } catch {
        setError({ code: 'INTERNAL', message: m.errors.saveFailed });
      }
    });
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-2">
      <Textarea
        label={t.altLabel}
        name="altText"
        defaultValue={image.altText}
        maxLength={200}
        aria-required="true"
        error={fieldError ?? error?.fieldErrors?.altText?.[0]}
      />
      {error && !error.fieldErrors?.altText ? <ErrorLine error={error} /> : null}
      <div className="flex gap-2">
        <Button type="submit" loading={pending}>
          {t.save}
        </Button>
        <Button variant="secondary" onClick={() => onDone(false)}>
          {t.cancel}
        </Button>
      </div>
    </form>
  );
}

export function ImageList({ productId, images, canEdit }: { productId: string; images: AdminImageDetail[]; canEdit: boolean }) {
  const fromProps = images.filter((i) => i.isActive).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  // After a move the server-returned order is shown until the props catch up with it. A late refresh from an
  // earlier move (older order) must not replace it, or the next click would send stale ids (AC-38).
  const [local, setLocal] = useState<AdminImage[] | null>(null);
  // Props now match the saved order, or the set of images changed (upload, hide, show): drop the local copy
  // (adjusting state while rendering, so no extra effect pass).
  const propsIds = fromProps.map((i) => i.id);
  const localStale =
    local !== null &&
    (local.map((i) => i.id).join(',') === propsIds.join(',') || local.length !== propsIds.length || local.some((i) => !propsIds.includes(i.id)));
  if (localStale) setLocal(null);
  const active: AdminImage[] = local && !localStale ? local : fromProps;
  const hidden = images.filter((i) => !i.isActive);

  const [announcement, setAnnouncement] = useState('');
  const [error, setError] = useState<ActionError | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [hiding, setHiding] = useState<{ image: AdminImage; position: number } | null>(null);
  const [pending, startTransition] = useTransition();
  const focusAfter = useRef<{ id: string; direction: Direction } | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const toast = useOptionalToast();
  const refresh = useRefresh();
  const focusWhenReady = useFocusWhenReady();

  // A11Y-8: focus the moved image's button once the move has finished (buttons are disabled while pending).
  useEffect(() => {
    const target = focusAfter.current;
    if (pending || !target || !listRef.current) return;
    focusAfter.current = null;
    const card = listRef.current.querySelector<HTMLElement>(`[data-image-id="${target.id}"]`);
    const opposite: Direction = target.direction === 'up' ? 'down' : 'up';
    const button =
      card?.querySelector<HTMLButtonElement>(`[data-move="${target.direction}"]`) ??
      card?.querySelector<HTMLButtonElement>(`[data-move="${opposite}"]`) ??
      card?.querySelector<HTMLElement>('h3');
    button?.focus();
  });

  function move(image: AdminImage, position: number, direction: Direction) {
    const fd = new FormData();
    fd.set('productId', productId);
    fd.set('imageId', image.id);
    fd.set('direction', direction);
    for (const i of active) fd.append('expectedIds', i.id);
    setError(null);
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof moveImageAction>>;
      try {
        res = await moveImageAction(null, fd);
      } catch {
        setError({ code: 'INTERNAL', message: messages.adminCatalogue.errors.saveFailed });
        return;
      }
      if (!res.ok) {
        // AC-38: a stale or impossible order reloads the latest order; the alert says so.
        setLocal(null);
        setError(res.error);
        refresh();
        return;
      }
      const order = Array.isArray(res.data) ? res.data : null;
      const newPosition = order ? order.findIndex((i) => i.id === image.id) + 1 : direction === 'main' ? 1 : direction === 'up' ? position - 1 : position + 1;
      if (order) setLocal(order);
      focusAfter.current = { id: image.id, direction };
      setAnnouncement(t.moved(position, newPosition));
    });
  }

  function setActive(image: AdminImage, isActive: boolean) {
    const fd = new FormData();
    fd.set('id', image.id);
    fd.set('productId', productId);
    fd.set('active', String(isActive));
    fd.set('expectedUpdatedAt', image.updatedAt);
    setError(null);
    // A11Y-6: after a hide, focus moves to the next image's heading (or the section heading) once the list has
    // reloaded without the hidden image.
    const index = active.findIndex((i) => i.id === image.id);
    const next = active[index + 1] ?? active[index - 1] ?? null;
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof setImageActiveAction>>;
      try {
        res = await setImageActiveAction(null, fd);
      } catch {
        setHiding(null);
        setError({ code: 'INTERNAL', message: messages.adminCatalogue.errors.saveFailed });
        return;
      }
      setHiding(null);
      if ('error' in res && res.error) {
        setLocal(null);
        setError(res.error.code === 'CONFLICT' ? { code: 'CONFLICT', message: messages.adminCatalogue.conflict.reload } : res.error);
        refresh();
        return;
      }
      setLocal(null);
      if (!isActive) {
        focusWhenReady(next ? `[data-image-id="${next.id}"] h3` : '#images-on-shop', undefined, () => !listRef.current?.querySelector(`[data-image-id="${image.id}"]`));
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <p aria-live="polite" role="status" className="sr-only">
        {announcement}
      </p>
      {error ? <ErrorLine error={error} /> : null}
      <ol ref={listRef} aria-label={t.listLabel} className="grid gap-4 lg:grid-cols-2">
        {active.map((image, i) => {
          const n = i + 1;
          const last = i === active.length - 1;
          return (
            <li key={image.id} data-image-id={image.id} className="flex flex-col gap-3 rounded-card border border-line-soft bg-white p-3">
              <div className="flex items-center gap-2">
                <h3 tabIndex={-1} className="font-serif text-body font-bold text-maroon-700">
                  {t.heading(n)}
                </h3>
                {n === 1 ? <Badge tone="gold">{t.main}</Badge> : null}
              </div>
              <Thumb image={image} />
              <p className="text-small text-ink-600">{image.altText}</p>
              {canEdit ? (
                <>
                  <div className="flex flex-wrap gap-1">
                    {n > 1 ? (
                      <button type="button" data-move="up" aria-label={t.up(n)} className={moveButton} disabled={pending} onClick={() => move(image, n, 'up')}>
                        <ChevronUpIcon width={20} height={20} />
                      </button>
                    ) : null}
                    {!last ? (
                      <button type="button" data-move="down" aria-label={t.down(n)} className={moveButton} disabled={pending} onClick={() => move(image, n, 'down')}>
                        <ChevronDownIcon width={20} height={20} />
                      </button>
                    ) : null}
                    {n > 1 ? (
                      <button type="button" data-move="main" aria-label={t.makeMain(n)} className={moveButton} disabled={pending} onClick={() => move(image, n, 'main')}>
                        <StarIcon width={20} height={20} />
                      </button>
                    ) : null}
                  </div>
                  {editing === image.id ? (
                    <AltEditor
                      productId={productId}
                      image={image}
                      onDone={(saved) => {
                        setEditing(null);
                        if (saved) {
                          if (toast) toast.show({ message: t.altSaved });
                          else setAnnouncement(t.altSaved);
                        }
                        focusWhenReady(`[data-image-id="${image.id}"] [data-edit-alt]`);
                      }}
                    />
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button variant="secondary" data-edit-alt="" onClick={() => setEditing(image.id)}>
                        {t.editAlt}
                      </Button>
                      <Button variant="secondary" onClick={() => setHiding({ image, position: n })}>
                        {t.hide}
                      </Button>
                    </div>
                  )}
                </>
              ) : null}
            </li>
          );
        })}
      </ol>
      {canEdit && hidden.length > 0 ? (
        <details className="rounded-card border border-line-soft bg-white p-3">
          <summary className="min-h-11 cursor-pointer font-serif text-h3 font-bold text-maroon-700">{t.hidden}</summary>
          <ul className="mt-3 grid gap-4 lg:grid-cols-2">
            {hidden.map((image) => (
              <li key={image.id} className="flex flex-col gap-2">
                <Thumb image={image} />
                <p className="text-small text-ink-600">{image.altText}</p>
                <Button variant="secondary" className="self-start" disabled={pending} onClick={() => setActive(image, true)}>
                  {t.showAgain}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {canEdit ? (
        <ConfirmDialog
          open={hiding !== null}
          title={hiding ? t.hideTitle(hiding.position) : ''}
          description={t.hideBody}
          confirmLabel={t.confirmHide}
          cancelLabel={t.cancel}
          confirmLoading={pending}
          onConfirm={() => hiding && setActive(hiding.image, false)}
          onCancel={() => setHiding(null)}
        >
          {hiding && active.length === 1 ? <p>{t.hideLastBody}</p> : null}
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
