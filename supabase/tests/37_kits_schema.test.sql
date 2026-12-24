-- 04a step 4 · kit schema: six tables, the kit_image_path domain, row triggers, CHECKs, composite FKs.
-- Spec Part A §4.2 sections 1–2, AC-1 (pooja types), AC-2 (poojas), AC-3 (kits), AC-4 recipe-line CHECKs, AC-30
-- (no DELETE grant anywhere), AC-13 settings row.
--   tables and exact column sets; money columns bigint; store_settings = one row (singleton), default 1500 bp,
--   CHECK 10–9 000 in steps of 10
--   AC-1 pooja_types: store_admin inserts inactive only (NEW_ROW_INACTIVE), postgres may insert active; name 1–40
--        after trim, Tamil name 1–40 or null, slug pattern ≤ 80, unique slug
--   AC-2 poojas: name ≤ 120, description ≤ 2 000, type FK restrict; image path: own `poojas/<id>/…` or
--        `fixtures/*.svg` accepted; another row's id or the other entity's folder → IMAGE_PATH_MISMATCH; bad shape →
--        kit_image_path_check
--   AC-3 kits: default_tier_id / popular_tier_id must name a tier of the SAME kit (kits_default_tier_fk /
--        kits_popular_tier_fk, 23503); pooja FK restrict; image path rule as poojas
--   AC-4 kit_tiers CHECKs (slug ≤ 40 unique per kit, name 1–40, description 1–80 after trim, pricing mode) and
--        kit_tier_components CHECKs (role, quantity 1–999, one line per (tier, variant, role); the same variant may
--        be included AND optional); a new tier from an app caller is inactive (NEW_ROW_INACTIVE)
--   AC-30 no API role has DELETE on any of the six tables
-- The NEW_ROW_INACTIVE vs kits_tier_guard ordering on kits is tested in 40 (needs the step-5 guard).
-- Red first: fails on `relation "public.store_settings" does not exist` (nothing of 04a exists yet).
-- Own rows only (ids a3700000-…, slugs tst-p37-…, SKUs TST-P37-…); never reads kit seed rows; passes with or
-- without seed.sql. Rows are built in FR-12 order (inactive inserts only), so the step-5 guards never fire here.
begin;
create extension if not exists pgtap with schema extensions;
select plan(125);

select tests.create_user('p37-sa', array['store_admin']::public.staff_role[]);

-- in-file helpers (rolled back): run a statement as the CURRENT role and return 'sqlstate:constraint' or
-- 'sqlstate:message' (so a CHECK failure is pinned to the constraint that refused it)
create function tests.p37_con(p_sql text) returns text language plpgsql as $$
declare v_state text; v_con text; v_msg text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_con = constraint_name, v_msg = message_text;
  return v_state || ':' || coalesce(nullif(v_con, ''), v_msg);
end $$;
grant execute on function tests.p37_con(text) to anon, authenticated, service_role;

-- ===== objects (tables, domain, exact columns, triggers, indexes) =====
select has_table('public', t, 'schema: table public.' || t || ' exists')
  from unnest(array['store_settings', 'pooja_types', 'poojas', 'kits', 'kit_tiers', 'kit_tier_components']) t;
select has_domain('public', 'kit_image_path', 'AC-2 domain public.kit_image_path exists');
select columns_are('public', 'store_settings',
  array['id', 'singleton', 'kit_discount_warn_bp', 'updated_by', 'created_at', 'updated_at'],
  'AC-13 store_settings has exactly the §4.2 columns');
select columns_are('public', 'pooja_types',
  array['id', 'slug', 'name', 'name_ta', 'sort_order', 'is_active', 'updated_by', 'created_at', 'updated_at'],
  'AC-1 pooja_types has exactly the §4.2 columns');
select columns_are('public', 'poojas',
  array['id', 'pooja_type_id', 'slug', 'name', 'name_ta', 'description', 'image_path', 'sort_order', 'is_active',
        'updated_by', 'created_at', 'updated_at'],
  'AC-2 poojas has exactly the §4.2 columns');
