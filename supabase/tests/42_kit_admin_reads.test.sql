-- 04a step 6 · admin kit reads (spec Part A §4.2 §7; Part C §2.1 rows AC-11, AC-13 limit edit, AC-15, AC-16, AC-36).
--   AC-11 admin_kit_tier_preview: same core as saved tiers (preview of a saved tier's values = its admin_kit_tiers row;
--         property: 20 random drafts saved through save_kit_tier, preview == saved row field by field, and every refused
--         save is the one the preview predicts); writes nothing (audit, tiers, lines, updated_at); nil p_tier_id works;
--         unknown variant → VARIANT_UNAVAILABLE; bad pricing / lines refused; IO and customer 42501.
--   AC-13 store-wide discount limit edited by SA with the updated_at token (stale token → 0 rows), audited as
--         store_setting.updated {old, new} with source app; 9 / 9 010 / 15 bp → 23514; IO and customer update 0 rows;
--         a tier exactly at the limit is ok and becomes discount_over_limit when the limit drops.
--   AC-15 admin_kit_price_check: exactly the tiers whose status is neither ok nor null (set equality with a direct query
--         of private.kit_tier_quotes over every tier), inactive kits and tiers included with flags; order: active kit
--         and tier first, then above_mrp_total, above_items_total, discount_over_limit; p_status filter; limit/offset
--         clamps; total_count; limit_bp.
--   AC-16 admin_kit_usage: one row per (variant, tier line), both roles, inactive kits and tiers included, order;
--         IO / customer 0 rows.
--   AC-36 admin_kit_tier_lines.share_paise = private.kit_tier_allocation (₹359 over ₹120 / ₹99 / ₹180 → 10 797 / 8 908 /
--         16 195); optional lines have no share; shares sum to the price.
--   Also: admin_kits and admin_kit_tiers figures for the own kit (hand-computed from §4.2), admin_kit_variant_search.
-- Red first (today's repo): the users are created, then the first insert into public.kits fails with 42P01 (relation
-- does not exist) and the file errors before any assertion. Green with the §4.2 SQL.
-- Own rows only (ids a4200000-…, slugs tst-p42-…, SKUs TST-P42-…). Calls run through in-file helpers that switch
-- principal (tests.as) and always switch back to postgres.
begin;
create extension if not exists pgtap with schema extensions;
select plan(58);

select tests.create_user('p42-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p42-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p42-customer');

-- ===== own rows (postgres) =====
-- W2 ₹120, W4 ₹99, W3 ₹180 are the AC-36 example; W4 is in its own low-stock zone (4 left, alert 5); W5 is inactive.
insert into public.kits (id, slug, name, is_active) values
  ('a4200000-0000-4000-8000-000000000051', 'tst-p42-ka', 'P42 Kit A', false),
  ('a4200000-0000-4000-8000-000000000052', 'tst-p42-kb', 'P42 Kit B', false),
  ('a4200000-0000-4000-8000-000000000053', 'tst-p42-kp', 'P42 Kit P', false);
insert into public.categories (id, slug, name, is_active) values
  ('a4200000-0000-4000-8000-000000000001', 'tst-p42-cat', 'P42 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a4200000-0000-4000-8000-000000000011', 'a4200000-0000-4000-8000-000000000001', 'tst-p42-prod', 'P42 Product', true);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, low_stock_threshold, sort_order, is_active) values
  ('a4200000-0000-4000-8000-000000000021', 'a4200000-0000-4000-8000-000000000011', 'TST-P42-W1', 'W1', 39900, 45000, 5, 10, true),
  ('a4200000-0000-4000-8000-000000000022', 'a4200000-0000-4000-8000-000000000011', 'TST-P42-W2', 'W2', 12000, 12000, 5, 20, true),
  ('a4200000-0000-4000-8000-000000000023', 'a4200000-0000-4000-8000-000000000011', 'TST-P42-W3', 'W3', 18000, 20000, 5, 30, true),
  ('a4200000-0000-4000-8000-000000000024', 'a4200000-0000-4000-8000-000000000011', 'TST-P42-W4', 'W4', 9900, 11000, 5, 40, true),
  ('a4200000-0000-4000-8000-000000000025', 'a4200000-0000-4000-8000-000000000011', 'TST-P42-W5', 'W5', 5000, 6000, 5, 50, false);
select private.receive_stock_core(v.id::uuid, v.qty, 'P42 stock', null, 'p42-' || v.id)
  from (values ('a4200000-0000-4000-8000-000000000021', 50), ('a4200000-0000-4000-8000-000000000022', 40),
               ('a4200000-0000-4000-8000-000000000023', 30), ('a4200000-0000-4000-8000-000000000024', 4),
               ('a4200000-0000-4000-8000-000000000025', 10)) v(id, qty);
