-- 02 step 2 · AC-16 constraints, category depth, row metadata (set_row_meta), new rows inactive (FR-7),
-- no delete grant on catalogue rows, C8 no is_featured column. AC-17 (inventory row) lives in 11_ so this
-- file is fully green after migration 1 alone (tester deviation from plan step 3, logged).
-- Own rows only (`tst-p10-` slugs, `TST-P10-` SKUs); passes with or without supabase/seed.sql loaded.
begin;
create extension if not exists pgtap with schema extensions;
select plan(70);

select tests.create_user('p10-sa', array['store_admin']::public.staff_role[]);

-- ===== shape =====
select has_table('public', 'categories', 'AC-16 categories table exists');
select has_table('public', 'products', 'AC-16 products table exists');
select has_table('public', 'product_variants', 'AC-16 product_variants table exists');
select has_table('public', 'product_images', 'AC-16 product_images table exists');
select hasnt_column('public', 'products', 'is_featured', 'C8 products has no is_featured column');
select col_type_is('public', 'product_variants', 'price_paise', 'bigint', 'NFR-D1 price_paise is bigint paise');
select col_type_is('public', 'product_variants', 'mrp_paise', 'bigint', 'NFR-D1 mrp_paise is bigint paise');
select is(
  (select array_agg(t order by t) from unnest(array['categories', 'products', 'product_variants', 'product_images']) t
    where not exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = t
                       and c.column_name = 'updated_by' and c.data_type = 'uuid')
       or not exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = t
                       and c.column_name = 'is_active' and c.data_type = 'boolean' and c.is_nullable = 'NO')),
  null::text[], 'architecture: admin-editable catalogue tables carry is_active and updated_by');
select col_default_is('public', 'categories', 'is_active', 'false', 'FR-7 new categories start inactive');
select col_default_is('public', 'products', 'is_active', 'false', 'FR-7 new products start inactive');
select col_default_is('public', 'product_variants', 'is_active', 'false', 'FR-7 new variants start inactive');
select col_default_is('public', 'product_variants', 'low_stock_threshold', '5', 'R4 low-stock threshold defaults to 5');
select has_schema('private', 'NFR-S5 internal schema private exists');

-- ===== fixtures (as postgres) =====
insert into public.categories (id, slug, name, is_active) values
  ('a1000000-0000-4000-8000-000000000001', 'tst-p10-top', 'P10 Top', true),
  ('a1000000-0000-4000-8000-000000000002', 'tst-p10-other', 'P10 Other', true);
insert into public.categories (id, parent_id, slug, name, is_active) values
  ('a1000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000001', 'tst-p10-sub', 'P10 Sub', true);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a1000000-0000-4000-8000-000000000011', 'a1000000-0000-4000-8000-000000000001', 'tst-p10-prod', 'P10 Product', true);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a1000000-0000-4000-8000-000000000021', 'a1000000-0000-4000-8000-000000000011', 'TST-P10-A', 'One', 1000, 1200, true);

select is((select is_active from public.categories where slug = 'tst-p10-default'), null::boolean,
  'sanity: no tst-p10-default category yet');
insert into public.categories (slug, name) values ('tst-p10-default', 'P10 Default');
select is((select is_active from public.categories where slug = 'tst-p10-default'), false,
  'FR-7 a category inserted without is_active is inactive');

-- ===== AC-16 variant money =====
select throws_ok($$ insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise)
                    values ('a1000000-0000-4000-8000-000000000011', 'TST-P10-Z0', 'Zero', 0, 0) $$,
  '23514', null, 'AC-16 price_paise 0 is refused');
select throws_ok($$ insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise)
                    values ('a1000000-0000-4000-8000-000000000011', 'TST-P10-NEG', 'Neg', -100, 100) $$,
  '23514', null, 'AC-16 negative price_paise is refused');
select throws_ok($$ insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise)
                    values ('a1000000-0000-4000-8000-000000000011', 'TST-P10-BIG', 'Big', 100000001, 100000001) $$,
  '23514', null, 'AC-16 price_paise above 100000000 is refused');
