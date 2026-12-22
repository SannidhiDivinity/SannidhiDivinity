-- 03a step 2 · AC-8 a product needs an active variant to be activated (every caller); AC-9 deactivation is always
-- allowed; AC-13 deactivating the last active variant of an active product is allowed and leaves the product's
-- is_active unchanged; AC-36 / D6 warnings (no image, inactive category or parent, zero stock) never block.
-- Contract (builder, spec Part A §4 section 2): private.products_activation_guard() (security definer,
-- search_path '') raising P0001 'PRODUCT_NEEDS_ACTIVE_VARIANT'; trigger products_activation_guard
-- BEFORE UPDATE OF is_active ON public.products, only when new.is_active and not old.is_active.
-- Own rows only (ids a2100000-…, slugs tst-p21-…, SKUs TST-P21-…); passes with or without seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(35);

select tests.create_user('p21-sa', array['store_admin']::public.staff_role[]);

-- ===== objects =====
select has_trigger('public', 'products', 'products_activation_guard', 'AC-8 trigger products_activation_guard exists');
select has_function('private', 'products_activation_guard', array[]::text[], 'AC-8 private.products_activation_guard() exists');
select ok(coalesce((select p.prosecdef and 'search_path=""' = any(p.proconfig) from pg_proc p
                     join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'private' and p.proname = 'products_activation_guard'), false),
  'NFR-S5 products_activation_guard is SECURITY DEFINER with search_path = ''''');

-- ===== fixtures (postgres) =====
insert into public.categories (id, parent_id, slug, name, is_active) values
  ('a2100000-0000-4000-8000-000000000001', null, 'tst-p21-cat', 'P21 Active', true),
  ('a2100000-0000-4000-8000-000000000002', null, 'tst-p21-off', 'P21 Inactive', false),
  ('a2100000-0000-4000-8000-000000000003', null, 'tst-p21-par', 'P21 Inactive parent', false);
insert into public.categories (id, parent_id, slug, name, is_active) values
  ('a2100000-0000-4000-8000-000000000004', 'a2100000-0000-4000-8000-000000000003', 'tst-p21-kid', 'P21 Child of inactive', true);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a2100000-0000-4000-8000-000000000011', 'a2100000-0000-4000-8000-000000000001', 'tst-p21-novar', 'P21 No variants', false),
  ('a2100000-0000-4000-8000-000000000012', 'a2100000-0000-4000-8000-000000000001', 'tst-p21-inact', 'P21 Inactive variant only', false),
  ('a2100000-0000-4000-8000-000000000013', 'a2100000-0000-4000-8000-000000000001', 'tst-p21-one', 'P21 One active variant', false),
  ('a2100000-0000-4000-8000-000000000014', 'a2100000-0000-4000-8000-000000000002', 'tst-p21-warn', 'P21 Warnings only', false),
  ('a2100000-0000-4000-8000-000000000015', 'a2100000-0000-4000-8000-000000000004', 'tst-p21-warn2', 'P21 Inactive parent', false),
  ('a2100000-0000-4000-8000-000000000016', 'a2100000-0000-4000-8000-000000000001', 'tst-p21-legacy', 'P21 Active, no active variant', true),
  ('a2100000-0000-4000-8000-000000000017', 'a2100000-0000-4000-8000-000000000001', 'tst-p21-last', 'P21 Last variant', true),
  ('a2100000-0000-4000-8000-000000000018', 'a2100000-0000-4000-8000-000000000001', 'tst-p21-other', 'P21 Variant elsewhere', false);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a2100000-0000-4000-8000-000000000021', 'a2100000-0000-4000-8000-000000000012', 'TST-P21-INACT', 'Inactive', 100, 100, false),
  ('a2100000-0000-4000-8000-000000000022', 'a2100000-0000-4000-8000-000000000013', 'TST-P21-ONE-A', 'Active', 100, 100, true),
  ('a2100000-0000-4000-8000-000000000023', 'a2100000-0000-4000-8000-000000000013', 'TST-P21-ONE-B', 'Inactive', 100, 100, false),
  ('a2100000-0000-4000-8000-000000000024', 'a2100000-0000-4000-8000-000000000014', 'TST-P21-WARN', 'Active, zero stock', 100, 100, true),
  ('a2100000-0000-4000-8000-000000000025', 'a2100000-0000-4000-8000-000000000015', 'TST-P21-WARN2', 'Active', 100, 100, true),
  ('a2100000-0000-4000-8000-000000000026', 'a2100000-0000-4000-8000-000000000017', 'TST-P21-LAST', 'Only active', 100, 100, true),
  -- tst-p21-legacy keeps one inactive variant; tst-p21-other has none of its own (other products' active variants must not count)
  ('a2100000-0000-4000-8000-000000000027', 'a2100000-0000-4000-8000-000000000016', 'TST-P21-LEGACY', 'Inactive', 100, 100, false);

-- ===== AC-8 refused for every caller, nothing changes =====
select tests.as('p21-sa');
select throws_ok($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000011' $$,
  'P0001', 'PRODUCT_NEEDS_ACTIVE_VARIANT', 'AC-8 store_admin activating a product with no variants → PRODUCT_NEEDS_ACTIVE_VARIANT');
select throws_ok($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000012' $$,
  'P0001', 'PRODUCT_NEEDS_ACTIVE_VARIANT', 'AC-8 store_admin activating a product whose only variant is inactive → refused');
select throws_ok($$ update public.products set is_active = true, name = 'P21 Renamed' where id = 'a2100000-0000-4000-8000-000000000012' $$,
  'P0001', 'PRODUCT_NEEDS_ACTIVE_VARIANT', 'AC-8 an activation combined with another edit is refused as a whole');
select throws_ok($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000018' $$,
  'P0001', 'PRODUCT_NEEDS_ACTIVE_VARIANT', 'AC-8 a product with no variant of its own is refused (other products'' variants do not count)');
select tests.as('service_role');
select throws_ok($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000011' $$,
  'P0001', 'PRODUCT_NEEDS_ACTIVE_VARIANT', 'AC-8 service_role is refused too');
select throws_ok($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000012' $$,
  'P0001', 'PRODUCT_NEEDS_ACTIVE_VARIANT', 'AC-8 service_role: inactive variant only → refused');
select tests.as('postgres');
select throws_ok($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000011' $$,
  'P0001', 'PRODUCT_NEEDS_ACTIVE_VARIANT', 'AC-8 postgres (database) is refused too');
select throws_ok($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000012' $$,
  'P0001', 'PRODUCT_NEEDS_ACTIVE_VARIANT', 'AC-8 postgres: inactive variant only → refused');
select is((select string_agg(slug || '=' || is_active::text || '|' || name, ',' order by slug) from public.products
            where id in ('a2100000-0000-4000-8000-000000000011', 'a2100000-0000-4000-8000-000000000012', 'a2100000-0000-4000-8000-000000000018')),
  'tst-p21-inact=false|P21 Inactive variant only,tst-p21-novar=false|P21 No variants,tst-p21-other=false|P21 Variant elsewhere',
  'AC-8 refused activations changed nothing (still inactive, name unchanged)');
select is((select count(*)::int from public.audit_log
            where entity_id in ('a2100000-0000-4000-8000-000000000011', 'a2100000-0000-4000-8000-000000000012')), 0,
  'AC-8 refused activations wrote no audit entry');

-- ===== AC-8 ≥ 1 active variant → activates; D6 warnings never block =====
select tests.as('p21-sa');
select is(tests.row_count($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000013' $$), 1,
  'AC-8 store_admin activates a product with one active variant (and one inactive)');
select is(tests.row_count($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000014' $$), 1,
  'AC-36/D6 inactive category, no image and zero stock are warnings only: activation accepted');
select is(tests.row_count($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000015' $$), 1,
  'AC-36/D6 active category under an inactive parent is a warning only: activation accepted');
select tests.as('postgres');
select is((select count(*)::int from public.products
            where id in ('a2100000-0000-4000-8000-000000000013', 'a2100000-0000-4000-8000-000000000014',
                         'a2100000-0000-4000-8000-000000000015') and is_active), 3,
  'AC-8 the three products are now active');
select is((select count(*)::int from public.product_images
            where product_id in ('a2100000-0000-4000-8000-000000000014', 'a2100000-0000-4000-8000-000000000015')), 0,
  'AC-36 (precondition) the warning-only products have no image');
select is((select coalesce(sum(il.on_hand), 0)::int from public.inventory_levels il
            where il.variant_id = 'a2100000-0000-4000-8000-000000000024'), 0,
  'AC-36 (precondition) the warning-only variant has zero stock');

-- once a variant is activated, the product can be activated
select tests.as('p21-sa');
select is(tests.row_count($$ update public.product_variants set is_active = true where id = 'a2100000-0000-4000-8000-000000000021' $$), 1,
  'AC-13 store_admin activates the inactive variant');
select is(tests.row_count($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000012' $$), 1,
  'AC-8 the product activates once it has an active variant');

-- ===== guard fires only on inactive → active =====
-- tst-p21-legacy is active without an active variant (inserted by postgres, like 02 fx-no-active-variant)
select is(tests.row_count($$ update public.products set name = 'P21 Legacy renamed' where id = 'a2100000-0000-4000-8000-000000000016' $$), 1,
  'AC-8 editing another column of an active product with no active variant is allowed');
select is(tests.row_count($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000016' $$), 1,
  'AC-8 setting is_active = true on an already active product (no change) is allowed');
select tests.as('service_role');
select is(tests.row_count($$ update public.products set sort_order = 7 where id = 'a2100000-0000-4000-8000-000000000016' $$), 1,
  'AC-8 service_role edits of an active product without an active variant are allowed');

-- ===== AC-9 deactivation always allowed =====
select tests.as('p21-sa');
select is(tests.row_count($$ update public.products set is_active = false where id = 'a2100000-0000-4000-8000-000000000016' $$), 1,
  'AC-9 store_admin deactivates a product with no active variant');
select is(tests.row_count($$ update public.products set is_active = false where id = 'a2100000-0000-4000-8000-000000000013' $$), 1,
  'AC-9 store_admin deactivates a live product');
select tests.as('postgres');
select is((select count(*)::int from public.products
            where id in ('a2100000-0000-4000-8000-000000000016', 'a2100000-0000-4000-8000-000000000013') and not is_active), 2,
  'AC-9 both products are inactive');
select lives_ok($$ update public.products set is_active = false where id = 'a2100000-0000-4000-8000-000000000016' $$,
  'AC-9 deactivating an already inactive product is allowed');
-- and back on, with its active variant still there
select tests.as('p21-sa');
select is(tests.row_count($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000013' $$), 1,
  'AC-8 reactivation passes the same guard (active variant present)');

-- ===== AC-13 last active variant of an active product =====
select is(tests.row_count($$ update public.product_variants set is_active = false where id = 'a2100000-0000-4000-8000-000000000026' $$), 1,
  'AC-13 store_admin deactivates the last active variant of an active product');
select tests.as('postgres');
select is((select is_active from public.products where id = 'a2100000-0000-4000-8000-000000000017'), true,
  'AC-13 the product''s is_active is left unchanged');
select is((select count(*)::int from public.product_variants
            where product_id = 'a2100000-0000-4000-8000-000000000017' and is_active), 0,
  'AC-13 the product now has no active variant');
select tests.as('p21-sa');
select is(tests.row_count($$ update public.products set description = 'Still editable' where id = 'a2100000-0000-4000-8000-000000000017' $$), 1,
  'AC-13 the active product without an active variant stays editable');
select is(tests.row_count($$ update public.products set is_active = false where id = 'a2100000-0000-4000-8000-000000000017' $$), 1,
  'AC-9 and can be deactivated');
select throws_ok($$ update public.products set is_active = true where id = 'a2100000-0000-4000-8000-000000000017' $$,
  'P0001', 'PRODUCT_NEEDS_ACTIVE_VARIANT', 'AC-8 but not re-activated until a variant is active again');

select * from finish();
rollback;