update public.store_settings set kit_discount_warn_bp = 1500 where kit_discount_warn_bp <> 1500;

insert into public.kit_tiers (id, kit_id, slug, name, sort_order, is_active, pricing_mode, fixed_price_paise, discount_type, discount_value) values
  -- KA: alloc ₹399 − 10 % = ₹359 (default, active) · fixed ₹450 over items ₹399 (Popular, active) · deep ₹399 − 20 % = ₹319
  --     (inactive) · draft without lines (inactive) · edge fixed ₹102 on items ₹120 = exactly 15 % (inactive)
  ('a4200000-0000-4000-8000-000000000061', 'a4200000-0000-4000-8000-000000000051', 'alloc', 'Alloc', 10, false, 'calculated', null, 'percent', 1000),
  ('a4200000-0000-4000-8000-000000000062', 'a4200000-0000-4000-8000-000000000051', 'fixed', 'Fixed', 20, false, 'fixed', 45000, 'none', 0),
  ('a4200000-0000-4000-8000-000000000063', 'a4200000-0000-4000-8000-000000000051', 'deep', 'Deep', 30, false, 'calculated', null, 'percent', 2000),
  ('a4200000-0000-4000-8000-000000000064', 'a4200000-0000-4000-8000-000000000051', 'draft', 'Draft', 40, false, 'calculated', null, 'none', 0),
  ('a4200000-0000-4000-8000-000000000065', 'a4200000-0000-4000-8000-000000000051', 'edge', 'Edge', 50, false, 'fixed', 10200, 'none', 0),
  -- KB (inactive kit): fixed ₹500 above its MRP total ₹450, inserted inactive (K4)
  ('a4200000-0000-4000-8000-000000000066', 'a4200000-0000-4000-8000-000000000052', 'over', 'Over', 10, false, 'fixed', 50000, 'none', 0);
insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order) values
  ('a4200000-0000-4000-8000-000000000061', 'a4200000-0000-4000-8000-000000000022', 'included', 1, 10),
  ('a4200000-0000-4000-8000-000000000061', 'a4200000-0000-4000-8000-000000000024', 'included', 1, 20),
  ('a4200000-0000-4000-8000-000000000061', 'a4200000-0000-4000-8000-000000000023', 'included', 1, 30),
  ('a4200000-0000-4000-8000-000000000062', 'a4200000-0000-4000-8000-000000000021', 'included', 1, 10),
  ('a4200000-0000-4000-8000-000000000062', 'a4200000-0000-4000-8000-000000000021', 'optional', 1, 20),
  ('a4200000-0000-4000-8000-000000000062', 'a4200000-0000-4000-8000-000000000022', 'optional', 1, 30),
  ('a4200000-0000-4000-8000-000000000063', 'a4200000-0000-4000-8000-000000000021', 'included', 1, 10),
  ('a4200000-0000-4000-8000-000000000065', 'a4200000-0000-4000-8000-000000000022', 'included', 1, 10),
  ('a4200000-0000-4000-8000-000000000066', 'a4200000-0000-4000-8000-000000000021', 'included', 1, 10);
update public.kit_tiers set is_active = true
 where id in ('a4200000-0000-4000-8000-000000000061', 'a4200000-0000-4000-8000-000000000062');
update public.kits set default_tier_id = 'a4200000-0000-4000-8000-000000000061', popular_tier_id = 'a4200000-0000-4000-8000-000000000062'
 where id = 'a4200000-0000-4000-8000-000000000051';
update public.kits set is_active = true where id = 'a4200000-0000-4000-8000-000000000051';

