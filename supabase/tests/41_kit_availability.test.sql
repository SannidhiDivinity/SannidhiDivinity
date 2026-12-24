-- 04a step 4 · kit availability and drift through private.kit_tier_quotes / private.kit_line_rank (as postgres).
-- Spec Part A §4.2 section 3, AC-14, AC-17, AC-18 (intent metric 2).
--   AC-17 per included line: sellable = variant active AND product active (category ignored, as reserve_stock);
--         kits possible = ⌊max(on_hand − reserved, 0) ÷ qty⌋ if sellable else 0; tier = minimum over included
--         lines; out_of_stock when 0, when no included item, when the price is under ₹1 or above the MRP total
--         (D2); else low_stock when any included item is within its own alert (available ≤ threshold); else
--         in_stock. Optional extras never change the tier; each extra's own status follows kit_line_rank for its qty
--   AC-18 the quote of EVERY tier in the database equals an independent direct query of the AC-17 rule (holds on
--         any seed), plus own rows for reserved stock, zero stock, inactive variant, inactive product, qty > 1 and
--         the same variant included and optional
--   AC-14 drift: a 03a single price edit and a 03b bulk_price_apply on a calculated tier's variant → the next
--         quote follows (₹399 −10 % → ₹359, then ₹409 −10 % → ₹368); a fixed tier keeps its price and drifts to
--         above_items_total, then (MRP drop) above_mrp_total + out_of_stock; product edits are never refused, even
--         on an active kit's active tier
-- Red first: fails on `function private.kit_line_rank(...) does not exist` (nothing of 04a exists yet).
-- Negative control (run once by the tester, not committed): a kit_tier_quotes that uses on_hand instead of
-- on_hand − reserved turns the "reserved stock counted" rows and the AC-18 comparison red.
-- Own rows only (ids a4100000-…, SKUs TST-P41-…, all in an INACTIVE category); rows built in FR-12 order (insert
-- inactive, lines, activate tier, set default, activate kit). The AC-18 comparison covers whatever tiers exist
-- (none, seed fixtures, or both), so it passes with or without seed.sql; no assertion names a seed row.
begin;
create extension if not exists pgtap with schema extensions;
select plan(45);

select tests.create_user('p41-sa', array['store_admin']::public.staff_role[]);

-- ===== in-file helpers (rolled back) =====
create function tests.p41_v(p_code text) returns uuid language sql stable security definer set search_path = '' as $$
  select v.id from public.product_variants v where v.sku = 'TST-P41-' || p_code $$;
create function tests.p41_t(n int) returns uuid language sql immutable as $$
  select ('a4100000-0000-4000-8000-0000000004' || lpad(n::text, 2, '0'))::uuid $$;
-- 'available_kits|stock_status' (and price|price_check with p_full)
create function tests.p41_q(p_tier uuid, p_full boolean default false) returns text
language sql stable security definer set search_path = '' as $$
  select case when p_full then q.price_paise || '|' || coalesce(q.price_check, 'null') || '|' else '' end
         || q.available_kits || '|' || q.stock_status
  from private.kit_tier_quotes(array[p_tier]) q $$;
create function tests.p41_add(p_tier uuid, p_code text, p_qty int, p_role text default 'included', p_sort int default 10)
returns void language sql as $$
  insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order)
  values (p_tier, tests.p41_v(p_code), p_role, p_qty, p_sort) $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ===== fixtures (postgres) =====
update public.store_settings set kit_discount_warn_bp = 1500;
insert into public.categories (id, slug, name, is_active) values
  ('a4100000-0000-4000-8000-000000000001', 'tst-p41-cat', 'P41 Hidden category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a4100000-0000-4000-8000-000000000011', 'a4100000-0000-4000-8000-000000000001', 'tst-p41-prod', 'P41 Product', true),
  ('a4100000-0000-4000-8000-000000000012', 'a4100000-0000-4000-8000-000000000001', 'tst-p41-off', 'P41 Inactive product', false);
