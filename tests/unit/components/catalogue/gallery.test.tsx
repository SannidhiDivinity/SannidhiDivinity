// 02 step 12 — Gallery (spec Part B §2/§5, A11Y-5, A11Y-10, C11: the fixture lamp has 3 images).
// Contract: '@/components/catalogue/gallery' exports `Gallery({ images }: { images: ImageDto[] })` (client).
// - ≥ 1 image: a role="group" element with aria-roledescription="carousel" and aria-label "Product images",
//   holding the main image (alt from data). The main image is the only <img> with a non-empty alt.
// - ≥ 2 images: thumbnail buttons named "Show image n of total" (aria-pressed="true" on the current one only;
//   thumbnail images alt=""), "Previous image" / "Next image" buttons, and a polite live region
//   (role="status" or aria-live="polite") whose text is "Image n of total" after a change.
//   ArrowRight / ArrowLeft on the focused group move to the next / previous image.
// - 1 image: no thumbnails, no Previous/Next.
// - 0 images: the visible text "Image coming soon"; no gallery controls; no <img> with alt text.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Gallery } from '@/components/catalogue/gallery';
import { messages } from '@/lib/i18n/messages/en';
import { detail, image } from '../../../fixtures/catalogue-dtos';

const p = messages.catalogue.product;
const IMAGES = detail().images; // 3 images (C11)

function group() {
  return screen.getByRole('group', { name: p.galleryLabel });
}
function mainImage() {
  const withAlt = Array.from(document.querySelectorAll('img')).filter((i) => (i.getAttribute('alt') ?? '') !== '');
  expect(withAlt, 'exactly one image with alt text (the main image)').toHaveLength(1);
  return withAlt[0];
}
function liveText(): string[] {
  const regions = [...screen.queryAllByRole('status'), ...Array.from(document.querySelectorAll('[aria-live="polite"]'))];
  return regions.map((r) => (r.textContent ?? '').trim());
}

describe('Gallery', () => {
  it('A11Y-10 a carousel group labelled "Product images" shows the first image with alt from data', () => {
    render(<Gallery images={IMAGES} />);
    expect(group()).toHaveAttribute('aria-roledescription', 'carousel');
    expect(mainImage()).toHaveAttribute('alt', IMAGES[0].alt);
  });

  it('A11Y-10 one thumbnail button per image, "Show image n of 3", first pressed, thumbnails alt=""', () => {
    render(<Gallery images={IMAGES} />);
    for (let n = 1; n <= 3; n++) {
      const thumb = screen.getByRole('button', { name: p.showImage(n, 3) });
      expect(thumb).toHaveAttribute('aria-pressed', n === 1 ? 'true' : 'false');
      for (const img of Array.from(thumb.querySelectorAll('img'))) expect(img.getAttribute('alt')).toBe('');
    }
  });

  it('A11Y-10 activating a thumbnail changes the main image, moves aria-pressed and announces "Image 3 of 3"', () => {
    render(<Gallery images={IMAGES} />);
    fireEvent.click(screen.getByRole('button', { name: p.showImage(3, 3) }));
    expect(mainImage()).toHaveAttribute('alt', IMAGES[2].alt);
    expect(screen.getByRole('button', { name: p.showImage(3, 3) })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: p.showImage(1, 3) })).toHaveAttribute('aria-pressed', 'false');
    expect(liveText()).toContain(p.imageOf(3, 3));
  });

  it('A11Y-5 / A11Y-10 "Next image" and "Previous image" buttons have names and move the image', () => {
    render(<Gallery images={IMAGES} />);
    fireEvent.click(screen.getByRole('button', { name: p.nextImage }));
    expect(mainImage()).toHaveAttribute('alt', IMAGES[1].alt);
    expect(liveText()).toContain(p.imageOf(2, 3));
    fireEvent.click(screen.getByRole('button', { name: p.previousImage }));
    expect(mainImage()).toHaveAttribute('alt', IMAGES[0].alt);
  });

  it('A11Y-10 Right Arrow on the focused group shows the next image; Left Arrow goes back', () => {
    render(<Gallery images={IMAGES} />);
    const g = group();
    g.focus();
    fireEvent.keyDown(g, { key: 'ArrowRight' });
    expect(mainImage()).toHaveAttribute('alt', IMAGES[1].alt);
    expect(liveText()).toContain(p.imageOf(2, 3));
    fireEvent.keyDown(g, { key: 'ArrowLeft' });
    expect(mainImage()).toHaveAttribute('alt', IMAGES[0].alt);
  });

  it('A11Y-10 the group is keyboard focusable', () => {
    render(<Gallery images={IMAGES} />);
    const g = group();
    const tabbable = g.tabIndex >= 0 || g.querySelector('button') !== null;
    expect(tabbable).toBe(true);
    g.focus();
    expect(g.tabIndex).toBeGreaterThanOrEqual(0);
  });

  it('Part B §2 a single image: no thumbnails, no Previous/Next', () => {
    render(<Gallery images={[image('kumkum', 'Red kumkum powder in a bowl')]} />);
    expect(mainImage()).toHaveAttribute('alt', 'Red kumkum powder in a bowl');
    expect(screen.queryByRole('button', { name: /Show image/ })).toBeNull();
    expect(screen.queryByRole('button', { name: p.nextImage })).toBeNull();
    expect(screen.queryByRole('button', { name: p.previousImage })).toBeNull();
  });

  it('A11Y-10 no images: "Image coming soon" and no gallery controls', () => {
    const { container } = render(<Gallery images={[]} />);
    expect(screen.getByText(p.imageComingSoon)).toBeVisible();
    expect(within(container).queryAllByRole('button')).toHaveLength(0);
    expect(Array.from(container.querySelectorAll('img')).filter((i) => (i.getAttribute('alt') ?? '') !== '')).toHaveLength(0);
  });
});