-- ===== helpers =====
create function tests.p42_get(p_principal text, p_sql text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform tests.as(p_principal);
  execute p_sql into v;
  perform tests.as('postgres');
  return v;
end $$;
create function tests.p42_state(p_principal text, p_sql text) returns text language plpgsql as $$
declare v_n bigint; v_out text;
begin
  perform tests.as(p_principal);
  begin
    execute p_sql;
    get diagnostics v_n = row_count;
    v_out := 'rows:' || v_n;
  exception when others then
    v_out := sqlstate || ':' || sqlerrm;
  end;
  perform tests.as('postgres');
  return v_out;
end $$;
create function tests.p42_count(p_principal text, p_sql text) returns text language plpgsql as $$
declare v_n bigint; v_out text;
begin
  perform tests.as(p_principal);
  begin
    execute 'select count(*) from (' || p_sql || ') s' into v_n;
    v_out := 'rows:' || v_n;
  exception when others then
    v_out := sqlstate;
  end;
  perform tests.as('postgres');
  return v_out;
end $$;
-- one admin_kit_tiers row as text (the fields the price check and preview share)
create function pg_temp.tier_line(r jsonb) returns text language sql immutable as $$
  select concat_ws('|', r ->> 'slug', r ->> 'is_active', r ->> 'is_default', r ->> 'is_popular', r ->> 'included_count',
                   r ->> 'optional_count', r ->> 'items_total_paise', r ->> 'mrp_total_paise', r ->> 'price_paise',
                   r ->> 'saving_paise', coalesce(r ->> 'discount_bp', '-'), coalesce(r ->> 'price_check', '-'),
                   r ->> 'available_kits', coalesce(r ->> 'limiting_sku', '-'), r ->> 'stock_status') $$;

-- ===== AC-16 admin_kit_usage (5) =====
select is(
  (select jsonb_agg(concat_ws('|', e ->> 'kit_name', e ->> 'tier_name', right(e ->> 'variant_id', 2), e ->> 'role', e ->> 'kit_is_active',
                              e ->> 'tier_is_active', e ->> 'pricing_mode') order by o)
     from jsonb_array_elements(tests.p42_get('p42-sa', $$ select jsonb_agg(to_jsonb(u)) from public.admin_kit_usage(array[
            'a4200000-0000-4000-8000-000000000021', 'a4200000-0000-4000-8000-000000000022',
            'a4200000-0000-4000-8000-0000000000ff']::uuid[]) u $$)) with ordinality x(e, o)),
  '["P42 Kit A|Alloc|22|included|true|true|calculated",
    "P42 Kit A|Fixed|21|included|true|true|fixed", "P42 Kit A|Fixed|21|optional|true|true|fixed", "P42 Kit A|Fixed|22|optional|true|true|fixed",
    "P42 Kit A|Deep|21|included|true|false|calculated",
    "P42 Kit A|Edge|22|included|true|false|fixed",
    "P42 Kit B|Over|21|included|false|false|fixed"]'::jsonb,
  'AC-16 one row per tier line using the variants: both roles, inactive kits and tiers, ordered by kit, tier, variant, role');
select is(tests.p42_count(k, $$ select * from public.admin_kit_usage(array['a4200000-0000-4000-8000-000000000021']::uuid[]) $$), 'rows:0',
          'AC-16 ' || k || ' sees no kit usage') from unnest(array['p42-io', 'p42-customer']) k;
select is(tests.p42_count('p42-sa', $$ select * from public.admin_kit_usage(array[]::uuid[]) $$), 'rows:0', 'AC-16 empty id list → no rows');
select is(tests.p42_count('p42-sa', $$ select * from public.admin_kit_usage(null) $$), 'rows:0', 'AC-16 null id list → no rows');

-- ===== AC-36 allocation shown to SA (5) =====
select is(
  (select jsonb_agg(jsonb_build_array(right(e ->> 'variant_id', 2), (e ->> 'line_total_paise')::bigint, (e ->> 'share_paise')::bigint) order by o)
     from jsonb_array_elements(tests.p42_get('p42-sa', $$ select jsonb_agg(to_jsonb(l)) from public.admin_kit_tier_lines('a4200000-0000-4000-8000-000000000061') l $$))
          with ordinality x(e, o)),
  '[["22", 12000, 10797], ["24", 9900, 8908], ["23", 18000, 16195]]'::jsonb,
  'AC-36 ₹359 over ₹120 / ₹99 / ₹180 → 10 797 / 8 908 / 16 195 paise, in line order');
select is(
  (select jsonb_agg(jsonb_build_array(e ->> 'component_id', (e ->> 'share_paise')::bigint) order by e ->> 'component_id')
     from jsonb_array_elements(tests.p42_get('p42-sa', $$ select jsonb_agg(to_jsonb(l)) from public.admin_kit_tier_lines('a4200000-0000-4000-8000-000000000061') l $$)) e),
  (select jsonb_agg(jsonb_build_array(a.component_id, a.share_paise) order by a.component_id::text)
     from private.kit_tier_allocation('a4200000-0000-4000-8000-000000000061') a),
  'AC-36 share_paise is private.kit_tier_allocation');
select is(
  (select jsonb_agg(jsonb_build_array(e ->> 'role', (e ->> 'share_paise')::bigint) order by o)
     from jsonb_array_elements(tests.p42_get('p42-sa', $$ select jsonb_agg(to_jsonb(l)) from public.admin_kit_tier_lines('a4200000-0000-4000-8000-000000000062') l $$))
          with ordinality x(e, o)),
  '[["included", 45000], ["optional", null], ["optional", null]]'::jsonb,
  'AC-36 the fixed price goes to the only included line; optional extras have no share');