-- code, product, price, MRP, threshold, active, opening stock
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, low_stock_threshold, is_active)
select ('a4100000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid,
       case when c = 'IP' then 'a4100000-0000-4000-8000-000000000012'::uuid else 'a4100000-0000-4000-8000-000000000011'::uuid end,
       'TST-P41-' || c, c, p, m, th, c <> 'IV'
from (values (1, 'A', 1000, 1200, 2), (2, 'B', 1000, 1200, 5), (3, 'Z', 1000, 1200, 5), (4, 'L', 1000, 1200, 5),
             (5, 'T', 1000, 1200, 5), (6, 'IV', 1000, 1200, 5), (7, 'IP', 1000, 1200, 5), (8, 'D', 39900, 50000, 2),
             (9, 'E', 10000, 20000, 2), (10, 'F', 45000, 50000, 2)) x(n, c, p, m, th);
select private.receive_stock_core(tests.p41_v(c), q, 'P41 opening stock', null, 'p41-open-' || c)
  from (values ('A', 10), ('B', 8), ('L', 3), ('T', 5), ('IV', 50), ('IP', 50), ('D', 20), ('E', 20), ('F', 20)) x(c, q);
select public.reserve_stock(jsonb_build_array(jsonb_build_object('variant_id', tests.p41_v('A'), 'quantity', 4)), 'order:P41-ORDER-1', 'p41-res-1');
insert into public.kits (id, slug, name) values
  ('a4100000-0000-4000-8000-000000000301', 'tst-p41-kit', 'P41 Kit'),
  ('a4100000-0000-4000-8000-000000000302', 'tst-p41-drift', 'P41 Drift kit');
insert into public.kit_tiers (id, kit_id, slug, name, pricing_mode, fixed_price_paise, discount_type, discount_value)
select tests.p41_t(n), 'a4100000-0000-4000-8000-000000000301', 't' || n, 'Tier ' || n, m, f, dt, dv
from (values (1, 'calculated', null::bigint, 'none', 0::bigint), (2, 'calculated', null, 'none', 0), (3, 'calculated', null, 'none', 0),
             (4, 'calculated', null, 'none', 0), (5, 'calculated', null, 'none', 0), (6, 'calculated', null, 'none', 0),
             (7, 'calculated', null, 'none', 0), (8, 'calculated', null, 'none', 0), (9, 'calculated', null, 'none', 0),
             (10, 'calculated', null, 'none', 0), (11, 'calculated', null, 'none', 0), (12, 'calculated', null, 'none', 0),
             (13, 'calculated', null, 'amount', 5000), (14, 'fixed', 1300, 'none', 0), (15, 'calculated', null, 'none', 0),
             (16, 'fixed', 1200, 'none', 0)) x(n, m, f, dt, dv);
select tests.p41_add(tests.p41_t(1), 'A', 2);
select tests.p41_add(tests.p41_t(2), 'B', 3);
select tests.p41_add(tests.p41_t(3), 'A', 1, 'included', 10), tests.p41_add(tests.p41_t(3), 'B', 3, 'included', 20);
select tests.p41_add(tests.p41_t(4), 'A', 1, 'included', 10), tests.p41_add(tests.p41_t(4), 'Z', 1, 'included', 20);
select tests.p41_add(tests.p41_t(5), 'A', 1, 'included', 10), tests.p41_add(tests.p41_t(5), 'L', 1, 'included', 20);
select tests.p41_add(tests.p41_t(6), 'T', 1);
select tests.p41_add(tests.p41_t(7), 'A', 7);
select tests.p41_add(tests.p41_t(8), 'IV', 1);
select tests.p41_add(tests.p41_t(9), 'IP', 1);
select tests.p41_add(tests.p41_t(10), 'A', 1, 'included', 10), tests.p41_add(tests.p41_t(10), 'Z', 1, 'optional', 20),
       tests.p41_add(tests.p41_t(10), 'L', 2, 'optional', 30), tests.p41_add(tests.p41_t(10), 'IV', 1, 'optional', 40);
select tests.p41_add(tests.p41_t(11), 'A', 2, 'included', 10), tests.p41_add(tests.p41_t(11), 'A', 5, 'optional', 20);
select tests.p41_add(tests.p41_t(12), 'Z', 1, 'optional');
select tests.p41_add(tests.p41_t(13), 'A', 1);
select tests.p41_add(tests.p41_t(14), 'A', 1);
select tests.p41_add(tests.p41_t(16), 'A', 1);

-- ===== objects =====
select has_function('private', 'kit_line_rank', array['boolean', 'integer', 'integer', 'integer'], 'AC-17 private.kit_line_rank exists');
select has_function('private', 'kit_tier_quotes', array['uuid[]', 'jsonb'], 'AC-17 private.kit_tier_quotes exists');

-- ===== AC-17 kit_line_rank (2 = cannot supply, 1 = in its own low-stock zone, 0 = fine) =====
select is(private.kit_line_rank(s, a, th, q), want, 'AC-17 kit_line_rank: ' || d)
  from (values (true, 6, 5, 1, 0, 'available above the alert → 0'), (true, 5, 5, 1, 1, 'available = alert → 1 (low)'),
               (true, 1, 0, 1, 0, 'alert 0, 1 available → 0'), (true, 0, 0, 1, 2, 'nothing available → 2'),
               (true, -3, 5, 1, 2, 'on hand − reserved below 0 → 2'), (true, 2, 5, 3, 2, 'fewer available than the quantity → 2'),
               (true, 3, 5, 3, 1, 'exactly the quantity, within the alert → 1'), (false, 100, 5, 1, 2, 'not sellable → 2 whatever the stock')) x(s, a, th, q, want, d);

-- ===== AC-17 tier status and availability (kits|status) =====
select is(tests.p41_q(tests.p41_t(1)), '3|in_stock', 'AC-17 reserved stock is counted: 10 on hand − 4 reserved = 6, qty 2 → 3 kits');
select is(tests.p41_q(tests.p41_t(2)), '2|in_stock', 'AC-17 qty 3 with 8 available → 2 kits (floor)');
select is(tests.p41_q(tests.p41_t(3)), '2|in_stock', 'AC-17 the tier is the minimum over its included lines (6 and 2 → 2)');
select is(tests.p41_q(tests.p41_t(4)), '0|out_of_stock', 'AC-17 one included item with zero stock → 0, out_of_stock');
select is(tests.p41_q(tests.p41_t(5)), '3|low_stock', 'AC-17 any included item within its own alert (3 ≤ 5) → low_stock');
select is(tests.p41_q(tests.p41_t(6)), '5|low_stock', 'AC-17 available exactly at the alert (5 = 5) → low_stock');
select is(tests.p41_q(tests.p41_t(7)), '0|out_of_stock', 'AC-17 quantity 7 with 6 available → 0, out_of_stock');
select is(tests.p41_q(tests.p41_t(8)), '0|out_of_stock', 'AC-17 an inactive variant (50 on hand) → 0, out_of_stock');
select is(tests.p41_q(tests.p41_t(9)), '0|out_of_stock', 'AC-17 a variant of an inactive product (50 on hand) → 0, out_of_stock');
select is(tests.p41_q(tests.p41_t(10)), '6|in_stock', 'AC-17 optional extras (out of stock, low, inactive) never change the tier');
select is(tests.p41_q(tests.p41_t(11)), '3|in_stock', 'AC-17 the same variant included (qty 2) and optional (qty 5): only the included line counts');
select is(tests.p41_q(tests.p41_t(12), true), '0|null|0|out_of_stock', 'AC-17 no included item → out_of_stock, 0, price check null');
select is(tests.p41_q(tests.p41_t(15), true), '0|null|0|out_of_stock', 'AC-17 an empty tier → out_of_stock, 0');
select is(tests.p41_q(tests.p41_t(13), true), '0|discount_over_limit|0|out_of_stock', 'AC-17 a price of ₹0 (₹10 − ₹50) → out_of_stock although stock exists');
select is(tests.p41_q(tests.p41_t(14), true), '1300|above_mrp_total|0|out_of_stock', 'AC-17 / D2 a fixed ₹13 above the ₹12 MRP total → out_of_stock, 0');
select is(tests.p41_q(tests.p41_t(16), true), '1200|above_items_total|6|in_stock', 'AC-17 / D2 control: fixed exactly at the MRP total stays sellable');
select is(string_agg(v.sku || '=' || private.kit_line_rank(v.is_active and p.is_active, il.on_hand - il.reserved, v.low_stock_threshold, c.quantity),
                     ',' order by c.sort_order),
  'TST-P41-Z=2,TST-P41-L=1,TST-P41-IV=2', 'AC-17 each optional extra has its own status for its quantity (Z out, L low, IV inactive out)')
  from public.kit_tier_components c join public.product_variants v on v.id = c.variant_id
  join public.products p on p.id = v.product_id join public.inventory_levels il on il.variant_id = v.id
 where c.tier_id = tests.p41_t(10) and c.role = 'optional';
select tests.as('postgres');
select public.reserve_stock(jsonb_build_array(jsonb_build_object('variant_id', tests.p41_v('A'), 'quantity', 2)), 'order:P41-ORDER-2', 'p41-res-2');
select is(tests.p41_q(tests.p41_t(1)), '2|in_stock', 'AC-17 a new reservation lowers the kits at once (4 available, qty 2 → 2)');
select is(tests.p41_q(tests.p41_t(10)), '4|in_stock', 'AC-17 4 available, alert 2 → still in_stock');
select public.reserve_stock(jsonb_build_array(jsonb_build_object('variant_id', tests.p41_v('A'), 'quantity', 2)), 'order:P41-ORDER-3', 'p41-res-3');
select is(tests.p41_q(tests.p41_t(10)), '2|low_stock', 'AC-17 2 available = alert 2 → low_stock');
update public.product_variants set is_active = false where id = tests.p41_v('B');
select is(tests.p41_q(tests.p41_t(2)), '0|out_of_stock', 'AC-17 deactivating an included variant makes the tier out_of_stock at once');
update public.product_variants set is_active = true where id = tests.p41_v('B');

-- ===== AC-18 every tier in the database equals an independent direct query of the rule =====
select results_eq(
  $$ select q.tier_id, q.price_paise, q.available_kits, q.stock_status::text
       from private.kit_tier_quotes(array(select t.id from public.kit_tiers t)) q order by q.tier_id $$,
  $$ with l as (
       select c.tier_id, c.quantity, v.price_paise, v.mrp_paise, v.low_stock_threshold as th,
              (v.is_active and p.is_active) as sellable, il.on_hand - il.reserved as avail
       from public.kit_tier_components c
       join public.product_variants v on v.id = c.variant_id
       join public.products p on p.id = v.product_id
       join public.inventory_levels il on il.variant_id = v.id
       where c.role = 'included'
     ), agg as (
       select t.id, t.pricing_mode, t.fixed_price_paise, t.discount_type, t.discount_value,
              count(l.tier_id) as inc, coalesce(sum(l.price_paise * l.quantity), 0) as items,
              coalesce(sum(l.mrp_paise * l.quantity), 0) as mrp,
              min(case when l.sellable then greatest(l.avail, 0) / l.quantity else 0 end) as kits,
              coalesce(bool_or(not l.sellable or l.avail < l.quantity), false) as short,
              coalesce(bool_or(l.avail <= l.th), false) as low
       from public.kit_tiers t left join l on l.tier_id = t.id
       group by t.id
     ), pr as (
       select a.*, case when a.pricing_mode = 'fixed' then a.fixed_price_paise
                        else (select case when x.b <= 0 then 0
                                          when round(x.b / 100) * 100 > a.items then floor(x.b / 100) * 100
                                          else round(x.b / 100) * 100 end
                              from (select a.items::numeric - case a.discount_type when 'percent' then a.items::numeric * a.discount_value / 10000
                                                                                   when 'amount' then a.discount_value::numeric else 0 end as b) x)
                   end::bigint as price
       from agg a
     )
     select pr.id, pr.price,
            (case when pr.inc = 0 or pr.price < 100 or pr.price > pr.mrp then 0 else pr.kits end)::integer,
            case when pr.inc = 0 or pr.price < 100 or pr.price > pr.mrp or pr.short then 'out_of_stock'
                 when pr.low then 'low_stock' else 'in_stock' end
     from pr order by pr.id $$,
  'AC-18 price, available kits and stock status of every tier equal a direct query of the AC-17 rule');
select is((select count(*)::int from private.kit_tier_quotes(array(select t.id from public.kit_tiers t))),
  (select count(*)::int from public.kit_tiers), 'AC-18 one quote row per tier in the database');

-- ===== AC-14 drift (active kit, built in FR-12 order) =====
insert into public.kit_tiers (id, kit_id, slug, name, pricing_mode, fixed_price_paise, discount_type, discount_value) values
  (tests.p41_t(31), 'a4100000-0000-4000-8000-000000000302', 'calc', 'Calculated', 'calculated', null, 'percent', 1000),
  (tests.p41_t(32), 'a4100000-0000-4000-8000-000000000302', 'bulk', 'Bulk', 'calculated', null, 'none', 0),
  (tests.p41_t(33), 'a4100000-0000-4000-8000-000000000302', 'fixed', 'Fixed', 'fixed', 40000, 'none', 0);
select tests.p41_add(tests.p41_t(31), 'D', 1), tests.p41_add(tests.p41_t(32), 'E', 1), tests.p41_add(tests.p41_t(33), 'F', 1);
update public.kit_tiers set is_active = true where id in (tests.p41_t(31), tests.p41_t(32), tests.p41_t(33));
update public.kits set default_tier_id = tests.p41_t(31) where id = 'a4100000-0000-4000-8000-000000000302';
update public.kits set is_active = true where id = 'a4100000-0000-4000-8000-000000000302';
select is(tests.p41_q(tests.p41_t(31), true), '35900|ok|20|in_stock', 'AC-14 calculated tier before: ₹399 − 10 % → ₹359');
select is(tests.p41_q(tests.p41_t(33), true), '40000|ok|20|in_stock', 'AC-14 fixed tier before: ₹400 on ₹450 items, ok');
select tests.as('p41-sa');
select is(tests.row_count(format($$ update public.product_variants set price_paise = 40900 where id = %L $$, tests.p41_v('D'))), 1,
  'AC-14 a 03a single price edit on a variant of an active kit is never refused');
select is(tests.p41_q(tests.p41_t(31), true), '36800|ok|20|in_stock', 'AC-14 the calculated tier follows at once: ₹409 − 10 % = ₹368.10 → ₹368');
select is((select count(*)::int from public.bulk_price_apply('percent', 1000, false, array[tests.p41_v('E')], array[10000::bigint], array[20000::bigint],
                                                              'b4100000-0000-4000-8000-000000000001') where changed), 1,
  'AC-14 a 03b bulk_price_apply (+10 %) on a recipe variant is never refused');
select is(tests.p41_q(tests.p41_t(32), true), '11000|ok|20|in_stock', 'AC-14 the calculated tier follows the bulk change (₹100 → ₹110)');
select is(tests.row_count(format($$ update public.product_variants set price_paise = 38000 where id = %L $$, tests.p41_v('F'))), 1,
  'AC-14 a price cut below a fixed tier''s price is never refused');
select is(tests.p41_q(tests.p41_t(33), true), '40000|above_items_total|20|in_stock', 'AC-14 the fixed tier keeps ₹400 and drifts to above_items_total (still sellable)');
select is(tests.row_count(format($$ update public.product_variants set price_paise = 35000, mrp_paise = 39000 where id = %L $$, tests.p41_v('F'))), 1,
  'AC-14 an MRP drop below a fixed tier''s price is never refused');
select is(tests.p41_q(tests.p41_t(33), true), '40000|above_mrp_total|0|out_of_stock', 'AC-14 / D2 the fixed tier is now above_mrp_total and out_of_stock (0 kits)');
select tests.as('postgres');
select is((select k.is_active || '|' || t.is_active from public.kits k join public.kit_tiers t on t.kit_id = k.id where t.id = tests.p41_t(33)),
  'true|true', 'AC-14 the drift deactivated nothing: kit and tier stay active (shown out of stock until fixed)');
select is((select count(*)::int from public.stock_ledger_drift() d where d.variant_id::text like 'a4100000-%'), 0,
  'AC-17 quotes and price edits never touch stock: ledger drift 0 for these variants');

select * from finish();
rollback;
