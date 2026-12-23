-- 04a step 4 · price core: private.kit_price, kit_check_pricing / kit_tiers_pricing_shape, kit_price_check,
-- kit_tier_quotes (price, totals, discount_bp, price check), kit_tier_allocation. Spec Part A §4.2 section 3.
--   AC-6  every Part A example on private.kit_price: rounded ONCE to whole rupees, halves up, never above the
--         items total (D3), never below 0; fixed returns the stored price; no float / double / real anywhere in
--         the money functions; the pricing shape is the same in the table CHECK and in kit_check_pricing
--         (KIT_PRICING_INVALID)
--   AC-13 price-check order: above_mrp_total, above_items_total, discount_over_limit, ok; exactly at the limit is
--         ok, one paise more discount is over; no included item → null; discount_bp signed (negative when the kit
--         costs more than its items, truncated integer maths); the limit is read from store_settings
--   AC-11 (core part) a draft quote equals the saved tier's quote
--   AC-36 allocation: Part A example ₹359 over ₹120 / ₹99 / ₹180 → 10 797 / 8 908 / 16 195 paise; ties go by line
--         order; optional extras are not allocated; property over 200 generated tiers (fixed and calculated):
--         shares sum to the price exactly and each share is within 1 paise of the exact proportion
-- Red first: fails on `function private.kit_price(...) does not exist` (nothing of 04a exists yet).
-- Negative control (run once by the tester, not committed): a kit_price that rounds half up WITHOUT the
-- "never above the items total" branch turns the ₹49.50 → ₹49 and ₹151.50 → ₹151 rows red.
-- Own rows only (ids a3800000-…, SKUs TST-P38-…); tiers are inserted inactive as postgres and never activated, so
-- the step-5 guards never fire. Never reads kit seed rows; passes with or without seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(102);

-- in-file helpers (rolled back)
create function tests.p38_err(p_sql text) returns text language plpgsql as $$
declare v_state text; v_con text; v_msg text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_con = constraint_name, v_msg = message_text;
  return v_state || ':' || coalesce(nullif(v_con, ''), v_msg);
end $$;
create function tests.p38_v(p_sku text) returns uuid language sql stable as $$
  select v.id from public.product_variants v where v.sku = p_sku $$;
-- one quote row as text: included|optional|items|mrp|price|saving|discount_bp|price_check|kits|status
create function tests.p38_quote(p_tier uuid) returns text language sql stable as $$
  select q.included_count || '|' || q.optional_count || '|' || q.items_total_paise || '|' || q.mrp_total_paise || '|'
         || q.price_paise || '|' || q.saving_paise || '|' || coalesce(q.discount_bp::text, 'null') || '|'
         || coalesce(q.price_check, 'null')
  from private.kit_tier_quotes(array[p_tier]) q $$;
create function tests.p38_alloc(p_tier uuid) returns text language sql stable as $$
  select string_agg(v.sku || ':' || a.share_paise, ',' order by c.sort_order, a.variant_id)
  from private.kit_tier_allocation(p_tier) a
  join public.kit_tier_components c on c.id = a.component_id
  join public.product_variants v on v.id = a.variant_id $$;

-- known limit for this file (rolled back): 15 %
update public.store_settings set kit_discount_warn_bp = 1500;

-- ===== objects: helpers exist, search_path pinned, volatility, never executable by an API role =====
select has_function('private', f, a, 'AC-6 private.' || f || ' exists')
  from (values ('kit_price', array['text', 'bigint', 'text', 'bigint', 'bigint']),
               ('kit_price_check', array['bigint', 'bigint', 'bigint', 'integer', 'integer']),
               ('kit_line_rank', array['boolean', 'integer', 'integer', 'integer']),
               ('kit_check_pricing', array['text', 'bigint', 'text', 'bigint']),
               ('kit_parse_lines', array['jsonb']),
               ('kit_tier_quotes', array['uuid[]', 'jsonb']),
               ('kit_tier_allocation', array['uuid'])) x(f, a);
