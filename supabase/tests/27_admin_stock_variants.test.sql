-- 03a step 4 · AC-39 inventory list via public.admin_stock_variants(q, stock, limit, offset) (C9): order exact SKU
-- match first (q in any case), then out of stock, low stock, in stock, then lower(product name), variant sort_order,
-- id; q = product English/Tamil name substring or SKU prefix, literal % _ \; C18 length rule (blank = all, 2/100
-- accepted, 1/101 → 22023 INVALID_QUERY); status boundaries available 0 / = threshold / threshold + 1 with reserved
-- counted; stock filter; inactive variants and products included; default 25, clamp 1…100, offset, total_count.
-- AC-21 columns; AC-26 per principal (SA, IO rows; FO, PC, PR, customer 0; anon, service_role 42501), definer,
-- search_path ''; private.admin_search_like: invoker, search_path '', no API-role EXECUTE.
-- Contract (builder, spec Part A §4 sections 5a and 6 + privileges). The function has no category filter, so every
-- list query here uses a q that only own rows match (names "Zqp27 …", SKUs TST-P27-…); "blank q = all rows" is
-- compared with the live variant count, so the file passes with or without seed.sql.
-- Own rows only (ids a2700000-…). Stock set as postgres: receive via private.receive_stock_core; reserved is forced
-- inside this rolled-back transaction with the stock-function switch.
begin;
create extension if not exists pgtap with schema extensions;
select plan(50);

select tests.create_user('p27-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p27-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p27-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p27-pc', array['priest_coordinator']::public.staff_role[]);
select tests.create_user('p27-pr', array['prohithar']::public.staff_role[]);
select tests.create_user('p27-customer');

-- ===== objects =====
select has_function('public', 'admin_stock_variants', array['text', 'stock_status', 'integer', 'integer'],
  'AC-39 public.admin_stock_variants(text, stock_status, integer, integer) exists');
select ok(coalesce((select p.prosecdef and 'search_path=""' = any(p.proconfig) from pg_proc p
                     join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = 'admin_stock_variants'), false),
  'AC-26 admin_stock_variants is SECURITY DEFINER with search_path = ''''');
select ok(coalesce((select not p.prosecdef and 'search_path=""' = any(p.proconfig)
                       and not has_function_privilege('anon', p.oid, 'EXECUTE')
                       and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                       and not has_function_privilege('service_role', p.oid, 'EXECUTE')
                     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'private' and p.proname = 'admin_search_like'), false),
  'AC-26/C18 private.admin_search_like: invoker, search_path = '''', no API-role EXECUTE');

-- ===== fixtures (postgres) =====
insert into public.categories (id, slug, name, is_active) values
  ('a2700000-0000-4000-8000-000000000001', 'tst-p27-cat', 'P27 Category', false);
insert into public.products (id, category_id, slug, name, name_ta, is_active) values
  ('a2700000-0000-4000-8000-000000000011', 'a2700000-0000-4000-8000-000000000001', 'tst-p27-ord-b', 'Zqp27 Order Beta', null, true),
  ('a2700000-0000-4000-8000-000000000012', 'a2700000-0000-4000-8000-000000000001', 'tst-p27-ord-a', 'zqp27 order alpha', 'சோதனைப்பொருள்', false),
  ('a2700000-0000-4000-8000-000000000013', 'a2700000-0000-4000-8000-000000000001', 'tst-p27-kv', 'Zqp27 Kv', null, false),
  ('a2700000-0000-4000-8000-000000000014', 'a2700000-0000-4000-8000-000000000001', 'tst-p27-lit', 'Zqp27 Lit 5% Off', null, false),
  ('a2700000-0000-4000-8000-000000000015', 'a2700000-0000-4000-8000-000000000001', 'tst-p27-lit2', 'Zqp27 Lit 5X Off', null, false),
  ('a2700000-0000-4000-8000-000000000016', 'a2700000-0000-4000-8000-000000000001', 'tst-p27-lit3', 'Zqp27 Und_X', null, false),
  ('a2700000-0000-4000-8000-000000000017', 'a2700000-0000-4000-8000-000000000001', 'tst-p27-lit4', 'Zqp27 UndYX', null, false),
  ('a2700000-0000-4000-8000-000000000018', 'a2700000-0000-4000-8000-000000000001', 'tst-p27-lit5', 'Zqp27 Bk\Z', null, false),
  ('a2700000-0000-4000-8000-000000000019', 'a2700000-0000-4000-8000-000000000001', 'tst-p27-many', 'Zqp27 Many', null, false);
