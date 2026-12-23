// 03b step 14 — 03b never deletes (spec Part A AC-7 "the ledger stays append-only", AC-8 "Read-only: no edit or
// delete control", §10 "undo of a batch (a reverse batch is a new batch)"; Part B §0; Part C row FR-1 /
// stock-ops-no-delete). Static scan of the 03b source set (tests/fixtures/stock-ops-sources.ts, comments ignored).
// The database refuses ledger and audit changes independently (pgTAP 11, 30, 35).
// Contract for the builder:
//   - no 03b file calls `.delete(` (PostgREST delete) or an rpc whose name contains "delete";
//   - no 03b file writes stock or prices through a table: no `.from('inventory_levels' | 'stock_movements' |
//     'audit_log')` with `.insert(` / `.update(` / `.upsert(`, and no `.update(` on `product_variants` (bulk prices
//     go through bulk_price_apply only);
//   - no adminInventory / adminCatalogue.bulkPrice copy is a "Delete…" or "Undo…" label.
import { describe, expect, it } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import { STOCK_OPS_REQUIRED, stockOpsSources, stripComments } from '../../fixtures/stock-ops-sources';

const files = () => stockOpsSources().map((f) => ({ ...f, code: stripComments(f.text) }));

const DELETE_CALL = /\.delete\s*\(/;
const DELETE_RPC = /\.rpc\(\s*['"`][^'"`]*delete/i;
const STOCK_TABLE_WRITE = /\.from\(\s*['"`](inventory_levels|stock_movements|audit_log)['"`]\s*\)[\s\S]{0,200}?\.(insert|update|upsert)\s*\(/;
const VARIANT_UPDATE = /\.from\(\s*['"`]product_variants['"`]\s*\)[\s\S]{0,200}?\.(update|upsert)\s*\(/;

function leaves(o: unknown): string[] {
  if (typeof o === 'string') return [o];
  if (o !== null && typeof o === 'object') return Object.values(o).flatMap(leaves);
  return [];
}

describe('AC-7 / AC-8 03b code never deletes or edits the ledger', () => {
  it('the scanned set includes every step-14 file (not vacuous)', () => {
    const paths = new Set(files().map((f) => f.path));
    expect(STOCK_OPS_REQUIRED.filter((p) => !paths.has(p))).toEqual([]);
  });

  it('AC-8 no PostgREST .delete( in any 03b file', () => {
    expect(files().filter((f) => DELETE_CALL.test(f.code)).map((f) => f.path)).toEqual([]);
  });

  it('AC-8 no rpc to a function whose name contains "delete"', () => {
    expect(files().filter((f) => DELETE_RPC.test(f.code)).map((f) => f.path)).toEqual([]);
  });

  it('AC-7 no direct write to inventory_levels, stock_movements or audit_log', () => {
    expect(files().filter((f) => STOCK_TABLE_WRITE.test(f.code)).map((f) => f.path)).toEqual([]);
  });

  it('FR-7 no direct product_variants update in 03b code (bulk prices only through bulk_price_apply)', () => {
    expect(files().filter((f) => VARIANT_UPDATE.test(f.code)).map((f) => f.path)).toEqual([]);
  });

  it('Part B §0 no adminInventory / bulkPrice copy is a "Delete" or "Undo" label', () => {
    const catalogue = (messages as Record<string, unknown>).adminCatalogue as Record<string, unknown> | undefined;
    const copy = [...leaves((messages as Record<string, unknown>).adminInventory), ...leaves(catalogue?.bulkPrice)];
    expect(copy.filter((s) => /^\s*(delete|undo)\b/i.test(s))).toEqual([]);
  });

  it('the patterns are not vacuous', () => {
    expect(DELETE_CALL.test(stripComments("await db.from('stock_movements').delete().eq('id', id);"))).toBe(true);
    expect(DELETE_CALL.test(stripComments('// never call .delete( here'))).toBe(false);
    expect(DELETE_RPC.test("db.rpc('delete_movement', {})")).toBe(true);
    expect(STOCK_TABLE_WRITE.test("db.from('stock_movements').insert({ variant_id })")).toBe(true);
    expect(STOCK_TABLE_WRITE.test("db.from('inventory_levels')\n  .update({ on_hand: 3 })\n  .eq('variant_id', v)")).toBe(true);
    expect(STOCK_TABLE_WRITE.test("db.from('stock_movements').select('id')")).toBe(false);
    expect(VARIANT_UPDATE.test("db.from('product_variants').update({ price_paise: p }).eq('id', id)")).toBe(true);
    expect(VARIANT_UPDATE.test("db.from('product_variants').select('id, sku')")).toBe(false);
  });
});