select is((select string_agg(p.proname || '=' || p.provolatile::text || case when p.prosecdef then '+definer' else '' end, ','
                             order by p.proname)
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'private'
              and p.proname in ('kit_price', 'kit_price_check', 'kit_line_rank', 'kit_check_pricing', 'kit_parse_lines',
                                'kit_tier_quotes', 'kit_tier_allocation')),
  'kit_check_pricing=i,kit_line_rank=i,kit_parse_lines=i,kit_price=i,kit_price_check=i,kit_tier_allocation=s,kit_tier_quotes=s',
  'NFR-S2 the core helpers are not definer; pure maths immutable, quotes and allocation stable');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'private'
              and p.proname in ('kit_price', 'kit_price_check', 'kit_line_rank', 'kit_check_pricing', 'kit_parse_lines',
                                'kit_tier_quotes', 'kit_tier_allocation', 'kit_image_guard')
              and 'search_path=""' = any(coalesce(p.proconfig, '{}'))),
  8, 'NFR-S2 all 8 step-4 private helpers set search_path = ''''');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
                  unnest(array['anon', 'authenticated', 'service_role']) r
            where n.nspname = 'private' and p.proname like 'kit\_%' and has_function_privilege(r, p.oid, 'EXECUTE')),
  0, 'AC-31 no API role can execute any private kit_* helper');
select is((select string_agg(p.proname, ',' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'private' and p.proname in ('kit_price', 'kit_price_check', 'kit_tier_quotes', 'kit_tier_allocation')
              and pg_get_functiondef(p.oid) ~* '\m(float[48]?|double|real|numeric\s*\(|money)\M'),
  null, 'AC-6 kit_price, kit_price_check, kit_tier_quotes and kit_tier_allocation use no float, double, real or money type');

-- ===== AC-6 private.kit_price: every Part A / Part C example =====
select is(private.kit_price(m, f, dt, dv, items), want, 'AC-6 ' || d)
  from (values
    ('calculated', null::bigint, 'percent', 1000::bigint, 39900::bigint, 35900::bigint, '₹399 − 10 % = ₹359.10 → ₹359'),
    ('calculated', null, 'percent', 1000, 4500, 4100, '₹45 − 10 % = ₹40.50 → ₹41 (half up, still ≤ items)'),
    ('calculated', null, 'none', 0, 4950, 4900, 'items ₹49.50, no discount → ₹49, never ₹50 (D3)'),
    ('calculated', null, 'percent', 10, 4949, 4900, '₹49.49 − 0.1 % = ₹49.4405 → ₹49'),
    ('calculated', null, 'amount', 10000, 51900, 41900, '₹519 − ₹100 → ₹419'),
    ('calculated', null, 'amount', 5000, 4000, 0, '₹40 − ₹50 → ₹0 (below ₹0 counts as ₹0)'),
    ('calculated', null, 'amount', 4000, 4000, 0, '₹40 − ₹40 → ₹0'),
    ('calculated', null, 'none', 0, 15150, 15100, 'items ₹151.50, no discount → ₹151 (never above items)'),
    ('calculated', null, 'percent', 1000, 168500, 151700, '₹1 685 − 10 % = ₹1 516.50 → ₹1 517 (rounds up when that stays ≤ items)'),
    ('calculated', null, 'amount', 100, 5050, 5000, '₹50.50 − ₹1 = ₹49.50 → ₹50 (half up below items)'),
    ('calculated', null, 'none', 0, 4949, 4900, 'items ₹49.49, no discount → ₹49 (rounds down normally)'),
    ('calculated', null, 'none', 0, 40, 0, 'items ₹0.40, no discount → ₹0'),
    ('calculated', null, 'none', 0, 0, 0, 'no items → ₹0'),
    ('calculated', null, 'none', 0, 39900, 39900, 'whole-rupee items total, no discount → unchanged'),
    ('calculated', null, 'percent', 9000, 100, 0, '₹1 − 90 % = ₹0.10 → ₹0'),
    ('fixed', 49900::bigint, 'none', 0, 44800, 49900, 'fixed ₹499 ignores the items total (₹448)'),
    ('fixed', 100, 'none', 0, 0, 100, 'fixed ₹1 with no items → ₹1')) x(m, f, dt, dv, items, want, d);
select is(pg_typeof(private.kit_price('calculated', null, 'percent', 1000, 39900))::text, 'bigint', 'AC-6 kit_price returns bigint paise');

-- ===== AC-6 pricing shape: table CHECK and kit_check_pricing agree =====
insert into public.categories (id, slug, name, is_active) values
  ('a3800000-0000-4000-8000-000000000001', 'tst-p38-cat', 'P38 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a3800000-0000-4000-8000-000000000002', 'a3800000-0000-4000-8000-000000000001', 'tst-p38-prod', 'P38 Product', true);
insert into public.kits (id, slug, name) values
  ('a3800000-0000-4000-8000-000000000003', 'tst-p38-kit', 'P38 Kit'),
  ('a3800000-0000-4000-8000-000000000004', 'tst-p38-prop', 'P38 Property kit');
select is(tests.p38_err(format($$ insert into public.kit_tiers (kit_id, slug, name, pricing_mode, fixed_price_paise, discount_type, discount_value)
                                   values ('a3800000-0000-4000-8000-000000000003', 'bad-%s', 'Bad', %L, %s, %L, %s) $$,
                                n, m, coalesce(f::text, 'null'), dt, dv)),
  '23514:kit_tiers_pricing_shape', 'AC-6 CHECK refuses ' || d)
  from (values (1, 'fixed', 99::bigint, 'none', 0::bigint, 'fixed 99 paise'), (2, 'fixed', 150, 'none', 0, 'fixed ₹1.50 (not whole rupees)'),
               (3, 'fixed', 100000100, 'none', 0, 'fixed ₹10,00,001'), (4, 'fixed', null, 'none', 0, 'fixed without a price'),
               (5, 'fixed', 1000, 'percent', 1000, 'fixed with a discount'), (6, 'calculated', null, 'percent', 5, 'percent 5 bp'),
               (7, 'calculated', null, 'percent', 9010, 'percent 90.1 %'), (8, 'calculated', null, 'percent', 15, 'percent 0.15 % (two decimals)'),
               (9, 'calculated', null, 'amount', 150, 'amount ₹1.50'), (10, 'calculated', null, 'amount', 10000100, 'amount ₹1,00,001'),
               (11, 'calculated', null, 'amount', 0, 'amount ₹0'), (12, 'calculated', 1000, 'none', 0, 'calculated with a fixed price'),
               (13, 'calculated', null, 'none', 10, 'no discount with a value')) x(n, m, f, dt, dv, d);
select is(tests.p38_err(format($$ select private.kit_check_pricing(%L, %s, %L, %s) $$, m, coalesce(f::text, 'null'), dt, coalesce(dv::text, 'null'))),
  'P0001:KIT_PRICING_INVALID', 'AC-6 kit_check_pricing refuses ' || d)
  from (values ('fixed', 99::bigint, 'none', 0::bigint, 'fixed 99 paise'), ('fixed', 150, 'none', 0, 'fixed ₹1.50'),
               ('fixed', 100000100, 'none', 0, 'fixed ₹10,00,001'), ('fixed', null, 'none', 0, 'fixed without a price'),
               ('fixed', 1000, 'percent', 1000, 'fixed with a discount'), ('calculated', null, 'percent', 5, 'percent 5 bp'),
               ('calculated', null, 'percent', 9010, 'percent 90.1 %'), ('calculated', null, 'percent', 15, 'percent 0.15 %'),
               ('calculated', null, 'amount', 150, 'amount ₹1.50'), ('calculated', null, 'amount', 10000100, 'amount ₹1,00,001'),
               ('calculated', null, 'amount', 0, 'amount ₹0'), ('calculated', 1000, 'none', 0, 'calculated with a fixed price'),
               ('calculated', null, 'none', 10, 'no discount with a value'), ('calculated', null, 'bogus', 0, 'an unknown discount type'),
               ('free', null, 'none', 0, 'an unknown mode'), (null, null, 'none', 0, 'a null mode'),
               ('calculated', null, 'percent', null, 'a null discount value')) x(m, f, dt, dv, d);
select is(tests.p38_err(format($$ select private.kit_check_pricing(%L, %s, %L, %s) $$, m, coalesce(f::text, 'null'), dt, dv))
          || ' / ' ||
          tests.p38_err(format($$ insert into public.kit_tiers (kit_id, slug, name, pricing_mode, fixed_price_paise, discount_type, discount_value)
                                  values ('a3800000-0000-4000-8000-000000000003', 'ok-%s', 'Ok', %L, %s, %L, %s) $$,
                               n, m, coalesce(f::text, 'null'), dt, dv)),
  'no error / no error', 'AC-6 boundary accepted by both: ' || d)
  from (values (1, 'fixed', 100::bigint, 'none', 0::bigint, 'fixed ₹1'), (2, 'fixed', 100000000, 'none', 0, 'fixed ₹10,00,000'),
               (3, 'calculated', null, 'none', 0, 'calculated, no discount'), (4, 'calculated', null, 'percent', 10, 'percent 0.1 %'),
               (5, 'calculated', null, 'percent', 9000, 'percent 90 %'), (6, 'calculated', null, 'amount', 100, 'amount ₹1'),
               (7, 'calculated', null, 'amount', 10000000, 'amount ₹1,00,000')) x(n, m, f, dt, dv, d);

-- ===== AC-13 private.kit_price_check: order and the exact limit (integer maths) =====
select is(private.kit_price_check(p, i, m, inc, lim), want, 'AC-13 ' || d)
  from (values
    (20000::bigint, 10000::bigint, 15000::bigint, 1, 1500, 'above_mrp_total', 'above MRP AND above items → above_mrp_total (first match)'),
    (12000, 10000, 15000, 1, 1500, 'above_items_total', 'above items, within MRP → above_items_total'),
    (8500, 10000, 15000, 1, 1500, 'ok', 'discount exactly at the limit (15 %) → ok'),
    (8499, 10000, 15000, 1, 1500, 'discount_over_limit', 'one paise more discount than the limit → discount_over_limit'),
    (85, 100, 100, 1, 1500, 'ok', 'exact limit on tiny totals (15 × 10 000 = 1 500 × 100) → ok'),
    (84, 100, 100, 1, 1500, 'discount_over_limit', 'tiny totals one paise over → discount_over_limit'),
    (10000, 10000, 10000, 1, 1500, 'ok', 'price = items = MRP → ok'),
    (0, 10000, 10000, 1, 9000, 'discount_over_limit', 'price 0 is a 100 % discount → discount_over_limit'),
    (100, 100000000, 100000000, 1, 9000, 'discount_over_limit', '₹10,00,000 items, ₹1 price: no overflow'),
    (99900, 10000, 15000, 0, 1500, null, 'no included item → null even when the price is above MRP'),
    (0, 0, 0, 0, 1500, null, 'empty tier → null')) x(p, i, m, inc, lim, want, d);

-- ===== quote fixtures (postgres; tiers inactive, never activated here) =====
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a3800000-0000-4000-8000-000000000011', 'a3800000-0000-4000-8000-000000000002', 'TST-P38-E1', 'E1 ₹120', 12000, 15000, true),
  ('a3800000-0000-4000-8000-000000000012', 'a3800000-0000-4000-8000-000000000002', 'TST-P38-E2', 'E2 ₹99', 9900, 9900, true),
  ('a3800000-0000-4000-8000-000000000013', 'a3800000-0000-4000-8000-000000000002', 'TST-P38-E3', 'E3 ₹180', 18000, 20000, true),
  ('a3800000-0000-4000-8000-000000000014', 'a3800000-0000-4000-8000-000000000002', 'TST-P38-S', 'S ₹100', 10000, 15000, true),
  -- tie variants: T3 has the LARGEST id but is placed first in line order
  ('a3800000-0000-4000-8000-000000000031', 'a3800000-0000-4000-8000-000000000002', 'TST-P38-T1', 'T1 ₹1', 100, 100, true),
  ('a3800000-0000-4000-8000-000000000032', 'a3800000-0000-4000-8000-000000000002', 'TST-P38-T2', 'T2 ₹1', 100, 100, true),
  ('a3800000-0000-4000-8000-000000000033', 'a3800000-0000-4000-8000-000000000002', 'TST-P38-T3', 'T3 ₹1', 100, 100, true);
insert into public.kit_tiers (id, kit_id, slug, name, pricing_mode, fixed_price_paise, discount_type, discount_value) values
  ('a3800000-0000-4000-8000-000000000101', 'a3800000-0000-4000-8000-000000000003', 'calc-10', 'Calc 10 %', 'calculated', null, 'percent', 1000),
  ('a3800000-0000-4000-8000-000000000102', 'a3800000-0000-4000-8000-000000000003', 'fixed-359', 'Fixed 359', 'fixed', 35900, 'none', 0),
  ('a3800000-0000-4000-8000-000000000103', 'a3800000-0000-4000-8000-000000000003', 'fixed-85', 'Fixed 85', 'fixed', 8500, 'none', 0),
  ('a3800000-0000-4000-8000-000000000104', 'a3800000-0000-4000-8000-000000000003', 'fixed-84', 'Fixed 84', 'fixed', 8400, 'none', 0),
  ('a3800000-0000-4000-8000-000000000105', 'a3800000-0000-4000-8000-000000000003', 'fixed-120', 'Fixed 120', 'fixed', 12000, 'none', 0),
  ('a3800000-0000-4000-8000-000000000106', 'a3800000-0000-4000-8000-000000000003', 'fixed-160', 'Fixed 160', 'fixed', 16000, 'none', 0),
  ('a3800000-0000-4000-8000-000000000107', 'a3800000-0000-4000-8000-000000000003', 'extras-only', 'Extras only', 'fixed', 16000, 'none', 0),
  ('a3800000-0000-4000-8000-000000000108', 'a3800000-0000-4000-8000-000000000003', 'empty', 'Empty', 'calculated', null, 'none', 0),
  ('a3800000-0000-4000-8000-000000000109', 'a3800000-0000-4000-8000-000000000003', 'tie', 'Tie', 'fixed', 100, 'none', 0);
insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order) values
  ('a3800000-0000-4000-8000-000000000101', 'a3800000-0000-4000-8000-000000000011', 'included', 1, 10),
  ('a3800000-0000-4000-8000-000000000101', 'a3800000-0000-4000-8000-000000000012', 'included', 1, 20),
  ('a3800000-0000-4000-8000-000000000101', 'a3800000-0000-4000-8000-000000000013', 'included', 1, 30),
  ('a3800000-0000-4000-8000-000000000101', 'a3800000-0000-4000-8000-000000000011', 'optional', 2, 40),
  ('a3800000-0000-4000-8000-000000000102', 'a3800000-0000-4000-8000-000000000011', 'included', 1, 10),
  ('a3800000-0000-4000-8000-000000000102', 'a3800000-0000-4000-8000-000000000012', 'included', 1, 20),
  ('a3800000-0000-4000-8000-000000000102', 'a3800000-0000-4000-8000-000000000013', 'included', 1, 30),
  ('a3800000-0000-4000-8000-000000000103', 'a3800000-0000-4000-8000-000000000014', 'included', 1, 10),
  ('a3800000-0000-4000-8000-000000000104', 'a3800000-0000-4000-8000-000000000014', 'included', 1, 10),
  ('a3800000-0000-4000-8000-000000000105', 'a3800000-0000-4000-8000-000000000014', 'included', 1, 10),
  ('a3800000-0000-4000-8000-000000000106', 'a3800000-0000-4000-8000-000000000014', 'included', 1, 10),
  ('a3800000-0000-4000-8000-000000000107', 'a3800000-0000-4000-8000-000000000014', 'optional', 1, 10),
  ('a3800000-0000-4000-8000-000000000109', 'a3800000-0000-4000-8000-000000000033', 'included', 1, 10),
  ('a3800000-0000-4000-8000-000000000109', 'a3800000-0000-4000-8000-000000000031', 'included', 1, 20),
  ('a3800000-0000-4000-8000-000000000109', 'a3800000-0000-4000-8000-000000000032', 'included', 1, 30);

-- ===== AC-6 / AC-13 through private.kit_tier_quotes (inc|opt|items|mrp|price|saving|discount_bp|price_check) =====
select is(tests.p38_quote('a3800000-0000-4000-8000-000000000101'), '3|1|39900|44900|35900|4000|1002|ok',
  'AC-6 calculated −10 % over ₹399: price ₹359, saving ₹40, discount 1 002 bp (truncated), extras not in the totals');
select is(tests.p38_quote('a3800000-0000-4000-8000-000000000102'), '3|0|39900|44900|35900|4000|1002|ok',
  'AC-6 fixed ₹359 over the same items gives the same figures');
select is(tests.p38_quote('a3800000-0000-4000-8000-000000000103'), '1|0|10000|15000|8500|1500|1500|ok',
  'AC-13 fixed ₹85 on ₹100 items: discount exactly 1 500 bp = limit → ok');
select is(tests.p38_quote('a3800000-0000-4000-8000-000000000104'), '1|0|10000|15000|8400|1600|1600|discount_over_limit',
  'AC-13 fixed ₹84 on ₹100 items: 1 600 bp > 1 500 → discount_over_limit');
select is(tests.p38_quote('a3800000-0000-4000-8000-000000000105'), '1|0|10000|15000|12000|0|-2000|above_items_total',
  'AC-13 fixed ₹120 on ₹100 items (MRP ₹150): above_items_total, saving 0, discount_bp −2 000 (signed)');
select is(tests.p38_quote('a3800000-0000-4000-8000-000000000106'), '1|0|10000|15000|16000|0|-6000|above_mrp_total',
  'AC-13 fixed ₹160 above the ₹150 MRP total: above_mrp_total wins');
select is(tests.p38_quote('a3800000-0000-4000-8000-000000000107'), '0|1|0|0|16000|0|null|null',
  'AC-13 a tier with only an optional extra has no included item: totals 0, discount_bp null, price check null');
select is(tests.p38_quote('a3800000-0000-4000-8000-000000000108'), '0|0|0|0|0|0|null|null',
  'AC-13 an empty calculated tier: price 0, price check null (not priced yet)');
update public.store_settings set kit_discount_warn_bp = 1000;
select is(tests.p38_quote('a3800000-0000-4000-8000-000000000103'), '1|0|10000|15000|8500|1500|1500|discount_over_limit',
  'AC-13 the limit is read from store_settings: at 10 % the same ₹85 tier is discount_over_limit');
select is(tests.p38_quote('a3800000-0000-4000-8000-000000000101'), '3|1|39900|44900|35900|4000|1002|discount_over_limit',
  'AC-13 1 002 bp > 1 000 bp limit → discount_over_limit');
update public.store_settings set kit_discount_warn_bp = 1500;
select is((select count(*)::int from private.kit_tier_quotes(array['a3800000-0000-4000-8000-000000000103',
                                                                   'a3800000-0000-4000-8000-000000000104',
                                                                   'a3800000-0000-4000-8000-0000000001ff']::uuid[])),
  2, 'AC-13 one quote row per existing tier asked for (an unknown id gives no row)');
-- AC-11 core: a draft quote equals the stored quote for the same values
select is((select q.included_count || '|' || q.optional_count || '|' || q.items_total_paise || '|' || q.mrp_total_paise || '|'
                  || q.price_paise || '|' || q.saving_paise || '|' || q.discount_bp || '|' || q.price_check || '|'
                  || q.available_kits || '|' || q.stock_status
             from private.kit_tier_quotes(array['a3800000-0000-4000-8000-000000000101']::uuid[], jsonb_build_object(
               'pricing_mode', 'calculated', 'fixed_price_paise', null, 'discount_type', 'percent', 'discount_value', 1000,
               'lines', jsonb_build_array(
                 jsonb_build_object('variant_id', 'a3800000-0000-4000-8000-000000000011', 'role', 'included', 'quantity', 1),
                 jsonb_build_object('variant_id', 'a3800000-0000-4000-8000-000000000012', 'role', 'included', 'quantity', 1),
                 jsonb_build_object('variant_id', 'a3800000-0000-4000-8000-000000000013', 'role', 'included', 'quantity', 1),
                 jsonb_build_object('variant_id', 'a3800000-0000-4000-8000-000000000011', 'role', 'optional', 'quantity', 2)))) q),
  (select q.included_count || '|' || q.optional_count || '|' || q.items_total_paise || '|' || q.mrp_total_paise || '|'
          || q.price_paise || '|' || q.saving_paise || '|' || q.discount_bp || '|' || q.price_check || '|'
          || q.available_kits || '|' || q.stock_status
     from private.kit_tier_quotes(array['a3800000-0000-4000-8000-000000000101']::uuid[]) q),
  'AC-11 a draft with the stored values quotes exactly like the stored tier');
select is((select q.tier_id::text || '|' || q.price_paise
             from private.kit_tier_quotes(null, '{"pricing_mode": "calculated", "discount_type": "amount", "discount_value": 10000,
                                                  "lines": [{"variant_id": "a3800000-0000-4000-8000-000000000011", "role": "included", "quantity": 4}]}'::jsonb) q),
  '00000000-0000-0000-0000-000000000000|38000', 'AC-11 a draft without a tier id is keyed by the nil uuid (₹480 − ₹100 = ₹380)');

-- ===== AC-36 allocation =====
select is(tests.p38_alloc('a3800000-0000-4000-8000-000000000101'), 'TST-P38-E1:10797,TST-P38-E2:8908,TST-P38-E3:16195',
  'AC-36 Part A example: ₹359 over ₹120 / ₹99 / ₹180 → 10 797 / 8 908 / 16 195 paise (largest remainder)');
select is((select sum(share_paise)::bigint from private.kit_tier_allocation('a3800000-0000-4000-8000-000000000101')),
  35900::bigint, 'AC-36 the example shares sum to the price exactly');
select is((select count(*)::int from private.kit_tier_allocation('a3800000-0000-4000-8000-000000000101')), 3,
  'AC-36 optional extras are not allocated (3 included lines → 3 rows)');
select is((select string_agg(line_total_paise::text, ',' order by line_total_paise)
             from private.kit_tier_allocation('a3800000-0000-4000-8000-000000000101')),
  '9900,12000,18000', 'AC-36 line_total_paise = unit price × quantity');
select is(tests.p38_alloc('a3800000-0000-4000-8000-000000000102'), 'TST-P38-E1:10797,TST-P38-E2:8908,TST-P38-E3:16195',
  'AC-36 a fixed ₹359 tier allocates the same way');
select is(tests.p38_alloc('a3800000-0000-4000-8000-000000000109'), 'TST-P38-T3:34,TST-P38-T1:33,TST-P38-T2:33',
  'AC-36 ties (₹1 over three ₹1 lines) go to the first line in line order, not the smallest id');
select is((select count(*)::int from private.kit_tier_allocation('a3800000-0000-4000-8000-000000000107')), 0,
  'AC-36 a tier without included items has no allocation rows');

-- property: 200 generated tiers (¼ fixed, ¼ calculated none, ¼ percent, ¼ amount), 1–8 included lines of 12 variants
select setseed(0.38);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active)
select ('a3800000-0000-4000-8000-0000000002' || lpad(to_hex(i), 2, '0'))::uuid, 'a3800000-0000-4000-8000-000000000002',
       'TST-P38-P' || lpad(i::text, 2, '0'), 'P' || i, p, p + 500, true
from (select i, (100 + floor(random() * 99900))::bigint as p from generate_series(1, 12) i) x;
insert into public.kit_tiers (id, kit_id, slug, name, pricing_mode, fixed_price_paise, discount_type, discount_value)
select ('a3800000-0000-4000-8000-0000000' || lpad(to_hex(4096 + i), 5, '0'))::uuid, 'a3800000-0000-4000-8000-000000000004',
       'p-' || i, 'Prop ' || i,
       case when i % 4 = 0 then 'fixed' else 'calculated' end,
       case when i % 4 = 0 then (1 + floor(random() * 5000))::bigint * 100 end,
       case i % 4 when 2 then 'percent' when 3 then 'amount' else 'none' end,
       case i % 4 when 2 then (1 + floor(random() * 900))::bigint * 10 when 3 then (1 + floor(random() * 3000))::bigint * 100 else 0 end
from generate_series(1, 200) i;
insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order)
select ('a3800000-0000-4000-8000-0000000' || lpad(to_hex(4096 + i), 5, '0'))::uuid,
       ('a3800000-0000-4000-8000-0000000002' || lpad(to_hex(1 + (i + k * 5) % 12), 2, '0'))::uuid,
       'included', 1 + (i * (k + 3)) % 20, (k + 1) * 10
from generate_series(1, 200) i, generate_series(0, 7) k
where k < 1 + i % 8;
-- an optional extra on every third tier (must not take a share)
insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order)
select ('a3800000-0000-4000-8000-0000000' || lpad(to_hex(4096 + i), 5, '0'))::uuid,
       ('a3800000-0000-4000-8000-0000000002' || lpad(to_hex(1 + (i + 11 * 5) % 12), 2, '0'))::uuid, 'optional', 3, 900
from generate_series(1, 200) i where i % 3 = 0;
create temp table p38_alloc as
  select t.id as tier_id, q.price_paise as price, a.share_paise as share, a.line_total_paise::numeric as w,
         sum(a.line_total_paise) over (partition by t.id)::numeric as total
  from public.kit_tiers t
  join private.kit_tier_quotes(array(select id from public.kit_tiers where kit_id = 'a3800000-0000-4000-8000-000000000004')) q
    on q.tier_id = t.id
  cross join lateral private.kit_tier_allocation(t.id) a
  where t.kit_id = 'a3800000-0000-4000-8000-000000000004';
select is((select count(distinct tier_id)::int from p38_alloc), 200, 'AC-36 property: all 200 generated tiers have an allocation');
select is((select count(*)::int from p38_alloc),
  (select count(*)::int from public.kit_tier_components c join public.kit_tiers t on t.id = c.tier_id
    where t.kit_id = 'a3800000-0000-4000-8000-000000000004' and c.role = 'included'),
  'AC-36 property: one share per included line, none for optional extras');
select is((select count(*)::int from (select tier_id from p38_alloc group by tier_id, price having sum(share) <> price) x), 0,
  'AC-36 property: in every tier the shares sum to the price exactly');
select is((select count(*)::int from p38_alloc where abs(share * total - price * w) >= total or share < 0), 0,
  'AC-36 property: every share is within 1 paise of its exact proportion and never negative');
select ok((select count(distinct t.pricing_mode || t.discount_type) = 4 from public.kit_tiers t
            where t.kit_id = 'a3800000-0000-4000-8000-000000000004'),
  'AC-36 property covers fixed, calculated none, percent and amount tiers');

select * from finish();
rollback;
