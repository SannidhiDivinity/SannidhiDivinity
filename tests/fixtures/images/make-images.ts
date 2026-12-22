// 03a step 6 — generated image fixtures (spec Part C §3, [D2][D4]). Tester-owned.
// Generated patterns only (no photos, no people). Run `npx tsx tests/fixtures/images/make-images.ts` to rewrite
// the committed files in this directory; every committed file must stay ≤ 200 KB
// (checked by tests/unit/fixtures/admin-catalogue-fixtures.test.ts).
// The two large files (6 MB and exactly 5 242 880 bytes) are NEVER committed: tests call writeRuntimeImages(),
// which writes them into os.tmpdir().
// Needs `sharp` (exact-pinned devDependency, plan step 6; already present under `next`).
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';

export const IMAGE_DIR = dirname(fileURLToPath(import.meta.url));
export const imagePath = (name: CommittedImage): string => join(IMAGE_DIR, name);

export const MAX_COMMITTED_BYTES = 200 * 1024;
/** Bucket and server limit (D2): 5 MB. */
export const LIMIT_BYTES = 5_242_880;
/** "6 MB" oversize case (A11Y-7, AC-16). */
export const OVERSIZE_BYTES = 6 * 1024 * 1024;

export const COMMITTED_IMAGES = [
  'ok-1200x900.png',
  'ok-1200x900.jpg',
  'ok-1000x1000.webp',
  'ok-1000x1000.avif',
  'edge-800x600.png',
  'small-600x400.png',
  'long-10001x40.png',
  'anim.gif',
  'vector.svg',
  'png-named.jpg',
  'text-named.jpg',
] as const;
export type CommittedImage = (typeof COMMITTED_IMAGES)[number];

/** Deterministic banded maroon/gold/ivory pattern (16 × 16 bands, compresses well), RGB raw pixels. */
function gradient(width: number, height: number): Buffer {
  const buf = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const t = Math.floor((16 * x) / width) / 15;
      const s = Math.floor((16 * y) / height) / 15;
      buf[i] = Math.round(128 + 112 * t); // maroon → ivory red channel
      buf[i + 1] = Math.round(16 + 200 * s * (1 - t / 2));
      buf[i + 2] = Math.round(32 + 160 * t * s);
    }
  }
  return buf;
}

const raw = (width: number, height: number) => sharp(gradient(width, height), { raw: { width, height, channels: 3 } });

async function solidPng(width: number, height: number, background: string): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
}

export async function buildCommittedImages(): Promise<Record<CommittedImage, Buffer>> {
  const okPng = await raw(1200, 900).png({ compressionLevel: 9 }).toBuffer();
  const anim = await sharp([await solidPng(1000, 1000, '#800000'), await solidPng(1000, 1000, '#d4a017')], {
    join: { animated: true },
  })
    .gif({ delay: [200, 200], loop: 0 })
    .toBuffer();
  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000">' +
      '<rect width="1000" height="1000" fill="#fffaf0"/><circle cx="500" cy="500" r="300" fill="#800000"/></svg>\n',
    'utf8',
  );
  return {
    'ok-1200x900.png': okPng,
    'ok-1200x900.jpg': await raw(1200, 900).jpeg({ quality: 80 }).toBuffer(),
    'ok-1000x1000.webp': await raw(1000, 1000).webp({ quality: 75 }).toBuffer(),
    'ok-1000x1000.avif': await raw(1000, 1000).avif({ quality: 50 }).toBuffer(),
    'edge-800x600.png': await raw(800, 600).png({ compressionLevel: 9 }).toBuffer(),
    'small-600x400.png': await raw(600, 400).png({ compressionLevel: 9 }).toBuffer(),
    'long-10001x40.png': await raw(10_001, 40).png({ compressionLevel: 9 }).toBuffer(),
    'anim.gif': anim,
    'vector.svg': svg,
    'png-named.jpg': okPng, // PNG bytes behind a .jpg name (AC-16 extension/content mismatch)
    'text-named.jpg': Buffer.from('This is plain text, not an image.\n', 'utf8'),
  };
}

// --- PNG padding: a private ancillary chunk before IEND grows a valid PNG to an exact byte size ---
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Returns `png` grown to exactly `size` bytes with a `paDd` chunk (ancillary, private, ignored by decoders). */
export function padPng(png: Buffer, size: number): Buffer {
  const IEND_LEN = 12;
  const head = png.subarray(0, png.length - IEND_LEN);
  const iend = png.subarray(png.length - IEND_LEN);
  if (iend.toString('latin1', 4, 8) !== 'IEND') throw new Error('padPng: input does not end with IEND');
  const dataLen = size - png.length - 12;
  if (dataLen < 0) throw new Error(`padPng: ${png.length} bytes is already more than ${size}`);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(dataLen);
  const typeAndData = Buffer.concat([Buffer.from('paDd', 'latin1'), Buffer.alloc(dataLen, 0x20)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([head, len, typeAndData, crc, iend]);
}

export type RuntimeImages = { dir: string; oversize: string; exactLimit: string };

/**
 * Writes the two large cases into a fresh directory under os.tmpdir() (never the repo):
 * - oversize-6mb.png: valid 1200×900 PNG of exactly 6 291 456 bytes (refused: > 5 MB)
 * - exact-5242880.png: valid 1200×900 PNG of exactly 5 242 880 bytes (accepted: = 5 MB boundary)
 */
export async function writeRuntimeImages(base: string = tmpdir()): Promise<RuntimeImages> {
  const dir = mkdtempSync(join(base, 'sannidhi-img-'));
  const png = await raw(1200, 900).png({ compressionLevel: 9 }).toBuffer();
  const oversize = join(dir, 'oversize-6mb.png');
  const exactLimit = join(dir, 'exact-5242880.png');
  writeFileSync(oversize, padPng(png, OVERSIZE_BYTES));
  writeFileSync(exactLimit, padPng(png, LIMIT_BYTES));
  return { dir, oversize, exactLimit };
}

async function main(): Promise<void> {
  const images = await buildCommittedImages();
  for (const [name, buf] of Object.entries(images)) {
    if (buf.length > MAX_COMMITTED_BYTES) throw new Error(`${name} is ${buf.length} bytes (> 200 KB)`);
    writeFileSync(join(IMAGE_DIR, name), buf);
    console.log(`${name}\t${buf.length}`);
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
