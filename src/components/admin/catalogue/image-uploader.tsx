'use client';
// ImageUploader (03a spec Part A AC-15, AC-16, AC-40, FR-8; §5.3 upload states and key lifecycle (C21); Part B §6,
// §12; A11Y-7). Browser → createImageUploadAction (state) → PUT to the signed Storage URL when needed → attach.
// The idempotency key is captured on the first attempt for the chosen file and kept until a success, even when the
// page re-renders with a fresh key in between (the upload action revalidates the page); a retry therefore lands on
// the same Storage path and image id. After a success the next upload uses a key that was never sent.
import { useId, useRef, useState, type FormEvent } from 'react';
import {
  attachCategoryImageAction,
  attachImageAction,
  createCategoryImageUploadAction,
  createImageUploadAction,
} from '@/app/admin/catalogue/actions';
import { FormAlert } from '@/components/auth/form-alert';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { describedBy } from '@/components/ui/field';
import { AlertIcon, SpinnerIcon } from '@/components/ui/icons';
import { Textarea } from '@/components/ui/textarea';
import { messages } from '@/lib/i18n/messages/en';
import { supabasePublicKey, supabaseUrl } from '@/lib/supabase/env';
import { cn } from '@/lib/cn';
import { useOptionalToast } from '@/components/ui/toast';
import { freshKey, useFocusWhenReady } from './client-hooks';

type UploaderAction = (prev: unknown, fd: FormData) => Promise<unknown>;

export type ImageUploaderTarget =
  | { kind: 'product'; productId: string; activeCount: number }
  | { kind: 'category'; categoryId: string; expectedUpdatedAt: string; hasImage: boolean }
  /** 04a FR-9: one image on a kit or pooja row; the caller passes the kit image actions and its success copy. */
  | {
      kind: 'single';
      entity: 'kits' | 'poojas';
      id: string;
      expectedUpdatedAt: string;
      hasImage: boolean;
      createUpload: UploaderAction;
      attach: UploaderAction;
      doneMessage: string;
    };

const ACCEPT = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'] as const;
const EXT: Record<string, 'jpg' | 'png' | 'webp' | 'avif'> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' };
const MAX_BYTES = 5_242_880;
const MIN_SIDE = 800;
const MAX_ACTIVE = 8;
const BUCKET = 'product-images';

type ActionLike = { ok?: boolean; data?: unknown; error?: { code: string; message: string; fieldErrors?: Record<string, string[]> } };
type UploadData =
  | { state: 'attached'; image?: { id: string }; categoryUpdatedAt?: string }
  | { state: 'uploaded'; imageId: string; path: string }
  | { state: 'upload'; imageId: string; path: string; token: string };

class UploadFailure extends Error {
  constructor(readonly result: ActionLike['error'] | null) {
    super(result?.code ?? 'UPLOAD_FAILED');
  }
}

const formatMb = (bytes: number) => String(Number((bytes / (1024 * 1024)).toFixed(1)));

async function measure(file: File): Promise<{ width: number; height: number } | null> {
  if (typeof createImageBitmap !== 'function') return null;
  try {
    const bmp = await createImageBitmap(file);
    const size = { width: bmp.width, height: bmp.height };
    bmp.close?.();
    return size;
  } catch {
    return null; // the server decides (AC-16)
  }
}

/** PUT the file to the signed upload URL. A duplicate (409 / "already exists") counts as uploaded (C21). */
async function putToStorage(path: string, token: string, file: File): Promise<void> {
  const base = (supabaseUrl() ?? '').replace(/\/+$/, '');
  const url = `${base}/storage/v1/object/upload/sign/${BUCKET}/${path}?token=${encodeURIComponent(token)}`;
  const headers: Record<string, string> = { 'content-type': file.type, 'x-upsert': 'false', 'cache-control': 'max-age=3600' };
  const key = supabasePublicKey();
  if (key) headers.apikey = key;
  const res = await fetch(url, { method: 'PUT', headers, body: file });
  if (res.ok || res.status === 409) return;
  const text = await res.text().catch(() => '');
  if (/already exists|duplicate/i.test(text)) return;
  throw new UploadFailure(null);
}