select columns_are('public', 'kits',
  array['id', 'pooja_id', 'slug', 'name', 'name_ta', 'description', 'image_path', 'sort_order', 'is_active',
        'default_tier_id', 'popular_tier_id', 'updated_by', 'created_at', 'updated_at'],
  'AC-3 kits has exactly the §4.2 columns');
select columns_are('public', 'kit_tiers',
  array['id', 'kit_id', 'slug', 'name', 'name_ta', 'description', 'sort_order', 'is_active', 'pricing_mode',
        'fixed_price_paise', 'discount_type', 'discount_value', 'updated_by', 'created_at', 'updated_at'],
  'AC-4 kit_tiers has exactly the §4.2 columns');
select columns_are('public', 'kit_tier_components',
  array['id', 'tier_id', 'variant_id', 'role', 'quantity', 'sort_order', 'created_at', 'updated_at'],
  'AC-4 kit_tier_components has exactly the §4.2 columns');
select col_type_is('public', 'kit_tiers', 'fixed_price_paise', 'bigint', 'money: kit_tiers.fixed_price_paise is bigint paise');
select col_type_is('public', 'kit_tiers', 'discount_value', 'bigint', 'money: kit_tiers.discount_value is bigint (bp or paise)');
select col_type_is('public', 'poojas', 'image_path', 'kit_image_path', 'AC-2 poojas.image_path uses the kit_image_path domain');
select col_type_is('public', 'kits', 'image_path', 'kit_image_path', 'AC-3 kits.image_path uses the kit_image_path domain');
select col_default_is('public', 'store_settings', 'kit_discount_warn_bp', '1500', 'AC-13 discount limit defaults to 1 500 bp (15 %)');
select col_default_is('public', t, 'is_active', 'false', 'AC-1–4 ' || t || '.is_active defaults to false')
  from unnest(array['pooja_types', 'poojas', 'kits', 'kit_tiers']) t;
select has_trigger('public', tb, tg, 'schema: trigger ' || tg || ' on ' || tb || ' exists')
  from (values ('store_settings', 'store_settings_row_meta'), ('pooja_types', 'pooja_types_row_meta'),
               ('poojas', 'poojas_row_meta'), ('kits', 'kits_row_meta'), ('kit_tiers', 'kit_tiers_row_meta'),
               ('kit_tier_components', 'kit_tier_components_set_updated_at'),
               ('pooja_types', 'pooja_types_insert_inactive'), ('poojas', 'poojas_insert_inactive'),
               ('kits', 'kits_insert_inactive'), ('kit_tiers', 'kit_tiers_insert_inactive'),
               ('poojas', 'poojas_image_guard'), ('kits', 'kits_image_guard')) x(tb, tg);
select has_function('private', 'kit_image_guard', array[]::text[], 'AC-2 private.kit_image_guard() exists');
select has_index('public', tb, ix, 'schema: index ' || ix || ' exists')
  from (values ('poojas', 'poojas_type_idx'), ('kits', 'kits_pooja_idx'), ('kits', 'kits_listing_idx'),
               ('kit_tier_components', 'kit_tier_components_variant_idx')) x(tb, ix);

-- ===== AC-30 no DELETE grant on any kit table, for any API role =====
select is((select count(*)::int
             from unnest(array['store_settings', 'pooja_types', 'poojas', 'kits', 'kit_tiers', 'kit_tier_components']) t,
                  unnest(array['anon', 'authenticated', 'service_role']) r
            where has_table_privilege(r, 'public.' || t, 'DELETE')),
  0, 'AC-30 no API role (anon, authenticated, service_role) may DELETE from any of the six kit tables');

-- ===== AC-13 store_settings: exactly one row, singleton, limit CHECK =====
select is((select count(*)::int from public.store_settings), 1, 'AC-13 store_settings holds exactly one row');
select is(tests.p37_con($$ insert into public.store_settings default values $$),
  '23505:store_settings_singleton_key', 'AC-13 a second settings row is refused (singleton unique)');
select is(tests.p37_con($$ insert into public.store_settings (singleton) values (false) $$),
  '23514:store_settings_singleton_check', 'AC-13 singleton cannot be false');
select is(tests.p37_con(format($$ update public.store_settings set kit_discount_warn_bp = %s $$, v)),
  '23514:store_settings_kit_discount_warn_bp_check', 'AC-13 discount limit ' || v || ' bp is refused')
  from unnest(array[9, 0, 9010, 15, -10]) v;