select throws_ok($$ insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise)
                    values ('a1000000-0000-4000-8000-000000000011', 'TST-P10-MRP', 'Mrp', 1000, 999) $$,
  '23514', null, 'AC-16 mrp_paise below price_paise is refused');
select lives_ok($$ insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise)
                   values ('a1000000-0000-4000-8000-000000000011', 'TST-P10-EQ', 'Equal', 1000, 1000) $$,
  'AC-16 mrp_paise equal to price_paise is accepted');
select throws_ok($$ update public.product_variants set mrp_paise = 500 where sku = 'TST-P10-A' $$,
  '23514', null, 'AC-16 an update that puts mrp below price is refused');

-- ===== AC-16 SKU =====
select throws_ok($$ insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise)
                    values ('a1000000-0000-4000-8000-000000000011', 'tst-p10-lower', 'L', 100, 100) $$,
  '23514', null, 'AC-16 lowercase SKU is refused');
select throws_ok($$ insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise)
                    values ('a1000000-0000-4000-8000-000000000011', 'T', 'L', 100, 100) $$,
  '23514', null, 'AC-16 one-character SKU is refused');
select throws_ok($$ insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise)
                    values ('a1000000-0000-4000-8000-000000000011', '-TST-P10', 'L', 100, 100) $$,
  '23514', null, 'AC-16 SKU starting with a hyphen is refused');
select throws_ok($$ insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise)
                    values ('a1000000-0000-4000-8000-000000000011', 'TST P10', 'L', 100, 100) $$,
  '23514', null, 'AC-16 SKU with a space is refused');
select throws_ok($$ insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise)
                    values ('a1000000-0000-4000-8000-000000000011', 'T' || repeat('X', 40), 'L', 100, 100) $$,
  '23514', null, 'AC-16 41-character SKU is refused');
select lives_ok($$ insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise)
                   values ('a1000000-0000-4000-8000-000000000011', 'T' || repeat('X', 39), 'L', 100, 100) $$,
  'AC-16 40-character SKU is accepted');
select throws_ok($$ insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise)
                    values ('a1000000-0000-4000-8000-000000000011', 'TST-P10-A', 'Dup', 100, 100) $$,
  '23505', null, 'AC-16 duplicate SKU is refused');

-- ===== AC-16 slugs =====
select throws_ok($$ insert into public.categories (slug, name) values ('Tst-P10-Caps', 'Caps') $$,
  '23514', null, 'AC-16 category slug with capitals is refused');
select throws_ok($$ insert into public.categories (slug, name) values ('tst p10', 'Space') $$,
  '23514', null, 'AC-16 category slug with a space is refused');
select throws_ok($$ insert into public.categories (slug, name) values ('-tst-p10', 'Lead') $$,
  '23514', null, 'AC-16 category slug with a leading hyphen is refused');
select throws_ok($$ insert into public.categories (slug, name) values ('tst--p10', 'Double') $$,
  '23514', null, 'AC-16 category slug with a double hyphen is refused');
select throws_ok($$ insert into public.categories (slug, name) values ('tst-p10-' || repeat('a', 73), 'Long') $$,
  '23514', null, 'AC-16 81-character category slug is refused');
select lives_ok($$ insert into public.categories (slug, name) values ('tst-p10-' || repeat('a', 72), 'Max') $$,
  'AC-16 80-character category slug is accepted');
select throws_ok($$ insert into public.categories (slug, name) values ('tst-p10-top', 'Dup') $$,
  '23505', null, 'AC-16 duplicate category slug is refused');
select throws_ok($$ insert into public.products (category_id, slug, name)
                    values ('a1000000-0000-4000-8000-000000000001', 'tst_p10_under', 'Under') $$,
  '23514', null, 'AC-16 product slug with underscores is refused');
select throws_ok($$ insert into public.products (category_id, slug, name)
                    values ('a1000000-0000-4000-8000-000000000001', 'tst-p10-prod', 'Dup') $$,
  '23505', null, 'AC-16 duplicate product slug is refused');
