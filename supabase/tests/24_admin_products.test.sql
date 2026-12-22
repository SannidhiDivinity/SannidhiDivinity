-- 03a step 4 · AC-5 admin product list (C6 order lower(name), id; default 25, clamp 1…100; offset clamp; total_count;
-- search on name / Tamil name / slug substring or SKU prefix, literal % _ \; C18 length rule via
-- private.admin_search_like: blank = no search, 2 and 100 chars accepted, 1 or > 100 chars after trim → 22023
-- INVALID_QUERY; filters: category incl. sub-categories, active, stock; stock status = best of active variants, else
-- of all variants; "No variants" (null status) excluded under a stock filter), AC-26 per principal (SA, IO rows;
-- FO, PC, PR, customer 0 rows; anon and service_role 42501), definer + search_path ''.
-- Contract (builder, spec Part A §4 sections 5a and 5 + privileges): public.admin_products(p_q text, p_category_id
-- uuid, p_active boolean, p_stock public.stock_status, p_limit integer, p_offset integer) returning the 17 columns
-- of §4; EXECUTE to authenticated only. private.admin_search_like(text): invoker, search_path '', no API grant.
-- Own rows only (ids a2400000-…, slugs tst-p24-…, SKUs TST-P24-…); every list query is scoped to an own category,
-- so the file passes with or without seed.sql. Stock is set through private.receive_stock_core (postgres).
begin;
create extension if not exists pgtap with schema extensions;
select plan(61);

select tests.create_user('p24-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p24-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p24-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p24-pc', array['priest_coordinator']::public.staff_role[]);
select tests.create_user('p24-pr', array['prohithar']::public.staff_role[]);
select tests.create_user('p24-customer');

-- ===== objects =====
select has_function('public', 'admin_products', array['text', 'uuid', 'boolean', 'stock_status', 'integer', 'integer'],
  'AC-5 public.admin_products(text, uuid, boolean, stock_status, integer, integer) exists');
select ok(coalesce((select p.prosecdef and 'search_path=""' = any(p.proconfig) from pg_proc p
                     join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = 'admin_products'), false),
  'AC-26 admin_products is SECURITY DEFINER with search_path = ''''');
select has_function('private', 'admin_search_like', array['text'], 'C18 private.admin_search_like(text) exists');
select ok(coalesce((select not p.prosecdef and 'search_path=""' = any(p.proconfig) from pg_proc p
                     join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'private' and p.proname = 'admin_search_like'), false),
  'C18 private.admin_search_like is SECURITY INVOKER with search_path = ''''');
select ok(coalesce((select not has_function_privilege('anon', p.oid, 'EXECUTE')
                       and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                       and not has_function_privilege('service_role', p.oid, 'EXECUTE')
                     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'private' and p.proname = 'admin_search_like'), false),
  'C18/AC-30 no API role can EXECUTE private.admin_search_like');

-- ===== fixtures (postgres) =====
-- T (top, active) ⊃ K (child, active); X (top, inactive) ⊃ Y (child, active); L (top, inactive, 30 products)
insert into public.categories (id, parent_id, slug, name, is_active) values
  ('a2400000-0000-4000-8000-000000000001', null, 'tst-p24-top', 'P24 Top', true),
  ('a2400000-0000-4000-8000-000000000003', null, 'tst-p24-x', 'P24 Inactive top', false),
  ('a2400000-0000-4000-8000-000000000005', null, 'tst-p24-many', 'P24 Many', false);
insert into public.categories (id, parent_id, slug, name, is_active) values
  ('a2400000-0000-4000-8000-000000000002', 'a2400000-0000-4000-8000-000000000001', 'tst-p24-kid', 'P24 Kid', true),
  ('a2400000-0000-4000-8000-000000000004', 'a2400000-0000-4000-8000-000000000003', 'tst-p24-y', 'P24 Child of inactive', true);
