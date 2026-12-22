// 03a step 14 — ImageList (spec Part A AC-17, AC-38; Part B §6; A11Y-8 reorder without drag; Part C row A11Y-8).
// Contract ('@/components/admin/catalogue/image-list'), a client component on the Images page:
//   export function ImageList(props: { productId: string; images: AdminImageDetail[]; canEdit: boolean })
//     AdminImageDetail from '@/server/services/admin-catalogue' (step 10). `images` holds active AND hidden images.
//   - <ol aria-label="Image order"> with the ACTIVE images only, in sortOrder; each <li> has an h3 "Image {n}"
//     (n = position), the thumbnail <img alt={altText}>, and the Badge "Main image" on position 1 only.
//   - canEdit: per card "Move image {n} up" (not on the first), "Move image {n} down" (not on the last),
//     "Make image {n} the main image" (not on the first), "Edit alt text", "Hide image". No drag handles.
//   - A move calls moveImageAction (from '@/app/admin/catalogue/actions') ONCE with a FormData holding productId,
//     imageId, direction ('up' | 'down' | 'main') and expectedIds = the active ids in the order shown (AC-38);
//     after it resolves { ok: true } a polite live region (aria-live="polite" or role="status") says
//     "Image {n} moved to position {p}.".
//   - !canEdit (inventory_operator): no buttons at all, hidden images not rendered anywhere.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageList } from '@/components/admin/catalogue/image-list';
import type { AdminImageDetail } from '@/server/services/admin-catalogue';
import { IMAGE_LIST } from '../../../fixtures/admin-catalogue-copy';
import { catalogueActionMocks, formDataOf } from '../../../fixtures/admin-actions-mock';

vi.mock('@/app/admin/catalogue/actions', async () => (await import('../../../fixtures/admin-actions-mock')).catalogueActionMocks);

const PROD = '30000000-0000-4000-8000-000000000001';
const T = '2026-12-22T10:00:01.000123+00:00';
const img = (n: number, over: Partial<AdminImageDetail> = {}): AdminImageDetail => ({
  id: `50000000-0000-4000-8000-00000000000${n}`,
  storagePath: `fixtures/img-${n}.svg`,
  altText: `Brass lamp view ${n}`,
  width: 1200,
  height: 900,
  sortOrder: n * 10,
  isActive: true,
  updatedAt: T,
  isLastActiveImage: false,
  ...over,
});
const IMAGES = [img(1), img(2), img(3), img(4, { isActive: false, sortOrder: 25, altText: 'Hidden lamp view' })];
const ACTIVE_IDS = [img(1).id, img(2).id, img(3).id];

const card = (n: number) => {
  const heading = screen.getByRole('heading', { level: 3, name: IMAGE_LIST.heading(n) });
  return heading.closest('li') as HTMLElement;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
});

