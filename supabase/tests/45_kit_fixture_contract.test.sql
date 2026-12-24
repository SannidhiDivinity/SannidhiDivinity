-- 04a step 8 · fixture kits contract (spec Part C §3.1, Part A FR-12). Literals mirror tests/fixtures/kits.ts; change
-- both together. Reads only the rows the kit section of supabase/seed.sql loads (CI db job seeds before the suite);
-- rows of tests (slugs tst-… / e2e4a-…) are ignored by filtering on the fixture ids and slugs.
-- Every expected figure is hand-computed from the 02 seed (prices, MRPs, stock) and the §4.2 SQL with the default
-- 1500 bp limit (Part C §3.1, recomputed 2026-12-23):
--   kit A ganapathy-homam-kit: Basic ₹244 ok in stock (45, camphor) · Standard ₹795 − 10 % → ₹716, MRP ₹922, saving ₹79,
--         993 bp ok, in stock, 30 (copra), default + Popular, 12 included + 2 extras · Complete ₹1,494 − 20 % → ₹1,195,
--         2 001 bp discount_over_limit, out of stock (UTN-PANCHA-LARGE 0) · card ₹244 "From", in stock, 3 tiers
--   kit B navagraha-shanti-kit: fixed ₹499 over items ₹448 (MRP ₹529) above_items_total, low stock (rose water 3 ≤ 5),
--         −1 138 bp, no saving, hidden-category item name-only, pooja inactive → no link · card ₹499, low stock, 1 tier
--   kit C fx-inactive-kit (inactive): Draft without lines (status null) · Over MRP fixed ₹300 on MRP ₹249 inactive
--   price check: B, A·Complete, C·Over MRP · SAM-CAMPHOR-10G in 2 active kits (4 lines) · types Homam, Vratam ·
--   poojas Ganapathy (1 kit), Varalakshmi (0, kit C inactive), Griha (type inactive → none); fx-inactive-pooja hidden
-- Red first (today's repo): the file errors on the missing public.admin_kit_tiers (42883); with the migration but
-- without the step-8 seed, 35 of 43 assertions fail on missing fixture rows (the 8 that pass are absence checks).
begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

select tests.create_user('p45-sa', array['store_admin']::public.staff_role[]);

create function tests.p45_get(p_principal text, p_sql text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform tests.as(p_principal);
  execute p_sql into v;
  perform tests.as('postgres');
  return v;
end $$;

create temp table p45_tier (id uuid primary key, kit text, slug text) on commit drop;
insert into p45_tier values
  ('5eed1d00-0000-4000-8000-000000000001', 'ganapathy-homam-kit', 'basic'),
  ('5eed1d00-0000-4000-8000-000000000002', 'ganapathy-homam-kit', 'standard'),
  ('5eed1d00-0000-4000-8000-000000000003', 'ganapathy-homam-kit', 'complete'),
  ('5eed1d00-0000-4000-8000-000000000004', 'navagraha-shanti-kit', 'standard'),
  ('5eed1d00-0000-4000-8000-000000000005', 'fx-inactive-kit', 'draft'),
  ('5eed1d00-0000-4000-8000-000000000006', 'fx-inactive-kit', 'over-mrp');

-- admin quotes of every fixture tier, as the store admin
create temp table p45_q on commit drop as
select (e ->> 'tier_id')::uuid as tier_id, e
from unnest(array['5eed1c00-0000-4000-8000-000000000001', '5eed1c00-0000-4000-8000-000000000002',
                  '5eed1c00-0000-4000-8000-000000000003']) k,
     lateral jsonb_array_elements(coalesce(tests.p45_get('p45-sa',
       format('select jsonb_agg(to_jsonb(t)) from public.admin_kit_tiers(%L) t', k)), '[]')) e;
create function pg_temp.quote(p_id text) returns text language sql stable as $$
  select concat_ws('|', e ->> 'slug', e ->> 'name', coalesce(e ->> 'name_ta', '-'), e ->> 'sort_order', e ->> 'is_active',
                   e ->> 'is_default', e ->> 'is_popular', e ->> 'pricing_mode', coalesce(e ->> 'fixed_price_paise', '-'),
                   e ->> 'discount_type', e ->> 'discount_value', e ->> 'included_count', e ->> 'optional_count',
                   e ->> 'items_total_paise', e ->> 'mrp_total_paise', e ->> 'price_paise', e ->> 'saving_paise',
                   coalesce(e ->> 'discount_bp', '-'), coalesce(e ->> 'price_check', '-'), e ->> 'available_kits',
                   coalesce(e ->> 'limiting_sku', '-'), e ->> 'stock_status')
  from p45_q where tier_id = p_id::uuid $$;
create function pg_temp.recipe(p_id text) returns text[] language sql stable as $$
  select array_agg(c.role || ':' || v.sku || 'x' || c.quantity order by c.sort_order, c.id)
  from public.kit_tier_components c join public.product_variants v on v.id = c.variant_id where c.tier_id = p_id::uuid $$;

-- ===== settings, types, poojas (9) =====
select is((select array_agg(kit_discount_warn_bp) from public.store_settings), array[1500],
          'AC-13 one store_settings row with the 15 % default limit');
select is((select array_agg(slug || '|' || name || '|' || sort_order || '|' || is_active order by sort_order) from public.pooja_types
            where id in ('5eed1a00-0000-4000-8000-000000000001', '5eed1a00-0000-4000-8000-000000000002', '5eed1a00-0000-4000-8000-000000000003')),
          array['homam|Homam|10|true', 'vratam|Vratam|20|true', 'house-pooja|House pooja|30|false'],
          'FR-12 pooja types: Homam and Vratam active, House pooja inactive');
select is((select array_agg(t.slug order by t.slug) from public.catalogue_pooja_types() t where t.slug in ('homam', 'vratam', 'house-pooja')),
          array['homam', 'vratam'], 'AC-21 type chips: Homam, Vratam');
select is((select array_agg(p.slug || '|' || coalesce(p.type_slug, '-') || '|' || p.kit_count order by o)
             from public.catalogue_poojas(null, 48, 0) with ordinality p(slug, name, name_ta, type_slug, type_name, image_path, kit_count, total_count, o)
            where p.slug in ('ganapathy-homam', 'varalakshmi-vratam', 'griha-pravesam', 'fx-inactive-pooja')),
          array['ganapathy-homam|homam|1', 'varalakshmi-vratam|vratam|0', 'griha-pravesam|-|0'],
          'AC-21 visible poojas in order; Varalakshmi has no visible kit; Griha (inactive type) has no type; fx-inactive-pooja hidden');
select is((select concat_ws('|', name, name_ta, image_path, sort_order) from public.poojas where id = '5eed1b00-0000-4000-8000-000000000001'),
          'Ganapathy Homam|கணபதி ஹோமம்|fixtures/lotus.svg|10', 'FR-12 Ganapathy Homam: Tamil name and image');
select is((select concat_ws('|', slug, name, is_active, coalesce(pooja_type_id::text, '-')) from public.poojas where id = '5eed1b00-0000-4000-8000-000000000004'),
          'fx-inactive-pooja|Fixture Inactive Pooja|f|-', 'FR-12 the inactive fixture pooja');
select is(public.catalogue_pooja('fx-inactive-pooja'), null, 'AC-22 the inactive fixture pooja has no page');
select is((select jsonb_agg(k ->> 'slug') from jsonb_array_elements(public.catalogue_pooja('ganapathy-homam') -> 'kits') k),
          '["ganapathy-homam-kit"]'::jsonb, 'AC-22 Ganapathy Homam lists kit A');
select is(public.catalogue_pooja('varalakshmi-vratam') -> 'kits', '[]'::jsonb, 'AC-22 Varalakshmi Vratam: "Kits coming soon"');

-- ===== kits (7) =====
select is((select array_agg(concat_ws('|', slug, name, coalesce(name_ta, '-'), coalesce(image_path::text, '-'), sort_order, is_active,
                                     (select p.slug from public.poojas p where p.id = k.pooja_id)) order by sort_order)
             from public.kits k where id in ('5eed1c00-0000-4000-8000-000000000001', '5eed1c00-0000-4000-8000-000000000002', '5eed1c00-0000-4000-8000-000000000003')),
          array['ganapathy-homam-kit|Ganapathy Homam Kit|கணபதி ஹோமம் பொருட்கள்|fixtures/camphor.svg|10|t|ganapathy-homam',
                'navagraha-shanti-kit|Navagraha Shanti Kit|-|-|20|t|fx-inactive-pooja',
                'fx-inactive-kit|Fixture Inactive Kit|-|-|990|f|varalakshmi-vratam'],
          'FR-12 kits A, B, C with their poojas, Tamil name and image');
select is((select array_agg(concat_ws('|', k.slug, k.price_paise, k.price_varies, k.stock_status, k.tier_count, coalesce(k.pooja_slug, '-')) order by o)
             from generate_series(0, 480, 48) g,
                  lateral public.catalogue_kits(null, 48, g) with ordinality k(slug, name, name_ta, pooja_slug, pooja_name, image_path, tier_count, price_paise, price_varies, stock_status, total_count, o)
            where k.slug in ('ganapathy-homam-kit', 'navagraha-shanti-kit', 'fx-inactive-kit')),
          array['ganapathy-homam-kit|24400|t|in_stock|3|ganapathy-homam', 'navagraha-shanti-kit|49900|f|low_stock|1|-'],
          'AC-23 kit cards: A ₹244 From in stock 3 tiers; B ₹499 low stock 1 tier without pooja link; C not listed');
select is(public.catalogue_kit('fx-inactive-kit'), null, 'AC-24 kit C (inactive) has no page');
select is(public.catalogue_kit('navagraha-shanti-kit') -> 'pooja', 'null'::jsonb, 'AC-24 kit B shows no pooja link');
select is((select concat_ws('|', (select slug from public.kit_tiers where id = k.default_tier_id), coalesce((select slug from public.kit_tiers where id = k.popular_tier_id), '-'))
             from public.kits k where k.id = '5eed1c00-0000-4000-8000-000000000001'),
          'standard|standard', 'AC-9 / AC-10 kit A: Standard is shown first and Popular');
select is((select concat_ws('|', coalesce(default_tier_id::text, '-'), coalesce(popular_tier_id::text, '-')) from public.kits where id = '5eed1c00-0000-4000-8000-000000000003'),
          '-|-', 'FR-12 kit C has no default or popular tier');
select is((select count(*)::int from public.kit_tiers where kit_id in ('5eed1c00-0000-4000-8000-000000000001', '5eed1c00-0000-4000-8000-000000000002', '5eed1c00-0000-4000-8000-000000000003')),
          6, 'FR-12 six fixture tiers');

-- ===== tier quotes (6) =====
select is(pg_temp.quote('5eed1d00-0000-4000-8000-000000000001'),
          'basic|Basic|-|10|true|false|false|calculated|-|none|0|4|0|24400|27000|24400|0|0|ok|45|SAM-CAMPHOR-10G|in_stock',
          'Part C §3.1 A·Basic: items ₹244, price ₹244, ok, in stock (45, camphor first on the tie with wicks)');
select is(pg_temp.quote('5eed1d00-0000-4000-8000-000000000002'),
          'standard|Standard|நடுத்தர தொகுப்பு|20|true|true|true|calculated|-|percent|1000|12|2|79500|92200|71600|7900|993|ok|30|SAM-COPRA-2PC|in_stock',
          'Part C §3.1 A·Standard: ₹795, MRP ₹922, ₹716 (715.5 up), saving ₹79, 993 bp ok, can make 30 (copra)');
select is(pg_temp.quote('5eed1d00-0000-4000-8000-000000000003'),
          'complete|Complete|-|30|true|false|false|calculated|-|percent|2000|13|0|149400|172100|119500|29900|2001|discount_over_limit|0|UTN-PANCHA-LARGE|out_of_stock',
          'Part C §3.1 A·Complete: ₹1,494 → ₹1,195, 2 001 bp discount_over_limit, out of stock');
select is(pg_temp.quote('5eed1d00-0000-4000-8000-000000000004'),
          'standard|Standard|-|10|true|true|false|fixed|49900|none|0|3|0|44800|52900|49900|0|-1138|above_items_total|3|SAM-ROSE-200ML|low_stock',
          'Part C §3.1 B: fixed ₹499 over items ₹448 (MRP ₹529), above_items_total, low stock (rose water 3)');
select is(pg_temp.quote('5eed1d00-0000-4000-8000-000000000005'),
          'draft|Draft|-|10|false|false|false|calculated|-|none|0|0|0|0|0|0|0|-|-|0|-|out_of_stock',
          'Part C §3.1 C·Draft: no lines, status null');
select is(pg_temp.quote('5eed1d00-0000-4000-8000-000000000006'),
          'over-mrp|Over MRP|-|20|false|false|false|fixed|30000|none|0|1|0|21900|24900|30000|0|-3698|above_mrp_total|0|SAM-CAMPHOR-25G|out_of_stock',
          'Part C §3.1 C·Over MRP: ₹300 above MRP ₹249, inactive, never sellable');

-- ===== recipes, in line order (6) =====
select is(pg_temp.recipe('5eed1d00-0000-4000-8000-000000000001'),
          array['included:SAM-CAMPHOR-10Gx1', 'included:SAM-KUM-100Gx1', 'included:SAM-WICK-100x2', 'included:SAM-VIBHUTI-100Gx1'],
          'Part C §3.1 A·Basic recipe');
select is(pg_temp.recipe('5eed1d00-0000-4000-8000-000000000002'),
          array['included:SAM-CAMPHOR-10Gx1', 'included:SAM-KUM-100Gx1', 'included:SAM-WICK-100x2', 'included:SAM-VIBHUTI-100Gx1',
                'included:INC-SANDAL-50Gx1', 'included:INC-SAMBRANI-12PCx1', 'included:FLW-JASMINE-1Mx1', 'included:SAM-THREAD-1ROLLx1',
                'included:SAM-POONAL-3PCx1', 'included:SAM-COPRA-2PCx1', 'included:SAM-AKSHATA-250Gx1', 'included:SAM-PANNEER-100MLx1',
                'optional:SAM-KUM-100Gx1', 'optional:UTN-PANCHA-SMALLx1'],
          'Part C §3.1 A·Standard recipe: Basic + 8 included, extras kumkum (also included) and the small panchapatra');
select is(pg_temp.recipe('5eed1d00-0000-4000-8000-000000000003'),
          array['included:SAM-CAMPHOR-10Gx1', 'included:SAM-KUM-100Gx1', 'included:SAM-WICK-100x2', 'included:SAM-VIBHUTI-100Gx1',
                'included:INC-SANDAL-50Gx1', 'included:INC-SAMBRANI-12PCx1', 'included:FLW-JASMINE-1Mx1', 'included:SAM-THREAD-1ROLLx1',
                'included:SAM-POONAL-3PCx1', 'included:SAM-COPRA-2PCx1', 'included:SAM-AKSHATA-250Gx1', 'included:SAM-PANNEER-100MLx1',
                'included:UTN-PANCHA-LARGEx1'],
          'Part C §3.1 A·Complete recipe: Standard included + the large panchapatra');
select is(pg_temp.recipe('5eed1d00-0000-4000-8000-000000000004'),
          array['included:SAM-ROSE-200MLx1', 'included:SSN-HIDDEN-1PCx1', 'included:SAM-CAMPHOR-10Gx1'], 'Part C §3.1 B recipe');
select is(pg_temp.recipe('5eed1d00-0000-4000-8000-000000000005'), null, 'Part C §3.1 C·Draft has no lines');
select is(pg_temp.recipe('5eed1d00-0000-4000-8000-000000000006'), array['included:SAM-CAMPHOR-25Gx1'], 'Part C §3.1 C·Over MRP recipe');

-- ===== storefront kit pages (8) =====
select is((select jsonb_agg(jsonb_build_array(t ->> 'slug', (t ->> 'is_default')::boolean, (t ->> 'is_popular')::boolean, (t ->> 'price_paise')::int,
                                              (t ->> 'saving_paise')::int, t ->> 'stock_status'))
             from jsonb_array_elements(public.catalogue_kit('ganapathy-homam-kit') -> 'tiers') t),
          '[["basic", false, false, 24400, 0, "in_stock"], ["standard", true, true, 71600, 7900, "in_stock"],
            ["complete", false, false, 119500, 29900, "out_of_stock"]]'::jsonb,
          'AC-24 kit A page: three tiers, Standard default and Popular, prices, savings and statuses');
select is((select jsonb_agg(jsonb_build_array(l ->> 'sku', l ->> 'stock_status'))
             from jsonb_array_elements(public.catalogue_kit('ganapathy-homam-kit') -> 'tiers' -> 1 -> 'optional') l),
          '[["SAM-KUM-100G", "in_stock"], ["UTN-PANCHA-SMALL", "out_of_stock"]]'::jsonb,
          'AC-24 Standard extras: kumkum in stock, small panchapatra out of stock (does not gate the tier)');
select is((select count(*)::int from jsonb_array_elements(public.catalogue_kit('ganapathy-homam-kit') -> 'tiers' -> 1 -> 'included')), 12,
          'AC-24 Standard lists 12 included items');
select is((select l ->> 'stock_status' from jsonb_array_elements(public.catalogue_kit('ganapathy-homam-kit') -> 'tiers' -> 2 -> 'included') l
            where l ->> 'sku' = 'UTN-PANCHA-LARGE'), 'out_of_stock', 'AC-24 Complete marks the large panchapatra out of stock');
select is((select t - 'included' - 'optional' - 'name_ta' - 'description' from jsonb_array_elements(public.catalogue_kit('navagraha-shanti-kit') -> 'tiers') t),
          '{"slug": "standard", "name": "Standard", "is_default": true, "is_popular": false, "price_paise": 49900,
            "items_total_paise": 44800, "saving_paise": 0, "stock_status": "low_stock"}'::jsonb,
          'AC-24 kit B page: ₹499, no saving line, low stock');
