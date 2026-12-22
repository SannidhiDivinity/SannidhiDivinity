// 03a step 19 — ImageUploader (spec Part A AC-15, AC-16, AC-40, FR-8; §5.3 upload states and key lifecycle (C21);
// Part B §6, §12; A11Y-7). Real signed uploads (the `upload` state's PUT) are proven in e2e/admin/catalogue-images.spec.ts.
// Contract ('@/components/admin/catalogue/image-uploader'), a client component:
//   export function ImageUploader(props: {
//     target: { kind: 'product'; productId: string; activeCount: number }
//           | { kind: 'category'; categoryId: string; expectedUpdatedAt: string; hasImage: boolean };
//     idempotencyKey: string })
//   - a native <input type="file"> (never display:none) named "Choose an image" (visible <label>), accept =
//     "image/jpeg,image/png,image/webp,image/avif", the helper "JPEG, PNG, WebP or AVIF, up to 5 MB, at least 800 px
//     on the longest side." in its aria-describedby;
//   - product target: a textarea "Alt text" (3–200) and a button "Upload image"; category target: no alt field,
//     button "Upload image" (no image yet) or "Replace image" (hasImage);
//   - product target with activeCount ≥ 8: no file input and no button; the note
//     "You have 8 images, the most allowed. Hide one to add another." instead;
//   - client checks on choose (all refused before any action call; message linked to the file input, which gets
//     aria-invalid="true"): type not jpeg/png/webp/avif → "Choose a JPEG, PNG, WebP or AVIF image."; size > 5 242 880
//     → "This image is {size} MB. Choose one up to 5 MB."; dimensions read with createImageBitmap(file) — longest side
//     < 800 → "This image is {w} × {h} px. Choose one at least 800 px on its longest side." (if createImageBitmap is
//     missing or throws, the server decides);
//   - Upload with alt text < 3 characters → "Describe the image in at least 3 characters.", no action call;
//   - Upload: createImageUploadAction(prev, FormData{ productId, contentType, size, idempotencyKey }) (category:
//     createCategoryImageUploadAction with categoryId instead of productId), then by `data.state`:
//       'attached' → done (no attach call); 'uploaded' → no PUT, attach; 'upload' → PUT to Storage with the token
//       (a duplicate / 409 response counts as uploaded), then attach;
//     attach = attachImageAction(prev, FormData{ productId, imageId, ext, altText }) (category:
//     attachCategoryImageAction with { categoryId, imageId, ext, expectedUpdatedAt }); ext from the type (jpeg → jpg);
//   - while working the button has aria-busy="true" and reads "Uploading…";
//   - success → "Image added." announced (polite region or toast) and the alt field is cleared;
//   - IMAGE_LIMIT from either action → FormAlert "This product already has 8 images. Hide one to add another.";
//   - any other failure → FormAlert "The image didn't upload. Check your connection and try again."; the chosen file
//     and alt text are kept, and Upload again re-sends the SAME idempotencyKey (C21: a retry lands on the same path).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react';
import type { ComponentType, ReactElement } from 'react';
import { ToastProvider } from '@/components/ui/toast';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { UPLOADER } from '../../../fixtures/admin-catalogue-copy';
import { catalogueActionMocks, formDataOf } from '../../../fixtures/admin-actions-mock';
import { loadExport } from '../../../fixtures/load-component';

vi.mock('@/app/admin/catalogue/actions', async () => (await import('../../../fixtures/admin-actions-mock')).catalogueActionMocks);

type Target =
  | { kind: 'product'; productId: string; activeCount: number }
  | { kind: 'category'; categoryId: string; expectedUpdatedAt: string; hasImage: boolean };
type Props = { target: Target; idempotencyKey: string };
let ImageUploader: ComponentType<Props>;
beforeAll(async () => {
  ImageUploader = await loadExport<ComponentType<Props>>('@/components/admin/catalogue/image-uploader', 'ImageUploader');
});

// The admin layout provides ToastProvider; success may be a toast or the uploader's own polite region.
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: ToastProvider });

const PROD = '30000000-0000-4000-8000-000000000001';
const CAT = '20000000-0000-4000-8000-000000000001';
const IMG = '50000000-0000-4000-8000-000000000009';
const KEY = '6f1c2b8e-1d2a-4c3b-9e4f-5a6b7c8d9e0f';
const T = '2026-12-22T10:00:01.000123+00:00';
const PNG = readFileSync(join(process.cwd(), 'tests/fixtures/images/ok-1200x900.png'));