describe('AC-17 / A11Y-8 ImageList', () => {
  it('AC-17 the ordered list holds the active images only, in order, with real alt text', () => {
    render(<ImageList productId={PROD} images={IMAGES} canEdit />);
    const list = screen.getByRole('list', { name: IMAGE_LIST.listLabel });
    expect(list.tagName).toBe('OL');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    items.forEach((li, i) => {
      expect(within(li).getByRole('heading', { level: 3, name: IMAGE_LIST.heading(i + 1) })).toBeInTheDocument();
      expect(within(li).getByRole('img', { name: `Brass lamp view ${i + 1}` })).toBeInTheDocument();
    });
    expect(within(list).queryByAltText('Hidden lamp view')).toBeNull();
  });

  it('C3 "Main image" only on position 1', () => {
    render(<ImageList productId={PROD} images={IMAGES} canEdit />);
    expect(within(card(1)).getByText(IMAGE_LIST.main)).toBeInTheDocument();
    expect(within(card(2)).queryByText(IMAGE_LIST.main)).toBeNull();
    expect(within(card(3)).queryByText(IMAGE_LIST.main)).toBeNull();
  });

  it('A11Y-8 per-position buttons: first has no up / make-main, last has no down', () => {
    render(<ImageList productId={PROD} images={IMAGES} canEdit />);
    const names = (n: number) => within(card(n)).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(within(card(1)).queryByRole('button', { name: IMAGE_LIST.up(1) })).toBeNull();
    expect(within(card(1)).queryByRole('button', { name: IMAGE_LIST.makeMain(1) })).toBeNull();
    expect(within(card(1)).getByRole('button', { name: IMAGE_LIST.down(1) })).toBeInTheDocument();
    for (const n of [2]) {
      for (const name of [IMAGE_LIST.up(n), IMAGE_LIST.down(n), IMAGE_LIST.makeMain(n)]) {
        expect(within(card(n)).getByRole('button', { name })).toBeInTheDocument();
      }
    }
    expect(within(card(3)).getByRole('button', { name: IMAGE_LIST.up(3) })).toBeInTheDocument();
    expect(within(card(3)).getByRole('button', { name: IMAGE_LIST.makeMain(3) })).toBeInTheDocument();
    expect(within(card(3)).queryByRole('button', { name: IMAGE_LIST.down(3) })).toBeNull();
    for (const n of [1, 2, 3]) {
      expect(within(card(n)).getByRole('button', { name: IMAGE_LIST.editAlt })).toBeInTheDocument();
      expect(within(card(n)).getByRole('button', { name: IMAGE_LIST.hide })).toBeInTheDocument();
      expect(names(n).length).toBeGreaterThan(0);
    }
  });

  it('A11Y-8 no drag and drop: nothing is draggable', () => {
    const { container } = render(<ImageList productId={PROD} images={IMAGES} canEdit />);
    expect(container.querySelector('[draggable="true"]')).toBeNull();
  });

  it('AC-38 "Move image 3 up" → one moveImageAction call with the shown order; polite announcement', async () => {
    catalogueActionMocks.moveImageAction.mockResolvedValueOnce({ ok: true, data: [img(1), img(3), img(2)] });
    render(<ImageList productId={PROD} images={IMAGES} canEdit />);
    fireEvent.click(within(card(3)).getByRole('button', { name: IMAGE_LIST.up(3) }));
    await waitFor(() => expect(catalogueActionMocks.moveImageAction).toHaveBeenCalledTimes(1));
    const fd = formDataOf(catalogueActionMocks.moveImageAction.mock.calls[0]);
    expect(fd.get('productId')).toBe(PROD);
    expect(fd.get('imageId')).toBe(img(3).id);
    expect(fd.get('direction')).toBe('up');
    expect(fd.getAll('expectedIds')).toEqual(ACTIVE_IDS);
    const msg = await screen.findByText(IMAGE_LIST.moved(3, 2));
    expect(msg.closest('[aria-live="polite"], [role="status"]')).not.toBeNull();
  });

  it('AC-38 "Make image 2 the main image" sends direction main', async () => {
    catalogueActionMocks.moveImageAction.mockResolvedValueOnce({ ok: true, data: [img(2), img(1), img(3)] });
    render(<ImageList productId={PROD} images={IMAGES} canEdit />);
    fireEvent.click(within(card(2)).getByRole('button', { name: IMAGE_LIST.makeMain(2) }));
    await waitFor(() => expect(catalogueActionMocks.moveImageAction).toHaveBeenCalledTimes(1));
    const fd = formDataOf(catalogueActionMocks.moveImageAction.mock.calls[0]);
    expect(fd.get('direction')).toBe('main');
    expect(fd.get('imageId')).toBe(img(2).id);
    expect(fd.getAll('expectedIds')).toEqual(ACTIVE_IDS);
  });

  it('FR-9 read-only (inventory_operator): no buttons, hidden images not listed', () => {
    render(<ImageList productId={PROD} images={IMAGES} canEdit={false} />);
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryByAltText('Hidden lamp view')).toBeNull();
    expect(within(screen.getByRole('list', { name: IMAGE_LIST.listLabel })).getAllByRole('listitem')).toHaveLength(3);
  });
});