-- "Order" products: Beta (active) and alpha (inactive, Tamil name). Threshold 5 unless stated.
--   B-IN   on_hand 6, threshold 5 → in (threshold + 1)     sort 1
--   B-LOW  on_hand 5 → low (= threshold)                  sort 2
--   B-OUT  on_hand 0 → out                                sort 3 (inactive variant)
--   B-RSV  on_hand 8, reserved 3 → available 5 → low      sort 4
--   A-IN   on_hand 50 → in                                sort 2
--   A-OUT  on_hand 0 → out                                sort 1
--   A-ZERO on_hand 3, threshold 0, reserved 3 → available 0 → out   sort 3
insert into public.product_variants (id, product_id, sku, label, label_ta, price_paise, mrp_paise, low_stock_threshold, sort_order, is_active) values
  ('a2700000-0000-4000-8000-000000000101', 'a2700000-0000-4000-8000-000000000011', 'TST-P27-B-IN', 'B in', null, 100, 100, 5, 1, true),
  ('a2700000-0000-4000-8000-000000000102', 'a2700000-0000-4000-8000-000000000011', 'TST-P27-B-LOW', 'B low', null, 100, 100, 5, 2, true),
  ('a2700000-0000-4000-8000-000000000103', 'a2700000-0000-4000-8000-000000000011', 'TST-P27-B-OUT', 'B out', null, 100, 100, 5, 3, false),
  ('a2700000-0000-4000-8000-000000000104', 'a2700000-0000-4000-8000-000000000011', 'TST-P27-B-RSV', 'B reserved', null, 100, 100, 5, 4, true),
  ('a2700000-0000-4000-8000-000000000105', 'a2700000-0000-4000-8000-000000000012', 'TST-P27-A-IN', 'A in', 'அ', 100, 100, 5, 2, false),
  ('a2700000-0000-4000-8000-000000000106', 'a2700000-0000-4000-8000-000000000012', 'TST-P27-A-OUT', 'A out', null, 100, 100, 5, 1, false),
  ('a2700000-0000-4000-8000-000000000107', 'a2700000-0000-4000-8000-000000000012', 'TST-P27-A-ZERO', 'A zero', null, 100, 100, 0, 3, false),
  ('a2700000-0000-4000-8000-000000000111', 'a2700000-0000-4000-8000-000000000013', 'TST-P27-KV-1', 'Kv 1', null, 100, 100, 5, 1, false),
  ('a2700000-0000-4000-8000-000000000112', 'a2700000-0000-4000-8000-000000000013', 'TST-P27-KV-12', 'Kv 12', null, 100, 100, 5, 2, false),
  ('a2700000-0000-4000-8000-000000000121', 'a2700000-0000-4000-8000-000000000014', 'TST-P27-LIT-1', 'Lit', null, 100, 100, 5, 0, false),
  ('a2700000-0000-4000-8000-000000000122', 'a2700000-0000-4000-8000-000000000015', 'TST-P27-LIT-2', 'Lit', null, 100, 100, 5, 0, false),
  ('a2700000-0000-4000-8000-000000000123', 'a2700000-0000-4000-8000-000000000016', 'TST-P27-LIT-3', 'Lit', null, 100, 100, 5, 0, false),
  ('a2700000-0000-4000-8000-000000000124', 'a2700000-0000-4000-8000-000000000017', 'TST-P27-LIT-4', 'Lit', null, 100, 100, 5, 0, false),
  ('a2700000-0000-4000-8000-000000000125', 'a2700000-0000-4000-8000-000000000018', 'TST-P27-LIT-5', 'Lit', null, 100, 100, 5, 0, false);
insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise, sort_order)
  select 'a2700000-0000-4000-8000-000000000019', 'TST-P27-M-' || lpad(g::text, 2, '0'), 'Many ' || g, 100, 100, g
  from generate_series(1, 30) g;
select private.receive_stock_core('a2700000-0000-4000-8000-000000000101', 6, 'p27 stock', null, null);
select private.receive_stock_core('a2700000-0000-4000-8000-000000000102', 5, 'p27 stock', null, null);
select private.receive_stock_core('a2700000-0000-4000-8000-000000000104', 8, 'p27 stock', null, null);
select private.receive_stock_core('a2700000-0000-4000-8000-000000000105', 50, 'p27 stock', null, null);
select private.receive_stock_core('a2700000-0000-4000-8000-000000000107', 3, 'p27 stock', null, null);
select private.receive_stock_core('a2700000-0000-4000-8000-000000000111', 40, 'p27 stock', null, null);
select set_config('sannidhi.stock_write', 'on', true);
update public.inventory_levels set reserved = 3
 where variant_id in ('a2700000-0000-4000-8000-000000000104', 'a2700000-0000-4000-8000-000000000107');
select set_config('sannidhi.stock_write', 'off', true);

-- in-file helper: SKUs in returned order
create function tests.p27_skus(p_q text, p_stock public.stock_status default null, p_limit integer default 25, p_offset integer default 0)
returns text[] language sql as $$
  select coalesce(array_agg(r.sku), '{}'::text[])
  from (select x.sku from public.admin_stock_variants(p_q, p_stock, p_limit, p_offset) x) r
$$;
grant execute on function tests.p27_skus(text, public.stock_status, integer, integer) to authenticated;

-- ===== AC-26 per principal =====
select tests.as('p27-sa');
select is((select count(*)::int from public.admin_stock_variants('Zqp27 Order')), 7, 'AC-26 store_admin gets rows');
select tests.as('p27-io');
select is((select count(*)::int from public.admin_stock_variants('Zqp27 Order')), 7, 'AC-26 inventory_operator gets the same rows');
select tests.as('p27-fo');
select is((select count(*)::int from public.admin_stock_variants()), 0, 'AC-26 fulfilment_operator gets 0 rows');
select tests.as('p27-pc');
select is((select count(*)::int from public.admin_stock_variants()), 0, 'AC-26 priest_coordinator gets 0 rows');
select tests.as('p27-pr');
select is((select count(*)::int from public.admin_stock_variants()), 0, 'AC-26 prohithar gets 0 rows');
select tests.as('p27-customer');
select is((select count(*)::int from public.admin_stock_variants('Zqp27 Order')), 0, 'AC-26 a customer gets 0 rows (valid q)');
select is((select count(*)::int from public.admin_stock_variants(null, 'out_of_stock')), 0, 'AC-26 a customer gets 0 rows (stock filter)');
select tests.as('anon');
select throws_ok($$ select * from public.admin_stock_variants() $$, '42501', null, 'AC-26 anon has no EXECUTE (42501)');
select tests.as('service_role');
select throws_ok($$ select * from public.admin_stock_variants() $$, '42501', null, 'AC-26 service_role has no EXECUTE (42501)');

-- ===== AC-21 columns =====
select tests.as('p27-sa');
select is((select concat_ws('|', variant_id, sku, label, label_ta, variant_is_active::text, product_id, product_name, product_name_ta,
                            product_is_active::text, on_hand, reserved, available, low_stock_threshold, stock_status, total_count)
             from public.admin_stock_variants('TST-P27-A-IN')),
  'a2700000-0000-4000-8000-000000000105|TST-P27-A-IN|A in|அ|false|a2700000-0000-4000-8000-000000000012|zqp27 order alpha|சோதனைப்பொருள்|false|50|0|50|5|in_stock|1',
  'AC-21 row: SKU, labels, inactive variant of an inactive product, on hand / reserved / available, threshold, status, total');
