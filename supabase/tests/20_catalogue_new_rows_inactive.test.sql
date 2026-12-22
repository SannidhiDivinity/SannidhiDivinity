-- 03a step 2 · AC-19 new catalogue rows start inactive for app callers; AC-20 no deletes on categories,
-- products, variants; AC-2 / AC-6 / AC-10 rows created by store_admin are inactive with updated_by = caller and
-- a new variant gets its inventory row 0/0 (02 AC-17).
-- Contract (builder, spec Part A §4 section 1): private.catalogue_insert_inactive() (security definer,
-- search_path '') raising P0001 'NEW_ROW_INACTIVE' when new.is_active and auth.uid() is not null; BEFORE INSERT
-- triggers categories_insert_inactive, products_insert_inactive, product_variants_insert_inactive. postgres and
-- service_role (auth.uid() null) are not affected. Insert only: activation by UPDATE stays allowed.
-- Own rows only (ids a2000000-…, slugs tst-p20-…, SKUs TST-P20-…); passes with or without seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

select tests.create_user('p20-sa', array['store_admin']::public.staff_role[]);

-- ===== objects =====
select has_trigger('public', 'categories', 'categories_insert_inactive', 'AC-19 trigger categories_insert_inactive exists');
select has_trigger('public', 'products', 'products_insert_inactive', 'AC-19 trigger products_insert_inactive exists');
select has_trigger('public', 'product_variants', 'product_variants_insert_inactive', 'AC-19 trigger product_variants_insert_inactive exists');
select has_function('private', 'catalogue_insert_inactive', array[]::text[], 'AC-19 private.catalogue_insert_inactive() exists');
select ok(coalesce((select p.prosecdef and 'search_path=""' = any(p.proconfig) from pg_proc p
                     join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'private' and p.proname = 'catalogue_insert_inactive'), false),
  'NFR-S5 catalogue_insert_inactive is SECURITY DEFINER with search_path = ''''');

-- ===== fixtures (postgres) =====
insert into public.categories (id, slug, name, is_active) values
  ('a2000000-0000-4000-8000-000000000001', 'tst-p20-cat', 'P20 Category', true),
  ('a2000000-0000-4000-8000-000000000002', 'tst-p20-off', 'P20 Inactive category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a2000000-0000-4000-8000-000000000011', 'a2000000-0000-4000-8000-000000000001', 'tst-p20-prod', 'P20 Product', true);

-- ===== AC-19 store_admin cannot insert an active row =====
select tests.as('p20-sa');
select throws_ok($$ insert into public.categories (slug, name, is_active) values ('tst-p20-sa-active', 'Active by SA', true) $$,
  'P0001', 'NEW_ROW_INACTIVE', 'AC-19 store_admin inserting an active category → NEW_ROW_INACTIVE');
select throws_ok($$ insert into public.products (category_id, slug, name, is_active)
                    values ('a2000000-0000-4000-8000-000000000001', 'tst-p20-sa-active', 'Active by SA', true) $$,
  'P0001', 'NEW_ROW_INACTIVE', 'AC-19 store_admin inserting an active product → NEW_ROW_INACTIVE');
select throws_ok($$ insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active)
                    values ('a2000000-0000-4000-8000-000000000029', 'a2000000-0000-4000-8000-000000000011',
                            'TST-P20-SA-ACTIVE', 'Active by SA', 1000, 1000, true) $$,
  'P0001', 'NEW_ROW_INACTIVE', 'AC-19 store_admin inserting an active variant → NEW_ROW_INACTIVE');
select tests.as('postgres');
select is((select count(*)::int from public.categories where slug = 'tst-p20-sa-active'), 0,
  'AC-19 the refused category insert wrote nothing');
select is((select count(*)::int from public.products where slug = 'tst-p20-sa-active'), 0,
  'AC-19 the refused product insert wrote nothing');
select is((select count(*)::int from public.product_variants where sku = 'TST-P20-SA-ACTIVE'), 0,
  'AC-19 the refused variant insert wrote nothing');
select is((select count(*)::int from public.inventory_levels where variant_id = 'a2000000-0000-4000-8000-000000000029'), 0,
  'AC-19 the refused variant insert created no inventory row');

-- ===== AC-2 / AC-6 / AC-10 store_admin creates inactive rows =====
select tests.as('p20-sa');
select lives_ok($$ insert into public.categories (id, slug, name, name_ta, sort_order)
                   values ('a2000000-0000-4000-8000-000000000003', 'tst-p20-new-cat', 'P20 New category', 'புதிய வகை', 3) $$,
  'AC-2 store_admin creates a category without is_active');
select lives_ok($$ insert into public.categories (id, slug, name, is_active)
                   values ('a2000000-0000-4000-8000-000000000004', 'tst-p20-new-cat2', 'P20 Explicit inactive', false) $$,
  'AC-19 store_admin may insert is_active = false explicitly');
select lives_ok($$ insert into public.products (id, category_id, slug, name)
                   values ('a2000000-0000-4000-8000-000000000012', 'a2000000-0000-4000-8000-000000000001', 'tst-p20-new-prod', 'P20 New product') $$,
  'AC-6 store_admin creates a product');
select lives_ok($$ insert into public.products (id, category_id, slug, name, is_active)
                   values ('a2000000-0000-4000-8000-000000000013', 'a2000000-0000-4000-8000-000000000002', 'tst-p20-new-prod2', 'P20 In inactive category', false) $$,
  'AC-6 store_admin may create a product in an inactive category');
select lives_ok($$ insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise)
                   values ('a2000000-0000-4000-8000-000000000021', 'a2000000-0000-4000-8000-000000000011', 'TST-P20-NEW', 'New', 4950, 5000) $$,
  'AC-10 store_admin creates a variant');
select tests.as('postgres');
select is((select is_active::text || '|' || coalesce(updated_by::text, 'null') from public.categories
            where id = 'a2000000-0000-4000-8000-000000000003'),
  'false|' || tests.user_id('p20-sa'), 'AC-2 the new category is inactive with updated_by = the store admin');
select is((select is_active::text || '|' || coalesce(updated_by::text, 'null') from public.products
            where id = 'a2000000-0000-4000-8000-000000000012'),
  'false|' || tests.user_id('p20-sa'), 'AC-6 the new product is inactive with updated_by = the store admin');
select is((select is_active::text || '|' || coalesce(updated_by::text, 'null') from public.products
            where id = 'a2000000-0000-4000-8000-000000000013'),
  'false|' || tests.user_id('p20-sa'), 'AC-6 the product in an inactive category is inactive with updated_by = the store admin');
select is((select is_active::text || '|' || coalesce(updated_by::text, 'null') || '|' || price_paise || '|' || mrp_paise
             from public.product_variants where id = 'a2000000-0000-4000-8000-000000000021'),
  'false|' || tests.user_id('p20-sa') || '|4950|5000', 'AC-10 the new variant is inactive, updated_by = the store admin, paise stored');
select is((select on_hand || '/' || reserved from public.inventory_levels where variant_id = 'a2000000-0000-4000-8000-000000000021'),
  '0/0', 'AC-10 the new variant has its inventory row 0/0 (02 AC-17)');

-- the rule is insert-only: store_admin can activate by UPDATE (category has no prerequisite; product needs a variant, 21)
select tests.as('p20-sa');
select is(tests.row_count($$ update public.categories set is_active = true where id = 'a2000000-0000-4000-8000-000000000003' $$), 1,
  'AC-4 store_admin activates the new category by UPDATE (insert-only rule)');
select is(tests.row_count($$ update public.product_variants set is_active = true where id = 'a2000000-0000-4000-8000-000000000021' $$), 1,
  'AC-13 store_admin activates the new variant by UPDATE (insert-only rule)');
select tests.as('postgres');
select is((select is_active from public.categories where id = 'a2000000-0000-4000-8000-000000000003'), true,
  'AC-4 the category is now active');

-- ===== AC-19 postgres and service_role are not affected (seeds, fixtures, scripts) =====
select lives_ok($$ insert into public.categories (id, slug, name, is_active) values ('a2000000-0000-4000-8000-000000000005', 'tst-p20-pg-cat', 'P20 PG', true) $$,
  'AC-19 postgres inserts an active category');
select lives_ok($$ insert into public.products (id, category_id, slug, name, is_active)
                   values ('a2000000-0000-4000-8000-000000000014', 'a2000000-0000-4000-8000-000000000005', 'tst-p20-pg-prod', 'P20 PG', true) $$,
  'AC-19 postgres inserts an active product');
select lives_ok($$ insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active)
                   values ('a2000000-0000-4000-8000-000000000022', 'a2000000-0000-4000-8000-000000000014', 'TST-P20-PG', 'PG', 100, 100, true) $$,
  'AC-19 postgres inserts an active variant');
select tests.as('service_role');
select lives_ok($$ insert into public.categories (id, slug, name, is_active) values ('a2000000-0000-4000-8000-000000000006', 'tst-p20-svc-cat', 'P20 SVC', true) $$,
  'AC-19 service_role inserts an active category');
select lives_ok($$ insert into public.products (id, category_id, slug, name, is_active)
                   values ('a2000000-0000-4000-8000-000000000015', 'a2000000-0000-4000-8000-000000000006', 'tst-p20-svc-prod', 'P20 SVC', true) $$,
  'AC-19 service_role inserts an active product');
select lives_ok($$ insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active)
                   values ('a2000000-0000-4000-8000-000000000023', 'a2000000-0000-4000-8000-000000000015', 'TST-P20-SVC', 'SVC', 100, 100, true) $$,
  'AC-19 service_role inserts an active variant');
select tests.as('postgres');
select is((select count(*)::int from public.categories
            where id in ('a2000000-0000-4000-8000-000000000005', 'a2000000-0000-4000-8000-000000000006') and is_active), 2,
  'AC-19 both non-app category inserts are stored active');
select is((select count(*)::int from public.product_variants
            where id in ('a2000000-0000-4000-8000-000000000022', 'a2000000-0000-4000-8000-000000000023') and is_active), 2,
  'AC-19 both non-app variant inserts are stored active');

-- ===== AC-20 no deletes on categories, products, variants =====
select tests.as('p20-sa');
select throws_ok($$ delete from public.categories where id = 'a2000000-0000-4000-8000-000000000004' $$, '42501', null,
  'AC-20 store_admin cannot delete a category (42501)');
select throws_ok($$ delete from public.products where id = 'a2000000-0000-4000-8000-000000000013' $$, '42501', null,
  'AC-20 store_admin cannot delete a product (42501)');
select throws_ok($$ delete from public.product_variants where id = 'a2000000-0000-4000-8000-000000000021' $$, '42501', null,
  'AC-20 store_admin cannot delete a variant (42501)');
select tests.as('service_role');
select throws_ok($$ delete from public.categories where id = 'a2000000-0000-4000-8000-000000000004' $$, '42501', null,
  'AC-20 service_role cannot delete a category (42501)');
select throws_ok($$ delete from public.products where id = 'a2000000-0000-4000-8000-000000000013' $$, '42501', null,
  'AC-20 service_role cannot delete a product (42501)');
select throws_ok($$ delete from public.product_variants where id = 'a2000000-0000-4000-8000-000000000021' $$, '42501', null,
  'AC-20 service_role cannot delete a variant (42501)');
select tests.as('postgres');
select is((select count(*)::int from public.categories where id = 'a2000000-0000-4000-8000-000000000004'), 1,
  'AC-20 the category is still there');
select is((select count(*)::int from public.products where id = 'a2000000-0000-4000-8000-000000000013'), 1,
  'AC-20 the product is still there');
select is((select count(*)::int from public.product_variants where id = 'a2000000-0000-4000-8000-000000000021'), 1,
  'AC-20 the variant is still there');
select ok(not has_table_privilege('authenticated', 'public.categories', 'DELETE')
          and not has_table_privilege('authenticated', 'public.products', 'DELETE')
          and not has_table_privilege('authenticated', 'public.product_variants', 'DELETE'),
  'AC-20 authenticated has no DELETE grant on categories, products, variants (02 grants unchanged)');
select ok(has_table_privilege('authenticated', 'public.product_images', 'DELETE'),
  'AC-20 the 02 product_images DELETE grant stays as it is (unused by 03a; 13/19 unchanged)');

select * from finish();
rollback;