select is((select l from jsonb_array_elements(public.catalogue_kit('navagraha-shanti-kit') -> 'tiers' -> 0 -> 'included') l
            where l ->> 'product_name' = 'Fixture Seasonal Lamp'),
          '{"product_name": "Fixture Seasonal Lamp", "product_name_ta": null, "product_slug": null, "variant_label": "1 piece",
            "variant_label_ta": null, "sku": null, "quantity": 1, "price_paise": null, "image_path": null, "stock_status": "in_stock"}'::jsonb,
          'AC-24 kit B: the hidden-category item shows name, label, quantity and status only');
select is((select l ->> 'stock_status' from jsonb_array_elements(public.catalogue_kit('navagraha-shanti-kit') -> 'tiers' -> 0 -> 'included') l
            where l ->> 'sku' = 'SAM-ROSE-200ML'), 'low_stock', 'AC-24 kit B: rose water is in its own low-stock zone');
select ok((select has_kits and has_poojas from public.catalogue_offerings()), 'AC-20 offerings: an active kit and an active pooja exist');

-- ===== price check and usage (4) =====
select is(
  (select array_agg(concat_ws('|', k.slug, t.slug, (e ->> 'price_check'), (e ->> 'kit_is_active'), (e ->> 'tier_is_active')) order by o)
     from jsonb_array_elements(tests.p45_get('p45-sa', $$ select jsonb_agg(to_jsonb(p)) from public.admin_kit_price_check(null, 100, 0) p $$))
          with ordinality x(e, o)
     join public.kit_tiers t on t.id = (e ->> 'tier_id')::uuid join public.kits k on k.id = t.kit_id
    where t.id in (select id from p45_tier)),
  array['navagraha-shanti-kit|standard|above_items_total|true|true', 'ganapathy-homam-kit|complete|discount_over_limit|true|true',
        'fx-inactive-kit|over-mrp|above_mrp_total|false|false'],
  'AC-15 price check over the fixture kits: B, A·Complete, C·Over MRP');