select is(
  (select concat_ws('|', e ->> 'sku', e ->> 'on_hand', e ->> 'reserved', e ->> 'available', e ->> 'low_stock_threshold', e ->> 'line_status',
                    e ->> 'variant_is_active', e ->> 'product_is_active')
     from jsonb_array_elements(tests.p42_get('p42-sa', $$ select jsonb_agg(to_jsonb(l)) from public.admin_kit_tier_lines('a4200000-0000-4000-8000-000000000061') l $$)) e
    where e ->> 'sku' = 'TST-P42-W4'),
  'TST-P42-W4|4|0|4|5|low_stock|true|true',
  'AC-17 / AC-36 SA sees each line''s stock and its own status (staff view)');
select is(tests.p42_count('p42-io', $$ select * from public.admin_kit_tier_lines('a4200000-0000-4000-8000-000000000061') $$), 'rows:0',
          'AC-29 the inventory operator sees no tier lines');

-- ===== admin_kit_tiers / admin_kits (5) =====
select is(
  (select jsonb_agg(pg_temp.tier_line(e) order by o)
     from jsonb_array_elements(tests.p42_get('p42-sa', $$ select jsonb_agg(to_jsonb(t)) from public.admin_kit_tiers('a4200000-0000-4000-8000-000000000051') t $$))
          with ordinality x(e, o)),
  '["alloc|true|true|false|3|0|39900|43000|35900|4000|1002|ok|4|TST-P42-W4|low_stock",
    "fixed|true|false|true|1|2|39900|45000|45000|0|-1278|above_items_total|50|TST-P42-W1|in_stock",
    "deep|false|false|false|1|0|39900|45000|31900|8000|2005|discount_over_limit|50|TST-P42-W1|in_stock",
    "draft|false|false|false|0|0|0|0|0|0|-|-|0|-|out_of_stock",
    "edge|false|false|false|1|0|12000|12000|10200|1800|1500|ok|40|TST-P42-W2|in_stock"]'::jsonb,
  'AC-13 / AC-15 / AC-17 admin_kit_tiers: every tier in display order with the hand-computed quote');
select is(
  (select concat_ws('|', e ->> 'tier_count', e ->> 'active_tier_count', e ->> 'min_price_paise', e ->> 'max_price_paise',
                    e ->> 'default_tier_name', e ->> 'default_stock_status', e ->> 'attention_count', e ->> 'is_active', e ->> 'total_count')
     from jsonb_array_elements(tests.p42_get('p42-sa', $$ select jsonb_agg(to_jsonb(k)) from public.admin_kits('tst-p42-ka') k $$)) e),
  '5|2|10200|45000|Alloc|low_stock|2|true|1',
  'AC-15 admin_kits: tiers, active tiers, price range of priced tiers, shown-first tier and its status, tiers needing attention');
select is(tests.p42_count('p42-sa', $$ select * from public.admin_kits('tst-p42', false) $$), 'rows:2',
          'admin_kits p_active = false lists the inactive kits only');
select is(tests.p42_count(k, $$ select * from public.admin_kit_tiers('a4200000-0000-4000-8000-000000000051') $$), 'rows:0',
          'AC-29 ' || k || ' sees no tiers') from unnest(array['p42-io', 'p42-customer']) k;

-- ===== admin_kit_variant_search (3) =====
select is(
  (select jsonb_agg(e ->> 'sku' order by o) from jsonb_array_elements(tests.p42_get('p42-sa', $$ select jsonb_agg(to_jsonb(s)) from public.admin_kit_variant_search('TST-P42-W3', 20) s $$))
          with ordinality x(e, o)),
  '["TST-P42-W3"]'::jsonb, 'admin_kit_variant_search finds a SKU by prefix');
select is(
  (select jsonb_agg(e ->> 'sku' order by o) from jsonb_array_elements(tests.p42_get('p42-sa', $$ select jsonb_agg(to_jsonb(s)) from public.admin_kit_variant_search('P42 Product', 20) s $$))
          with ordinality x(e, o)),
  '["TST-P42-W1", "TST-P42-W2", "TST-P42-W3", "TST-P42-W4", "TST-P42-W5"]'::jsonb,
  'admin_kit_variant_search finds every variant of a product by name, inactive ones included');
select is(tests.p42_count('p42-io', $$ select * from public.admin_kit_variant_search('TST-P42', 20) $$), 'rows:0',
          'AC-29 the inventory operator gets no variant search rows');

