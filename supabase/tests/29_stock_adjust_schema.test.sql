-- 03b step 3 · stock_movements gains reason_code and the adjust shape (spec Part A §4 migration 2 section 1).
-- AC-2 the CHECK enforces the reason/direction rules for every caller, including postgres (direct rows → 23514):
--   damaged / expired / lost / returned_to_supplier only remove, found only adds, count_correction and other go
--   either way, other needs a note (reason), unknown or missing codes are refused, receive/reserve/release carry
--   no reason_code. AC-1 adjust rows: reserved_delta 0 and on_hand_delta = ±quantity (stock_movements_delta_shape).
-- AC-3 inventory_levels_reserved_bounds is still the backstop (regression pin, unchanged 02 constraint).
-- AC-32 every pre-existing ledger row satisfies both constraints (constraints validated, rule re-checked here).
-- Red first: fails on the missing enum value 'adjust' (migration 1) and column reason_code (migration 2 §1).
-- Constraint messages are asserted by name: Postgres checks CHECK constraints in name order, so for a row that
-- breaks only one of them the message names exactly that constraint.
-- Own rows only (ids a2900000-…, SKUs TST-P29-…); direct ledger rows are inserted as postgres with the stock
-- switch on (as the stock functions do) and rolled back with the file. Passes with or without seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

-- ===== column and constraints =====
select has_column('public', 'stock_movements', 'reason_code', 'AC-2 stock_movements.reason_code exists');
select col_type_is('public', 'stock_movements', 'reason_code', 'text', 'AC-2 reason_code is text');
select col_is_null('public', 'stock_movements', 'reason_code', 'AC-2 reason_code is nullable (null for non-adjust rows)');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.stock_movements'::regclass
                    and conname = 'stock_movements_adjust_reason' and contype = 'c' and convalidated),
  'AC-2 CHECK stock_movements_adjust_reason exists and is validated');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.stock_movements'::regclass
                    and conname = 'stock_movements_delta_shape' and contype = 'c' and convalidated),
  'AC-32 CHECK stock_movements_delta_shape exists and is validated (swap re-checked every existing row)');

-- ===== AC-32 every pre-existing row satisfies both rules (seeded ledger, if any) =====
select is((select count(*)::int from public.stock_movements m
            where not ((m.movement_type::text <> 'adjust' and m.reason_code is null)
                    or (m.movement_type::text = 'adjust' and m.reason_code is not null))), 0,
  'AC-32 no pre-existing row breaks the reason-code rule');
select is((select count(*)::int from public.stock_movements m
            where not ((m.movement_type::text = 'receive' and m.on_hand_delta = m.quantity and m.reserved_delta = 0)
                    or (m.movement_type::text = 'reserve' and m.on_hand_delta = 0 and m.reserved_delta = m.quantity)
                    or (m.movement_type::text = 'release' and m.on_hand_delta = 0 and m.reserved_delta = -m.quantity)
                    or (m.movement_type::text = 'adjust' and m.reserved_delta = 0
                        and m.on_hand_delta in (m.quantity, -m.quantity)))), 0,
  'AC-32 no pre-existing row breaks the delta shape');

-- ===== fixtures (postgres) =====
insert into public.categories (id, slug, name, is_active) values
  ('a2900000-0000-4000-8000-000000000001', 'tst-p29-cat', 'P29 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a2900000-0000-4000-8000-000000000011', 'a2900000-0000-4000-8000-000000000001', 'tst-p29-prod', 'P29 Product', false);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a2900000-0000-4000-8000-000000000021', 'a2900000-0000-4000-8000-000000000011', 'TST-P29-A', 'A', 1000, 1000, false);
select set_config('sannidhi.stock_write', 'on', true);

-- in-file helper: one direct ledger row for the fixture variant (on hand after 10, reserved after 0 unless given)
create function pg_temp.p29_row(p_type text, p_qty integer, p_oh_delta integer, p_rs_delta integer,
                                p_code text, p_reason text, p_rs_after integer default 0) returns void
language sql as $$
  insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta,
                                      on_hand_after, reserved_after, reason, reason_code)
  values ('a2900000-0000-4000-8000-000000000021', p_type::public.stock_movement_type, p_qty, p_oh_delta, p_rs_delta,
          10, p_rs_after, p_reason, p_code)
$$;

-- ===== AC-2 down-only codes refuse an increase (4) =====
select throws_ok(format($$ select pg_temp.p29_row('adjust', 1, 1, 0, %L, null) $$, c), '23514',
  'new row for relation "stock_movements" violates check constraint "stock_movements_adjust_reason"',
  'AC-2 ' || c || ' with an increase → 23514 stock_movements_adjust_reason')
  from unnest(array['damaged', 'expired', 'lost', 'returned_to_supplier']) c;
-- ===== AC-2 down-only codes accept a decrease (4) =====
select lives_ok(format($$ select pg_temp.p29_row('adjust', 1, -1, 0, %L, null) $$, c),
  'AC-2 ' || c || ' with a decrease is accepted')
  from unnest(array['damaged', 'expired', 'lost', 'returned_to_supplier']) c;

-- ===== AC-2 found only adds =====
select throws_ok($$ select pg_temp.p29_row('adjust', 2, -2, 0, 'found', null) $$, '23514',
  'new row for relation "stock_movements" violates check constraint "stock_movements_adjust_reason"',
  'AC-2 found with a decrease → 23514');
select lives_ok($$ select pg_temp.p29_row('adjust', 2, 2, 0, 'found', null) $$, 'AC-2 found with an increase is accepted');