select is((select concat_ws('|', on_hand, reserved, available, stock_status) from public.admin_stock_variants('TST-P27-B-RSV')),
  '8|3|5|low_stock', 'AC-39 reserved is counted: on hand 8, reserved 3 → available 5 = threshold → low');

-- ===== AC-39 status boundaries =====
select is((select string_agg(sku || '=' || stock_status, ',' order by sku) from public.admin_stock_variants('Zqp27 Order')),
  'TST-P27-A-IN=in_stock,TST-P27-A-OUT=out_of_stock,TST-P27-A-ZERO=out_of_stock,TST-P27-B-IN=in_stock,'
  || 'TST-P27-B-LOW=low_stock,TST-P27-B-OUT=out_of_stock,TST-P27-B-RSV=low_stock',
  'AC-39 available 0 → out (also when reserved = on hand), = threshold → low, threshold + 1 → in');

-- ===== AC-39 order =====
select is(tests.p27_skus('Zqp27 Order'),
  array['TST-P27-A-OUT', 'TST-P27-A-ZERO', 'TST-P27-B-OUT', 'TST-P27-B-LOW', 'TST-P27-B-RSV', 'TST-P27-A-IN', 'TST-P27-B-IN'],
  'AC-39 out, then low, then in; within a status lower(product name), then variant sort_order');
select is(tests.p27_skus('tst-p27-kv-1'), array['TST-P27-KV-1', 'TST-P27-KV-12'],
  'AC-39 exact SKU match (q in lower case) comes first, before an out-of-stock prefix match');
select is(tests.p27_skus('TST-P27-KV-1'), array['TST-P27-KV-1', 'TST-P27-KV-12'],
  'AC-39 exact SKU match (upper case) comes first');
select is(tests.p27_skus('  tst-p27-kv-1  '), array['TST-P27-KV-1', 'TST-P27-KV-12'],
  'AC-39 exact match is checked after trim');
select is(tests.p27_skus('TST-P27-KV'), array['TST-P27-KV-12', 'TST-P27-KV-1'],
  'AC-39 without an exact match the stock order applies (out before in)');

-- ===== AC-39 search =====
select is(tests.p27_skus('ZQP27 ORDER ALPHA'), array['TST-P27-A-OUT', 'TST-P27-A-ZERO', 'TST-P27-A-IN'],
  'AC-39 q is a case-insensitive product name substring');
select is(tests.p27_skus('சோதனைப்'), array['TST-P27-A-OUT', 'TST-P27-A-ZERO', 'TST-P27-A-IN'],
  'AC-39 q matches the product Tamil name');
select is(tests.p27_skus('tst-p27-b-'), array['TST-P27-B-OUT', 'TST-P27-B-LOW', 'TST-P27-B-RSV', 'TST-P27-B-IN'],
  'AC-39 q matches a SKU prefix in any case');
select is(tests.p27_skus('P27-B-IN'), '{}'::text[], 'AC-39 a SKU substring that is not a prefix does not match');
select is(tests.p27_skus('B reserved'), '{}'::text[], 'AC-39 the variant label is not searched');
select is(tests.p27_skus('5% Off'), array['TST-P27-LIT-1'], 'AC-39 % in q matches literally');
select is(tests.p27_skus('Und_X'), array['TST-P27-LIT-3'], 'AC-39 _ in q matches literally');
select is(tests.p27_skus('k\Z'), array['TST-P27-LIT-5'], 'AC-39 \ in q matches literally');

-- ===== C18 length rule =====
select is((select min(total_count)::int from public.admin_stock_variants(null)), (select count(*)::int from public.product_variants),
  'C18 q null = all variants (total_count = every variant)');