-- ===== AC-15 price check list (14) =====
create temp table p42_pc on commit drop as
select (e ->> 'tier_id')::uuid as tier_id, e ->> 'price_check' as price_check, (e ->> 'kit_is_active')::boolean as kit_is_active,
       (e ->> 'tier_is_active')::boolean as tier_is_active, (e ->> 'total_count')::bigint as total_count, (e ->> 'limit_bp')::int as limit_bp,
       g * 1000 + o as pos
from generate_series(0, 9900, 100) g,
     lateral jsonb_array_elements(coalesce(tests.p42_get('p42-sa',
       format('select jsonb_agg(to_jsonb(p)) from public.admin_kit_price_check(null, 100, %s) p', g)), '[]')) with ordinality x(e, o);
select is((select array_agg(tier_id order by tier_id) from p42_pc),
          (select array_agg(q.tier_id order by q.tier_id) from private.kit_tier_quotes(array(select id from public.kit_tiers)) q
            where q.price_check is not null and q.price_check <> 'ok'),
          'AC-15 exactly the tiers whose status is neither ok nor null (set equality with the quote over every tier)');
select is((select array_agg(distinct total_count) from p42_pc), array[(select count(*) from p42_pc)],
          'AC-15 total_count = the number of listed tiers');
select is((select array_agg(distinct limit_bp) from p42_pc), array[1500], 'AC-15 every row carries the current limit (1500 bp)');
select is(
  (select array_agg(concat_ws('|', t.slug, p.price_check, p.kit_is_active, p.tier_is_active) order by p.pos)
     from p42_pc p join public.kit_tiers t on t.id = p.tier_id where t.slug in ('alloc', 'fixed', 'deep', 'draft', 'edge', 'over')
      and t.kit_id in ('a4200000-0000-4000-8000-000000000051', 'a4200000-0000-4000-8000-000000000052')),
  array['fixed|above_items_total|t|t', 'over|above_mrp_total|f|f', 'deep|discount_over_limit|t|f'],
  'AC-15 own tiers: active kit and tier first, then by status (inactive kit / tier flagged); ok and unpriced tiers absent');
select ok(
  (select bool_and(ok) from (
     select (lag(rk) over (order by pos)) is null or (lag(rk) over (order by pos)) <= rk as ok
     from (select pos, (case when kit_is_active and tier_is_active then 0 else 1 end) * 10
                       + array_position(array['above_mrp_total', 'above_items_total', 'discount_over_limit'], price_check) as rk
           from p42_pc) s) z),
  'AC-15 the whole list is ordered: active kit and tier first, then above MRP, above items, discount over limit');
select is(
  (select array_agg(distinct e ->> 'price_check') from jsonb_array_elements(tests.p42_get('p42-sa',
     $$ select jsonb_agg(to_jsonb(p)) from public.admin_kit_price_check('above_mrp_total', 100, 0) p $$)) e),
  array['above_mrp_total'], 'AC-15 p_status filters to one status');
select ok(
  (select bool_or(e ->> 'tier_id' = 'a4200000-0000-4000-8000-000000000066') from jsonb_array_elements(tests.p42_get('p42-sa',
     $$ select jsonb_agg(to_jsonb(p)) from public.admin_kit_price_check('above_mrp_total', 100, 0) p $$)) e),
  'AC-15 the inactive above-MRP tier is listed under its status');
select is(tests.p42_count('p42-sa', $$ select * from public.admin_kit_price_check(null, 0, 0) $$), 'rows:1', 'AC-15 limit 0 is clamped to 1');
select is(tests.p42_count('p42-sa', $$ select * from public.admin_kit_price_check(null, 1000, 0) $$),
          'rows:' || least((select count(*) from p42_pc), 100), 'AC-15 limit 1000 is clamped to 100');
select is(tests.p42_count('p42-sa', $$ select * from public.admin_kit_price_check(null, null, null) $$),
          'rows:' || least((select count(*) from p42_pc), 25), 'AC-15 null limit and offset default to 25 and 0');
select is(tests.p42_get('p42-sa', $$ select to_jsonb(array_agg(p.tier_id)) from public.admin_kit_price_check(null, 3, -5) p $$),
          tests.p42_get('p42-sa', $$ select to_jsonb(array_agg(p.tier_id)) from public.admin_kit_price_check(null, 3, 0) p $$),
          'AC-15 a negative offset is clamped to 0');
select is(tests.p42_count('p42-sa', $$ select * from public.admin_kit_price_check(null, 25, 20000) $$), 'rows:0',
          'AC-15 an offset past the end returns no rows');
