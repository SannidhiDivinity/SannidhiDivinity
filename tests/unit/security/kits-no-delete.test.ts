// 04a step 14 — 04a never deletes and never writes stock, prices or the audit log from TypeScript (spec Part A AC-1–AC-3
// "never deleted", AC-12 "audit rows are append-only", AC-30 "no table grants DELETE; nobody writes kit_tiers /
// kit_tier_components directly", AC-32 "03a/03b flows change only by the AC-16 warning", AC-14 "product edits are never
// blocked"; FR-4 "insert with the id from the key"; 03a D2 "old image objects are kept"; Part C §2.3 row FR-1).
// Static scan of the 04a source set (tests/fixtures/kits-sources.ts, comments ignored). The database refuses
// independently (pgTAP 37, 44).
// Contract for the builder:
//   - no 04a file calls `.delete(` (PostgREST delete), `.upsert(`, or an rpc whose name contains "delete";
//   - Storage `.remove(` appears ONLY in src/server/services/admin-images.ts (the attach reject path); no `upsert: true`;
//   - no 04a file writes kit_tiers, kit_tier_components, audit_log, inventory_levels, stock_movements, products or
//     product_variants through PostgREST (`.from('<table>')` followed by insert / update);
//   - no adminKits copy is a "Delete…" or "Remove kit / tier / pooja" label (images and recipe lines may say "Remove").
import { describe, expect, it } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import { kitsSources, missingRequired, stripComments } from '../../fixtures/kits-sources';

const IMAGES_SERVICE = 'src/server/services/admin-images.ts';
const files = () => kitsSources().map((f) => ({ ...f, code: stripComments(f.text) }));
const hits = (re: RegExp) => files().filter((f) => re.test(f.code)).map((f) => f.path);

const DELETE_CALL = /\.delete\s*\(/;
const UPSERT_CALL = /\.upsert\s*\(/;
const DELETE_RPC = /\.rpc\(\s*['"`][^'"`]*delete/i;
/** A Storage remove (03a pattern): `.remove([…])`, or `.remove(` in the same statement as `storage`. */
const STORAGE_REMOVE = /\.remove\s*\(\s*\[|\bstorage\b[^;]*\.remove\s*\(/;
const FORBIDDEN_WRITE =
  /\.from\(\s*['"`](kit_tiers|kit_tier_components|audit_log|inventory_levels|stock_movements|products|product_variants)['"`]\s*\)[\s\S]{0,200}?\.(insert|update)\s*\(/;

function leaves(o: unknown): string[] {
  if (typeof o === 'string') return [o];
  if (o !== null && typeof o === 'object') return Object.values(o).flatMap(leaves);
  return [];
}

describe('AC-30 / AC-32 04a code never deletes and never writes around the definer functions', () => {
  it('the scanned set includes every step-14 file, each with code (not vacuous)', () => {
    expect(missingRequired()).toEqual([]);
  });

  it('AC-1–AC-3 no PostgREST .delete( in any 04a file', () => {
    expect(hits(DELETE_CALL)).toEqual([]);
  });

  it('FR-4 no .upsert( in any 04a file (creates insert with the key-derived id, then re-read)', () => {
    expect(hits(UPSERT_CALL)).toEqual([]);
  });

  it('AC-30 no rpc to a function whose name contains "delete"', () => {
    expect(hits(DELETE_RPC)).toEqual([]);
  });

  it('03a D2 Storage .remove( only in the image service (attach reject path)', () => {
    expect(files().filter((f) => STORAGE_REMOVE.test(f.code) && f.path !== IMAGES_SERVICE).map((f) => f.path)).toEqual([]);
  });

  it('03a C21 no Storage overwrite: no `upsert: true` in 04a code', () => {
    expect(hits(/upsert\s*:\s*true/)).toEqual([]);
  });

  it('AC-12 / AC-30 / AC-32 no direct write to tiers, recipe lines, the audit log, stock, products or variants', () => {
    expect(hits(FORBIDDEN_WRITE)).toEqual([]);
  });

  it('Part B §0 no adminKits copy is a "Delete" label or offers to remove a kit, tier, pooja or type', () => {
    const copy = leaves((messages as Record<string, unknown>).adminKits);
    expect(copy.filter((s) => /^\s*delete\b/i.test(s) || /^\s*remove (this )?(kit|tier|pooja|type)\b/i.test(s))).toEqual([]);
  });

  it('the patterns are not vacuous', () => {
    const s = stripComments;
    expect(DELETE_CALL.test(s("await db.from('kits').delete().eq('id', id);"))).toBe(true);
    expect(DELETE_CALL.test(s('// never .delete( here'))).toBe(false);
    expect(UPSERT_CALL.test(s("db.from('kits').upsert({ id })"))).toBe(true);
    expect(DELETE_RPC.test("db.rpc('delete_kit_tier', {})")).toBe(true);
    expect(STORAGE_REMOVE.test(s("await db.storage.from('product-images').remove([path]);"))).toBe(true);
    expect(STORAGE_REMOVE.test(s('aria-label={t.remove(i + 1)}'))).toBe(false);
    expect(FORBIDDEN_WRITE.test("db.from('kit_tier_components').insert(rows)")).toBe(true);
    expect(FORBIDDEN_WRITE.test("db.from('kit_tiers')\n  .update({ is_active: true })\n  .eq('id', id)")).toBe(true);
    expect(FORBIDDEN_WRITE.test("db.from('product_variants').update({ price_paise: 1 })")).toBe(true);
    expect(FORBIDDEN_WRITE.test("db.from('kits').update({ name })")).toBe(false);
    expect(FORBIDDEN_WRITE.test("db.from('kit_tiers').select('id')")).toBe(false);
  });
});