insert into public.products (id, category_id, slug, name, name_ta, is_active) values
  ('a2400000-0000-4000-8000-000000000031', 'a2400000-0000-4000-8000-000000000001', 'tst-p24-alpha', 'Alpha Lamp', 'அகல் விளக்கு', true),
  ('a2400000-0000-4000-8000-000000000032', 'a2400000-0000-4000-8000-000000000001', 'tst-p24-alpha-lc', 'alpha lamp', null, false),
  ('a2400000-0000-4000-8000-000000000033', 'a2400000-0000-4000-8000-000000000002', 'tst-p24-beta', 'beta bell', null, true),
  ('a2400000-0000-4000-8000-000000000034', 'a2400000-0000-4000-8000-000000000001', 'tst-p24-bravo', 'Bravo', null, false),
  ('a2400000-0000-4000-8000-000000000035', 'a2400000-0000-4000-8000-000000000001', 'tst-p24-pct', 'Ghee 100% Pure', null, false),
  ('a2400000-0000-4000-8000-000000000036', 'a2400000-0000-4000-8000-000000000001', 'tst-p24-pct2', 'Ghee 1000 Pure', null, false),
  ('a2400000-0000-4000-8000-000000000037', 'a2400000-0000-4000-8000-000000000001', 'tst-p24-us', 'Oil_Lamp', null, false),
  ('a2400000-0000-4000-8000-000000000038', 'a2400000-0000-4000-8000-000000000001', 'tst-p24-us2', 'OilXLamp', null, false),
  ('a2400000-0000-4000-8000-000000000039', 'a2400000-0000-4000-8000-000000000001', 'tst-p24-bs', 'Back\slash', null, false),
  ('a2400000-0000-4000-8000-00000000003a', 'a2400000-0000-4000-8000-000000000001', 'tst-p24-mango', 'Mango', 'மாம்பழம்', true),
  ('a2400000-0000-4000-8000-00000000003b', 'a2400000-0000-4000-8000-000000000001', 'tst-p24-slugonly', 'Zeta', null, false),
  ('a2400000-0000-4000-8000-00000000003c', 'a2400000-0000-4000-8000-000000000001', 'tst-p24-zulu', 'Zulu Sku', null, false),
  ('a2400000-0000-4000-8000-000000000041', 'a2400000-0000-4000-8000-000000000003', 'tst-p24-hid', 'P24 Hidden top', null, true),
  ('a2400000-0000-4000-8000-000000000042', 'a2400000-0000-4000-8000-000000000004', 'tst-p24-hidkid', 'P24 Hidden child', null, true);
insert into public.products (category_id, slug, name)
  select 'a2400000-0000-4000-8000-000000000005', 'tst-p24-many-' || lpad(g::text, 2, '0'), 'P24 Many ' || lpad(g::text, 2, '0')
  from generate_series(1, 30) g;
-- thresholds default 5: available ≤ 0 out, ≤ 5 low, else in
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a2400000-0000-4000-8000-000000000101', 'a2400000-0000-4000-8000-000000000031', 'TST-P24-A1', 'In', 1000, 1000, true),
  ('a2400000-0000-4000-8000-000000000102', 'a2400000-0000-4000-8000-000000000031', 'TST-P24-A2', 'Low', 3000, 3000, true),
  ('a2400000-0000-4000-8000-000000000103', 'a2400000-0000-4000-8000-000000000031', 'TST-P24-A3', 'Off, out', 500, 500, false),
  ('a2400000-0000-4000-8000-000000000104', 'a2400000-0000-4000-8000-000000000033', 'TST-P24-B1', 'Out', 2000, 2000, true),
  ('a2400000-0000-4000-8000-000000000105', 'a2400000-0000-4000-8000-000000000034', 'TST-P24-C1', 'Off, in', 900, 900, false),
  ('a2400000-0000-4000-8000-000000000106', 'a2400000-0000-4000-8000-00000000003a', 'TST-P24-M1', 'Low', 700, 700, true),
  ('a2400000-0000-4000-8000-000000000107', 'a2400000-0000-4000-8000-00000000003a', 'TST-P24-M2', 'Off, in', 100, 100, false),
  ('a2400000-0000-4000-8000-000000000108', 'a2400000-0000-4000-8000-00000000003c', 'TST-P24-SKUX-1', 'Off, out', 100, 100, false),
  ('a2400000-0000-4000-8000-000000000109', 'a2400000-0000-4000-8000-000000000041', 'TST-P24-H1', 'In', 100, 100, true),
  ('a2400000-0000-4000-8000-000000000110', 'a2400000-0000-4000-8000-000000000042', 'TST-P24-H2', 'In', 100, 100, true);
