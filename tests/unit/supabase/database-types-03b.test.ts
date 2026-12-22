// 03b step 7 — src/types/database.ts carries the 03b schema (spec Part A §4 "After applying locally run
// `npm run db:types`"; plan step 7). Static check like the 02 database-types.test.ts: red until the file is
// regenerated from the migrations; CI `db` job's scripts/check-db-types.sh stays the byte-for-byte proof.
//   enum stock_movement_type = receive | reserve | release | adjust (adjust last, in both the type and Constants)
//   stock_movements Row / Insert / Update carry reason_code (string | null; optional on Insert and Update)
//   the five 03b functions are typed with Args (and their parameter names), the private schema is not typed
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const text = readFileSync(fileURLToPath(new URL('../../../src/types/database.ts', import.meta.url)), 'utf8');

/** The text of one table's type block ("name": { Row: … Relationships …). */
function tableBlock(name: string): string {
  const at = text.search(new RegExp(`"${name}":\\s*\\{\\s*Row:`));
  if (at === -1) return '';
  const end = text.indexOf('Relationships', at);
  return text.slice(at, end === -1 ? undefined : end);
}

/** The text of one function's type entry ("name": { Args: … Returns: … ). */
function functionEntry(name: string): string {
  const at = text.search(new RegExp(`"${name}":\\s*\\n?\\s*\\{\\s*Args:`));
  if (at === -1) return '';
  const next = text.slice(at + name.length + 3).search(/\n"[a-z_]+":\s*\n?\s*\{\s*Args:|\n\s*\}\s*\n\s*Enums/);
  return text.slice(at, next === -1 ? undefined : at + name.length + 3 + next);
}

describe('src/types/database.ts (03b schema)', () => {
  it('AC-32 enum stock_movement_type lists adjust last', () => {
    expect(text).toMatch(/"stock_movement_type":\s*"receive"\s*\|\s*"reserve"\s*\|\s*"release"\s*\|\s*"adjust"(?!\s*\|)/);
  });

  it('AC-32 Constants list stock_movement_type with adjust last', () => {
    expect(text).toMatch(/"stock_movement_type":\s*\[\s*"receive",\s*"reserve",\s*"release",\s*"adjust"\s*\]/);
  });

  it('AC-2 stock_movements Row carries reason_code: string | null', () => {
    const block = tableBlock('stock_movements');
    const row = block.slice(0, block.indexOf('Insert:'));
    expect(row).toMatch(/"reason_code":\s*string\s*\|\s*null/);
  });

  it('AC-2 stock_movements Insert and Update carry an optional reason_code', () => {
    const block = tableBlock('stock_movements');
    const insert = block.slice(block.indexOf('Insert:'), block.indexOf('Update:'));
    const update = block.slice(block.indexOf('Update:'));
    expect(insert).toMatch(/"reason_code"\?:\s*string\s*\|\s*null/);
    expect(update).toMatch(/"reason_code"\?:\s*string\s*\|\s*null/);
  });

  it.each([
    ['adjust_stock', ['p_variant_id', 'p_delta', 'p_reason_code', 'p_note', 'p_expected_on_hand', 'p_idempotency_key']],
    ['admin_stock_history', ['p_variant_id', 'p_types', 'p_from', 'p_to', 'p_limit', 'p_offset']],
    ['admin_low_stock', ['p_status', 'p_limit', 'p_offset']],
    ['bulk_price_preview', ['p_q', 'p_category_id', 'p_active', 'p_mode', 'p_value', 'p_apply_to_mrp']],
    [
      'bulk_price_apply',
      ['p_mode', 'p_value', 'p_apply_to_mrp', 'p_variant_ids', 'p_expected_price_paise', 'p_expected_mrp_paise', 'p_batch_id'],
    ],
  ])('AC-30 function %s is typed with its Args', (fn, args) => {
    const entry = functionEntry(fn);
    expect(entry, `${fn} typed`).not.toBe('');
    for (const arg of args) expect(entry, `${fn}.${arg}`).toMatch(new RegExp(`"${arg}"\\??:`));
  });

  it('AC-1 adjust_stock returns the levels and replayed', () => {
    const entry = functionEntry('adjust_stock');
    for (const col of ['on_hand', 'reserved', 'available', 'replayed']) expect(entry).toMatch(new RegExp(`"${col}":`));
  });

  it('AC-9 admin_stock_history returns actor_kind and actor_email', () => {
    const entry = functionEntry('admin_stock_history');
    for (const col of ['actor_kind', 'actor_email', 'reason_code', 'note', 'total_count']) expect(entry).toMatch(new RegExp(`"${col}":`));
  });

  it('AC-12 admin_low_stock returns out_count and low_count', () => {
    const entry = functionEntry('admin_low_stock');
    for (const col of ['out_count', 'low_count', 'total_count', 'stock_status']) expect(entry).toMatch(new RegExp(`"${col}":`));
  });

  it('AC-29 the private schema (bulk helpers) is not typed', () => {
    expect(text).not.toMatch(/"private":\s*\{/);
    expect(text).not.toMatch(/bulk_price_(check_rule|new|row_error)/);
  });
});