const product: Target = { kind: 'product', productId: PROD, activeCount: 2 };
const pngFile = () => new File([PNG], 'lamp.png', { type: 'image/png' });
const bitmap = vi.fn(async () => ({ width: 1200, height: 900, close() {} }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('createImageBitmap', bitmap);
  bitmap.mockImplementation(async () => ({ width: 1200, height: 900, close() {} }));
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'local-anon-key');
  catalogueActionMocks.createImageUploadAction.mockResolvedValue({ ok: true, data: { state: 'uploaded', imageId: IMG, path: `products/${PROD}/${IMG}.png` } });
  catalogueActionMocks.attachImageAction.mockResolvedValue({ ok: true, data: { image: { id: IMG }, replayed: false } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const fileInput = () => screen.getByLabelText(UPLOADER.choose) as HTMLInputElement;
const described = (el: HTMLElement) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
// Choosing may read the file asynchronously (createImageBitmap): let it settle before the next step.
const choose = async (file: File) => {
  await act(async () => {
    fireEvent.change(fileInput(), { target: { files: [file] } });
    await new Promise((r) => setTimeout(r, 0));
  });
};
const alt = (text: string) => fireEvent.change(screen.getByLabelText(UPLOADER.alt), { target: { value: text } });
const uploadButton = () => screen.getByRole('button', { name: new RegExp(`^(${UPLOADER.upload}|${UPLOADER.uploading})$`) });

describe('A11Y-7 file input', () => {
  it('A11Y-7 a native, focusable file input named "Choose an image" with the type/size/dimension helper', () => {
    render(<ImageUploader target={product} idempotencyKey={KEY} />);
    const input = fileInput();
    expect(input.tagName).toBe('INPUT');
    expect(input.type).toBe('file');
    expect(input.getAttribute('accept')?.split(',').map((s) => s.trim()).sort()).toEqual(['image/avif', 'image/jpeg', 'image/png', 'image/webp']);
    expect(input.style.display).not.toBe('none');
    expect(input).not.toHaveAttribute('hidden');
    expect(described(input)).toContain(UPLOADER.helper);
    expect(screen.getByLabelText(UPLOADER.alt).tagName).toBe('TEXTAREA');
    expect(screen.getByRole('button', { name: UPLOADER.upload })).toBeInTheDocument();
  });

  it('AC-16 at 8 active images the uploader is replaced by the 8-image note', () => {
    render(<ImageUploader target={{ ...product, activeCount: 8 } as Target} idempotencyKey={KEY} />);
    expect(screen.queryByLabelText(UPLOADER.choose)).toBeNull();
    expect(screen.queryByRole('button', { name: UPLOADER.upload })).toBeNull();
    expect(screen.getByText(UPLOADER.limitNote)).toBeInTheDocument();
  });
});

describe('AC-16 client checks before any upload', () => {
  it('AC-16 a gif is refused with the type message on the input', async () => {
    render(<ImageUploader target={product} idempotencyKey={KEY} />);
    await choose(new File([new Uint8Array([0x47, 0x49, 0x46, 0x38])], 'anim.gif', { type: 'image/gif' }));
    await waitFor(() => expect(fileInput()).toHaveAttribute('aria-invalid', 'true'));
    expect(described(fileInput())).toContain(UPLOADER.wrongType);
    alt('A brass lamp');
    fireEvent.click(uploadButton());
    await new Promise((r) => setTimeout(r, 20));
    expect(catalogueActionMocks.createImageUploadAction).not.toHaveBeenCalled();
  });

  it('AC-16 an svg is refused with the type message', async () => {
    render(<ImageUploader target={product} idempotencyKey={KEY} />);
    await choose(new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'vector.svg', { type: 'image/svg+xml' }));
    await waitFor(() => expect(described(fileInput())).toContain(UPLOADER.wrongType));
  });

  it('AC-16 a 6 MB file is refused with its size', async () => {
    render(<ImageUploader target={product} idempotencyKey={KEY} />);
    await choose(new File([new Uint8Array(6 * 1024 * 1024)], 'big.png', { type: 'image/png' }));
    await waitFor(() => expect(fileInput()).toHaveAttribute('aria-invalid', 'true'));
    expect(described(fileInput())).toMatch(UPLOADER.tooLarge);
  });

  it('AC-16 a 600 × 400 image is refused with its dimensions', async () => {
    bitmap.mockImplementation(async () => ({ width: 600, height: 400, close() {} }));
    render(<ImageUploader target={product} idempotencyKey={KEY} />);
    await choose(pngFile());
    await waitFor(() => expect(described(fileInput())).toContain(UPLOADER.tooSmall(600, 400)));
    expect(fileInput()).toHaveAttribute('aria-invalid', 'true');
  });

  it('A11Y-7 upload is refused until the alt text has 3 characters', async () => {
    render(<ImageUploader target={product} idempotencyKey={KEY} />);
    await choose(pngFile());
    alt('ab');
    fireEvent.click(uploadButton());
    expect(await screen.findByText(UPLOADER.altShort)).toBeInTheDocument();
    expect(screen.getByLabelText(UPLOADER.alt)).toHaveAttribute('aria-invalid', 'true');
    expect(catalogueActionMocks.createImageUploadAction).not.toHaveBeenCalled();
  });
});

describe('AC-15 upload flow (§5.3 states)', () => {
  it('AC-15 "uploaded" → no PUT, attach with productId, imageId, ext and alt; success clears alt', async () => {
    const fetchSpy = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);
    render(<ImageUploader target={product} idempotencyKey={KEY} />);
    await choose(pngFile());
    alt('Brass lamp, front view');
    fireEvent.click(uploadButton());
    await waitFor(() => expect(catalogueActionMocks.attachImageAction).toHaveBeenCalledTimes(1));
    const up = formDataOf(catalogueActionMocks.createImageUploadAction.mock.calls[0]);
    expect(Object.fromEntries(['productId', 'contentType', 'size', 'idempotencyKey'].map((k) => [k, up.get(k)]))).toEqual({
      productId: PROD,
      contentType: 'image/png',
      size: String(PNG.length),
      idempotencyKey: KEY,
    });
    const at = formDataOf(catalogueActionMocks.attachImageAction.mock.calls[0]);
    expect(Object.fromEntries(['productId', 'imageId', 'ext', 'altText'].map((k) => [k, at.get(k)]))).toEqual({
      productId: PROD,
      imageId: IMG,
      ext: 'png',
      altText: 'Brass lamp, front view',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await screen.findByText(UPLOADER.added)).toBeInTheDocument();
    expect((screen.getByLabelText(UPLOADER.alt) as HTMLTextAreaElement).value).toBe('');
  });

  it('C21 "attached" (row already exists) → success without an attach call', async () => {
    catalogueActionMocks.createImageUploadAction.mockResolvedValue({ ok: true, data: { state: 'attached', image: { id: IMG } } });
    render(<ImageUploader target={product} idempotencyKey={KEY} />);
    await choose(pngFile());
    alt('Brass lamp, front view');
    fireEvent.click(uploadButton());
    expect(await screen.findByText(UPLOADER.added)).toBeInTheDocument();
    expect(catalogueActionMocks.attachImageAction).not.toHaveBeenCalled();
  });

  it('A11Y-7 while uploading the button is aria-busy and reads "Uploading…"', async () => {
    let release: (v: unknown) => void = () => undefined;
    catalogueActionMocks.createImageUploadAction.mockImplementation(() => new Promise((r) => (release = r)));
    render(<ImageUploader target={product} idempotencyKey={KEY} />);
    await choose(pngFile());
    alt('Brass lamp, front view');
    fireEvent.click(uploadButton());
    await waitFor(() => expect(screen.getByRole('button', { name: UPLOADER.uploading })).toHaveAttribute('aria-busy', 'true'));
    release({ ok: true, data: { state: 'attached', image: { id: IMG } } });
    expect(await screen.findByText(UPLOADER.added)).toBeInTheDocument();
  });

  it('C21 a failed attach keeps file and alt; Upload again re-sends the SAME idempotency key', async () => {
    catalogueActionMocks.attachImageAction.mockResolvedValueOnce({ error: { code: 'INTERNAL', message: 'x' } });
    render(<ImageUploader target={product} idempotencyKey={KEY} />);
    await choose(pngFile());
    alt('Brass lamp, front view');
    fireEvent.click(uploadButton());
    expect(await screen.findByText(UPLOADER.failed)).toBeInTheDocument();
    expect((screen.getByLabelText(UPLOADER.alt) as HTMLTextAreaElement).value).toBe('Brass lamp, front view');
    fireEvent.click(uploadButton());
    await waitFor(() => expect(catalogueActionMocks.attachImageAction).toHaveBeenCalledTimes(2));
    const keys = catalogueActionMocks.createImageUploadAction.mock.calls.map((c) => formDataOf(c).get('idempotencyKey'));
    expect(keys).toEqual([KEY, KEY]);
    // the same file was kept: same type and size on the retry
    const retry = formDataOf(catalogueActionMocks.createImageUploadAction.mock.calls[1]);
    expect([retry.get('contentType'), retry.get('size')]).toEqual(['image/png', String(PNG.length)]);
    expect(await screen.findByText(UPLOADER.added)).toBeInTheDocument();
  });

  it('AC-16 IMAGE_LIMIT from the server shows the 8-image FormAlert', async () => {
    catalogueActionMocks.createImageUploadAction.mockResolvedValue({ error: { code: 'IMAGE_LIMIT', message: 'x', fieldErrors: { file: ['x'] } } });
    render(<ImageUploader target={product} idempotencyKey={KEY} />);
    await choose(pngFile());
    alt('Brass lamp, front view');
    fireEvent.click(uploadButton());
    expect(await screen.findByText(UPLOADER.limit)).toBeInTheDocument();
    expect(catalogueActionMocks.attachImageAction).not.toHaveBeenCalled();
  });

  it('AC-15 ext comes from the type: a JPEG attaches as "jpg"', async () => {
    const jpg = readFileSync(join(process.cwd(), 'tests/fixtures/images/ok-1200x900.jpg'));
    catalogueActionMocks.createImageUploadAction.mockResolvedValue({ ok: true, data: { state: 'uploaded', imageId: IMG, path: `products/${PROD}/${IMG}.jpg` } });
    render(<ImageUploader target={product} idempotencyKey={KEY} />);
    await choose(new File([jpg], 'lamp.jpeg', { type: 'image/jpeg' }));
    alt('Brass lamp, front view');
    fireEvent.click(uploadButton());
    await waitFor(() => expect(catalogueActionMocks.attachImageAction).toHaveBeenCalledTimes(1));
    expect(formDataOf(catalogueActionMocks.createImageUploadAction.mock.calls[0]).get('contentType')).toBe('image/jpeg');
    expect(formDataOf(catalogueActionMocks.attachImageAction.mock.calls[0]).get('ext')).toBe('jpg');
  });
});

describe('AC-40 category image (no alt text)', () => {
  const category = (hasImage: boolean): Target => ({ kind: 'category', categoryId: CAT, expectedUpdatedAt: T, hasImage });

  it('AC-3 no alt field; "Upload image" without an image, "Replace image" with one', () => {
    const { rerender } = render(<ImageUploader target={category(false)} idempotencyKey={KEY} />);
    expect(screen.queryByLabelText(UPLOADER.alt)).toBeNull();
    expect(screen.getByRole('button', { name: UPLOADER.upload })).toBeInTheDocument();
    rerender(<ImageUploader target={category(true)} idempotencyKey={KEY} />);
    expect(screen.getByRole('button', { name: UPLOADER.replace })).toBeInTheDocument();
  });

  it('AC-40 replace calls the category pair with categoryId and expectedUpdatedAt (verbatim)', async () => {
    catalogueActionMocks.createCategoryImageUploadAction.mockResolvedValue({
      ok: true,
      data: { state: 'uploaded', imageId: IMG, path: `categories/${CAT}/${IMG}.png` },
    });
    catalogueActionMocks.attachCategoryImageAction.mockResolvedValue({ ok: true, data: { updatedAt: T, replayed: false } });
    render(<ImageUploader target={category(true)} idempotencyKey={KEY} />);
    await choose(pngFile());
    fireEvent.click(screen.getByRole('button', { name: UPLOADER.replace }));
    await waitFor(() => expect(catalogueActionMocks.attachCategoryImageAction).toHaveBeenCalledTimes(1));
    const up = formDataOf(catalogueActionMocks.createCategoryImageUploadAction.mock.calls[0]);
    expect(Object.fromEntries(['categoryId', 'contentType', 'size', 'idempotencyKey'].map((k) => [k, up.get(k)]))).toEqual({
      categoryId: CAT,
      contentType: 'image/png',
      size: String(PNG.length),
      idempotencyKey: KEY,
    });
    const at = formDataOf(catalogueActionMocks.attachCategoryImageAction.mock.calls[0]);
    expect(Object.fromEntries(['categoryId', 'imageId', 'ext', 'expectedUpdatedAt'].map((k) => [k, at.get(k)]))).toEqual({
      categoryId: CAT,
      imageId: IMG,
      ext: 'png',
      expectedUpdatedAt: T,
    });
    expect(catalogueActionMocks.createImageUploadAction).not.toHaveBeenCalled();
    expect(catalogueActionMocks.attachImageAction).not.toHaveBeenCalled();
  });
});
