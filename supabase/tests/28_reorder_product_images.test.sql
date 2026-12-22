-- 03a step 4 · AC-38 (C8) atomic image reorder: public.reorder_product_images(product, expected active order, new
-- order) sets sort_order = position × 10 in one call; refuses P0001 'STALE_WRITE' when the current active order
-- (sort_order, id) differs from the expected one, P0001 'INVALID_IMAGE_ORDER' unless the new order is a permutation
-- of exactly the active images; hidden images keep their sort_order; only store_admin (42501 otherwise); SECURITY
-- INVOKER (RLS and the SA update policy still apply); no audit entry; nothing changes on any error.
-- Contract (builder, spec Part A §4 section 7 + privileges; EXECUTE to authenticated only).
-- The two-session race is tests/db/image-reorder-concurrency.test.ts.
-- Own rows only (ids a2800000-…); passes with or without seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

select tests.create_user('p28-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p28-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p28-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p28-customer');

-- ===== objects =====
select has_function('public', 'reorder_product_images', array['uuid', 'uuid[]', 'uuid[]'],
  'AC-38 public.reorder_product_images(uuid, uuid[], uuid[]) exists');
select ok(coalesce((select not p.prosecdef and 'search_path=""' = any(p.proconfig) from pg_proc p
                     join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = 'reorder_product_images'), false),
  'AC-38 reorder_product_images is SECURITY INVOKER with search_path = ''''');

-- ===== fixtures (postgres) =====
insert into public.categories (id, slug, name, is_active) values
  ('a2800000-0000-4000-8000-000000000001', 'tst-p28-cat', 'P28 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a2800000-0000-4000-8000-000000000011', 'a2800000-0000-4000-8000-000000000001', 'tst-p28-prod', 'P28 Product', false),
  ('a2800000-0000-4000-8000-000000000012', 'a2800000-0000-4000-8000-000000000001', 'tst-p28-other', 'P28 Other', false),
  ('a2800000-0000-4000-8000-000000000013', 'a2800000-0000-4000-8000-000000000001', 'tst-p28-tie', 'P28 Tie', false),
  ('a2800000-0000-4000-8000-000000000014', 'a2800000-0000-4000-8000-000000000001', 'tst-p28-empty', 'P28 No images', false);
-- product 11: i1 (10), i2 (20), i3 (30) active; h1 (15) hidden. product 12: q1. product 13: s1, s2 both sort 0.
insert into public.product_images (id, product_id, storage_path, alt_text, width, height, sort_order, is_active) values
  ('a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000011', 'fixtures/p28-i1.svg', 'Image one', 800, 800, 10, true),
  ('a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000011', 'fixtures/p28-i2.svg', 'Image two', 800, 800, 20, true),
  ('a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000011', 'fixtures/p28-i3.svg', 'Image three', 800, 800, 30, true),
  ('a2800000-0000-4000-8000-000000000104', 'a2800000-0000-4000-8000-000000000011', 'fixtures/p28-h1.svg', 'Hidden one', 800, 800, 15, false),
  ('a2800000-0000-4000-8000-000000000201', 'a2800000-0000-4000-8000-000000000012', 'fixtures/p28-q1.svg', 'Other product', 800, 800, 10, true),
  ('a2800000-0000-4000-8000-000000000301', 'a2800000-0000-4000-8000-000000000013', 'fixtures/p28-s1.svg', 'Tie one', 800, 800, 0, true),
  ('a2800000-0000-4000-8000-000000000302', 'a2800000-0000-4000-8000-000000000013', 'fixtures/p28-s2.svg', 'Tie two', 800, 800, 0, true);

-- in-file helper: "id-suffix:sort_order" of every image (active and hidden) of a product, by id
create function tests.p28_state(p_product uuid) returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(right(i.id::text, 3) || ':' || i.sort_order || case when i.is_active then '' else 'h' end, ',' order by i.id)
  from public.product_images i where i.product_id = p_product
$$;
create function tests.p28_audit() returns integer
language sql stable security definer set search_path = '' as $$ select count(*)::int from public.audit_log $$;
grant execute on function tests.p28_state(uuid), tests.p28_audit() to authenticated;

-- ===== AC-38 successful reorder (store_admin) =====
select set_config('p28.audit_before', tests.p28_audit()::text, true);
select tests.as('p28-sa');
select lives_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                    array['a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103']::uuid[],
                    array['a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000102']::uuid[]) $$,
  'AC-38 store_admin moves image three to the top');
select is(tests.p28_state('a2800000-0000-4000-8000-000000000011'), '101:20,102:30,103:10,104:15h',
  'AC-38 sort_order = position × 10 (10, 20, 30); the hidden image keeps 15');
select is(tests.p28_audit(), current_setting('p28.audit_before')::int, 'AC-38 a reorder writes no audit entry');
select lives_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                    array['a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000102']::uuid[],
                    array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[]) $$,
  'AC-38 "Make main image" (last → first) is one call');
select is(tests.p28_state('a2800000-0000-4000-8000-000000000011'), '101:30,102:10,103:20,104:15h',
  'AC-38 image two is now first; hidden image still 15');
select lives_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                    array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[],
                    array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[]) $$,
  'AC-38 the same order again is accepted (no change)');
select is(tests.p28_state('a2800000-0000-4000-8000-000000000011'), '101:30,102:10,103:20,104:15h', 'AC-38 unchanged');

-- current order follows (sort_order, id): a tie is broken by id
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000013',
                     array['a2800000-0000-4000-8000-000000000302', 'a2800000-0000-4000-8000-000000000301']::uuid[],
                     array['a2800000-0000-4000-8000-000000000301', 'a2800000-0000-4000-8000-000000000302']::uuid[]) $$,
  'P0001', 'STALE_WRITE', 'AC-38 with equal sort_order the current order is by id (s2, s1 is stale)');
select lives_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000013',
                    array['a2800000-0000-4000-8000-000000000301', 'a2800000-0000-4000-8000-000000000302']::uuid[],
                    array['a2800000-0000-4000-8000-000000000302', 'a2800000-0000-4000-8000-000000000301']::uuid[]) $$,
  'AC-38 the (sort_order, id) order is accepted as expected order');
select is(tests.p28_state('a2800000-0000-4000-8000-000000000013'), '301:20,302:10', 'AC-38 tie resolved into 10, 20');
select lives_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000014', '{}'::uuid[], '{}'::uuid[]) $$,
  'AC-38 a product with no active images accepts the empty order');

-- ===== STALE_WRITE =====
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                     array['a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103']::uuid[],
                     array['a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000101']::uuid[]) $$,
  'P0001', 'STALE_WRITE', 'AC-38 an expected order that is not the current one → STALE_WRITE');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103']::uuid[],
                     array['a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000102']::uuid[]) $$,
  'P0001', 'STALE_WRITE', 'AC-38 an expected order missing an active image → STALE_WRITE');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000104', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[],
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000104', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[]) $$,
  'P0001', 'STALE_WRITE', 'AC-38 an expected order that includes the hidden image → STALE_WRITE');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011', null,
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[]) $$,
  'P0001', 'STALE_WRITE', 'AC-38 a null expected order (= none) on a product with images → STALE_WRITE');
select is(tests.p28_state('a2800000-0000-4000-8000-000000000011'), '101:30,102:10,103:20,104:15h', 'AC-38 stale calls changed nothing');

-- ===== INVALID_IMAGE_ORDER (expected order is current: 102, 103, 101) =====
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[],
                     array['a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000102']::uuid[]) $$,
  'P0001', 'INVALID_IMAGE_ORDER', 'AC-38 new order missing an image → INVALID_IMAGE_ORDER');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[],
                     array['a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000102']::uuid[]) $$,
  'P0001', 'INVALID_IMAGE_ORDER', 'AC-38 new order with a duplicate → INVALID_IMAGE_ORDER');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[],
                     array['a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000104']::uuid[]) $$,
  'P0001', 'INVALID_IMAGE_ORDER', 'AC-38 new order adding the hidden image → INVALID_IMAGE_ORDER');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[],
                     array['a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000104']::uuid[]) $$,
  'P0001', 'INVALID_IMAGE_ORDER', 'AC-38 new order swapping in the hidden image → INVALID_IMAGE_ORDER');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[],
                     array['a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000201']::uuid[]) $$,
  'P0001', 'INVALID_IMAGE_ORDER', 'AC-38 new order with another product''s image → INVALID_IMAGE_ORDER');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[],
                     null) $$,
  'P0001', 'INVALID_IMAGE_ORDER', 'AC-38 a null new order → INVALID_IMAGE_ORDER');
select is(tests.p28_state('a2800000-0000-4000-8000-000000000011'), '101:30,102:10,103:20,104:15h',
  'AC-38 invalid calls changed nothing (no partial update)');
select is(tests.p28_state('a2800000-0000-4000-8000-000000000012'), '201:10', 'AC-38 the other product''s image is untouched');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-0000000000ff', '{}'::uuid[], '{}'::uuid[]) $$,
  'P0001', 'PRODUCT_NOT_FOUND', 'AC-38 an unknown product → PRODUCT_NOT_FOUND');

-- ===== only store_admin =====
select tests.as('p28-io');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[],
                     array['a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103']::uuid[]) $$,
  '42501', null, 'AC-38 inventory_operator → 42501');
select tests.as('p28-fo');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[],
                     array['a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103']::uuid[]) $$,
  '42501', null, 'AC-38 fulfilment_operator → 42501');
select tests.as('p28-customer');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[],
                     array['a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103']::uuid[]) $$,
  '42501', null, 'AC-38 a customer → 42501');
select tests.as('anon');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011', '{}'::uuid[], '{}'::uuid[]) $$,
  '42501', null, 'AC-38 anon has no EXECUTE (42501)');
select tests.as('service_role');
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011', '{}'::uuid[], '{}'::uuid[]) $$,
  '42501', null, 'AC-38 service_role has no EXECUTE (42501)');
select tests.as('postgres');
select is(tests.p28_state('a2800000-0000-4000-8000-000000000011'), '101:30,102:10,103:20,104:15h', 'AC-38 refused callers changed nothing');

-- ===== invoker: runs with the caller's rights; the has_role check gives a clean 42501 first =====
select throws_ok($$ select public.reorder_product_images('a2800000-0000-4000-8000-000000000011',
                     array['a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103', 'a2800000-0000-4000-8000-000000000101']::uuid[],
                     array['a2800000-0000-4000-8000-000000000101', 'a2800000-0000-4000-8000-000000000102', 'a2800000-0000-4000-8000-000000000103']::uuid[]) $$,
  '42501', null, 'AC-38 a caller without the store_admin role (database) → 42501');
select ok(has_function_privilege('authenticated', 'public.reorder_product_images(uuid, uuid[], uuid[])', 'EXECUTE')
          and not has_function_privilege('anon', 'public.reorder_product_images(uuid, uuid[], uuid[])', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.reorder_product_images(uuid, uuid[], uuid[])', 'EXECUTE'),
  'AC-30 EXECUTE on reorder_product_images: authenticated only');
select tests.as('p28-sa');
select is(tests.row_count($$ update public.product_images set sort_order = sort_order where product_id = 'a2800000-0000-4000-8000-000000000011' $$), 4,
  'AC-38 (precondition) store_admin may update the product''s images under RLS');
select tests.as('postgres');
select is(tests.p28_audit(), current_setting('p28.audit_before')::int, 'AC-38 no audit entry was written by any call in this file');

select * from finish();
rollback;