select throws_ok($$ insert into public.products (category_id, slug, name)
                    values ('a1000000-0000-4000-8000-000000000001', 'tst-p10-blank', '   ') $$,
  '23514', null, 'AC-16 blank product name is refused');

-- ===== AC-16 images =====
select throws_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height)
                    values ('a1000000-0000-4000-8000-000000000011', 'fixtures/lamp.svg', 'ab', 800, 800) $$,
  '23514', null, 'AC-16 alt_text of 2 characters is refused');
select lives_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height)
                   values ('a1000000-0000-4000-8000-000000000011', 'fixtures/lamp.svg', 'abc', 800, 800) $$,
  'AC-16 alt_text of 3 characters is accepted');
select lives_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height)
                   values ('a1000000-0000-4000-8000-000000000011', 'fixtures/lamp.svg', repeat('a', 200), 800, 800) $$,
  'AC-16 alt_text of 200 characters is accepted');
select throws_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height)
                    values ('a1000000-0000-4000-8000-000000000011', 'fixtures/lamp.svg', repeat('a', 201), 800, 800) $$,
  '23514', null, 'AC-16 alt_text of 201 characters is refused');
select lives_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height)
                   values ('a1000000-0000-4000-8000-000000000011',
                           'products/0b0c8a52-2f7e-4a43-9d6b-6c2a9f1e0d11/front-view.webp', 'Front view', 1200, 1200) $$,
  'AC-16 a Storage path products/<uuid>/<name>.webp is accepted');
select throws_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height)
                    values ('a1000000-0000-4000-8000-000000000011', 'https://cdn.example.test/lamp.png', 'Remote', 800, 800) $$,
  '23514', null, 'AC-16 a full URL as image path is refused');
select throws_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height)
                    values ('a1000000-0000-4000-8000-000000000011', 'products/not-a-uuid/front.webp', 'Bad', 800, 800) $$,
  '23514', null, 'AC-16 a Storage path without a uuid folder is refused');
select throws_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height)
                    values ('a1000000-0000-4000-8000-000000000011',
                            'products/0b0c8a52-2f7e-4a43-9d6b-6c2a9f1e0d11/front.gif', 'Gif', 800, 800) $$,
  '23514', null, 'AC-16 an image path with a .gif extension is refused');
select throws_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height)
                    values ('a1000000-0000-4000-8000-000000000011', 'fixtures/../secret.svg', 'Dots', 800, 800) $$,
  '23514', null, 'AC-16 an image path with ../ is refused');
select throws_ok($$ update public.categories set image_path = 'fixtures/Lamp.SVG' where slug = 'tst-p10-top' $$,
  '23514', null, 'AC-16 category image_path uses the same path rule');

-- ===== AC-16 specifications =====
select throws_ok($$ update public.products set specifications = '{"label":"a","value":"b"}' where slug = 'tst-p10-prod' $$,
  '23514', null, 'AC-16 specifications must be an array');
select throws_ok($$ update public.products set specifications = '[{"label":"a","value":"b","x":"c"}]' where slug = 'tst-p10-prod' $$,
  '23514', null, 'AC-16 a specification with an extra key is refused');
select throws_ok($$ update public.products set specifications = '[{"label":"a","value":5}]' where slug = 'tst-p10-prod' $$,
  '23514', null, 'AC-16 a specification value must be a string');
select throws_ok($$ update public.products set specifications = '[{"label":" ","value":"b"}]' where slug = 'tst-p10-prod' $$,
  '23514', null, 'AC-16 a blank specification label is refused');
select throws_ok($$ update public.products set specifications =
                      (select jsonb_agg(jsonb_build_object('label', 'L' || i, 'value', 'V')) from generate_series(1, 21) i)
                    where slug = 'tst-p10-prod' $$,
  '23514', null, 'AC-16 more than 20 specifications are refused');
select lives_ok($$ update public.products set specifications =
                     (select jsonb_agg(jsonb_build_object('label', 'L' || i, 'value', 'V')) from generate_series(1, 20) i)
                   where slug = 'tst-p10-prod' $$,
  'AC-16 20 specifications are accepted');
