-- 03a step 2 · AC-16 at most 8 ACTIVE images per product (IMAGE_LIMIT; hidden images do not count), AC-17
-- reactivation counts toward the limit, AC-18 a products/<id>/… path must name the row's own product
-- (IMAGE_PATH_MISMATCH, insert and update of path or product_id), AC-3 / AC-40 a categories/<id>/… image_path must
-- name the category itself. fixtures/*.svg and null paths keep working.
-- Contract (builder, spec Part A §4 sections 3 and 3b): private.product_images_guard() and
-- private.categories_image_guard() (security definer, search_path ''), P0001 'IMAGE_LIMIT' / 'IMAGE_PATH_MISMATCH';
-- triggers product_images_guard (BEFORE INSERT OR UPDATE OF storage_path, product_id, is_active ON product_images)
-- and categories_image_guard (BEFORE INSERT OR UPDATE OF image_path ON categories WHEN image_path is not null).
-- The limit applies to every caller. The concurrent 8th/9th attach race is tests/db/image-limit-concurrency.test.ts.
-- Not here: "reactivated image goes last" (sort_order = max + 10) is the service's job (admin-images-service test).
-- Own rows only (ids a2200000-…, slugs tst-p22-…); passes with or without seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(46);

select tests.create_user('p22-sa', array['store_admin']::public.staff_role[]);

-- ===== objects =====
select has_trigger('public', 'product_images', 'product_images_guard', 'AC-16 trigger product_images_guard exists');
select has_trigger('public', 'categories', 'categories_image_guard', 'AC-3 trigger categories_image_guard exists');
select has_function('private', 'product_images_guard', array[]::text[], 'AC-16 private.product_images_guard() exists');
select has_function('private', 'categories_image_guard', array[]::text[], 'AC-3 private.categories_image_guard() exists');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'private' and p.proname in ('product_images_guard', 'categories_image_guard')
              and p.prosecdef and 'search_path=""' = any(p.proconfig)), 2,
  'NFR-S5 both image guards are SECURITY DEFINER with search_path = ''''');

-- ===== fixtures (postgres) =====
insert into public.categories (id, slug, name, is_active) values
  ('a2200000-0000-4000-8000-000000000001', 'tst-p22-cat', 'P22 Category', true),
  ('a2200000-0000-4000-8000-000000000002', 'tst-p22-img', 'P22 Image category', false),
  ('a2200000-0000-4000-8000-000000000003', 'tst-p22-img2', 'P22 Other image category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a2200000-0000-4000-8000-000000000011', 'a2200000-0000-4000-8000-000000000001', 'tst-p22-eight', 'P22 Eight images', true),
  ('a2200000-0000-4000-8000-000000000012', 'a2200000-0000-4000-8000-000000000001', 'tst-p22-other', 'P22 Other product', false),
  ('a2200000-0000-4000-8000-000000000013', 'a2200000-0000-4000-8000-000000000001', 'tst-p22-hidden', 'P22 Hidden images', false),
  ('a2200000-0000-4000-8000-000000000014', 'a2200000-0000-4000-8000-000000000001', 'tst-p22-spare', 'P22 No images', false);

-- ===== AC-16 limit of 8 active images (store_admin, the app caller) =====
select tests.as('p22-sa');
select lives_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order)
                   select 'a2200000-0000-4000-8000-000000000011',
                          'products/a2200000-0000-4000-8000-000000000011/img-' || g || '.png', 'Image ' || g, 1200, 900, g * 10
                   from generate_series(1, 7) g $$,
  'AC-15 store_admin attaches 7 active images');
select lives_ok($$ insert into public.product_images (id, product_id, storage_path, alt_text, width, height, sort_order)
                   values ('a2200000-0000-4000-8000-000000000108', 'a2200000-0000-4000-8000-000000000011',
                           'products/a2200000-0000-4000-8000-000000000011/img-8.png', 'Image 8', 1200, 900, 80) $$,
  'AC-16 the 8th active image is accepted');
select throws_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order)
                    values ('a2200000-0000-4000-8000-000000000011',
                            'products/a2200000-0000-4000-8000-000000000011/img-9.png', 'Image 9', 1200, 900, 90) $$,
  'P0001', 'IMAGE_LIMIT', 'AC-16 store_admin: a 9th active image → IMAGE_LIMIT');
select tests.as('service_role');
select throws_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order)
                    values ('a2200000-0000-4000-8000-000000000011',
                            'products/a2200000-0000-4000-8000-000000000011/img-9.png', 'Image 9', 1200, 900, 90) $$,
  'P0001', 'IMAGE_LIMIT', 'AC-16 service_role: a 9th active image → IMAGE_LIMIT');
select tests.as('postgres');
select throws_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order)
                    values ('a2200000-0000-4000-8000-000000000011', 'fixtures/p22-nine.svg', 'Image 9', 1200, 900, 90) $$,
  'P0001', 'IMAGE_LIMIT', 'AC-16 postgres: a 9th active image (fixture path) → IMAGE_LIMIT');
select is((select count(*)::int from public.product_images
            where product_id = 'a2200000-0000-4000-8000-000000000011' and is_active), 8,
  'AC-16 refused inserts wrote nothing: exactly 8 active images');

-- hidden images do not count
select tests.as('p22-sa');
select lives_ok($$ insert into public.product_images (id, product_id, storage_path, alt_text, width, height, sort_order, is_active)
                   values ('a2200000-0000-4000-8000-000000000109', 'a2200000-0000-4000-8000-000000000011',
                           'products/a2200000-0000-4000-8000-000000000011/img-9.png', 'Hidden 9', 1200, 900, 90, false) $$,
  'AC-16 a hidden (inactive) 9th image may be stored');
select tests.as('postgres');
insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order, is_active)
  select 'a2200000-0000-4000-8000-000000000013', 'products/a2200000-0000-4000-8000-000000000013/h-' || g || '.png',
         'Image ' || g, 1200, 900, g * 10, g <= 7
  from generate_series(1, 10) g;    -- 7 active + 3 hidden
select tests.as('p22-sa');
select lives_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order)
                   values ('a2200000-0000-4000-8000-000000000013',
                           'products/a2200000-0000-4000-8000-000000000013/h-11.png', 'Eighth active', 1200, 900, 110) $$,
  'AC-16 hidden images are not counted: 7 active + 3 hidden accepts an 8th active');
select throws_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order)
                    values ('a2200000-0000-4000-8000-000000000013',
                            'products/a2200000-0000-4000-8000-000000000013/h-12.png', 'Ninth active', 1200, 900, 120) $$,
  'P0001', 'IMAGE_LIMIT', 'AC-16 and then refuses the 9th active');

-- ===== AC-17 reactivation counts toward the limit =====
select throws_ok($$ update public.product_images set is_active = true where id = 'a2200000-0000-4000-8000-000000000109' $$,
  'P0001', 'IMAGE_LIMIT', 'AC-17 showing a hidden image when 8 are active → IMAGE_LIMIT');
select is(tests.row_count($$ update public.product_images set alt_text = 'Image eight, new alt' where id = 'a2200000-0000-4000-8000-000000000108' $$), 1,
  'AC-17 editing alt text of an active image at the limit is allowed (not re-counted)');
select is(tests.row_count($$ update public.product_images set is_active = true where id = 'a2200000-0000-4000-8000-000000000108' $$), 1,
  'AC-17 re-saving is_active = true on an already active image at the limit is allowed');
select is(tests.row_count($$ update public.product_images set sort_order = 5 where id = 'a2200000-0000-4000-8000-000000000108' $$), 1,
  'AC-38 changing sort_order of an active image at the limit is allowed');
select is(tests.row_count($$ update public.product_images set is_active = false where id = 'a2200000-0000-4000-8000-000000000108' $$), 1,
  'AC-17 hiding an image is always allowed');
select is(tests.row_count($$ update public.product_images set is_active = true where id = 'a2200000-0000-4000-8000-000000000109' $$), 1,
  'AC-17 with 7 active, showing a hidden image is accepted');
select throws_ok($$ update public.product_images set is_active = true where id = 'a2200000-0000-4000-8000-000000000108' $$,
  'P0001', 'IMAGE_LIMIT', 'AC-17 and showing another one is refused again');
select tests.as('postgres');
select is((select count(*)::int from public.product_images
            where product_id = 'a2200000-0000-4000-8000-000000000011' and is_active), 8,
  'AC-16/17 still exactly 8 active images');
select is((select is_active::text || '|' || alt_text from public.product_images where id = 'a2200000-0000-4000-8000-000000000108'),
  'false|Image eight, new alt', 'AC-17 the refused show left the image hidden');

-- ===== AC-18 product image path belongs to its product =====
select tests.as('p22-sa');
select throws_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height)
                    values ('a2200000-0000-4000-8000-000000000012',
                            'products/a2200000-0000-4000-8000-000000000011/stolen.png', 'Wrong product', 1200, 900) $$,
  'P0001', 'IMAGE_PATH_MISMATCH', 'AC-18 insert with another product''s path → IMAGE_PATH_MISMATCH');
select throws_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height, is_active)
                    values ('a2200000-0000-4000-8000-000000000012',
                            'products/a2200000-0000-4000-8000-000000000011/stolen-hidden.png', 'Wrong, hidden', 1200, 900, false) $$,
  'P0001', 'IMAGE_PATH_MISMATCH', 'AC-18 the path rule also applies to a hidden image');
select lives_ok($$ insert into public.product_images (id, product_id, storage_path, alt_text, width, height)
                   values ('a2200000-0000-4000-8000-000000000121', 'a2200000-0000-4000-8000-000000000012',
                           'products/a2200000-0000-4000-8000-000000000012/own.png', 'Own product', 1200, 900) $$,
  'AC-18 insert with the product''s own path is accepted');
select lives_ok($$ insert into public.product_images (id, product_id, storage_path, alt_text, width, height)
                   values ('a2200000-0000-4000-8000-000000000122', 'a2200000-0000-4000-8000-000000000012',
                           'fixtures/p22-placeholder.svg', 'Fixture placeholder', 800, 800) $$,
  'AC-18 fixtures/*.svg paths keep working');
select throws_ok($$ update public.product_images set storage_path = 'products/a2200000-0000-4000-8000-000000000011/moved.png'
                     where id = 'a2200000-0000-4000-8000-000000000121' $$,
  'P0001', 'IMAGE_PATH_MISMATCH', 'AC-18 update of storage_path to another product''s folder → IMAGE_PATH_MISMATCH');
select throws_ok($$ update public.product_images set product_id = 'a2200000-0000-4000-8000-000000000013'
                     where id = 'a2200000-0000-4000-8000-000000000121' $$,
  'P0001', 'IMAGE_PATH_MISMATCH', 'AC-18 update of product_id away from the path''s product → IMAGE_PATH_MISMATCH');
select is(tests.row_count($$ update public.product_images set storage_path = 'products/a2200000-0000-4000-8000-000000000012/own-2.png'
                              where id = 'a2200000-0000-4000-8000-000000000121' $$), 1,
  'AC-18 update of storage_path within the own folder is accepted');
select is(tests.row_count($$ update public.product_images set product_id = 'a2200000-0000-4000-8000-000000000014'
                              where id = 'a2200000-0000-4000-8000-000000000122' $$), 1,
  'AC-18 a fixtures/*.svg image is not tied to a product folder (product_id change accepted)');
select tests.as('service_role');
select throws_ok($$ insert into public.product_images (product_id, storage_path, alt_text, width, height, is_active)
                    values ('a2200000-0000-4000-8000-000000000012',
                            'products/a2200000-0000-4000-8000-000000000013/svc.png', 'Wrong by service', 1200, 900, false) $$,
  'P0001', 'IMAGE_PATH_MISMATCH', 'AC-18 service_role is refused too');
select tests.as('postgres');
select is((select storage_path::text || '|' || product_id::text from public.product_images where id = 'a2200000-0000-4000-8000-000000000121'),
  'products/a2200000-0000-4000-8000-000000000012/own-2.png|a2200000-0000-4000-8000-000000000012',
  'AC-18 refused updates changed nothing');
select is((select count(*)::int from public.product_images where storage_path::text like '%stolen%' or storage_path::text like '%/svc.png'), 0,
  'AC-18 refused inserts wrote nothing');
-- moving an active image (own fixture path) onto a product that already has 8 active images counts toward the limit
select throws_ok($$ update public.product_images set product_id = 'a2200000-0000-4000-8000-000000000011'
                     where id = 'a2200000-0000-4000-8000-000000000122' $$,
  'P0001', 'IMAGE_LIMIT', 'AC-16 moving an active image onto a product with 8 active images → IMAGE_LIMIT');

-- ===== AC-3 / AC-40 category image path belongs to its category =====
select tests.as('p22-sa');
select throws_ok($$ update public.categories set image_path = 'categories/a2200000-0000-4000-8000-000000000003/x.png'
                     where id = 'a2200000-0000-4000-8000-000000000002' $$,
  'P0001', 'IMAGE_PATH_MISMATCH', 'AC-3 setting another category''s path → IMAGE_PATH_MISMATCH');
select is(tests.row_count($$ update public.categories set image_path = 'categories/a2200000-0000-4000-8000-000000000002/tile.webp'
                              where id = 'a2200000-0000-4000-8000-000000000002' $$), 1,
  'AC-3 setting the category''s own path is accepted');
select is(tests.row_count($$ update public.categories set image_path = 'categories/a2200000-0000-4000-8000-000000000002/tile-2.png'
                              where id = 'a2200000-0000-4000-8000-000000000002' $$), 1,
  'AC-40 replacing it with another own path is accepted');
select is(tests.row_count($$ update public.categories set image_path = 'fixtures/p22-tile.svg'
                              where id = 'a2200000-0000-4000-8000-000000000003' $$), 1,
  'AC-3 fixtures/*.svg category paths keep working');
select is(tests.row_count($$ update public.categories set image_path = null where id = 'a2200000-0000-4000-8000-000000000002' $$), 1,
  'AC-40 removing the image (null) is accepted');
select throws_ok($$ insert into public.categories (id, slug, name, image_path)
                    values ('a2200000-0000-4000-8000-000000000004', 'tst-p22-new', 'P22 New',
                            'categories/a2200000-0000-4000-8000-000000000003/x.png') $$,
  'P0001', 'IMAGE_PATH_MISMATCH', 'AC-3 insert with another category''s path → IMAGE_PATH_MISMATCH');
select lives_ok($$ insert into public.categories (id, slug, name, image_path)
                   values ('a2200000-0000-4000-8000-000000000005', 'tst-p22-new2', 'P22 New 2',
                           'categories/a2200000-0000-4000-8000-000000000005/x.png') $$,
  'AC-3 insert with its own id in the path is accepted');
select lives_ok($$ insert into public.categories (id, slug, name) values ('a2200000-0000-4000-8000-000000000006', 'tst-p22-new3', 'P22 New 3') $$,
  'AC-3 insert without an image is accepted');
select tests.as('postgres');
select throws_ok($$ update public.categories set image_path = 'categories/a2200000-0000-4000-8000-000000000002/x.png'
                     where id = 'a2200000-0000-4000-8000-000000000003' $$,
  'P0001', 'IMAGE_PATH_MISMATCH', 'AC-3 postgres is refused too');
select is((select string_agg(slug || '=' || coalesce(image_path::text, 'null'), ',' order by slug) from public.categories
            where id in ('a2200000-0000-4000-8000-000000000002', 'a2200000-0000-4000-8000-000000000003')),
  'tst-p22-img=null,tst-p22-img2=fixtures/p22-tile.svg', 'AC-3 refused category updates changed nothing');
select is((select count(*)::int from public.categories where id = 'a2200000-0000-4000-8000-000000000004'), 0,
  'AC-3 the refused category insert wrote nothing');

select * from finish();
rollback;
