// 03a step 6 — image fixtures and seed host guard (spec Part C §3, §4; plan step 6; [D2][D4]).
// Tester-owned fixtures (tests/fixtures/images/**, tests/fixtures/admin-catalogue.ts); no builder contract here
// except that `sharp` stays installed (exact devDependency pin is asserted in hygiene.test.ts).
// Expectations below are literals (01 rule), never read back from make-images.ts.
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const connect = vi.fn();
vi.mock('pg', () => {
  class Client {
    connect = connect;
    query = vi.fn();
    end = vi.fn();
  }
  return { default: { Client }, Client };
});

import { seedAdminScenario } from '../../fixtures/admin-catalogue';
import { COMMITTED_IMAGES, writeRuntimeImages, type RuntimeImages } from '../../fixtures/images/make-images';
import { NonLocalDatabaseError } from '../../fixtures/local-db';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const IMG = join(ROOT, 'tests/fixtures/images');
const KB200 = 200 * 1024;

const EXPECTED: Record<string, { magic: 'png' | 'jpeg' | 'webp' | 'avif' | 'gif' | 'svg' | 'text'; w?: number; h?: number }> = {
  'ok-1200x900.png': { magic: 'png', w: 1200, h: 900 },
  'ok-1200x900.jpg': { magic: 'jpeg', w: 1200, h: 900 },
  'ok-1000x1000.webp': { magic: 'webp', w: 1000, h: 1000 },
  'ok-1000x1000.avif': { magic: 'avif', w: 1000, h: 1000 },
  'edge-800x600.png': { magic: 'png', w: 800, h: 600 },
  'small-600x400.png': { magic: 'png', w: 600, h: 400 },
  'long-10001x40.png': { magic: 'png', w: 10_001, h: 40 },
  'anim.gif': { magic: 'gif' },
  'vector.svg': { magic: 'svg' },
  'png-named.jpg': { magic: 'png', w: 1200, h: 900 },
  'text-named.jpg': { magic: 'text' },
};

function magicOf(b: Buffer): string {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (b.toString('latin1', 4, 8) === 'ftyp' && ['avif', 'avis'].includes(b.toString('latin1', 8, 12))) return 'avif';
  if (b.toString('latin1', 0, 6) === 'GIF89a' || b.toString('latin1', 0, 6) === 'GIF87a') return 'gif';
  if (/^\s*<svg[\s>]/.test(b.toString('utf8', 0, 200))) return 'svg';
  return 'text';
}

/** Every file under a dir, recursively, as repo-relative paths. */
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [relative(ROOT, p)];
  });
}

describe('03a image fixtures (Part C §3) [D2][D4]', () => {
  it('D4 the committed list is exactly the Part C §3 list, plus the generator', () => {
    expect([...COMMITTED_IMAGES].sort()).toEqual(Object.keys(EXPECTED).sort());
    expect(readdirSync(IMG).sort()).toEqual([...Object.keys(EXPECTED), 'make-images.ts'].sort());
  });

  it.each(Object.entries(EXPECTED))('AC-15/16 %s has the expected content type and dimensions', async (name, exp) => {
    const buf = readFileSync(join(IMG, name));
    expect(magicOf(buf)).toBe(exp.magic);
    if (exp.w !== undefined) {
      const m = await sharp(buf).metadata();
      expect([m.width, m.height]).toEqual([exp.w, exp.h]);
    }
  });

  it('AC-16 anim.gif is animated (more than one frame) and vector.svg declares its size', async () => {
    const m = await sharp(readFileSync(join(IMG, 'anim.gif')), { animated: true }).metadata();
    expect(m.pages).toBeGreaterThan(1);
    expect(readFileSync(join(IMG, 'vector.svg'), 'utf8')).toMatch(/<svg[^>]*\bwidth="\d+"[^>]*\bheight="\d+"/);
  });

  it('AC-16 boundary files sit where the D2 rules (longest side 800–10 000 px) put them', () => {
    const longest = (n: string) => Math.max(EXPECTED[n].w!, EXPECTED[n].h!);
    expect(longest('edge-800x600.png')).toBe(800); // pass, lowest edge
    expect(longest('small-600x400.png')).toBeLessThan(800); // refused
    expect(longest('long-10001x40.png')).toBe(10_001); // refused, one over
  });

  it('D4 no committed file under tests/fixtures/images or e2e is larger than 200 KB', () => {
    const big = [...walk(IMG), ...walk(join(ROOT, 'e2e'))]
      .filter((p) => !p.includes('/.auth/'))
      .filter((p) => statSync(join(ROOT, p)).size > KB200);
    expect(big).toEqual([]);
  });
});