select is(
  (select count(*)::int from jsonb_array_elements(tests.p45_get('p45-sa',
     $$ select jsonb_agg(to_jsonb(u)) from public.admin_kit_usage(array(select id from public.product_variants where sku = 'SAM-CAMPHOR-10G')) u $$)) e
    where (e ->> 'tier_id')::uuid in (select id from p45_tier)),
  4, 'A11Y-20 SAM-CAMPHOR-10G is used on 4 fixture recipe lines');
select is(
  (select count(distinct e ->> 'kit_id')::int from jsonb_array_elements(tests.p45_get('p45-sa',
     $$ select jsonb_agg(to_jsonb(u)) from public.admin_kit_usage(array(select id from public.product_variants where sku = 'SAM-CAMPHOR-10G')) u $$)) e
    where (e ->> 'tier_id')::uuid in (select id from p45_tier) and (e ->> 'kit_is_active')::boolean),
  2, 'A11Y-20 SAM-CAMPHOR-10G is used in exactly 2 active fixture kits');
select is(
  (select array_agg(distinct v.sku) from public.kit_tier_components c join public.product_variants v on v.id = c.variant_id
    where c.tier_id in (select id from p45_tier) and (v.sku like 'LMP-KUTHU-%' or v.sku like 'TST-%' or v.sku like 'E2E4A-%')),
  null::text[], 'Part C §3.1 fixture recipes never use LMP-KUTHU-* or test variants');

-- ===== seed hygiene (3) =====
select is(
  (select array_agg(v.id::text) from public.kit_tier_components c join public.product_variants v on v.id = c.variant_id
    where c.tier_id in (select id from p45_tier) and v.id::text not like '5eed0b00-%'),
  null::text[], 'FR-12 fixture recipes use only existing 02 fixture variants');
select is(
  (select count(*)::int from public.audit_log a
    where a.entity_type in ('kits', 'kit_tiers', 'poojas', 'pooja_types')
      and a.entity_id in (select id from p45_tier union all select id from public.kits where id::text like '5eed1c00-%'
                          union all select id from public.poojas where id::text like '5eed1b00-%'
                          union all select id from public.pooja_types where id::text like '5eed1a00-%')
      and (a.actor_id is not null or a.details ->> 'source' <> 'database')),
  0, 'FR-12 fixture activations are audited as the database (no actor)');
select is((select count(*)::int from public.stock_ledger_drift()), 0, 'FR-12 the stock ledger still reconciles');

select * from finish();
rollback;
