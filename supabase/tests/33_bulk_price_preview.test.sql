-- 03b step 6 · bulk price helpers (private.bulk_price_check_rule / bulk_price_new / bulk_price_row_error) and
-- public.bulk_price_preview(p_q, p_category_id, p_active, p_mode, p_value, p_apply_to_mrp) → (variant_id, sku, label,
-- product_id, product_name, variant_is_active, old_price_paise, new_price_paise, old_mrp_paise, new_mrp_paise,
-- changed, error_code, total_count). Spec Part A §4 sections 5–6.
--   early gate: only store_admin (IO, FO, customer → 42501)
--   AC-17 no rule = selection read (new = old, changed false, error null, same 500 cap); value or MRP tick without
--         a mode → INVALID_PRICE_RULE; category includes its sub-categories; p_active three ways; q through
--         private.admin_search_like (blank → all, 1 / 101 chars → 22023, SKU prefix, English and Tamil name
--         substring, % _ \ literal); order lower(product name), sort_order, id; 500 ok, 501 → BULK_TOO_MANY with
--         DETAIL {count 501, max 500}; preview writes nothing
--   AC-18 the five spec examples, halves up (never banker's rounding), 0.1 % on ₹1 = no change, rule limits,
--         bulk_price_new immutable and free of floating point
--   AC-19 MRP unchanged unless ticked; ticked → same rule and rounding; set + tick → INVALID_PRICE_RULE
--   AC-20 PRICE_NOT_POSITIVE, PRICE_TOO_HIGH, MRP_TOO_HIGH, PRICE_ABOVE_MRP and their precedence; with the MRP tick
--         rounding never puts price above MRP (200-pair property check)
-- Red first: fails on `function public.bulk_price_preview(...) does not exist` / missing private helpers.
-- Negative control (run once by the tester, not committed): bulk_price_new using round(x::float8) (rint, half to
-- even) or trunc turns the AC-18 rounding cases red.
-- Own rows only (ids a3300000-…, slugs tst-p33-…, SKUs TST-P33-…); passes with or without seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(83);

select tests.create_user('p33-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p33-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p33-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p33-customer');

-- ===== fixtures (postgres) =====
-- C (parent) ⊃ CS (sub-category); C500 holds a generated selection of exactly 500, then 501
insert into public.categories (id, parent_id, slug, name, is_active) values
  ('a3300000-0000-4000-8000-000000000001', null, 'tst-p33-cat', 'P33 Category', false),
  ('a3300000-0000-4000-8000-000000000002', 'a3300000-0000-4000-8000-000000000001', 'tst-p33-sub', 'P33 Sub', false),
  ('a3300000-0000-4000-8000-000000000003', null, 'tst-p33-big', 'P33 Big', false),
  ('a3300000-0000-4000-8000-000000000004', null, 'tst-p33-edge', 'P33 Edge', false);
insert into public.products (id, category_id, slug, name, name_ta, is_active) values
  ('a3300000-0000-4000-8000-000000000011', 'a3300000-0000-4000-8000-000000000001', 'tst-p33-lamp', 'P33 lamp', 'பி33 விளக்கு', true),
  ('a3300000-0000-4000-8000-000000000012', 'a3300000-0000-4000-8000-000000000002', 'tst-p33-bell', 'P33 Bell', null, false),
  ('a3300000-0000-4000-8000-000000000013', 'a3300000-0000-4000-8000-000000000001', 'tst-p33-ghee', 'P33 Ghee 100% pure', null, true),
  ('a3300000-0000-4000-8000-000000000014', 'a3300000-0000-4000-8000-000000000001', 'tst-p33-oil', 'P33 Oil 1000ml', null, true),
  ('a3300000-0000-4000-8000-000000000015', 'a3300000-0000-4000-8000-000000000003', 'tst-p33-big', 'P33 Big', null, false),
  ('a3300000-0000-4000-8000-000000000016', 'a3300000-0000-4000-8000-000000000004', 'tst-p33-edge', 'P33 Edge', null, false);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, sort_order, is_active) values
  -- C: lamp (2), ghee (1), oil (1); CS: bell (2, one inactive)
  ('a3300000-0000-4000-8000-000000000021', 'a3300000-0000-4000-8000-000000000011', 'TST-P33-LAMP-2', 'Lamp large', 4950, 6000, 2, true),
  ('a3300000-0000-4000-8000-000000000022', 'a3300000-0000-4000-8000-000000000011', 'TST-P33-LAMP-1', 'Lamp small', 4500, 5000, 1, true),
  ('a3300000-0000-4000-8000-000000000023', 'a3300000-0000-4000-8000-000000000012', 'TST-P33-BELL-1', 'Bell', 12000, 15000, 1, true),
  ('a3300000-0000-4000-8000-000000000024', 'a3300000-0000-4000-8000-000000000012', 'TST-P33-BELL-2', 'Bell tiny', 100, 200, 2, false),
  ('a3300000-0000-4000-8000-000000000025', 'a3300000-0000-4000-8000-000000000013', 'TST-P33-GHEE', 'Ghee', 2500, 3000, 1, true),
  ('a3300000-0000-4000-8000-000000000026', 'a3300000-0000-4000-8000-000000000014', 'TST-P33-OIL', 'Oil', 5000, 5000, 1, true),
  -- Edge: one row per AC-20 code
  ('a3300000-0000-4000-8000-000000000031', 'a3300000-0000-4000-8000-000000000016', 'TST-P33-E-ONE', 'One rupee', 100, 100, 1, true),
  ('a3300000-0000-4000-8000-000000000032', 'a3300000-0000-4000-8000-000000000016', 'TST-P33-E-TOP', 'Near ceiling', 99999900, 100000000, 2, true),
  ('a3300000-0000-4000-8000-000000000033', 'a3300000-0000-4000-8000-000000000016', 'TST-P33-E-MRP', 'MRP near ceiling', 1000, 99999900, 3, true),
  ('a3300000-0000-4000-8000-000000000034', 'a3300000-0000-4000-8000-000000000016', 'TST-P33-E-EQ', 'Price = MRP', 5000, 5000, 4, true);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, sort_order, is_active)
