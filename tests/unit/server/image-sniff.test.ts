// 03a step 11 — server-side image sniffing (spec Part A AC-15 step 4, AC-16, §5.3 last paragraph, NFR-S4; D2;
// Part C rows AC-15, AC-16). Fixtures: tests/fixtures/images (generated, committed; step 6).
//
// Contract ('@/server/images/sniff', `import 'server-only'`, pure: no I/O):
//   export type SniffedImage = { type: 'jpg' | 'png' | 'webp' | 'avif'; width: number; height: number };
//   export function sniffImage(buf: Uint8Array): SniffedImage | null
//   - The type comes from the MAGIC BYTES only (never a file name, extension or Content-Type):
//       JPEG `FF D8 FF` → 'jpg' · PNG `89 50 4E 47 0D 0A 1A 0A` → 'png' · WebP `RIFF????WEBP` → 'webp' ·
//       AVIF ISO-BMFF `ftyp` box (bytes 4–7) with major brand `avif` or `avis` → 'avif'.
//     `type` uses the ImageExt spelling ('jpg', not 'jpeg') so attachImage compares it with the input ext.
//   - width/height are read from the buffer with the `image-size` package (2.4.0), never trusted from the browser.
//   - Anything else returns null and never throws: GIF (also animated), SVG/XML text, plain text, empty input,
//     a truncated header, RIFF that is not WEBP, an ftyp box with another brand (e.g. `heic`), or bytes that
//     start like an allowed type but cannot be measured.
//   - Limits (≤ 5 MB, longest side 800–10 000 px) are NOT the sniffer's job: it reports what it measured and
//     attachImage decides (tests/unit/server/admin-images-service.test.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { imagePath, type CommittedImage } from '../../fixtures/images/make-images';

vi.mock('server-only', () => ({}));

const { sniffImage } = await import('@/server/images/sniff');

const bytes = (name: CommittedImage): Uint8Array => new Uint8Array(readFileSync(imagePath(name)));

describe('AC-15 sniffImage: allowed types by magic bytes, dimensions measured on the server', () => {
  it.each([
    ['ok-1200x900.png', 'png', 1200, 900],
    ['ok-1200x900.jpg', 'jpg', 1200, 900],
    ['ok-1000x1000.webp', 'webp', 1000, 1000],
    ['ok-1000x1000.avif', 'avif', 1000, 1000],
    ['edge-800x600.png', 'png', 800, 600],
  ] as const)('AC-15 %s → %s %i × %i', (name, type, width, height) => {
    expect(sniffImage(bytes(name))).toEqual({ type, width, height });
  });

  it('AC-16 reports out-of-range dimensions as measured (limits are attachImage\'s job)', () => {
    expect(sniffImage(bytes('small-600x400.png'))).toEqual({ type: 'png', width: 600, height: 400 });
    expect(sniffImage(bytes('long-10001x40.png'))).toEqual({ type: 'png', width: 10_001, height: 40 });
  });

  it('AC-16 the content decides, not the name: PNG bytes behind a .jpg name are a png', () => {
    expect(sniffImage(bytes('png-named.jpg'))).toEqual({ type: 'png', width: 1200, height: 900 });
  });

  it('AC-15 accepts a Node Buffer as well as a plain Uint8Array', () => {
    expect(sniffImage(readFileSync(imagePath('ok-1200x900.jpg')))).toEqual({ type: 'jpg', width: 1200, height: 900 });
  });
});

describe('AC-16 sniffImage: refused content returns null and never throws', () => {
  it.each(['anim.gif', 'vector.svg', 'text-named.jpg'] as const)('AC-16 %s → null', (name) => {
    expect(sniffImage(bytes(name))).toBeNull();
  });

  it('AC-16 SVG is refused even with an XML prolog and leading whitespace (NFR-S4: SVG never accepted)', () => {
    const svg = `  <?xml version="1.0"?>\n${readFileSync(imagePath('vector.svg'), 'utf8')}`;
    expect(sniffImage(new TextEncoder().encode(svg))).toBeNull();
  });

  it('AC-16 empty input → null', () => {
    expect(sniffImage(new Uint8Array(0))).toBeNull();
  });

  it.each([3, 8, 16, 20])('AC-16 a PNG truncated to %i bytes (before the IHDR size) → null (no throw)', (n) => {
    expect(() => sniffImage(bytes('ok-1200x900.png').slice(0, n))).not.toThrow();
    expect(sniffImage(bytes('ok-1200x900.png').slice(0, n))).toBeNull();
  });

  it('AC-16 JPEG magic followed by garbage → null (no throw)', () => {
    const buf = new Uint8Array(64).fill(0x41);
    buf.set([0xff, 0xd8, 0xff], 0);
    expect(() => sniffImage(buf)).not.toThrow();
    expect(sniffImage(buf)).toBeNull();
  });

  it('AC-16 RIFF that is not WEBP (e.g. a WAV header) → null', () => {
    const webp = bytes('ok-1000x1000.webp');
    const wav = webp.slice();
    wav.set(new TextEncoder().encode('WAVE'), 8);
    expect(sniffImage(wav)).toBeNull();
  });

  it('AC-16 an ISO-BMFF ftyp box whose brand is not avif/avis (heic) → null', () => {
    const avif = bytes('ok-1000x1000.avif');
    expect(new TextDecoder().decode(avif.slice(4, 8))).toBe('ftyp');
    const heic = avif.slice();
    heic.set(new TextEncoder().encode('heic'), 8);
    expect(sniffImage(heic)).toBeNull();
  });

  it('AC-16 GIF89a header alone → null', () => {
    expect(sniffImage(new TextEncoder().encode('GIF89a\x01\x00\x01\x00'))).toBeNull();
  });
});