select is(tests.row_count(format($$ update public.store_settings set kit_discount_warn_bp = %s $$, v)), 1,
  'AC-13 discount limit ' || v || ' bp (0.1 %–90 %, one decimal) is accepted')
  from unnest(array[10, 9000, 1250]) v;

-- ===== AC-1 pooja_types =====
select tests.as('p37-sa');
select throws_ok($$ insert into public.pooja_types (slug, name, is_active) values ('tst-p37-type-on', 'Active type', true) $$,
  'P0001', 'NEW_ROW_INACTIVE', 'AC-1 store_admin inserting an active pooja type → NEW_ROW_INACTIVE');
select is(tests.row_count($$ insert into public.pooja_types (id, slug, name, name_ta, sort_order)
                              values ('a3700000-0000-4000-8000-000000000001', 'tst-p37-type', 'P37 Type', 'பூஜை வகை', 5) $$),
  1, 'AC-1 store_admin inserts an inactive pooja type');
select tests.as('postgres');
select is((select is_active::text || '|' || updated_by::text from public.pooja_types where id = 'a3700000-0000-4000-8000-000000000001'),
  'false|' || tests.user_id('p37-sa'), 'AC-1 the new type is inactive and updated_by = the store admin');
select is(tests.row_count($$ insert into public.pooja_types (id, slug, name, is_active)
                              values ('a3700000-0000-4000-8000-000000000002', 'tst-p37-type-pg', 'P37 Seeded type', true) $$),
  1, 'AC-1 postgres (seed, no auth.uid()) may insert an active type');
select is(tests.p37_con(format($$ insert into public.pooja_types (slug, name) values ('tst-p37-t-%s', %L) $$, n, v)),
  '23514:pooja_types_name_check', 'AC-1 type name ' || d || ' is refused')
  from (values (1, '', 'empty'), (2, '   ', 'blank after trim'), (3, repeat('n', 41), 'of 41 characters')) x(n, v, d);
select is(tests.row_count($$ insert into public.pooja_types (slug, name) values ('tst-p37-t-40', repeat('n', 40)) $$),
  1, 'AC-1 a 40-character type name is accepted');
select is(tests.p37_con($$ insert into public.pooja_types (slug, name, name_ta) values ('tst-p37-t-ta', 'Ta', ' ') $$),
  '23514:pooja_types_name_ta_check', 'AC-1 a blank Tamil name is refused (null or 1–40)');
select is(tests.p37_con(format($$ insert into public.pooja_types (slug, name) values (%L, 'Slug test') $$, s)),
  '23514:pooja_types_slug_check', 'AC-1 type slug ' || d || ' is refused')
  from (values ('Tst-p37-upper', 'with capitals'), ('tst--p37', 'with a double hyphen'), ('-tst-p37', 'with a leading hyphen'),
               ('tst p37', 'with a space'), (repeat('a', 81), 'of 81 characters')) x(s, d);
select is(tests.p37_con($$ insert into public.pooja_types (slug, name) values ('tst-p37-type', 'Duplicate') $$),
  '23505:pooja_types_slug_key', 'AC-1 a duplicate type slug is refused (pooja_types_slug_key)');

-- ===== AC-2 poojas =====
select tests.as('p37-sa');
select throws_ok($$ insert into public.poojas (slug, name, is_active) values ('tst-p37-pooja-on', 'Active pooja', true) $$,
  'P0001', 'NEW_ROW_INACTIVE', 'AC-2 store_admin inserting an active pooja → NEW_ROW_INACTIVE');
select is(tests.row_count($$ insert into public.poojas (id, pooja_type_id, slug, name, description, image_path)
                              values ('a3700000-0000-4000-8000-000000000011', 'a3700000-0000-4000-8000-000000000001',
                                      'tst-p37-pooja', repeat('p', 120), repeat('d', 2000),
                                      'poojas/a3700000-0000-4000-8000-000000000011/front-1.webp') $$),
  1, 'AC-2 store_admin inserts an inactive pooja: 120-char name, 2 000-char description, image at its own path');