select private.receive_stock_core('a2400000-0000-4000-8000-000000000101', 20, 'p24 stock', null, null);
select private.receive_stock_core('a2400000-0000-4000-8000-000000000102', 3, 'p24 stock', null, null);
select private.receive_stock_core('a2400000-0000-4000-8000-000000000105', 10, 'p24 stock', null, null);
select private.receive_stock_core('a2400000-0000-4000-8000-000000000106', 2, 'p24 stock', null, null);
select private.receive_stock_core('a2400000-0000-4000-8000-000000000107', 50, 'p24 stock', null, null);
select private.receive_stock_core('a2400000-0000-4000-8000-000000000109', 9, 'p24 stock', null, null);
select private.receive_stock_core('a2400000-0000-4000-8000-000000000110', 9, 'p24 stock', null, null);
insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order, is_active) values
  ('a2400000-0000-4000-8000-000000000031', 'products/a2400000-0000-4000-8000-000000000031/second.png', 'Second', 1200, 900, 20, true),
  ('a2400000-0000-4000-8000-000000000031', 'products/a2400000-0000-4000-8000-000000000031/first.png', 'First', 1200, 900, 10, true),
  ('a2400000-0000-4000-8000-000000000031', 'products/a2400000-0000-4000-8000-000000000031/hidden.png', 'Hidden', 1200, 900, 0, false);

-- in-file helper: ids of admin_products rows for a call, in returned order
create function tests.p24_ids(p_q text default null, p_category_id uuid default null, p_active boolean default null,
                              p_stock public.stock_status default null, p_limit integer default null, p_offset integer default null)
returns uuid[] language sql as $$
  select coalesce(array_agg(r.product_id), '{}'::uuid[])
  from (select x.product_id from public.admin_products(p_q, p_category_id, p_active, p_stock,
                                                       coalesce(p_limit, 25), coalesce(p_offset, 0)) x) r
$$;
grant execute on function tests.p24_ids(text, uuid, boolean, public.stock_status, integer, integer) to authenticated;

