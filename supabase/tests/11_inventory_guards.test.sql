-- 02 step 3 · AC-17 one inventory row per variant, AC-18 stock changes only via functions, AC-16 reserved
-- bounds, AC-19 append-only ledger, AC-20 ledger reconciles (scripted sequence + a forged drift is caught).
-- Own rows only (`tst-p11-`); drift assertions are scoped to own variants.
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

select tests.create_user('p11-sa', array['store_admin']::public.staff_role[]);

select has_table('public', 'inventory_levels', 'AC-17 inventory_levels table exists');
select has_table('public', 'stock_movements', 'AC-19 stock_movements table exists');
select enum_has_labels('public', 'stock_status', array['in_stock', 'low_stock', 'out_of_stock'],
  'AC-13 stock_status enum labels');
select enum_has_labels('public', 'stock_movement_type', array['receive', 'reserve', 'release', 'adjust'],
  'AC-19 stock_movement_type enum labels (02 + 03b adjust)');

insert into public.categories (id, slug, name, is_active)
  values ('a1100000-0000-4000-8000-000000000001', 'tst-p11-cat', 'P11', true);
insert into public.products (id, category_id, slug, name, is_active)
  values ('a1100000-0000-4000-8000-000000000011', 'a1100000-0000-4000-8000-000000000001', 'tst-p11-prod', 'P11 Product', true);

-- ===== AC-17 =====
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a1100000-0000-4000-8000-000000000021', 'a1100000-0000-4000-8000-000000000011', 'TST-P11-A', 'A', 1000, 1000, true),
  ('a1100000-0000-4000-8000-000000000022', 'a1100000-0000-4000-8000-000000000011', 'TST-P11-B', 'B', 1000, 1000, true),
  ('a1100000-0000-4000-8000-000000000023', 'a1100000-0000-4000-8000-000000000011', 'TST-P11-C', 'C', 1000, 1000, false);
select is((select count(*)::int from public.inventory_levels where variant_id in
            ('a1100000-0000-4000-8000-000000000021', 'a1100000-0000-4000-8000-000000000022', 'a1100000-0000-4000-8000-000000000023')),
  3, 'AC-17 inserting 3 variants (active or not) creates exactly 3 inventory rows');
select is((select array_agg(distinct on_hand || '/' || reserved) from public.inventory_levels where variant_id in
            ('a1100000-0000-4000-8000-000000000021', 'a1100000-0000-4000-8000-000000000022', 'a1100000-0000-4000-8000-000000000023')),
  array['0/0'], 'AC-17 every new inventory row starts at on_hand 0, reserved 0');
select tests.as('p11-sa');
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise)
  values ('a1100000-0000-4000-8000-000000000024', 'a1100000-0000-4000-8000-000000000011', 'TST-P11-D', 'D', 500, 500);
select tests.as('postgres');
select is((select count(*)::int from public.inventory_levels where variant_id = 'a1100000-0000-4000-8000-000000000024'), 1,
  'AC-17 a variant inserted by a store admin also gets exactly one inventory row');
select is((select count(*)::int from public.stock_movements where variant_id in
            ('a1100000-0000-4000-8000-000000000021', 'a1100000-0000-4000-8000-000000000024')), 0,
  'AC-17 creating the inventory row writes no stock movement');
select throws_ok($$ insert into public.inventory_levels (variant_id) values ('a1100000-0000-4000-8000-000000000021') $$,
  '23505', null, 'AC-17 a variant cannot have a second inventory row');

-- ===== AC-18 =====
select throws_ok($$ update public.inventory_levels set on_hand = 50 where variant_id = 'a1100000-0000-4000-8000-000000000021' $$,
  'P0001', 'STOCK_WRITE_VIA_FUNCTION', 'AC-18 a direct update as postgres raises STOCK_WRITE_VIA_FUNCTION');