update public.products set specifications = '[{"label":"Material","value":"Brass"},{"label":"Height","value":"6 inch"}]'
 where slug = 'tst-p10-prod';
select is((select specifications -> 0 ->> 'label' from public.products where slug = 'tst-p10-prod'), 'Material',
  'AC-10 specifications keep their stored order');

-- ===== AC-16 category tree =====
select throws_ok($$ update public.categories set parent_id = id where slug = 'tst-p10-other' $$,
  '23514', null, 'AC-16 a category cannot be its own parent');
select throws_ok($$ insert into public.categories (parent_id, slug, name)
                    values ('a1000000-0000-4000-8000-000000000003', 'tst-p10-deep', 'Deep') $$,
  'P0001', 'CATEGORY_DEPTH', 'AC-16 a third level (child of a sub-category) raises CATEGORY_DEPTH');
select throws_ok($$ update public.categories set parent_id = 'a1000000-0000-4000-8000-000000000002' where slug = 'tst-p10-top' $$,
  'P0001', 'CATEGORY_DEPTH', 'AC-16 a category with children cannot get a parent (CATEGORY_DEPTH)');
select lives_ok($$ update public.categories set parent_id = 'a1000000-0000-4000-8000-000000000002' where slug = 'tst-p10-sub' $$,
  'AC-16 a sub-category can move to another top-level parent');

-- ===== row metadata (set_row_meta) =====
select tests.as('p10-sa');
insert into public.categories (slug, name, created_at, updated_by)
  values ('tst-p10-api', 'P10 Api', '2000-01-01T00:00:00Z', null);
select is((select created_at from public.categories where slug = 'tst-p10-api'), now(),
  'architecture: created_at is forced to now() for API callers');
select is((select updated_by from public.categories where slug = 'tst-p10-api'), tests.user_id('p10-sa'),
  'architecture: updated_by is the caller, whatever was sent');
update public.categories set created_at = '2001-01-01T00:00:00Z', updated_at = '2001-01-01T00:00:00Z', name = 'P10 Api 2'
 where slug = 'tst-p10-api';
select is((select created_at from public.categories where slug = 'tst-p10-api'), now(),
  'architecture: an update cannot change created_at');
select is((select updated_at from public.categories where slug = 'tst-p10-api'), now(),
  'architecture: an update sets updated_at to now()');
select tests.as('postgres');
insert into public.categories (slug, name, created_at) values ('tst-p10-seed', 'P10 Seed', '2026-01-01T00:00:00Z');
select is((select created_at from public.categories where slug = 'tst-p10-seed'), '2026-01-01T00:00:00Z'::timestamptz,
  'C8 the database (seed, no JWT) may set created_at explicitly');
select is((select updated_by from public.categories where slug = 'tst-p10-seed'), null::uuid,
  'architecture: updated_by is null for database writes');
update public.products set updated_by = tests.user_id('p10-sa') where slug = 'tst-p10-prod';
select is((select updated_by from public.products where slug = 'tst-p10-prod'), null::uuid,
  'architecture: updated_by cannot be forged on update');
select is((select is_active from public.product_images where alt_text = 'abc'), true,
  'spec: product images default to active');

-- ===== FR-7 no delete on catalogue rows =====
select is(
  (select array_agg(r || ':' || t order by r, t)
     from unnest(array['anon', 'authenticated', 'service_role']) r,
          unnest(array['categories', 'products', 'product_variants']) t
    where has_table_privilege(r, 'public.' || t, 'DELETE') or has_table_privilege(r, 'public.' || t, 'TRUNCATE')),
  null::text[], 'FR-7 no API role may delete or truncate categories, products or variants');
select ok(has_table_privilege('authenticated', 'public.product_images', 'DELETE'),
  'FR-7 images may be deleted (store_admin via RLS)');
select ok(not has_table_privilege('anon', 'public.product_images', 'DELETE'), 'FR-7 anon cannot delete images');

select * from finish();
rollback;