select is(tests.row_count($$ insert into public.poojas (id, slug, name, image_path)
                              values ('a3700000-0000-4000-8000-000000000012', 'tst-p37-pooja-2', 'P37 Pooja 2', 'fixtures/lotus.svg') $$),
  1, 'AC-2 a fixtures/*.svg image path is accepted, and a pooja needs no type');
select is(tests.p37_con($$ insert into public.poojas (slug, name) values ('tst-p37-p-121', repeat('p', 121)) $$),
  '23514:poojas_name_check', 'AC-2 a 121-character pooja name is refused');
select is(tests.p37_con($$ insert into public.poojas (slug, name, description) values ('tst-p37-p-2001', 'Long', repeat('d', 2001)) $$),
  '23514:poojas_description_check', 'AC-2 a 2 001-character description is refused');
select is(tests.p37_con($$ update public.poojas set image_path = 'poojas/a3700000-0000-4000-8000-000000000012/front.webp'
                            where id = 'a3700000-0000-4000-8000-000000000011' $$),
  'P0001:IMAGE_PATH_MISMATCH', 'AC-2 an image path naming another pooja → IMAGE_PATH_MISMATCH');
select is(tests.p37_con($$ update public.poojas set image_path = 'kits/a3700000-0000-4000-8000-000000000011/front.webp'
                            where id = 'a3700000-0000-4000-8000-000000000011' $$),
  'P0001:IMAGE_PATH_MISMATCH', 'AC-2 a kits/<own id>/… path on a pooja → IMAGE_PATH_MISMATCH');
select is(tests.p37_con($$ insert into public.poojas (id, slug, name, image_path)
                            values ('a3700000-0000-4000-8000-000000000013', 'tst-p37-pooja-3', 'P37 Pooja 3',
                                    'poojas/a3700000-0000-4000-8000-000000000011/front.webp') $$),
  'P0001:IMAGE_PATH_MISMATCH', 'AC-2 an insert whose image path names another pooja → IMAGE_PATH_MISMATCH');
select is(tests.p37_con(format($$ update public.poojas set image_path = %L where id = 'a3700000-0000-4000-8000-000000000011' $$, p)),
  '23514:kit_image_path_check', 'AC-2 image path ' || d || ' is refused by the domain')
  from (values ('poojas/not-a-uuid/front.webp', 'with a bad id'),
               ('poojas/a3700000-0000-4000-8000-000000000011/front.gif', 'with a .gif extension'),
               ('products/a3700000-0000-4000-8000-000000000011/front.webp', 'in the products folder'),
               ('fixtures/lotus.png', 'fixtures/*.png'),
               ('poojas/A3700000-0000-4000-8000-000000000011/front.webp', 'with an upper-case id')) x(p, d);
select is((select image_path::text from public.poojas where id = 'a3700000-0000-4000-8000-000000000011'),
  'poojas/a3700000-0000-4000-8000-000000000011/front-1.webp', 'AC-2 refused image changes left the path unchanged');
select is(tests.row_count($$ update public.poojas set image_path = null where id = 'a3700000-0000-4000-8000-000000000011' $$),
  1, 'AC-2 the image can be removed (null path)');
select is(tests.p37_con($$ insert into public.poojas (slug, name, pooja_type_id)
                            values ('tst-p37-p-notype', 'No such type', 'a3700000-0000-4000-8000-0000000000ff') $$),
  '23503:poojas_pooja_type_id_fkey', 'AC-2 an unknown pooja type is refused (FK)');
select is(tests.p37_con($$ insert into public.poojas (slug, name) values ('tst-p37-pooja', 'Duplicate') $$),
  '23505:poojas_slug_key', 'AC-2 a duplicate pooja slug is refused (poojas_slug_key)');
select tests.as('postgres');
select is(tests.p37_con($$ delete from public.pooja_types where id = 'a3700000-0000-4000-8000-000000000001' $$),
  '23503:poojas_pooja_type_id_fkey', 'AC-2 a type in use cannot be deleted even by postgres (on delete restrict)');