export function ImageUploader({ target, idempotencyKey }: { target: ImageUploaderTarget; idempotencyKey: string }) {
  const t = messages.adminCatalogue.imageManager;
  const errors = messages.adminCatalogue.errors;
  const toast = useOptionalToast();
  const focusWhenReady = useFocusWhenReady();
  const fileId = useId();
  const helperId = `${fileId}-helper`;
  const fileErrorId = `${fileId}-error`;
  const previewId = `${fileId}-preview`;

  const [file, setFile] = useState<File | null>(null);
  const [dims, setDims] = useState<{ width: number; height: number } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [alt, setAlt] = useState('');
  const [altError, setAltError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  // C21: the key of the current attempt (kept across re-renders until success) and every key already spent.
  const attemptKey = useRef<string | null>(null);
  const spent = useRef(new Set<string>());

  const isProduct = target.kind === 'product';
  if (isProduct && target.activeCount >= MAX_ACTIVE) {
    return <p className="rounded-control bg-ivory-100 p-3 text-body text-ink-900">{messages.adminCatalogue.images.limitNote}</p>;
  }

  function nextKey(): string {
    if (attemptKey.current) return attemptKey.current;
    const key = spent.current.has(idempotencyKey) ? freshKey() : idempotencyKey;
    attemptKey.current = key;
    return key;
  }

  function retireKey() {
    if (attemptKey.current) spent.current.add(attemptKey.current);
    attemptKey.current = null;
  }

  async function onChoose(chosen: File | null) {
    retireKey(); // a different file is a different upload (Part B §6: key fixed for this file choice)
    setFormError(null);
    setDone('');
    setFile(chosen);
    setDims(null);
    setFileError(null);
    if (!chosen) return;
    if (!(ACCEPT as readonly string[]).includes(chosen.type)) {
      setFileError(errors.imageType);
      return;
    }
    if (chosen.size > MAX_BYTES) {
      setFileError(t.tooLarge(formatMb(chosen.size)));
      return;
    }
    const size = await measure(chosen);
    if (size) {
      setDims(size);
      if (Math.max(size.width, size.height) < MIN_SIDE) setFileError(t.tooSmall(size.width, size.height));
    }
  }

  async function run(chosen: File) {
    const key = nextKey();
    const contentType = chosen.type;
    const up = new FormData();
    if (target.kind === 'product') up.set('productId', target.productId);
    else if (target.kind === 'single') {
      up.set('entity', target.entity);
      up.set('id', target.id);
    } else up.set('categoryId', target.categoryId);
    up.set('contentType', contentType);
    up.set('size', String(chosen.size));
    up.set('idempotencyKey', key);
    const res = (
      target.kind === 'product'
        ? await createImageUploadAction(null, up)
        : target.kind === 'single'
          ? await target.createUpload(null, up)
          : await createCategoryImageUploadAction(null, up)
    ) as ActionLike;
    if (!res.ok) throw new UploadFailure(res.error ?? null);
    const data = res.data as UploadData;
    if (data.state === 'attached') return data.image?.id ?? null;
    if (data.state === 'upload') await putToStorage(data.path, data.token, chosen);

    const at = new FormData();
    at.set('imageId', data.imageId);
    at.set('ext', EXT[contentType] ?? '');
    if (target.kind === 'product') {
      at.set('productId', target.productId);
      at.set('altText', alt.trim());
    } else if (target.kind === 'single') {
      at.set('entity', target.entity);
      at.set('id', target.id);
      at.set('expectedUpdatedAt', target.expectedUpdatedAt);
    } else {
      at.set('categoryId', target.categoryId);
      at.set('expectedUpdatedAt', target.expectedUpdatedAt);
    }
    const attached = (
      target.kind === 'product'
        ? await attachImageAction(null, at)
        : target.kind === 'single'
          ? await target.attach(null, at)
          : await attachCategoryImageAction(null, at)
    ) as ActionLike;
    if (!attached.ok) throw new UploadFailure(attached.error ?? null);
    return data.imageId;
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setFormError(null);
    setDone('');
    if (!file) {
      setFileError(errors.imageType);
      fileInput.current?.focus();
      return;
    }
    if (fileError) {
      fileInput.current?.focus();
      return;
    }
    if (isProduct) {
      const trimmed = alt.trim();
      if (trimmed.length < 3 || trimmed.length > 200) {
        setAltError(trimmed.length < 3 ? t.altShort : t.altLong);
        return;
      }
      setAltError(null);
    }
    setBusy(true);
    try {
      const imageId = await run(file);
      retireKey();
      setFile(null);
      setDims(null);
      setAlt('');
      if (fileInput.current) fileInput.current.value = '';
      const message = isProduct ? t.added : target.kind === 'single' ? target.doneMessage : t.categoryReplaced;
      // One announcement only: the toast when the admin layout provides one, else the uploader's own region.
      if (toast) toast.show({ message });
      else setDone(message);
      if (isProduct && imageId) focusWhenReady(`[data-image-id="${imageId}"] h3`);
    } catch (err) {
      const result = err instanceof UploadFailure ? err.result : null;
      if (result?.code === 'IMAGE_LIMIT') setFormError(errors.imageLimit);
      else if (result?.code === 'IMAGE_INVALID' || result?.code === 'VALIDATION_FAILED') {
        setFileError(result.fieldErrors?.file?.[0] ?? result.fieldErrors?.contentType?.[0] ?? errors.imageInvalid);
      } else if (result?.code === 'CONFLICT') setFormError(errors.conflict);
      else if (result?.code === 'FORBIDDEN') setFormError(messages.adminCatalogue.forbidden);
      else setFormError(t.failed);
    } finally {
      setBusy(false);
    }
  }

  const buttonLabel = isProduct || !target.hasImage ? t.upload : t.replace;
  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4 rounded-card border border-line-soft bg-white p-4">
      {formError ? <FormAlert message={formError} /> : null}
      <div className="relative flex flex-col gap-1">
        {/* A11Y-7: the native file input stays in the tab order (visually hidden, never display:none) and
            comes first so its styled <label> (a 48 px secondary button) can show the focus ring via `peer`. */}
        <input
          ref={fileInput}
          id={fileId}
          name="file"
          type="file"
          accept={ACCEPT.join(',')}
          aria-invalid={fileError ? true : undefined}
          aria-describedby={describedBy(file ? previewId : undefined, helperId, fileError ? fileErrorId : undefined)}
          onChange={(e) => void onChoose(e.target.files?.[0] ?? null)}
          className="peer sr-only"
        />
        <label
          htmlFor={fileId}
          className={cn(
            buttonBase,
            buttonVariants.secondary,
            'cursor-pointer self-start max-sm:w-full',
            'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-maroon-700 peer-focus-visible:outline-solid',
            fileError && 'border-error',
          )}
        >
          {t.choose}
        </label>
        <p id={helperId} className="text-small text-ink-600">
          {t.fileHelper}
        </p>
        {file ? (
          <p id={previewId} className="text-small text-ink-900 [overflow-wrap:anywhere]">
            {dims ? t.preview(file.name, dims.width, dims.height) : t.previewNoSize(file.name)}
          </p>
        ) : null}
        {fileError ? (
          <p id={fileErrorId} className="flex items-start gap-1 text-small font-medium text-error">
            <AlertIcon width={18} height={18} className="mt-0.5 shrink-0" />
            <span>{fileError}</span>
          </p>
        ) : null}
      </div>
      {isProduct ? (
        <Textarea
          label={messages.adminCatalogue.images.altLabel}
          helper={t.altHelper}
          name="altText"
          value={alt}
          maxLength={200}
          aria-required="true"
          error={altError ?? undefined}
          onChange={(e) => {
            setAlt(e.target.value);
            if (altError) setAltError(null);
          }}
        />
      ) : null}
      {/* The label itself switches to "Uploading…" so the button's name says what is happening (A11Y-7). */}
      <button
        type="submit"
        aria-busy={busy || undefined}
        aria-disabled={busy || undefined}
        className={cn(buttonBase, buttonVariants.primary, 'self-start max-sm:w-full')}
      >
        {busy ? (
          <span aria-hidden="true" className="inline-flex motion-reduce:hidden">
            <SpinnerIcon width={18} height={18} className="animate-spin" />
          </span>
        ) : null}
        <span>{busy ? t.uploading : buttonLabel}</span>
      </button>
      <p role="status" aria-live="polite" className="sr-only">
        {done}
      </p>
    </form>
  );
}