-- ===== AC-2 count_correction and other go either way; other needs a note =====
select lives_ok($$ select pg_temp.p29_row('adjust', 3, 3, 0, 'count_correction', null) $$, 'AC-2 count_correction up, no note: ok');
select lives_ok($$ select pg_temp.p29_row('adjust', 3, -3, 0, 'count_correction', null) $$, 'AC-2 count_correction down, no note: ok');
select lives_ok($$ select pg_temp.p29_row('adjust', 1, 1, 0, 'other', 'Rain damage in store room') $$, 'AC-2 other up with a note: ok');
select lives_ok($$ select pg_temp.p29_row('adjust', 1, -1, 0, 'other', 'Rain damage in store room') $$, 'AC-2 other down with a note: ok');
select throws_ok($$ select pg_temp.p29_row('adjust', 1, -1, 0, 'other', null) $$, '23514',
  'new row for relation "stock_movements" violates check constraint "stock_movements_adjust_reason"',
  'AC-2 other with a null reason → 23514');

-- ===== AC-2 unknown or missing code =====
select throws_ok($$ select pg_temp.p29_row('adjust', 1, -1, 0, 'stolen', 'Not a code') $$, '23514',
  'new row for relation "stock_movements" violates check constraint "stock_movements_adjust_reason"',
  'AC-2 unknown code stolen → 23514');
select throws_ok($$ select pg_temp.p29_row('adjust', 1, -1, 0, null, 'No code given') $$, '23514',
  'new row for relation "stock_movements" violates check constraint "stock_movements_adjust_reason"',
  'AC-2 adjust with a null reason_code → 23514');

-- ===== AC-2 receive / reserve / release never carry a reason code (3) =====
select throws_ok($$ select pg_temp.p29_row('receive', 1, 1, 0, 'found', 'Delivery') $$, '23514',
  'new row for relation "stock_movements" violates check constraint "stock_movements_adjust_reason"',
  'AC-2 a receive row with a reason_code → 23514');
select throws_ok($$ select pg_temp.p29_row('reserve', 1, 0, 1, 'found', null, 1) $$, '23514',
  'new row for relation "stock_movements" violates check constraint "stock_movements_adjust_reason"',
  'AC-2 a reserve row with a reason_code → 23514');
select throws_ok($$ select pg_temp.p29_row('release', 1, 0, -1, 'count_correction', null) $$, '23514',
  'new row for relation "stock_movements" violates check constraint "stock_movements_adjust_reason"',
  'AC-2 a release row with a reason_code → 23514');
select lives_ok($$ select pg_temp.p29_row('receive', 4, 4, 0, null, 'Delivery') $$,
  'AC-32 a receive row without a reason_code is still accepted');

-- ===== AC-1 adjust delta shape =====
select throws_ok($$ select pg_temp.p29_row('adjust', 1, 0, 1, 'count_correction', null, 1) $$, '23514',
  'new row for relation "stock_movements" violates check constraint "stock_movements_delta_shape"',
  'AC-1 an adjust row that moves reserved → 23514 stock_movements_delta_shape');
select throws_ok($$ select pg_temp.p29_row('adjust', 1, 2, 0, 'count_correction', null) $$, '23514',
  'new row for relation "stock_movements" violates check constraint "stock_movements_delta_shape"',
  'AC-1 an adjust row whose on_hand_delta is not ±quantity → 23514');
select throws_ok($$ select pg_temp.p29_row('receive', 1, -1, 0, null, 'Delivery') $$, '23514',
  'new row for relation "stock_movements" violates check constraint "stock_movements_delta_shape"',
  'AC-32 the 02 receive shape still holds (negative receive → 23514)');
select throws_ok($$ select pg_temp.p29_row('reserve', 1, 0, -1, null, null) $$, '23514',
  'new row for relation "stock_movements" violates check constraint "stock_movements_delta_shape"',
  'AC-32 the 02 reserve shape still holds');
select throws_ok($$ select pg_temp.p29_row('release', 1, 0, 1, null, null, 1) $$, '23514',
  'new row for relation "stock_movements" violates check constraint "stock_movements_delta_shape"',
  'AC-32 the 02 release shape still holds');
select is((select count(*)::int from public.stock_movements
            where variant_id = 'a2900000-0000-4000-8000-000000000021' and movement_type::text = 'adjust'), 10,
  'AC-2 exactly the 10 accepted adjust rows were written');

-- ===== AC-3 backstop: reserved can never exceed on hand, whoever writes =====
select throws_ok($$ update public.inventory_levels set on_hand = 3, reserved = 4
                    where variant_id = 'a2900000-0000-4000-8000-000000000021' $$, '23514',
  'new row for relation "inventory_levels" violates check constraint "inventory_levels_reserved_bounds"',
  'AC-3 inventory_levels_reserved_bounds refuses reserved > on_hand even with the stock switch on');
select throws_ok($$ update public.inventory_levels set reserved = -1
                    where variant_id = 'a2900000-0000-4000-8000-000000000021' $$, '23514',
  'new row for relation "inventory_levels" violates check constraint "inventory_levels_reserved_bounds"',
  'AC-3 inventory_levels_reserved_bounds refuses reserved < 0');
select set_config('sannidhi.stock_write', 'off', true);

-- ===== AC-32 the 'adjust' label is last and the only new one =====
select is((select array_agg(e.enumlabel::text order by e.enumsortorder) from pg_enum e
            where e.enumtypid = 'public.stock_movement_type'::regtype),
  array['receive', 'reserve', 'release', 'adjust'], 'AC-32 stock_movement_type = 02 labels + adjust (after release)');

select * from finish();
rollback;