-- ===== AC-3 kits =====
select tests.as('p37-sa');
select is(tests.row_count($$ insert into public.kits (id, pooja_id, slug, name, name_ta, description, image_path, sort_order)
                              values ('a3700000-0000-4000-8000-000000000021', 'a3700000-0000-4000-8000-000000000011',
                                      'tst-p37-kit-a', repeat('k', 120), 'கிட்', repeat('d', 2000),
                                      'kits/a3700000-0000-4000-8000-000000000021/photo.avif', 10) $$),
  1, 'AC-3 store_admin inserts an inactive kit with a pooja, 120-char name, 2 000-char description and its own image');
select is(tests.row_count($$ insert into public.kits (id, slug, name)
                              values ('a3700000-0000-4000-8000-000000000022', 'tst-p37-kit-b', 'P37 Kit B') $$),
  1, 'AC-3 a kit needs no pooja');
select tests.as('postgres');
select is((select is_active::text || '|' || coalesce(default_tier_id::text, 'null') || '|' || coalesce(popular_tier_id::text, 'null')
                  || '|' || updated_by::text
             from public.kits where id = 'a3700000-0000-4000-8000-000000000021'),
  'false|null|null|' || tests.user_id('p37-sa'), 'AC-3 the new kit is inactive, has no default or popular tier, updated_by = SA');
select tests.as('p37-sa');
select is(tests.p37_con($$ insert into public.kits (slug, name) values ('tst-p37-k-121', repeat('k', 121)) $$),
  '23514:kits_name_check', 'AC-3 a 121-character kit name is refused');
select is(tests.p37_con($$ insert into public.kits (slug, name, description) values ('tst-p37-k-2001', 'Long', repeat('d', 2001)) $$),
  '23514:kits_description_check', 'AC-3 a 2 001-character kit description is refused');
select is(tests.p37_con($$ insert into public.kits (slug, name) values ('tst-p37-kit-a', 'Duplicate') $$),
  '23505:kits_slug_key', 'AC-3 a duplicate kit slug is refused (kits_slug_key)');
select is(tests.p37_con($$ update public.kits set image_path = 'kits/a3700000-0000-4000-8000-000000000022/photo.webp'
                            where id = 'a3700000-0000-4000-8000-000000000021' $$),
  'P0001:IMAGE_PATH_MISMATCH', 'AC-3 an image path naming another kit → IMAGE_PATH_MISMATCH');
select is(tests.p37_con($$ update public.kits set image_path = 'poojas/a3700000-0000-4000-8000-000000000021/photo.webp'
                            where id = 'a3700000-0000-4000-8000-000000000021' $$),
  'P0001:IMAGE_PATH_MISMATCH', 'AC-3 a poojas/<own id>/… path on a kit → IMAGE_PATH_MISMATCH');
select is(tests.row_count($$ update public.kits set image_path = 'fixtures/camphor.svg' where id = 'a3700000-0000-4000-8000-000000000022' $$),
  1, 'AC-3 a fixtures/*.svg path is accepted on a kit');
select is(tests.p37_con($$ insert into public.kits (slug, name, pooja_id) values ('tst-p37-k-nopooja', 'No pooja', 'a3700000-0000-4000-8000-0000000000ff') $$),
  '23503:kits_pooja_id_fkey', 'AC-3 an unknown pooja is refused (FK)');

-- tiers for the composite FKs (postgres, inactive, FR-12 order)
select tests.as('postgres');
insert into public.kit_tiers (id, kit_id, slug, name) values
  ('a3700000-0000-4000-8000-000000000031', 'a3700000-0000-4000-8000-000000000021', 'basic', 'Basic'),
  ('a3700000-0000-4000-8000-000000000032', 'a3700000-0000-4000-8000-000000000022', 'basic', 'Basic');
select tests.as('p37-sa');
select is(tests.p37_con($$ update public.kits set default_tier_id = 'a3700000-0000-4000-8000-000000000032'
                            where id = 'a3700000-0000-4000-8000-000000000021' $$),
  '23503:kits_default_tier_fk', 'AC-3 default_tier_id naming a tier of ANOTHER kit → 23503 kits_default_tier_fk');
select is(tests.p37_con($$ update public.kits set popular_tier_id = 'a3700000-0000-4000-8000-000000000032'
                            where id = 'a3700000-0000-4000-8000-000000000021' $$),
  '23503:kits_popular_tier_fk', 'AC-3 popular_tier_id naming a tier of ANOTHER kit → 23503 kits_popular_tier_fk');
