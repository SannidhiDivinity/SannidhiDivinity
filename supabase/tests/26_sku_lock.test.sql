-- 03a step 2 · AC-35 (D9) SKU lock: once a variant has ANY stock_movements row, an UPDATE that changes its sku is
-- refused for every caller (P0001 'SKU_LOCKED') and nothing changes; other fields stay editable; before the first
-- movement the SKU is editable (AC-12); the lock is per variant.
-- Contract (builder, spec Part A §4 section 3c): private.product_variants_sku_lock() (security definer,
-- search_path '') checks EXISTENCE of a stock_movements row for old.id; trigger product_variants_sku_lock
-- BEFORE UPDATE OF sku ON product_variants WHEN (old.sku is distinct from new.sku).
-- Negative control (Part C §5): a received-then-zero variant (movement exists, on_hand 0) stays locked, so a
-- trigger that only checks inventory_levels.on_hand > 0 fails this file. on_hand is forced to 0 inside this
-- rolled-back transaction with the stock-function switch (03b's adjust-out does not exist yet).
-- The concurrent first-receipt race is tests/db/sku-lock-race.test.ts.
-- Own rows only (ids a2600000-…, SKUs TST-P26-…); passes with or without seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

select tests.create_user('p26-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p26-io', array['inventory_operator']::public.staff_role[]);

-- ===== objects =====
select has_trigger('public', 'product_variants', 'product_variants_sku_lock', 'AC-35 trigger product_variants_sku_lock exists');
select has_function('private', 'product_variants_sku_lock', array[]::text[], 'AC-35 private.product_variants_sku_lock() exists');
select ok(coalesce((select p.prosecdef and 'search_path=""' = any(p.proconfig) from pg_proc p
                     join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'private' and p.proname = 'product_variants_sku_lock'), false),
  'NFR-S5 product_variants_sku_lock is SECURITY DEFINER with search_path = ''''');

-- ===== fixtures (postgres) =====
insert into public.categories (id, slug, name, is_active) values
  ('a2600000-0000-4000-8000-000000000001', 'tst-p26-cat', 'P26 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a2600000-0000-4000-8000-000000000011', 'a2600000-0000-4000-8000-000000000001', 'tst-p26-prod', 'P26 Product', false);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a2600000-0000-4000-8000-000000000021', 'a2600000-0000-4000-8000-000000000011', 'TST-P26-FRESH', 'Fresh', 1000, 1200, false),
  ('a2600000-0000-4000-8000-000000000022', 'a2600000-0000-4000-8000-000000000011', 'TST-P26-RCVD', 'Received', 1000, 1200, false),
  ('a2600000-0000-4000-8000-000000000023', 'a2600000-0000-4000-8000-000000000011', 'TST-P26-SIBLING', 'Sibling', 1000, 1200, false),
  ('a2600000-0000-4000-8000-000000000024', 'a2600000-0000-4000-8000-000000000011', 'TST-P26-ZERO', 'Received then zero', 1000, 1200, false),
  ('a2600000-0000-4000-8000-000000000025', 'a2600000-0000-4000-8000-000000000011', 'TST-P26-SVC', 'Received by service', 1000, 1200, false);

-- ===== before any movement: SKU editable (AC-12) =====
select tests.as('p26-sa');
select is(tests.row_count($$ update public.product_variants set sku = 'TST-P26-FRESH-2' where id = 'a2600000-0000-4000-8000-000000000021' $$), 1,
  'AC-35/AC-12 store_admin changes the SKU of a variant with no stock movement');
select tests.as('postgres');
select is((select sku from public.product_variants where id = 'a2600000-0000-4000-8000-000000000021'), 'TST-P26-FRESH-2',
  'AC-35 the new SKU is stored');

-- ===== first receipt locks the SKU =====
select tests.as('p26-io');
select is((select on_hand from public.receive_stock('a2600000-0000-4000-8000-000000000022', 5, 'First receipt',
                                                     'receipt:INV-TEST-0001', 'admin-receive:p26-first')), 5,
  'AC-21 (precondition) inventory_operator receives 5 into the variant (first movement)');
select tests.as('p26-sa');
select throws_ok($$ update public.product_variants set sku = 'TST-P26-RCVD-2' where id = 'a2600000-0000-4000-8000-000000000022' $$,
  'P0001', 'SKU_LOCKED', 'AC-35 store_admin: SKU change after a receipt → SKU_LOCKED');
select throws_ok($$ update public.product_variants set sku = 'TST-P26-RCVD-2', label = 'Renamed too' where id = 'a2600000-0000-4000-8000-000000000022' $$,
  'P0001', 'SKU_LOCKED', 'AC-35 a SKU change combined with other edits is refused as a whole');
select tests.as('service_role');
select throws_ok($$ update public.product_variants set sku = 'TST-P26-RCVD-3' where id = 'a2600000-0000-4000-8000-000000000022' $$,
  'P0001', 'SKU_LOCKED', 'AC-35 service_role: SKU change after a receipt → SKU_LOCKED');
select tests.as('postgres');
select throws_ok($$ update public.product_variants set sku = 'TST-P26-RCVD-4' where id = 'a2600000-0000-4000-8000-000000000022' $$,
  'P0001', 'SKU_LOCKED', 'AC-35 postgres (database): SKU change after a receipt → SKU_LOCKED');
select is((select sku || '|' || label from public.product_variants where id = 'a2600000-0000-4000-8000-000000000022'),
  'TST-P26-RCVD|Received', 'AC-35 refused SKU changes changed nothing');

-- ===== other fields stay editable on a locked variant =====
select tests.as('p26-sa');
select is(tests.row_count($$ update public.product_variants set sku = 'TST-P26-RCVD' where id = 'a2600000-0000-4000-8000-000000000022' $$), 1,
  'AC-35 an UPDATE that sets the same SKU is allowed');
select is(tests.row_count($$ update public.product_variants set sku = sku, label = 'Received (500 g)' where id = 'a2600000-0000-4000-8000-000000000022' $$), 1,
  'AC-35 label edit (with sku = sku) is allowed');
select is(tests.row_count($$ update public.product_variants set label_ta = 'பெறப்பட்டது' where id = 'a2600000-0000-4000-8000-000000000022' $$), 1,
  'AC-35 Tamil label edit is allowed');
select is(tests.row_count($$ update public.product_variants set price_paise = 1100, mrp_paise = 1300 where id = 'a2600000-0000-4000-8000-000000000022' $$), 1,
  'AC-35 price and MRP edit is allowed');
select is(tests.row_count($$ update public.product_variants set weight_grams = 500, low_stock_threshold = 3, sort_order = 2
                              where id = 'a2600000-0000-4000-8000-000000000022' $$), 1,
  'AC-35 weight, threshold and sort order edit is allowed');
select is(tests.row_count($$ update public.product_variants set is_active = true where id = 'a2600000-0000-4000-8000-000000000022' $$), 1,
  'AC-35 activation is allowed');
select tests.as('postgres');
select is((select sku || '|' || label || '|' || price_paise || '|' || mrp_paise || '|' || weight_grams || '|' || low_stock_threshold
                  || '|' || sort_order || '|' || is_active from public.product_variants where id = 'a2600000-0000-4000-8000-000000000022'),
  'TST-P26-RCVD|Received (500 g)|1100|1300|500|3|2|true', 'AC-35 the allowed edits are stored, SKU unchanged');

-- ===== lock is per variant =====
select tests.as('p26-sa');
select is(tests.row_count($$ update public.product_variants set sku = 'TST-P26-SIBLING-2' where id = 'a2600000-0000-4000-8000-000000000023' $$), 1,
  'AC-35 a sibling variant without movements keeps an editable SKU');
select is(tests.row_count($$ update public.product_variants set sku = 'TST-P26-FRESH-3' where id = 'a2600000-0000-4000-8000-000000000021' $$), 1,
  'AC-35 the fresh variant is still editable after its sibling was received');

-- ===== a receipt by service_role (actor null) locks too =====
select tests.as('service_role');
select is((select on_hand from public.receive_stock('a2600000-0000-4000-8000-000000000025', 1, 'Service receipt', 'test:p26-svc')), 1,
  'AC-21 (precondition) service_role receives into a variant');
select tests.as('p26-sa');
select throws_ok($$ update public.product_variants set sku = 'TST-P26-SVC-2' where id = 'a2600000-0000-4000-8000-000000000025' $$,
  'P0001', 'SKU_LOCKED', 'AC-35 a service_role receipt locks the SKU too');

-- ===== negative control: received, then on_hand back to 0 → still locked =====
select tests.as('p26-sa');
select is((select on_hand from public.receive_stock('a2600000-0000-4000-8000-000000000024', 4, 'Received then zero', null, 'admin-receive:p26-zero')), 4,
  'AC-35 (precondition) received 4');
select tests.as('postgres');
select set_config('sannidhi.stock_write', 'on', true);
update public.inventory_levels set on_hand = 0, reserved = 0 where variant_id = 'a2600000-0000-4000-8000-000000000024';
select set_config('sannidhi.stock_write', 'off', true);
select is((select on_hand || '/' || reserved from public.inventory_levels where variant_id = 'a2600000-0000-4000-8000-000000000024'), '0/0',
  'AC-35 (precondition) on_hand forced back to 0 (stands in for a later adjust-out)');
select is((select count(*)::int from public.stock_movements where variant_id = 'a2600000-0000-4000-8000-000000000024'), 1,
  'AC-35 (precondition) the variant still has its receive movement');
select tests.as('p26-sa');
select throws_ok($$ update public.product_variants set sku = 'TST-P26-ZERO-2' where id = 'a2600000-0000-4000-8000-000000000024' $$,
  'P0001', 'SKU_LOCKED', 'AC-35 a received-then-zero variant stays locked (movement existence, not on_hand)');
select tests.as('postgres');
select throws_ok($$ update public.product_variants set sku = 'TST-P26-ZERO-3' where id = 'a2600000-0000-4000-8000-000000000024' $$,
  'P0001', 'SKU_LOCKED', 'AC-35 received-then-zero: postgres refused too');
select is((select sku from public.product_variants where id = 'a2600000-0000-4000-8000-000000000024'), 'TST-P26-ZERO',
  'AC-35 received-then-zero SKU unchanged');

-- ===== the 02 SKU CHECK is unchanged; ledger untouched by refused updates =====
select tests.as('p26-sa');
select throws_ok($$ update public.product_variants set sku = 'tst-p26-fresh-3' where id = 'a2600000-0000-4000-8000-000000000021' $$,
  '23514', null, 'AC-10 the 02 SKU CHECK still refuses a lower-case SKU (Zod upper-cases first)');
select tests.as('postgres');
select is((select count(*)::int from public.stock_movements where variant_id::text like 'a2600000-%'), 3,
  'AC-35 exactly the three receipts exist (refused updates wrote no movement)');

select * from finish();
rollback;
