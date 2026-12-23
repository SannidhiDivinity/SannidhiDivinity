'use client';
// Kit / pooja image (04a spec Part B §9 "Image", §12; FR-9): the 03a CategoryImageSection behaviour for one optional
// image on a kit or pooja row. No alt text (the shop shows the name beside it, alt=""). Upload goes through the
// shared ImageUploader with the kit image actions; Remove only clears image_path (the Storage object stays).
import Image from 'next/image';
import { useId, useState, useTransition } from 'react';
import { attachKitImageAction, createKitImageUploadAction, removeKitImageAction } from '@/app/admin/kits/actions';
import { useFocusWhenReady, useRefresh } from '@/components/admin/catalogue/client-hooks';
import { ImageUploader } from '@/components/admin/catalogue/image-uploader';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AlertIcon } from '@/components/ui/icons';
import { useOptionalToast } from '@/components/ui/toast';
import { catalogueImageUrl } from '@/lib/catalogue/image-url';
import { messages } from '@/lib/i18n/messages/en';
import { supabaseUrl } from '@/lib/supabase/env';
import { cn } from '@/lib/cn';

const t = messages.adminKits.image;
const c = messages.adminCatalogue;

export type SingleImageSectionProps = {
  entity: 'kits' | 'poojas';
  id: string;
  name: string;
  /** Section heading (adminKits.kit.imageHeading on the kit page, adminKits.pooja.imageLabel on the pooja page). */
  heading: string;
  /** Label above the picker (adminKits.kit.kitImage); omitted when the heading already says it. */
  label?: string;
  imagePath: string | null;
  updatedAt: string;
  idempotencyKey: string;
};

export function SingleImageSection({ entity, id, name, heading, label, imagePath, updatedAt, idempotencyKey }: SingleImageSectionProps) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useOptionalToast();
  const refresh = useRefresh();
  const focusWhenReady = useFocusWhenReady();
  const headingId = useId();
  const sectionId = `${entity}-image`;

  function remove() {
    const fd = new FormData();
    fd.set('entity', entity);
    fd.set('id', id);
    fd.set('expectedUpdatedAt', updatedAt);
    setError(null);
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof removeKitImageAction>>;
      try {
        res = await removeKitImageAction(null, fd);
      } catch {
        setConfirming(false);
        setError(c.errors.saveFailed);
        return;
      }
      setConfirming(false);
      if ('error' in res && res.error) {
        setError(res.error.code === 'CONFLICT' ? c.conflict.reload : res.error.code === 'FORBIDDEN' ? messages.adminKits.kit.forbidden : res.error.message);
        refresh();
        return;
      }
      toast?.show({ message: t.removed });
      focusWhenReady(`#${sectionId} input[type="file"]`);
    });
  }

  return (
    <section id={sectionId} aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="font-serif text-h2 font-bold text-maroon-700 lg:text-h2-lg">
        {heading}
      </h2>
      {label ? <p className="font-medium text-ink-900">{label}</p> : null}
      {imagePath ? (
        <Image
          src={catalogueImageUrl(imagePath, supabaseUrl() ?? '')}
          alt=""
          width={160}
          height={160}
          unoptimized
          className="size-40 rounded-control bg-white object-contain"
        />
      ) : (
        <p className="text-ink-600">{t.none}</p>
      )}
      {error ? (
        <p role="alert" className="flex items-start gap-2 font-medium text-error">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
          {error}
        </p>
      ) : null}
      <ImageUploader
        target={{
          kind: 'single',
          entity,
          id,
          expectedUpdatedAt: updatedAt,
          hasImage: imagePath !== null,
          createUpload: createKitImageUploadAction,
          attach: attachKitImageAction,
          doneMessage: t.saved,
        }}
        idempotencyKey={idempotencyKey}
      />
      {imagePath ? (
        <button type="button" className={cn(buttonBase, buttonVariants.secondary, 'self-start max-sm:w-full')} onClick={() => setConfirming(true)}>
          {c.imageManager.remove}
        </button>
      ) : null}
      <ConfirmDialog
        open={confirming}
        title={t.removeTitle(name)}
        description={t.removeBody}
        confirmLabel={c.imageManager.remove}
        cancelLabel={c.cancel}
        destructive
        confirmLoading={pending}
        confirmLoadingText={c.saving}
        onConfirm={remove}
        onCancel={() => setConfirming(false)}
      />
    </section>
  );
}