select is(tests.p37_con($$ update public.kits set default_tier_id = 'a3700000-0000-4000-8000-0000000000ff'
                            where id = 'a3700000-0000-4000-8000-000000000021' $$),
  '23503:kits_default_tier_fk', 'AC-3 default_tier_id naming no tier at all → 23503');
select is(tests.row_count($$ update public.kits set default_tier_id = 'a3700000-0000-4000-8000-000000000031',
                                                    popular_tier_id = 'a3700000-0000-4000-8000-000000000031'
                              where id = 'a3700000-0000-4000-8000-000000000021' $$),
  1, 'AC-3 an inactive kit may name its own tier as default and popular');
select tests.as('postgres');
select is(tests.p37_con($$ delete from public.poojas where id = 'a3700000-0000-4000-8000-000000000011' $$),
  '23503:kits_pooja_id_fkey', 'AC-3 a pooja used by a kit cannot be deleted even by postgres (on delete restrict)');

-- ===== AC-4 kit_tiers CHECKs and new-tier rule (postgres: no grant exists for API roles) =====
select is(tests.p37_con(format($$ insert into public.kit_tiers (kit_id, slug, name) values ('a3700000-0000-4000-8000-000000000021', %L, 'T') $$, s)),
  '23514:kit_tiers_slug_check', 'AC-4 tier slug ' || d || ' is refused')
  from (values (repeat('s', 41), 'of 41 characters'), ('Upper', 'with capitals'), ('a_b', 'with an underscore')) x(s, d);
select is(tests.row_count($$ insert into public.kit_tiers (kit_id, slug, name, description)
                              values ('a3700000-0000-4000-8000-000000000021', repeat('s', 40), repeat('n', 40), repeat('d', 80)) $$),
  1, 'AC-4 a 40-char slug, 40-char name and 80-char description are accepted');
select is(tests.p37_con($$ insert into public.kit_tiers (kit_id, slug, name) values ('a3700000-0000-4000-8000-000000000021', 'basic', 'Again') $$),
  '23505:kit_tiers_kit_slug_key', 'AC-4 a tier slug is unique within its kit (kit_tiers_kit_slug_key)');
select is(tests.p37_con(format($$ insert into public.kit_tiers (kit_id, slug, name) values ('a3700000-0000-4000-8000-000000000021', 'n-%s', %L) $$, n, v)),
  '23514:kit_tiers_name_check', 'AC-4 tier name ' || d || ' is refused')
  from (values (1, '', 'empty'), (2, '  ', 'blank'), (3, repeat('n', 41), 'of 41 characters')) x(n, v, d);
select is(tests.p37_con(format($$ insert into public.kit_tiers (kit_id, slug, name, description) values ('a3700000-0000-4000-8000-000000000021', 'd-%s', 'D', %L) $$, n, v)),
  '23514:kit_tiers_description_check', 'AC-4 tier description ' || d || ' is refused (null or 1–80 after trim)')
  from (values (1, '', 'empty'), (2, '   ', 'blank'), (3, repeat('d', 81), 'of 81 characters')) x(n, v, d);
select is(tests.p37_con($$ insert into public.kit_tiers (kit_id, slug, name, name_ta) values ('a3700000-0000-4000-8000-000000000021', 'ta', 'Ta', repeat('த', 41)) $$),
  '23514:kit_tiers_name_ta_check', 'AC-4 a 41-character Tamil tier name is refused');
select is(tests.p37_con($$ insert into public.kit_tiers (kit_id, slug, name, pricing_mode, fixed_price_paise)
                            values ('a3700000-0000-4000-8000-000000000021', 'free', 'Free', 'free', null) $$),
  '23514:kit_tiers_pricing_mode_check', 'AC-6 an unknown pricing mode is refused');
select is((select pricing_mode || '|' || discount_type || '|' || discount_value || '|' || coalesce(fixed_price_paise::text, 'null') || '|' || is_active
             from public.kit_tiers where id = 'a3700000-0000-4000-8000-000000000031'),
  'calculated|none|0|null|false', 'AC-4 a tier defaults to calculated, no discount, inactive');
