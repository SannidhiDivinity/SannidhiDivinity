'use client';
// Category image (03a spec Part A AC-3, AC-40; Part B §12): one optional image, no alt text (the shop shows the name
// beside it and uses alt=""). Replace uploads and saves at once; Remove only clears image_path (the object stays).
import Image from 'next/image';
import { useState, useTransition } from 'react';
import { removeCategoryImageAction } from '@/app/admin/catalogue/actions';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AlertIcon } from '@/components/ui/icons';
import { useOptionalToast } from '@/components/ui/toast';
import { catalogueImageUrl } from '@/lib/catalogue/image-url';
import { messages } from '@/lib/i18n/messages/en';
import { supabaseUrl } from '@/lib/supabase/env';
import { cn } from '@/lib/cn';
import { useFocusWhenReady, useRefresh } from './client-hooks';
import { ImageUploader } from './image-uploader';

const t = messages.adminCatalogue;

export type CategoryImageSectionProps = {
  categoryId: string;
  name: string;
  imagePath: string | null;
  updatedAt: string;
  idempotencyKey: string;
  canEdit: boolean;
};

export function CategoryImageSection({ categoryId, name, imagePath, updatedAt, idempotencyKey, canEdit }: CategoryImageSectionProps) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useOptionalToast();
  const refresh = useRefresh();
  const focusWhenReady = useFocusWhenReady();

  function remove() {
    const fd = new FormData();
    fd.set('id', categoryId);
    fd.set('expectedUpdatedAt', updatedAt);
    setError(null);
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof removeCategoryImageAction>>;
      try {
        res = await removeCategoryImageAction(null, fd);
      } catch {
        setConfirming(false);
        setError(t.errors.saveFailed);
        return;
      }
      setConfirming(false);
      if ('error' in res && res.error) {
        setError(res.error.code === 'CONFLICT' ? t.conflict.reload : res.error.message);
        refresh();
        return;
      }
      toast?.show({ message: t.imageManager.categoryRemoved });
      focusWhenReady('#category-image input[type="file"]');
    });
  }

  return (
    <section id="category-image" aria-labelledby="category-image-heading" className="flex flex-col gap-3">
      <h2 id="category-image-heading" className="font-serif text-h3 font-bold text-maroon-700">
        {t.imageManager.categoryImage}
      </h2>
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
        <p className="text-ink-600">{t.imageManager.noCategoryImage}</p>
      )}
      {error ? (
        <p role="alert" className="flex items-start gap-2 font-medium text-error">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
          {error}
        </p>
      ) : null}
      {canEdit ? (
        <>
          <ImageUploader target={{ kind: 'category', categoryId, expectedUpdatedAt: updatedAt, hasImage: imagePath !== null }} idempotencyKey={idempotencyKey} />
          {imagePath ? (
            <button type="button" className={cn(buttonBase, buttonVariants.secondary, 'self-start max-sm:w-full')} onClick={() => setConfirming(true)}>
              {t.imageManager.remove}
            </button>
          ) : null}
          <ConfirmDialog
            open={confirming}
            title={t.imageManager.removeTitle(name)}
            description={t.imageManager.removeBody}
            confirmLabel={t.imageManager.remove}
            cancelLabel={t.cancel}
            destructive
            confirmLoading={pending}
            confirmLoadingText={t.saving}
            onConfirm={remove}
            onCancel={() => setConfirming(false)}
          />
        </>
      ) : null}
    </section>
  );
}