select throws_ok($$ delete from public.inventory_levels where variant_id = 'a1100000-0000-4000-8000-000000000021' $$,
  'P0001', 'STOCK_WRITE_VIA_FUNCTION', 'AC-18 a direct delete as postgres raises STOCK_WRITE_VIA_FUNCTION');
select throws_ok($$ insert into public.inventory_levels (variant_id, on_hand) values ('a1100000-0000-4000-8000-000000000021', 9) $$,
  'P0001', 'STOCK_WRITE_VIA_FUNCTION', 'AC-18 a direct insert carrying stock as postgres is refused');
select tests.as('service_role');
select throws_ok($$ update public.inventory_levels set on_hand = 50 where variant_id = 'a1100000-0000-4000-8000-000000000021' $$,
  '42501', null, 'AC-18 service_role cannot update inventory_levels directly (no grant)');
select throws_ok($$ delete from public.inventory_levels where variant_id = 'a1100000-0000-4000-8000-000000000021' $$,
  '42501', null, 'AC-18 service_role cannot delete inventory_levels (no grant)');
select tests.as('p11-sa');
select throws_ok($$ update public.inventory_levels set on_hand = 50 where variant_id = 'a1100000-0000-4000-8000-000000000021' $$,
  '42501', null, 'AC-18 a store admin cannot update inventory_levels directly (no grant)');
select tests.as('anon');
select throws_ok($$ update public.inventory_levels set on_hand = 50 $$, '42501', null,
  'AC-18 anon cannot update inventory_levels');
select tests.as('postgres');
select is((select on_hand from public.inventory_levels where variant_id = 'a1100000-0000-4000-8000-000000000021'), 0,
  'AC-18 after every refused attempt on_hand is unchanged');

