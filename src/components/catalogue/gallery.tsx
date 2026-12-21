'use client';

import Image from 'next/image';
import { useState, type KeyboardEvent } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, LotusIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import type { ImageDto } from '@/lib/validation/catalogue';
import { cn } from '@/lib/cn';

const p = messages.catalogue.product;

function Fallback({ withText }: { withText: boolean }) {
  return (
    <span className="flex size-full flex-col items-center justify-center gap-2 bg-white">
      <span aria-hidden="true" className="text-gold-500">
        <LotusIcon width={64} height={64} />
      </span>
      {withText ? <span className="text-small text-ink-600">{p.imageComingSoon}</span> : null}
    </span>
  );
}

const arrowClass =
  'absolute top-1/2 z-10 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-maroon-700 ring-1 ring-line-strong hover:bg-white';

/**
 * Product gallery (Part B §2/§5, A11Y-10): a focusable carousel group holding the main image, Previous/Next buttons and
 * the thumbnails ("Show image n of N", aria-pressed) and a polite "Image n of N" announcement. Left/Right arrows on
 * the focused group change the image. No images → a placeholder with text; one image → no controls.
 */
export function Gallery({ images }: { images: ImageDto[] }) {
  const [index, setIndex] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const [failed, setFailed] = useState<Record<number, boolean>>({});
  const total = images.length;

  if (total === 0) {
    return (
      <div className="aspect-square w-full overflow-hidden rounded-card ring-1 ring-line-soft">
        <Fallback withText />
      </div>
    );
  }

  const many = total > 1;
  function show(n: number) {
    const next = (n + total) % total;
    setIndex(next);
    setAnnouncement(p.imageOf(next + 1, total));
  }
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!many) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      show(index + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      show(index - 1);
    }
  }
  const current = images[index];

  return (
    <div
      role="group"
      aria-roledescription="carousel"
      aria-label={p.galleryLabel}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-3 rounded-card lg:flex-row-reverse lg:items-start"
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-card bg-white ring-1 ring-line-soft lg:flex-1">
        {failed[index] ? (
          <Fallback withText />
        ) : (
          <Image
            key={current.url}
            src={current.url}
            alt={current.alt}
            width={current.width || 800}
            height={current.height || 800}
            sizes="(min-width: 1024px) 560px, 100vw"
            unoptimized
            priority={index === 0}
            onError={() => setFailed((f) => ({ ...f, [index]: true }))}
            className="size-full object-contain p-4"
          />
        )}
        {many ? (
          <>
            <button type="button" aria-label={p.previousImage} onClick={() => show(index - 1)} className={cn(arrowClass, 'left-2')}>
              <ChevronLeftIcon />
            </button>
            <button type="button" aria-label={p.nextImage} onClick={() => show(index + 1)} className={cn(arrowClass, 'right-2')}>
              <ChevronRightIcon />
            </button>
          </>
        ) : null}
        <p aria-live="polite" className="sr-only">
          {announcement}
        </p>
      </div>
      {many ? (
        <ul className="flex gap-2 overflow-x-auto pb-1 lg:w-20 lg:shrink-0 lg:flex-col lg:overflow-visible lg:pb-0">
          {images.map((img, i) => (
            <li key={`${img.url}-${i}`} className="shrink-0">
              <button
                type="button"
                aria-label={p.showImage(i + 1, total)}
                aria-pressed={i === index}
                onClick={() => show(i)}
                className={cn(
                  'block size-16 overflow-hidden rounded-control bg-white ring-1 lg:size-20',
                  i === index ? 'ring-2 ring-maroon-700' : 'ring-line-soft hover:ring-line-strong',
                )}
              >
                {failed[i] ? (
                  <span aria-hidden="true" className="flex size-full items-center justify-center text-gold-500">
                    <LotusIcon width={24} height={24} />
                  </span>
                ) : (
                  <Image
                    src={img.url}
                    alt=""
                    width={img.width || 800}
                    height={img.height || 800}
                    sizes="80px"
                    unoptimized
                    className="size-full object-contain p-1"
                  />
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