describe('03a run-time images (never committed) [D2][D4]', () => {
  let out: RuntimeImages;
  beforeAll(async () => {
    out = await writeRuntimeImages();
  });
  afterAll(() => {
    if (out?.dir) rmSync(out.dir, { recursive: true, force: true });
  });

  it('D4 they are written under os.tmpdir(), never inside the repo', () => {
    expect(resolve(out.dir).startsWith(resolve(tmpdir()))).toBe(true);
    expect(resolve(out.dir).startsWith(resolve(ROOT))).toBe(false);
  });

  it('AC-16 oversize-6mb.png is exactly 6 MiB and a decodable 1200×900 PNG', async () => {
    const buf = readFileSync(out.oversize);
    expect(buf.length).toBe(6_291_456);
    expect(magicOf(buf)).toBe('png');
    const m = await sharp(buf).metadata();
    expect([m.width, m.height]).toEqual([1200, 900]);
  });

  it('AC-15 exact-5242880.png is exactly 5 242 880 bytes and a decodable 1200×900 PNG (boundary pass)', async () => {
    const buf = readFileSync(out.exactLimit);
    expect(buf.length).toBe(5_242_880);
    expect(magicOf(buf)).toBe('png');
    const m = await sharp(buf).metadata();
    expect([m.width, m.height]).toEqual([1200, 900]);
    // decodes fully (padding chunk is ancillary, CRC valid): libvips would throw on a corrupt chunk
    await expect(sharp(buf).raw().toBuffer()).resolves.toHaveLength(1200 * 900 * 3);
  });
});

describe('seedAdminScenario host guard (Part C §3; zero-growth rule 1)', () => {
  const saved = process.env.DB_URL;
  afterAll(() => {
    if (saved === undefined) delete process.env.DB_URL;
    else process.env.DB_URL = saved;
  });

  it.each([
    ['unset', undefined],
    ['hosted pooler', 'postgresql://postgres.example@aws-0-ap-south-1.pooler.supabase.com:6543/postgres'],
    ['hosted direct', 'postgresql://postgres@db.example.supabase.co:5432/postgres'],
    ['lookalike host', 'postgresql://postgres@127.0.0.1.example.test:5432/postgres'],
    ['http scheme', 'http://127.0.0.1:54322/postgres'],
  ])('Zero-growth 1 refuses %s before any connection is opened', async (_label, url) => {
    if (url === undefined) delete process.env.DB_URL;
    else process.env.DB_URL = url;
    connect.mockClear();
    await expect(seedAdminScenario('run1')).rejects.toBeInstanceOf(NonLocalDatabaseError);
    expect(connect).not.toHaveBeenCalled();
  });

  it('Zero-growth 1 a local URL passes the guard; a runId outside [a-z0-9-] is refused', async () => {
    process.env.DB_URL = 'postgresql://postgres@127.0.0.1:54322/postgres';
    // pg is mocked: whatever happens after the guard, it is never the host guard's error
    const outcome = await seedAdminScenario('run1').then(
      () => null,
      (e: unknown) => e,
    );
    expect(outcome).not.toBeInstanceOf(NonLocalDatabaseError);
    await expect(seedAdminScenario('BAD RUN')).rejects.toThrow(/runId/);
  });
});