-- ===== AC-16 reserved bounds (the CHECK holds even inside a stock function's write window) =====
select set_config('sannidhi.stock_write', 'on', true);
select throws_ok($$ update public.inventory_levels set on_hand = 3, reserved = 4
                    where variant_id = 'a1100000-0000-4000-8000-000000000022' $$,
  '23514', null, 'AC-16 reserved > on_hand is refused');
select throws_ok($$ update public.inventory_levels set reserved = -1 where variant_id = 'a1100000-0000-4000-8000-000000000022' $$,
  '23514', null, 'AC-16 reserved < 0 is refused');
select throws_ok($$ update public.inventory_levels set on_hand = -1 where variant_id = 'a1100000-0000-4000-8000-000000000022' $$,
  '23514', null, 'AC-16 on_hand < 0 is refused');
select set_config('sannidhi.stock_write', 'off', true);

-- ===== AC-20 scripted sequence =====
select is((select on_hand from private.receive_stock_core('a1100000-0000-4000-8000-000000000021', 10, 'p11 receive', null, null)),
  10, 'AC-20 receive 10 → on_hand 10');
select is((select on_hand from private.receive_stock_core('a1100000-0000-4000-8000-000000000022', 4, 'p11 receive', null, null)),
  4, 'AC-20 receive 4 on B → on_hand 4');
select is((select count(*)::int from public.reserve_stock(
            '[{"variant_id":"a1100000-0000-4000-8000-000000000021","quantity":3},{"variant_id":"a1100000-0000-4000-8000-000000000022","quantity":1}]',
            'test:p11-r1')), 2, 'AC-20 two-line reserve returns one row per line');
select is((select reserved from public.release_stock('[{"variant_id":"a1100000-0000-4000-8000-000000000021","quantity":1}]', 'test:p11-l1')),
  2, 'AC-20 release 1 → reserved 2');
select is((select on_hand from private.receive_stock_core('a1100000-0000-4000-8000-000000000021', 5, 'p11 receive', null, null)),
  15, 'AC-20 receive 5 more → on_hand 15');
select is(
  (select array_agg(il.variant_id::text || ':' || il.on_hand || '/' || il.reserved || '=' || s.oh || '/' || s.rs order by il.variant_id)
     from public.inventory_levels il
     join (select variant_id, sum(on_hand_delta) oh, sum(reserved_delta) rs from public.stock_movements group by variant_id) s
       on s.variant_id = il.variant_id
    where il.variant_id in ('a1100000-0000-4000-8000-000000000021', 'a1100000-0000-4000-8000-000000000022')
      and (il.on_hand <> s.oh or il.reserved <> s.rs)),
  null::text[], 'AC-20 Σ on_hand_delta = on_hand and Σ reserved_delta = reserved for every touched variant');
select is((select count(*)::int from public.stock_ledger_drift() d where d.variant_id::text like 'a1100000-%'), 0,
  'AC-20 stock_ledger_drift() returns no row for own variants');
select is((select on_hand || '/' || reserved from public.inventory_levels where variant_id = 'a1100000-0000-4000-8000-000000000021'),
  '15/2', 'AC-20 final level of A is on_hand 15, reserved 2');
select is((select array_agg(movement_type || ':' || on_hand_after || '/' || reserved_after order by on_hand_after, reserved_after)
             from public.stock_movements where variant_id = 'a1100000-0000-4000-8000-000000000021'),
  array['receive:10/0', 'release:10/2', 'reserve:10/3', 'receive:15/2'], 'AC-20 each movement records the level after it');

-- a forged drift (bypassing the functions) is reported
select set_config('sannidhi.stock_write', 'on', true);
update public.inventory_levels set on_hand = on_hand + 1 where variant_id = 'a1100000-0000-4000-8000-000000000022';
select set_config('sannidhi.stock_write', 'off', true);
select is((select array_agg(d.variant_id) from public.stock_ledger_drift() d where d.variant_id::text like 'a1100000-%'),
  array['a1100000-0000-4000-8000-000000000022'::uuid], 'AC-20 stock_ledger_drift() reports a variant whose level disagrees with its ledger');

-- ===== AC-19 append-only ledger =====
select throws_ok($$ update public.stock_movements set quantity = 99 where variant_id = 'a1100000-0000-4000-8000-000000000021' $$,
  'P0001', 'STOCK_LEDGER_APPEND_ONLY', 'AC-19 update on stock_movements as postgres raises STOCK_LEDGER_APPEND_ONLY');
select throws_ok($$ delete from public.stock_movements where variant_id = 'a1100000-0000-4000-8000-000000000021' $$,
  'P0001', 'STOCK_LEDGER_APPEND_ONLY', 'AC-19 delete on stock_movements as postgres raises STOCK_LEDGER_APPEND_ONLY');
select throws_ok($$ truncate public.stock_movements $$,
  'P0001', 'STOCK_LEDGER_APPEND_ONLY', 'AC-19 truncate on stock_movements as postgres raises STOCK_LEDGER_APPEND_ONLY');
select throws_ok($$ insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta, on_hand_after, reserved_after)
                    values ('a1100000-0000-4000-8000-000000000021', 'receive', 1, 1, 1, 1, 1) $$,
  '23514', null, 'AC-19 a movement whose deltas do not match its type is refused');
select tests.as('service_role');
select throws_ok($$ insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta, on_hand_after, reserved_after)
                    values ('a1100000-0000-4000-8000-000000000021', 'receive', 1, 1, 0, 1, 0) $$,
  '42501', null, 'AC-19 service_role cannot insert into stock_movements directly');
select throws_ok($$ update public.stock_movements set quantity = 99 $$, '42501', null,
  'AC-19 service_role cannot update stock_movements');
select tests.as('p11-sa');
select throws_ok($$ insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta, on_hand_after, reserved_after)
                    values ('a1100000-0000-4000-8000-000000000021', 'receive', 1, 1, 0, 1, 0) $$,
  '42501', null, 'AC-19 a store admin cannot insert into stock_movements directly');
select tests.as('postgres');
select is((select count(*)::int from public.stock_movements where variant_id = 'a1100000-0000-4000-8000-000000000021'), 4,
  'AC-19 the ledger for A still holds exactly its 4 movements');

select * from finish();
rollback;