select is((select min(total_count)::int from public.admin_stock_variants('')), (select count(*)::int from public.product_variants),
  'C18 q empty = all variants');
select is((select min(total_count)::int from public.admin_stock_variants('   ')), (select count(*)::int from public.product_variants),
  'C18 q blank = all variants');
select lives_ok($$ select * from public.admin_stock_variants('zq') $$, 'C18 a 2-character q is accepted');
select lives_ok($$ select * from public.admin_stock_variants(repeat('z', 100)) $$, 'C18 a 100-character q is accepted');
select throws_ok($$ select * from public.admin_stock_variants('a') $$, '22023', 'INVALID_QUERY', 'C18 a 1-character q → 22023 INVALID_QUERY');
select throws_ok($$ select * from public.admin_stock_variants('  a  ') $$, '22023', 'INVALID_QUERY', 'C18 1 character after trim → 22023');
select throws_ok($$ select * from public.admin_stock_variants(repeat('z', 101)) $$, '22023', 'INVALID_QUERY', 'C18 a 101-character q → 22023');
select tests.as('p27-customer');
select throws_ok($$ select * from public.admin_stock_variants('a') $$, '22023', 'INVALID_QUERY',
  'C18 a non-staff caller with an invalid q gets 22023 before the gate (accepted)');
select tests.as('p27-sa');

-- ===== AC-39 stock filter =====
select is(tests.p27_skus('Zqp27 Order', 'out_of_stock'), array['TST-P27-A-OUT', 'TST-P27-A-ZERO', 'TST-P27-B-OUT'],
  'AC-39 stock filter out_of_stock (inactive variants included)');
select is(tests.p27_skus('Zqp27 Order', 'low_stock'), array['TST-P27-B-LOW', 'TST-P27-B-RSV'], 'AC-39 stock filter low_stock');
select is(tests.p27_skus('Zqp27 Order', 'in_stock'), array['TST-P27-A-IN', 'TST-P27-B-IN'], 'AC-39 stock filter in_stock');
select is((select min(total_count)::int from public.admin_stock_variants('Zqp27 Order', 'low_stock')), 2,
  'AC-39 total_count reflects the stock filter');

-- ===== paging =====
select is((select count(*)::int from public.admin_stock_variants('TST-P27-M-')), 25, 'AC-39 default limit 25');
select is((select min(total_count)::int || '/' || max(total_count)::int from public.admin_stock_variants('TST-P27-M-')), '30/30',
  'AC-39 total_count is the full match count on every row');
select is(tests.p27_skus('TST-P27-M-', null, 25, 25), array['TST-P27-M-26', 'TST-P27-M-27', 'TST-P27-M-28', 'TST-P27-M-29', 'TST-P27-M-30'],
  'AC-39 offset 25 returns the last 5 (same status and product: by variant sort_order)');
select is(tests.p27_skus('TST-P27-M-', null, 3, 0), array['TST-P27-M-01', 'TST-P27-M-02', 'TST-P27-M-03'],
  'AC-39 limit 3 returns the first 3');
select is((select count(*)::int from public.admin_stock_variants('TST-P27-M-', null, 0, 0)), 1, 'AC-39 limit 0 is clamped to 1');
select is((select count(*)::int from public.admin_stock_variants('TST-P27-M-', null, 1000, 0)), 30, 'AC-39 limit 1000 is clamped to 100');
select is((select count(*)::int from public.admin_stock_variants('TST-P27-M-', null, null, null)), 25, 'AC-39 null limit/offset → 25 from 0');
select is((select count(*)::int from public.admin_stock_variants('TST-P27-M-', null, 25, -4)), 25, 'AC-39 negative offset is treated as 0');
select is((select count(*)::int from public.admin_stock_variants('TST-P27-M-', null, 25, 99999)), 0, 'AC-39 offset beyond the end → 0 rows');

select * from finish();
rollback;