select ('a3300000-0000-4000-8001-' || lpad(i::text, 12, '0'))::uuid, 'a3300000-0000-4000-8000-000000000015',
       'TST-P33-BIG-' || lpad(i::text, 3, '0'), 'Big ' || i, 1000, 1000, i, false
from generate_series(1, 500) i;

-- snapshot of every own variant and of audit_log, to prove previews write nothing
create temp table p33_before on commit drop as
  select (select md5(string_agg(pv::text, ',' order by pv.id)) from public.product_variants pv where pv.sku like 'TST-P33-%') as variants,
         (select count(*) from public.audit_log) as audit;
grant select on p33_before to authenticated;

-- ===== early gate =====
select tests.as('p33-io');
select throws_ok($$ select * from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000001', null, null, null, false) $$,
  '42501', null, 'AC-29 inventory_operator cannot preview bulk prices (42501)');
select tests.as('p33-fo');
select throws_ok($$ select * from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000001', null, null, null, false) $$,
  '42501', null, 'AC-29 fulfilment_operator cannot preview bulk prices (42501)');
select tests.as('p33-customer');
select throws_ok($$ select * from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000001', null, 'percent', 1000, false) $$,
  '42501', null, 'AC-29 a customer cannot preview bulk prices (42501)');

-- ===== AC-17 selection (no rule) =====
select tests.as('p33-sa');
select is((select array_agg(sku order by n) from (select sku, row_number() over () n
             from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000001', null, null, null, false)) s),
  array['TST-P33-BELL-1', 'TST-P33-BELL-2', 'TST-P33-GHEE', 'TST-P33-LAMP-1', 'TST-P33-LAMP-2', 'TST-P33-OIL'],
  'AC-17 category includes its sub-category; order lower(product name) (Bell, Ghee, lamp, Oil), then sort_order');
select is((select count(*)::int from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000001', null, null, null, false)
            where new_price_paise = old_price_paise and new_mrp_paise = old_mrp_paise and not changed and error_code is null), 6,
  'AC-17 no rule: new = old, changed false, error_code null on every row');
select is((select array_agg(distinct total_count) from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000001', null, null, null, false)),
  array[6::bigint], 'AC-17 total_count = the selection size');
select is((select v.sku || '|' || v.label || '|' || v.product_id || '|' || v.product_name || '|' || v.variant_is_active || '|'
                  || v.old_price_paise || '|' || v.old_mrp_paise
             from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000001', null, null, null, false) v
            where v.variant_id = 'a3300000-0000-4000-8000-000000000024'),
  'TST-P33-BELL-2|Bell tiny|a3300000-0000-4000-8000-000000000012|P33 Bell|false|100|200',
  'AC-17 row columns: SKU, label, product, variant active flag, old price and MRP');
select is((select count(*)::int from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000002', null, null, null, false)), 2,
  'AC-17 the sub-category alone has its own 2 variants');
select is((select count(*)::int from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000001', true, null, null, false)), 5,
  'AC-17 p_active true → active variants only');
select is((select array_agg(sku) from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000001', false, null, null, false)),
  array['TST-P33-BELL-2'], 'AC-17 p_active false → inactive variants only');
select throws_ok($$ select * from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000001', null, null, 1000, false) $$,
  'P0001', 'INVALID_PRICE_RULE', 'AC-17 a value without a mode → INVALID_PRICE_RULE');
select throws_ok($$ select * from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000001', null, null, null, true) $$,
  'P0001', 'INVALID_PRICE_RULE', 'AC-17 an MRP tick without a mode → INVALID_PRICE_RULE');
select throws_ok($$ select * from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000001', null, 'percent', null, false) $$,
  'P0001', 'INVALID_PRICE_RULE', 'AC-17 a mode without a value → INVALID_PRICE_RULE');

-- q (always combined with category C so seed rows never count)
select is((select count(*)::int from public.bulk_price_preview('   ', 'a3300000-0000-4000-8000-000000000001', null, null, null, false)), 6,
  'AC-17 a blank q means no search filter');
select throws_ok($$ select * from public.bulk_price_preview('a', null, null, null, null, false) $$,
  '22023', null, 'AC-17 a 1-character q → 22023');
select throws_ok($$ select * from public.bulk_price_preview(repeat('a', 101), null, null, null, null, false) $$,
  '22023', null, 'AC-17 a 101-character q → 22023');
select is((select array_agg(sku order by sku) from public.bulk_price_preview('tst-p33-lamp', null, null, null, null, false)),
  array['TST-P33-LAMP-1', 'TST-P33-LAMP-2'], 'AC-17 q matches a SKU prefix, case-insensitive');
select is((select array_agg(sku order by sku) from public.bulk_price_preview('33 LAM', 'a3300000-0000-4000-8000-000000000001', null, null, null, false)),
  array['TST-P33-LAMP-1', 'TST-P33-LAMP-2'], 'AC-17 q matches an English product-name substring, case-insensitive');
select is((select array_agg(sku order by sku) from public.bulk_price_preview('விளக்', 'a3300000-0000-4000-8000-000000000001', null, null, null, false)),
  array['TST-P33-LAMP-1', 'TST-P33-LAMP-2'], 'AC-17 q matches a Tamil product-name substring');
select is((select array_agg(sku) from public.bulk_price_preview('100%', 'a3300000-0000-4000-8000-000000000001', null, null, null, false)),
  array['TST-P33-GHEE'], 'AC-17 % in q is literal (does not also match "1000ml")');
select is((select count(*)::int from public.bulk_price_preview('Oil_1', 'a3300000-0000-4000-8000-000000000001', null, null, null, false)), 0,
  'AC-17 _ in q is literal');
select is((select count(*)::int from public.bulk_price_preview('Oil\ 1', 'a3300000-0000-4000-8000-000000000001', null, null, null, false)), 0,
  'AC-17 \ in q is literal');

-- 500 cap
select is((select count(*)::int from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000003', null, 'percent', 1000, false)), 500,
  'AC-17 exactly 500 matches are previewed');
select tests.as('postgres');
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, sort_order, is_active) values
  ('a3300000-0000-4000-8001-000000000501', 'a3300000-0000-4000-8000-000000000015', 'TST-P33-BIG-501', 'Big 501', 1000, 1000, 501, false);
create function tests.p33_err(p_sql text) returns text language plpgsql as $$
declare v_state text; v_msg text; v_detail text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail;
  return v_state || '|' || v_msg || '|' || coalesce(v_detail, '');
end $$;
grant execute on function tests.p33_err(text) to authenticated;
select tests.as('p33-sa');
select is(split_part(tests.p33_err($$ select * from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000003', null, 'percent', 1000, false) $$), '|', 2),
  'BULK_TOO_MANY', 'AC-17 501 matches → BULK_TOO_MANY (no rows)');
select is(nullif(split_part(tests.p33_err($$ select * from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000003', null, null, null, false) $$), '|', 3), '')::jsonb,
  '{"count": 501, "max": 500}'::jsonb, 'AC-17 the selection read has the same cap; DETAIL {count 501, max 500}');
select is((select count(*)::int from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-0000000000fe', null, null, null, false)), 0,
  'AC-17 0 matches → 0 rows');

-- ===== AC-18 rounding through the preview =====
select is((select new_price_paise from public.bulk_price_preview('tst-p33-lamp-2', null, null, 'percent', 1000, false)), 5400::bigint,
  'AC-18 ₹49.50 + 10 % = 54.45 → ₹54');
select is((select new_price_paise from public.bulk_price_preview('tst-p33-lamp-1', null, null, 'percent', 1000, false)), 5000::bigint,
  'AC-18 ₹45 + 10 % = 49.50 → ₹50 (halves up)');
select is((select new_price_paise from public.bulk_price_preview('tst-p33-lamp-2', null, null, 'amount', 1000, false)), 6000::bigint,
  'AC-18 ₹49.50 + ₹10 = 59.50 → ₹60');
select is((select new_price_paise from public.bulk_price_preview('tst-p33-bell-1', null, null, 'percent', -1500, false)), 10200::bigint,
  'AC-18 ₹120 − 15 % → ₹102');
select is((select new_price_paise from public.bulk_price_preview('tst-p33-lamp-2', null, null, 'set', 9900, false)), 9900::bigint,
  'AC-18 set ₹99 → ₹99');
select is((select new_price_paise from public.bulk_price_preview('tst-p33-ghee', null, null, 'percent', -1000, false)), 2300::bigint,
  'AC-18 ₹25 − 10 % = 22.50 → ₹23 (half up, not half to even)');
select is((select new_price_paise || '|' || changed from public.bulk_price_preview('tst-p33-bell-2', null, null, 'percent', 10, false)),
  '100|false', 'AC-18 0.1 % on ₹1 rounds back to ₹1: no change (changed false)');
select is((select new_price_paise || '|' || changed from public.bulk_price_preview('tst-p33-lamp-1', null, null, 'percent', 1000, false)),
  '5000|true', 'AC-18 a row whose price moves is changed');

-- private.bulk_price_new directly (postgres)
select tests.as('postgres');
select is(private.bulk_price_new(4950, 'percent', 1000), 5400::bigint, 'AC-18 bulk_price_new: 4950 +10 % → 5400');
select is(private.bulk_price_new(4500, 'percent', 1000), 5000::bigint, 'AC-18 bulk_price_new: 4500 +10 % → 5000');
select is(private.bulk_price_new(4950, 'amount', 1000), 6000::bigint, 'AC-18 bulk_price_new: 4950 + 1000 → 6000');
select is(private.bulk_price_new(12000, 'percent', -1500), 10200::bigint, 'AC-18 bulk_price_new: 12000 −15 % → 10200');
select is(private.bulk_price_new(777, 'set', 9900), 9900::bigint, 'AC-18 bulk_price_new: set 9900 → 9900');
select is(private.bulk_price_new(2500, 'percent', -1000), 2300::bigint, 'AC-18 bulk_price_new: 2250 paise exactly half → 2300');
select is(private.bulk_price_new(50, 'amount', 100), 200::bigint, 'AC-18 bulk_price_new: 150 paise exactly half → 200');
select is(private.bulk_price_new(100, 'percent', 10), 100::bigint, 'AC-18 bulk_price_new: 100 +0.1 % → 100');
select is((select provolatile::text from pg_proc where oid = 'private.bulk_price_new(bigint, text, bigint)'::regprocedure), 'i',
  'AC-18 bulk_price_new is immutable');
select ok(pg_get_functiondef('private.bulk_price_new(bigint, text, bigint)'::regprocedure) !~* '(float|double|real)',
  'AC-18 bulk_price_new uses no floating point');

-- rule limits (bulk_price_check_rule, through the preview)
select tests.as('p33-sa');
select lives_ok(format($$ select * from public.bulk_price_preview('tst-p33-bell-1', null, null, %L, %s, %L) $$, m, v, t),
  'AC-18 rule ' || m || ' ' || v || ' mrp ' || t || ' is accepted')
  from (values ('percent', 10000, false), ('percent', -9000, false), ('percent', 10, false), ('amount', 10000000, false),
               ('amount', -100, false), ('set', 100, false), ('set', 100000000, false)) r(m, v, t);
select throws_ok(format($$ select * from public.bulk_price_preview('tst-p33-bell-1', null, null, %L, %s, %L) $$, m, v, t),
  'P0001', 'INVALID_PRICE_RULE', 'AC-18 rule ' || m || ' ' || v || ' mrp ' || t || ' → INVALID_PRICE_RULE')
  from (values ('percent', 10010, false), ('percent', -9010, false), ('percent', 0, false), ('percent', 15, false),
               ('amount', 150, false), ('amount', 10000100, false), ('amount', 0, false), ('set', 100000100, false),
               ('set', 99, false), ('set', 9900, true), ('double', 1000, false)) r(m, v, t);

-- ===== AC-19 MRP =====
select is((select new_price_paise || '|' || new_mrp_paise from public.bulk_price_preview('tst-p33-lamp-2', null, null, 'percent', 1000, false)),
  '5400|6000', 'AC-19 MRP unchanged when not ticked');
select is((select new_price_paise || '|' || new_mrp_paise from public.bulk_price_preview('tst-p33-lamp-2', null, null, 'percent', 1000, true)),
  '5400|6600', 'AC-19 ticked: MRP takes the same rule and rounding (₹60 +10 % → ₹66)');
select is((select new_mrp_paise from public.bulk_price_preview('tst-p33-ghee', null, null, 'amount', -1000, true)), 2000::bigint,
  'AC-19 ticked with a ₹ change: MRP ₹30 − ₹10 → ₹20');

-- ===== AC-20 row rules =====
select is((select error_code from public.bulk_price_preview('tst-p33-e-one', null, null, 'percent', -9000, false)), 'PRICE_NOT_POSITIVE',
  'AC-20 ₹1 − 90 % → ₹0 → PRICE_NOT_POSITIVE');
select is((select error_code from public.bulk_price_preview('tst-p33-e-top', null, null, 'amount', 1000, true)), 'PRICE_TOO_HIGH',
  'AC-20 ₹9,99,999 + ₹10 → above ₹10,00,000 → PRICE_TOO_HIGH');
select is((select error_code || '|' || new_price_paise from public.bulk_price_preview('tst-p33-e-mrp', null, null, 'amount', 1000, true)),
  'MRP_TOO_HIGH|2000', 'AC-20 ticked: MRP crosses ₹10,00,000 while the price does not → MRP_TOO_HIGH');
select is((select error_code from public.bulk_price_preview('tst-p33-e-mrp', null, null, 'amount', 1000, false)), null,
  'AC-20 the same row without the tick is valid (MRP unchanged)');
select is((select error_code from public.bulk_price_preview('tst-p33-e-eq', null, null, 'percent', 1000, false)), 'PRICE_ABOVE_MRP',
  'AC-20 not ticked, the rise passes the MRP → PRICE_ABOVE_MRP');
select is((select error_code from public.bulk_price_preview('tst-p33-e-eq', null, null, 'percent', 1000, true)), null,
  'AC-20 the same rise with the tick is valid');
select is((select count(*)::int from public.bulk_price_preview(null, 'a3300000-0000-4000-8000-000000000001', null, 'percent', 1000, false)
            where error_code is not null), 1, 'AC-20 a category preview marks only the invalid row (Oil, price = MRP)');
select tests.as('postgres');
select is(private.bulk_price_row_error(50, 40, false), 'PRICE_NOT_POSITIVE', 'AC-20 precedence: not positive before above-MRP');
select is(private.bulk_price_row_error(100000100, 100000200, true), 'PRICE_TOO_HIGH', 'AC-20 precedence: price too high before MRP too high');
select is(private.bulk_price_row_error(100000100, 1000, false), 'PRICE_TOO_HIGH', 'AC-20 precedence: price too high before above-MRP');
select is(private.bulk_price_row_error(200000, 100000100, true), 'MRP_TOO_HIGH', 'AC-20 MRP too high only counts when the MRP changes');
select is(private.bulk_price_row_error(200000, 100000100, false), null, 'AC-20 an unchanged MRP above the ceiling is not an error');
select is(private.bulk_price_row_error(2000, 1000, true), 'PRICE_ABOVE_MRP', 'AC-20 price above MRP');
select is(private.bulk_price_row_error(100, 100, false), null, 'AC-20 ₹1 at MRP ₹1 is valid');
select is((select count(*)::int
             from generate_series(1, 200) g
             cross join lateral (select 100 + (g * 7919) % 5000000 as p) a
             cross join lateral (select a.p + (g * 104729) % 300000 as m) b
             cross join (values ('percent', -9000), ('percent', -1500), ('percent', 10), ('percent', 1250), ('percent', 3330),
                                ('percent', 10000), ('amount', -100), ('amount', 1000), ('amount', 10000000)) r(mode, val)
            where private.bulk_price_new(a.p, r.mode, r.val) > private.bulk_price_new(b.m, r.mode, r.val)), 0,
  'AC-20 property: with the MRP tick, rounding never puts the new price above the new MRP (200 pairs × 9 rules)');
select is((select provolatile::text from pg_proc where oid = 'private.bulk_price_check_rule(text, bigint, boolean)'::regprocedure), 'i',
  'AC-18 bulk_price_check_rule is immutable');

-- ===== AC-17 preview writes nothing =====
select is((select md5(string_agg(pv::text, ',' order by pv.id)) from public.product_variants pv where pv.sku like 'TST-P33-%' and pv.sku <> 'TST-P33-BIG-501'),
  (select variants from p33_before), 'AC-17 previews changed no variant row (prices, MRP, updated_at, updated_by)');
select is((select count(*) from public.audit_log), (select audit from p33_before) + 1,
  'AC-17 previews wrote no audit entry (only the created entry of the 501st fixture variant)');

select * from finish();
rollback;