select is(tests.p42_count(k, $$ select * from public.admin_kit_price_check(null, 100, 0) $$), 'rows:0',
          'AC-29 ' || k || ' gets an empty price check') from unnest(array['p42-io', 'p42-customer']) k;

-- ===== AC-11 live preview (12) =====
select is(
  (select pg_temp.tier_line(jsonb_build_object('slug', 'alloc', 'is_active', true, 'is_default', true, 'is_popular', false, 'limiting_sku', 'TST-P42-W4')
                            || tests.p42_get('p42-sa', $$ select to_jsonb(p) from public.admin_kit_tier_preview('a4200000-0000-4000-8000-000000000061',
                                 'calculated', null, 'percent', 1000,
                                 '[{"variant_id": "a4200000-0000-4000-8000-000000000022", "role": "included", "quantity": 1},
                                   {"variant_id": "a4200000-0000-4000-8000-000000000024", "role": "included", "quantity": 1},
                                   {"variant_id": "a4200000-0000-4000-8000-000000000023", "role": "included", "quantity": 1}]'::jsonb) p $$))),
  'alloc|true|true|false|3|0|39900|43000|35900|4000|1002|ok|4|TST-P42-W4|low_stock',
  'AC-11 the preview of a saved tier''s own values equals its admin_kit_tiers quote');
select is(
  tests.p42_get('p42-sa', $$ select to_jsonb(p) from public.admin_kit_tier_preview('00000000-0000-0000-0000-000000000000',
    'calculated', null, 'amount', 10000,
    '[{"variant_id": "a4200000-0000-4000-8000-000000000021", "role": "included", "quantity": 1},
      {"variant_id": "a4200000-0000-4000-8000-000000000022", "role": "included", "quantity": 1},
      {"variant_id": "a4200000-0000-4000-8000-000000000025", "role": "optional", "quantity": 1}]'::jsonb) p $$),
  '{"included_count": 2, "optional_count": 1, "items_total_paise": 51900, "mrp_total_paise": 57000, "price_paise": 41900,
    "saving_paise": 10000, "discount_bp": 1926, "price_check": "discount_over_limit", "available_kits": 40, "stock_status": "in_stock"}'::jsonb,
  'AC-11 / AC-6 a new draft (nil id): ₹519 − ₹100 = ₹419, 1 926 bp over the 15 % limit, the inactive extra does not gate');

create temp table p42_before on commit drop as
select (select count(*) from public.audit_log) as audit, (select count(*) from public.kit_tiers) as tiers,
       (select count(*) from public.kit_tier_components) as lines,
       (select updated_at from public.kit_tiers where id = 'a4200000-0000-4000-8000-000000000061') as token,
       (select jsonb_agg(to_jsonb(c) order by c.id) from public.kit_tier_components c where c.tier_id = 'a4200000-0000-4000-8000-000000000061') as recipe;
select is(tests.p42_count('p42-sa', $$ select * from public.admin_kit_tier_preview('a4200000-0000-4000-8000-000000000061',
            'fixed', 30000, 'none', 0, '[{"variant_id": "a4200000-0000-4000-8000-000000000021", "role": "included", "quantity": 1}]'::jsonb) $$),
          'rows:1', 'AC-11 preview of other values for a saved tier returns one row');
select is(
  (select row((select count(*) from public.audit_log), (select count(*) from public.kit_tiers), (select count(*) from public.kit_tier_components),
              (select updated_at from public.kit_tiers where id = 'a4200000-0000-4000-8000-000000000061'),
              (select jsonb_agg(to_jsonb(c) order by c.id) from public.kit_tier_components c where c.tier_id = 'a4200000-0000-4000-8000-000000000061'))::text),
  (select row(b.audit, b.tiers, b.lines, b.token, b.recipe)::text from p42_before b),
  'AC-11 the preview writes nothing (audit, tiers, lines, the tier''s recipe and token unchanged)');
select is(split_part(tests.p42_state('p42-sa', $$ select * from public.admin_kit_tier_preview(null, 'calculated', null, 'none', 0,
            '[{"variant_id": "a4200000-0000-4000-8000-0000000000ff", "role": "included", "quantity": 1}]'::jsonb) $$), ':', 2),
          'VARIANT_UNAVAILABLE', 'AC-11 an unknown variant → VARIANT_UNAVAILABLE');
select is(tests.p42_state('p42-sa', $$ select * from public.admin_kit_tier_preview(null, 'fixed', 15050, 'none', 0, '[]'::jsonb) $$),
          'P0001:KIT_PRICING_INVALID', 'AC-6 a preview with a fixed price that is not whole rupees → KIT_PRICING_INVALID');
select is(tests.p42_state('p42-sa', $$ select * from public.admin_kit_tier_preview(null, 'calculated', null, 'none', 0,
            '[{"variant_id": "a4200000-0000-4000-8000-000000000021", "role": "included", "quantity": 0}]'::jsonb) $$),
          'P0001:KIT_LINES_INVALID', 'AC-4 a preview with a bad line → KIT_LINES_INVALID');
select is(split_part(tests.p42_state(k, $$ select * from public.admin_kit_tier_preview(null, 'calculated', null, 'none', 0, '[]'::jsonb) $$), ':', 1),
          '42501', 'AC-11 / AC-29 ' || k || ' cannot preview') from unnest(array['p42-io', 'p42-customer']) k;

-- property: 20 random drafts (seeded), each previewed then saved into kit P by the store admin; a saved tier's
-- admin_kit_tiers quote must equal its preview, and every refused save must be the refusal the preview predicts
create function tests.p42_property() returns text language plpgsql as $$
declare
  v_vars uuid[] := array['a4200000-0000-4000-8000-000000000021', 'a4200000-0000-4000-8000-000000000022',
                         'a4200000-0000-4000-8000-000000000023', 'a4200000-0000-4000-8000-000000000024',
                         'a4200000-0000-4000-8000-000000000025']::uuid[];
  v_saved int := 0; v_mismatch int := 0; v_refused int := 0; v_badrefusal int := 0; v_i int := 0;
  v_lines jsonb; v_mode text; v_fixed bigint; v_dtype text; v_dval bigint; v_tier uuid; v_n int;
  v_pre jsonb; v_row jsonb; v_expect text; v_pick uuid[];
begin
  perform setseed(0.42);
  perform tests.as('p42-sa');
  while v_saved < 20 and v_i < 400 loop
    v_i := v_i + 1;
    v_n := floor(random() * 5)::int;
    select array_agg(x order by random()) into v_pick from unnest(v_vars) x;
    select coalesce(jsonb_agg(jsonb_build_object('variant_id', v_pick[g], 'role', case when random() < 0.75 then 'included' else 'optional' end,
                                                 'quantity', 1 + floor(random() * 4)::int) order by g), '[]'::jsonb)
      into v_lines from generate_series(1, v_n) g;
    case floor(random() * 4)::int
      when 0 then v_mode := 'fixed'; v_fixed := (1 + floor(random() * 1500)::bigint) * 100; v_dtype := 'none'; v_dval := 0;
      when 1 then v_mode := 'calculated'; v_fixed := null; v_dtype := 'none'; v_dval := 0;
      when 2 then v_mode := 'calculated'; v_fixed := null; v_dtype := 'percent'; v_dval := (1 + floor(random() * 900)::bigint) * 10;
      else v_mode := 'calculated'; v_fixed := null; v_dtype := 'amount'; v_dval := (1 + floor(random() * 600)::bigint) * 100;
    end case;
    select to_jsonb(p) into v_pre from public.admin_kit_tier_preview('00000000-0000-0000-0000-000000000000', v_mode, v_fixed, v_dtype, v_dval, v_lines) p;
    v_expect := case when (v_pre ->> 'included_count')::int > 0 and (v_pre ->> 'price_paise')::bigint > (v_pre ->> 'mrp_total_paise')::bigint
                       then 'KIT_PRICE_ABOVE_MRP'
                     when (v_pre ->> 'included_count')::int > 0 and (v_pre ->> 'price_paise')::bigint < 100 then 'KIT_PRICE_TOO_LOW'
                     else 'ok' end;
    v_tier := gen_random_uuid();
    begin
      perform 1 from public.save_kit_tier(v_tier, 'a4200000-0000-4000-8000-000000000053', null, 'r' || v_i, 'R ' || v_i, null, null,
                                          v_i, false, v_mode, v_fixed, v_dtype, v_dval, v_lines);
      if v_expect <> 'ok' then v_badrefusal := v_badrefusal + 1; end if;
      v_saved := v_saved + 1;
      select to_jsonb(t) into v_row from public.admin_kit_tiers('a4200000-0000-4000-8000-000000000053') t where t.tier_id = v_tier;
      if (v_row - array['tier_id', 'slug', 'name', 'name_ta', 'description', 'sort_order', 'is_active', 'is_default', 'is_popular',
                        'pricing_mode', 'fixed_price_paise', 'discount_type', 'discount_value', 'limiting_sku', 'updated_at'])
         is distinct from v_pre then
        v_mismatch := v_mismatch + 1;
      end if;
    exception when others then
      v_refused := v_refused + 1;
      if sqlerrm <> v_expect then v_badrefusal := v_badrefusal + 1; end if;
    end;
  end loop;
  perform tests.as('postgres');
  return format('saved:%s mismatches:%s wrong-refusals:%s refused-any:%s', v_saved, v_mismatch, v_badrefusal, (v_refused > 0)::text);
end $$;
select matches(tests.p42_property(), '^saved:20 mismatches:0 wrong-refusals:0 refused-any:(true|false)$',
               'AC-11 property: 20 random drafts saved, each saved quote equals its preview; every refusal is the predicted one');

-- ===== AC-13 store-wide limit (16) =====
create temp table p42_setting on commit drop as select id, updated_at from public.store_settings;
select is(tests.p42_state('p42-sa', format($$ update public.store_settings set kit_discount_warn_bp = 1490 where updated_at = %L $$,
                                              (select updated_at from p42_setting))),
          'rows:1', 'AC-13 the store admin lowers the limit to 14.9 % with the current token');
-- (one transaction: now() does not move, so the stale token is the read value one second earlier)
select is(tests.p42_state('p42-sa', format($$ update public.store_settings set kit_discount_warn_bp = 2000 where updated_at = %L $$,
                                              (select updated_at - interval '1 second' from public.store_settings))),
          'rows:0', 'AC-13 a stale token updates nothing (the app reports CONFLICT)');
select is((select kit_discount_warn_bp from public.store_settings), 1490, 'AC-13 the limit is now 1490 bp');
select is((select updated_by from public.store_settings), tests.user_id('p42-sa'), 'AC-13 updated_by is the store admin');
select is(
  (select concat_ws('|', a.action, a.entity_type, a.entity_id = s.id, a.actor_id = tests.user_id('p42-sa'), a.details -> 'changes', a.details ->> 'source')
     from public.audit_log a, public.store_settings s
    where a.entity_type = 'store_settings' and a.actor_id = tests.user_id('p42-sa')),
  'store_setting.updated|store_settings|t|t|{"kit_discount_warn_bp": {"new": 1490, "old": 1500}}|app',
  'AC-13 the change is audited once: store_setting.updated {old 1500, new 1490}, source app');
select is(
  (select jsonb_agg(concat_ws('|', e ->> 'slug', e ->> 'price_check') order by o)
     from jsonb_array_elements(tests.p42_get('p42-sa', $$ select jsonb_agg(to_jsonb(t)) from public.admin_kit_tiers('a4200000-0000-4000-8000-000000000051') t $$))
          with ordinality x(e, o) where e ->> 'slug' = 'edge'),
  '["edge|discount_over_limit"]'::jsonb,
  'AC-13 the tier at exactly 15 % becomes discount_over_limit at 14.9 %');
select ok(
  (select bool_or(e ->> 'tier_id' = 'a4200000-0000-4000-8000-000000000065' and (e ->> 'limit_bp')::int = 1490)
     from jsonb_array_elements(tests.p42_get('p42-sa', $$ select jsonb_agg(to_jsonb(p)) from public.admin_kit_price_check('discount_over_limit', 100, 0) p $$)) e),
  'AC-13 / AC-15 the price check lists it with the new limit');
select is(split_part(tests.p42_state('p42-sa', format($$ update public.store_settings set kit_discount_warn_bp = %s $$, v)), ':', 1), '23514',
          'AC-13 a limit of ' || v || ' bp is refused (0.1–90 %, one decimal)')
  from unnest(array[9, 9010, 15, 0]) v;
select is(tests.p42_state(k, $$ update public.store_settings set kit_discount_warn_bp = 3000 $$), 'rows:0',
          'AC-13 ' || k || ' updates no setting') from unnest(array['p42-io', 'p42-customer']) k;
select is(split_part(tests.p42_state('anon', $$ update public.store_settings set kit_discount_warn_bp = 3000 $$), ':', 1), '42501',
          'AC-13 anon cannot touch the setting');
select is(tests.p42_state('p42-sa', $$ update public.store_settings set kit_discount_warn_bp = 1500 $$), 'rows:1',
          'AC-13 the store admin sets it back to 15 %');
select is(
  (select concat_ws('|', e ->> 'slug', e ->> 'price_check')
     from jsonb_array_elements(tests.p42_get('p42-sa', $$ select jsonb_agg(to_jsonb(t)) from public.admin_kit_tiers('a4200000-0000-4000-8000-000000000051') t $$)) e
    where e ->> 'slug' = 'edge'),
  'edge|ok', 'AC-13 exactly at the limit is ok again');

select * from finish();
rollback;