-- ===== AC-26 per principal =====
select tests.as('p24-sa');
select is((select count(*)::int from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000001')), 12,
  'AC-26 store_admin gets rows (12 products under P24 Top incl. its sub-category)');
select tests.as('p24-io');
select is((select count(*)::int from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000001')), 12,
  'AC-26 inventory_operator gets the same rows');
select tests.as('p24-fo');
select is((select count(*)::int from public.admin_products()), 0, 'AC-26 fulfilment_operator gets 0 rows');
select tests.as('p24-pc');
select is((select count(*)::int from public.admin_products()), 0, 'AC-26 priest_coordinator gets 0 rows');
select tests.as('p24-pr');
select is((select count(*)::int from public.admin_products()), 0, 'AC-26 prohithar gets 0 rows');
select tests.as('p24-customer');
select is((select count(*)::int from public.admin_products(p_q => 'Alpha')), 0, 'AC-26 a customer gets 0 rows (also with a valid q)');
select throws_ok($$ select * from public.admin_products(p_q => 'a') $$, '22023', 'INVALID_QUERY',
  'AC-26/C18 a non-staff caller with an invalid q gets 22023 before the gate (accepted, reveals no data)');
select tests.as('anon');
select throws_ok($$ select * from public.admin_products() $$, '42501', null, 'AC-26 anon has no EXECUTE (42501)');
select tests.as('service_role');
select throws_ok($$ select * from public.admin_products() $$, '42501', null, 'AC-26 service_role has no EXECUTE (42501)');

-- ===== AC-5 columns =====
select tests.as('p24-sa');
select is((select concat_ws('|', product_slug, product_name, product_name_ta, category_id, category_name, category_visible::text, is_active::text,
                            variant_count, active_variant_count, out_of_stock_variant_count, min_price_paise, max_price_paise,
                            stock_status, image_path, (updated_at is not null)::text, total_count)
             from public.admin_products(p_q => 'Alpha Lamp', p_category_id => 'a2400000-0000-4000-8000-000000000001')
            where product_id = 'a2400000-0000-4000-8000-000000000031'),
  'tst-p24-alpha|Alpha Lamp|அகல் விளக்கு|a2400000-0000-4000-8000-000000000001|P24 Top|true|true|3|2|0|1000|3000|in_stock|'
  || 'products/a2400000-0000-4000-8000-000000000031/first.png|true|2',
  'AC-5 row: names, category, visible, active, 3/2 variants, 0 out, active price range 1000–3000, best active status, first active image, total');
select is((select concat_ws('|', category_name, category_visible::text, variant_count, active_variant_count, out_of_stock_variant_count,
                            min_price_paise, max_price_paise, stock_status)
             from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000001')
            where product_id = 'a2400000-0000-4000-8000-000000000033'),
  'P24 Kid|true|1|1|1|2000|2000|out_of_stock', 'AC-5 a sub-category product: one active out-of-stock variant');
select is((select concat_ws('|', variant_count, active_variant_count, coalesce(min_price_paise::text, 'null'), stock_status)
             from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000001')
            where product_id = 'a2400000-0000-4000-8000-000000000034'),
  '1|0|null|in_stock', 'AC-5 no active variant: status from all variants (in stock), no active price range');
select is((select concat_ws('|', variant_count, active_variant_count, min_price_paise, max_price_paise, stock_status)
             from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000001')
            where product_id = 'a2400000-0000-4000-8000-00000000003a'),
  '2|1|700|700|low_stock', 'AC-5 best status among ACTIVE variants only (active low beats inactive in stock)');
select is((select concat_ws('|', variant_count, active_variant_count, coalesce(stock_status::text, 'null'),
                            coalesce(image_path, 'null'), coalesce(min_price_paise::text, 'null'))
             from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000001')
            where product_id = 'a2400000-0000-4000-8000-000000000032'),
  '0|0|null|null|null', 'AC-5 a product with no variants: counts 0, status null ("No variants"), no image, no price');
select is((select string_agg(product_slug || '=' || category_visible, ',' order by product_slug)
             from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000003')),
  'tst-p24-hid=false,tst-p24-hidkid=false',
  'AC-5 category_visible false for an inactive category and for an active child of an inactive parent');

-- ===== C6 order lower(name), id =====
select is(tests.p24_ids(p_category_id => 'a2400000-0000-4000-8000-000000000001'),
  (select array_agg(p.id order by lower(p.name), p.id) from public.products p
    where p.category_id in ('a2400000-0000-4000-8000-000000000001', 'a2400000-0000-4000-8000-000000000002')),
  'C6 rows are ordered by lower(name), id');
select ok((select array_position(tests.p24_ids(p_category_id => 'a2400000-0000-4000-8000-000000000001'), 'a2400000-0000-4000-8000-000000000031')
                < array_position(tests.p24_ids(p_category_id => 'a2400000-0000-4000-8000-000000000001'), 'a2400000-0000-4000-8000-000000000032')),
  'C6 "Alpha Lamp" and "alpha lamp" (same lower name) are ordered by id');
select ok((select array_position(tests.p24_ids(p_category_id => 'a2400000-0000-4000-8000-000000000001'), 'a2400000-0000-4000-8000-000000000033')
                < array_position(tests.p24_ids(p_category_id => 'a2400000-0000-4000-8000-000000000001'), 'a2400000-0000-4000-8000-000000000034')),
  'C6 case-insensitive: "beta bell" sorts before "Bravo"');

-- ===== paging: default 25, clamp 1…100, offset clamp 0…10000, total_count =====
select is((select count(*)::int from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000005')), 25,
  'C6 default p_limit is 25');
select is((select min(total_count)::int || '/' || max(total_count)::int from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000005')),
  '30/30', 'AC-5 total_count is the full match count on every row');
select is((select array_agg(product_name order by product_name) from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000005', p_offset => 25)),
  array['P24 Many 26', 'P24 Many 27', 'P24 Many 28', 'P24 Many 29', 'P24 Many 30'], 'AC-5 offset 25 returns the last 5 in order');
select is((select count(*)::int from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000005', p_limit => 0)), 1,
  'AC-5 p_limit 0 is clamped to 1');
select is((select count(*)::int from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000005', p_limit => -5)), 1,
  'AC-5 negative p_limit is clamped to 1');
select is((select count(*)::int from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000005', p_limit => 1000)), 30,
  'AC-5 p_limit 1000 is clamped to 100 (all 30 returned)');
select is((select count(*)::int from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000005', p_limit => null)), 25,
  'AC-5 p_limit null → 25');
select is((select count(*)::int from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000005', p_offset => -3)), 25,
  'AC-5 negative offset is treated as 0');
select is((select count(*)::int from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000005', p_offset => 99999)), 0,
  'AC-5 offset beyond the end returns 0 rows');
select is(tests.p24_ids(p_category_id => 'a2400000-0000-4000-8000-000000000005', p_limit => 3),
  (select (array_agg(p.id order by lower(p.name), p.id))[1:3] from public.products p
    where p.category_id = 'a2400000-0000-4000-8000-000000000005'),
  'AC-5 p_limit 3 returns the first 3 by name');

-- ===== C18 search length =====
select is((select count(*)::int from public.admin_products(p_q => null, p_category_id => 'a2400000-0000-4000-8000-000000000001')), 12,
  'C18 q null = no search');
select is((select count(*)::int from public.admin_products(p_q => '', p_category_id => 'a2400000-0000-4000-8000-000000000001')), 12,
  'C18 q empty = no search');
select is((select count(*)::int from public.admin_products(p_q => '   ', p_category_id => 'a2400000-0000-4000-8000-000000000001')), 12,
  'C18 q blank = no search');
select lives_ok($$ select * from public.admin_products(p_q => 'zq') $$, 'C18 a 2-character q is accepted');
select lives_ok($$ select * from public.admin_products(p_q => repeat('z', 100)) $$, 'C18 a 100-character q is accepted');
select lives_ok($$ select * from public.admin_products(p_q => '  ' || repeat('z', 100) || '  ') $$, 'C18 length is counted after trim (100 + spaces)');
select throws_ok($$ select * from public.admin_products(p_q => 'a') $$, '22023', 'INVALID_QUERY', 'C18 a 1-character q → 22023 INVALID_QUERY');
select throws_ok($$ select * from public.admin_products(p_q => ' a ') $$, '22023', 'INVALID_QUERY', 'C18 1 character after trim → 22023');
select throws_ok($$ select * from public.admin_products(p_q => repeat('z', 101)) $$, '22023', 'INVALID_QUERY', 'C18 a 101-character q → 22023');

-- ===== AC-5 search =====
select is(tests.p24_ids(p_q => 'LAMP', p_category_id => 'a2400000-0000-4000-8000-000000000001'),
  array['a2400000-0000-4000-8000-000000000031', 'a2400000-0000-4000-8000-000000000032',
        'a2400000-0000-4000-8000-000000000037', 'a2400000-0000-4000-8000-000000000038']::uuid[],
  'AC-5 q is a case-insensitive name substring');
select is(tests.p24_ids(p_q => '  bell  ', p_category_id => 'a2400000-0000-4000-8000-000000000001'),
  array['a2400000-0000-4000-8000-000000000033']::uuid[], 'AC-5 q is trimmed');
select is(tests.p24_ids(p_q => '100%', p_category_id => 'a2400000-0000-4000-8000-000000000001'),
  array['a2400000-0000-4000-8000-000000000035']::uuid[], 'AC-5 % in q matches literally');
select is(tests.p24_ids(p_q => 'Oil_L', p_category_id => 'a2400000-0000-4000-8000-000000000001'),
  array['a2400000-0000-4000-8000-000000000037']::uuid[], 'AC-5 _ in q matches literally');
select is(tests.p24_ids(p_q => 'k\s', p_category_id => 'a2400000-0000-4000-8000-000000000001'),
  array['a2400000-0000-4000-8000-000000000039']::uuid[], 'AC-5 \ in q matches literally');
select is(tests.p24_ids(p_q => 'மாம்', p_category_id => 'a2400000-0000-4000-8000-000000000001'),
  array['a2400000-0000-4000-8000-00000000003a']::uuid[], 'AC-5 q matches the Tamil name');
select is(tests.p24_ids(p_q => 'SLUGONLY', p_category_id => 'a2400000-0000-4000-8000-000000000001'),
  array['a2400000-0000-4000-8000-00000000003b']::uuid[], 'AC-5 q matches the slug (case-insensitive)');
select is(tests.p24_ids(p_q => 'tst-p24-skux', p_category_id => 'a2400000-0000-4000-8000-000000000001'),
  array['a2400000-0000-4000-8000-00000000003c']::uuid[], 'AC-5 q matches a SKU prefix (any case), also of an inactive variant');
select is(tests.p24_ids(p_q => 'SKUX-1', p_category_id => 'a2400000-0000-4000-8000-000000000001'),
  '{}'::uuid[], 'AC-5 a SKU substring that is not a prefix does not match');
select is((select min(total_count)::int from public.admin_products(p_q => 'LAMP', p_category_id => 'a2400000-0000-4000-8000-000000000001')), 4,
  'AC-5 total_count counts the search matches');

-- ===== AC-5 filters =====
select is(tests.p24_ids(p_category_id => 'a2400000-0000-4000-8000-000000000002'),
  array['a2400000-0000-4000-8000-000000000033']::uuid[], 'AC-5 a sub-category filter returns only its products');
select is(tests.p24_ids(p_category_id => 'a2400000-0000-4000-8000-000000000001', p_active => true),
  array['a2400000-0000-4000-8000-000000000031', 'a2400000-0000-4000-8000-000000000033', 'a2400000-0000-4000-8000-00000000003a']::uuid[],
  'AC-5 active filter true');
select is((select count(*)::int from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000001', p_active => false)), 9,
  'AC-5 active filter false');
select is(tests.p24_ids(p_category_id => 'a2400000-0000-4000-8000-000000000001', p_stock => 'in_stock'),
  array['a2400000-0000-4000-8000-000000000031', 'a2400000-0000-4000-8000-000000000034']::uuid[], 'AC-5 stock filter in_stock');
select is(tests.p24_ids(p_category_id => 'a2400000-0000-4000-8000-000000000001', p_stock => 'low_stock'),
  array['a2400000-0000-4000-8000-00000000003a']::uuid[], 'AC-5 stock filter low_stock');
select is(tests.p24_ids(p_category_id => 'a2400000-0000-4000-8000-000000000001', p_stock => 'out_of_stock'),
  array['a2400000-0000-4000-8000-000000000033', 'a2400000-0000-4000-8000-00000000003c']::uuid[],
  'AC-5 stock filter out_of_stock (products without variants are left out)');
select is((select min(total_count)::int from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000001', p_stock => 'out_of_stock')), 2,
  'AC-5 total_count reflects the stock filter');
select is(tests.p24_ids(p_q => 'lamp', p_category_id => 'a2400000-0000-4000-8000-000000000001', p_active => true, p_stock => 'in_stock'),
  array['a2400000-0000-4000-8000-000000000031']::uuid[], 'AC-5 filters combine with search');

-- RLS-independent: definer reads see rows the caller's RLS would show anyway; nothing leaks to a customer via any filter
select tests.as('p24-customer');
select is((select count(*)::int from public.admin_products(p_category_id => 'a2400000-0000-4000-8000-000000000001', p_stock => 'in_stock')), 0,
  'AC-26 a customer gets 0 rows with filters too');

select * from finish();
rollback;
