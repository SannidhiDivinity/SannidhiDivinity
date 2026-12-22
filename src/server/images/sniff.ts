// Server-side image sniffing (03a spec Part A AC-15 step 4, AC-16, §5.3, NFR-S4; D2). The type comes from the
// magic bytes only (never a file name or Content-Type); width and height are measured with `image-size`.
// Limits (size, 800–10 000 px) are attachImage's job. Anything else returns null; never throws.
import 'server-only';
import { imageSize } from 'image-size';

export type SniffedImage = { type: 'jpg' | 'png' | 'webp' | 'avif'; width: number; height: number };

const ascii = (buf: Uint8Array, from: number, to: number): string => String.fromCharCode(...buf.subarray(from, to));

function magicType(buf: Uint8Array): SniffedImage['type'] | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length >= 8 && png.every((b, i) => buf[i] === b)) return 'png';
  if (buf.length >= 12 && ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 12) === 'WEBP') return 'webp';
  if (buf.length >= 12 && ascii(buf, 4, 8) === 'ftyp') {
    const brand = ascii(buf, 8, 12);
    if (brand === 'avif' || brand === 'avis') return 'avif';
  }
  return null;
}

// image-size's own type names for the four allowed formats (its detector must agree with the magic bytes).
const MEASURED: Record<SniffedImage['type'], readonly string[]> = { jpg: ['jpg'], png: ['png'], webp: ['webp'], avif: ['heif', 'avif'] };

export function sniffImage(buf: Uint8Array): SniffedImage | null {
  const type = magicType(buf);
  if (!type) return null;
  try {
    const size = imageSize(buf);
    const { width, height } = size;
    if (!size.type || !MEASURED[type].includes(size.type)) return null;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return null;
    return { type, width, height };
  } catch {
    return null;
  }
}