-- an app caller (auth.uid() set) can never insert an active tier, even with table privileges (owner + JWT sub)
select set_config('request.jwt.claims', json_build_object('sub', tests.user_id('p37-sa'), 'role', 'authenticated')::text, true);
select is(tests.p37_con($$ insert into public.kit_tiers (kit_id, slug, name, is_active) values ('a3700000-0000-4000-8000-000000000021', 'on', 'On', true) $$),
  'P0001:NEW_ROW_INACTIVE', 'AC-4 an active tier insert from an app caller → NEW_ROW_INACTIVE (kit_tiers_insert_inactive)');
select tests.as('postgres');
select is(tests.row_count($$ insert into public.kit_tiers (id, kit_id, slug, name, is_active)
                              values ('a3700000-0000-4000-8000-000000000033', 'a3700000-0000-4000-8000-000000000022', 'seeded', 'Seeded', false) $$),
  1, 'AC-4 postgres inserts tiers (FR-12: inserted inactive, activated later)');

-- ===== AC-4 kit_tier_components CHECKs =====
insert into public.categories (id, slug, name, is_active) values
  ('a3700000-0000-4000-8000-000000000041', 'tst-p37-cat', 'P37 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a3700000-0000-4000-8000-000000000042', 'a3700000-0000-4000-8000-000000000041', 'tst-p37-prod', 'P37 Product', true);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a3700000-0000-4000-8000-000000000043', 'a3700000-0000-4000-8000-000000000042', 'TST-P37-A', 'A', 1000, 1200, true);
select is(tests.row_count($$ insert into public.kit_tier_components (tier_id, variant_id, role, quantity)
                              values ('a3700000-0000-4000-8000-000000000031', 'a3700000-0000-4000-8000-000000000043', 'included', 999) $$),
  1, 'AC-4 an included line with quantity 999 is accepted');
select is(tests.row_count($$ insert into public.kit_tier_components (tier_id, variant_id, role, quantity)
                              values ('a3700000-0000-4000-8000-000000000031', 'a3700000-0000-4000-8000-000000000043', 'optional', 1) $$),
  1, 'AC-4 the same variant may also be an optional extra of the same tier');
select is(tests.p37_con($$ insert into public.kit_tier_components (tier_id, variant_id, role, quantity)
                            values ('a3700000-0000-4000-8000-000000000031', 'a3700000-0000-4000-8000-000000000043', 'included', 2) $$),
  '23505:kit_tier_components_line_key', 'AC-4 a variant at most once per role (kit_tier_components_line_key)');
select is(tests.p37_con(format($$ insert into public.kit_tier_components (tier_id, variant_id, role, quantity)
                                   values ('a3700000-0000-4000-8000-000000000032', 'a3700000-0000-4000-8000-000000000043', 'included', %s) $$, q)),
  '23514:kit_tier_components_quantity_check', 'AC-4 quantity ' || q || ' is refused')
  from unnest(array[0, 1000, -1]) q;
select is(tests.p37_con($$ insert into public.kit_tier_components (tier_id, variant_id, role, quantity)
                            values ('a3700000-0000-4000-8000-000000000032', 'a3700000-0000-4000-8000-000000000043', 'extra', 1) $$),
  '23514:kit_tier_components_role_check', 'AC-4 a role other than included / optional is refused');
select is(tests.p37_con($$ insert into public.kit_tier_components (tier_id, variant_id, role, quantity)
                            values ('a3700000-0000-4000-8000-000000000032', 'a3700000-0000-4000-8000-0000000000ff', 'included', 1) $$),
  '23503:kit_tier_components_variant_id_fkey', 'AC-4 an unknown variant is refused (FK)');
select is(tests.p37_con($$ delete from public.kit_tiers where id = 'a3700000-0000-4000-8000-000000000031' $$),
  '23503:kits_default_tier_fk', 'AC-4 a tier named as a kit default cannot be deleted even by postgres');
select is(tests.p37_con($$ delete from public.kit_tiers where id = 'a3700000-0000-4000-8000-000000000033' $$),
  'no error', 'AC-4 control: an unused tier with no lines can be deleted by postgres (only the FKs restrict)');

select * from finish();
rollback;
