// 03a step 13 — AC-20 no deletes (spec Part A AC-17 "No screen deletes an image row or object", AC-20, AC-40 "The
// old object stays", D2, FR-7 "Nothing is ever deleted"; Part B §0 "No 'Delete' button is ever rendered"; Part C
// row AC-20). Static scan of the 03a source set (tests/fixtures/admin-catalogue-sources.ts, comments ignored).
// The database refuses deletes independently (pgTAP 20 and 13/19, unchanged).
// Contract for the builder:
//   - no 03a file calls `.delete(` (PostgREST delete) or an rpc whose name contains "delete";
//   - Storage `.remove(` appears ONLY in src/server/services/admin-images.ts (attachImage / attachCategoryImage
//     reject path, AC-16; the service test pins that it removes exactly the rejected object);
//   - nothing overwrites a Storage object: no `upsert: true` anywhere in 03a code (C21: upsert stays false);
//   - no adminCatalogue / adminInventory copy is a "Delete…" label.
import { describe, expect, it } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import { ADMIN_03A_REQUIRED, adminSources, stripComments } from '../../fixtures/admin-catalogue-sources';

const IMAGES_SERVICE = 'src/server/services/admin-images.ts';
/** A Storage remove: `.remove([…])`, or `.remove(` in the same statement as `storage` (a copy formatter like
 * `t.remove(n)` is not one). */
const STORAGE_REMOVE = /\.remove\s*\(\s*\[|\bstorage\b[^;]*\.remove\s*\(/;
const files = () => adminSources().map((f) => ({ ...f, code: stripComments(f.text) }));

function leaves(o: unknown): string[] {
  if (typeof o === 'string') return [o];
  if (o !== null && typeof o === 'object') return Object.values(o).flatMap(leaves);
  return [];
}

describe('AC-20 03a code never deletes', () => {
  it('AC-20 the scanned set includes every step-13 file (not vacuous)', () => {
    const paths = new Set(files().map((f) => f.path));
    expect(ADMIN_03A_REQUIRED.filter((p) => !paths.has(p))).toEqual([]);
  });

  it('AC-20 no PostgREST .delete( in any 03a file', () => {
    expect(files().filter((f) => /\.delete\s*\(/.test(f.code)).map((f) => f.path)).toEqual([]);
  });

  it('AC-20 no rpc to a function whose name contains "delete"', () => {
    expect(files().filter((f) => /\.rpc\(\s*['"`][^'"`]*delete/i.test(f.code)).map((f) => f.path)).toEqual([]);
  });

  it('AC-16 / AC-40 Storage .remove( only in the image service (attach reject path)', () => {
    expect(files().filter((f) => STORAGE_REMOVE.test(f.code) && f.path !== IMAGES_SERVICE).map((f) => f.path)).toEqual([]);
  });

  it('C21 no Storage overwrite: no `upsert: true` in 03a code', () => {
    expect(files().filter((f) => /upsert\s*:\s*true/.test(f.code)).map((f) => f.path)).toEqual([]);
  });

  it('Part B §0 no admin catalogue / inventory copy is a "Delete" label', () => {
    const copy = [...leaves((messages as Record<string, unknown>).adminCatalogue), ...leaves((messages as Record<string, unknown>).adminInventory)];
    expect(copy.filter((s) => /^\s*delete\b/i.test(s))).toEqual([]);
  });

  it('AC-20 the patterns are not vacuous', () => {
    expect(/\.delete\s*\(/.test(stripComments("await db.from('products').delete().eq('id', id);"))).toBe(true);
    expect(/\.delete\s*\(/.test(stripComments('// never call .delete( here'))).toBe(false);
    expect(STORAGE_REMOVE.test(stripComments("await db.storage.from('product-images').remove([path]);"))).toBe(true);
    expect(STORAGE_REMOVE.test(stripComments('await bucket.remove([oldPath]);'))).toBe(true);
    expect(STORAGE_REMOVE.test(stripComments('await supabase.storage.from(BUCKET).remove(paths);'))).toBe(true);
    expect(STORAGE_REMOVE.test(stripComments('aria-label={t.remove(i + 1)}'))).toBe(false);
    expect(/upsert\s*:\s*true/.test(stripComments('createSignedUploadUrl(path, { upsert: true })'))).toBe(true);
  });
});
