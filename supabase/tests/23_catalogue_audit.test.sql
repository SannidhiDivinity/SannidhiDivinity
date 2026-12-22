-- 03a step 3 · catalogue audit (D1): AC-10 one product_variant.created entry with the starting price, MRP and
-- is_active; AC-11 one product_variant.updated entry listing only the changed money fields; AC-12 other variant
-- columns write nothing; AC-13 variant toggles; AC-4 / AC-9 category and product (de)activation; AC-27 exactly one
-- row per audited UPDATE, same-value updates write nothing, actor / source / entity / details keys; AC-14 only
-- store_admin reads audit_log; AC-34 a refused or 0-row update writes nothing.
-- Contract (builder, spec Part A §4 section 4): private.audit_catalogue_change() (security definer, search_path '')
-- and triggers product_variants_audit_insert (AFTER INSERT), product_variants_audit_update (AFTER UPDATE OF
-- price_paise, mrp_paise, is_active WHEN any of them is distinct), products_audit_active and categories_audit_active
-- (AFTER UPDATE OF is_active WHEN distinct). details = {changes: {field: {old, new}}, source, sku + product_id |
-- slug}; source = 'app' when auth.uid() is set, else the JWT role ('service_role') or 'database'.
-- Note: now() is fixed inside this one transaction, so "updated_at moves" is not observable here; AC-12 checks
-- updated_by instead (updated_at is covered by the e2e conflict spec).
-- Own rows only (ids a2300000-…, slugs tst-p23-…, SKUs TST-P23-…); passes with or without seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(65);

select tests.create_user('p23-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p23-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p23-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p23-customer');

-- in-file helpers (rolled back with the file): read audit_log regardless of the caller (bypasses RLS).
-- created_at is the same for every row in this transaction, so assertions select entries by action/changes, never "latest".
create function tests.p23_n(p_entity uuid, p_action text default null) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.audit_log a
  where a.entity_id = p_entity and (p_action is null or a.action = p_action)
$$;
create function tests.p23_rows(p_entity uuid) returns setof public.audit_log
language sql stable security definer set search_path = '' as $$
  select a.* from public.audit_log a where a.entity_id = p_entity
$$;
grant execute on function tests.p23_n(uuid, text), tests.p23_rows(uuid) to anon, authenticated, service_role;

-- ===== objects =====
select has_trigger('public', 'product_variants', 'product_variants_audit_insert', 'AC-10 trigger product_variants_audit_insert exists');
select has_trigger('public', 'product_variants', 'product_variants_audit_update', 'AC-11 trigger product_variants_audit_update exists');
select has_trigger('public', 'products', 'products_audit_active', 'AC-9 trigger products_audit_active exists');
select has_trigger('public', 'categories', 'categories_audit_active', 'AC-4 trigger categories_audit_active exists');
select has_function('private', 'audit_catalogue_change', array[]::text[], 'AC-27 private.audit_catalogue_change() exists');
select ok(coalesce((select p.prosecdef and 'search_path=""' = any(p.proconfig) from pg_proc p
                     join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'private' and p.proname = 'audit_catalogue_change'), false),
  'NFR-S5 audit_catalogue_change is SECURITY DEFINER with search_path = ''''');

-- ===== fixtures (postgres) =====
insert into public.categories (id, slug, name, is_active) values
  ('a2300000-0000-4000-8000-000000000001', 'tst-p23-cat', 'P23 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a2300000-0000-4000-8000-000000000011', 'a2300000-0000-4000-8000-000000000001', 'tst-p23-prod', 'P23 Product', false),
  ('a2300000-0000-4000-8000-000000000012', 'a2300000-0000-4000-8000-000000000001', 'tst-p23-novar', 'P23 No variant', false);

-- ===== AC-10 created entry (store_admin = app) =====
select tests.as('p23-sa');
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise)
  values ('a2300000-0000-4000-8000-000000000021', 'a2300000-0000-4000-8000-000000000011', 'TST-P23-A', 'A', 4950, 5000);
select is(tests.p23_n('a2300000-0000-4000-8000-000000000021'), 1, 'AC-10 creating a variant writes exactly one entry');
select is((select action || '|' || entity_type || '|' || coalesce(actor_id::text, 'null') from tests.p23_rows('a2300000-0000-4000-8000-000000000021')),
  'product_variant.created|product_variants|' || tests.user_id('p23-sa'), 'AC-10 action, entity_type and actor = the store admin');
select is((select details -> 'changes' from tests.p23_rows('a2300000-0000-4000-8000-000000000021') where action = 'product_variant.created'),
  '{"price_paise": {"old": null, "new": 4950}, "mrp_paise": {"old": null, "new": 5000}, "is_active": {"old": null, "new": false}}'::jsonb,
  'AC-10 changes = starting price_paise, mrp_paise and is_active (old null)');
select is((select details - 'changes' from tests.p23_rows('a2300000-0000-4000-8000-000000000021') where action = 'product_variant.created'),
  jsonb_build_object('source', 'app', 'sku', 'TST-P23-A', 'product_id', 'a2300000-0000-4000-8000-000000000011'),
  'AC-27 variant entry details: source app, sku and product_id, nothing else');

-- created by service_role and by postgres
select tests.as('service_role');
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active)
  values ('a2300000-0000-4000-8000-000000000022', 'a2300000-0000-4000-8000-000000000011', 'TST-P23-B', 'B', 1000, 1000, true);
select tests.as('postgres');
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active)
  values ('a2300000-0000-4000-8000-000000000023', 'a2300000-0000-4000-8000-000000000011', 'TST-P23-C', 'C', 700, 900, false);
select is((select coalesce(actor_id::text, 'null') || '|' || (details ->> 'source') || '|' || (details -> 'changes' -> 'is_active' ->> 'new')
             from tests.p23_rows('a2300000-0000-4000-8000-000000000022')),
  'null|service_role|true', 'AC-27 a service_role insert: actor null, source service_role');
select is((select coalesce(actor_id::text, 'null') || '|' || (details ->> 'source') || '|' || (details -> 'changes' -> 'price_paise' ->> 'new')
             from tests.p23_rows('a2300000-0000-4000-8000-000000000023')),
  'null|database|700', 'AC-27 a postgres insert: actor null, source database');

-- ===== AC-11 / AC-27 price and MRP updates (store_admin) =====
select tests.as('p23-sa');
select is(tests.row_count($$ update public.product_variants set price_paise = 4500 where id = 'a2300000-0000-4000-8000-000000000021' $$), 1,
  'AC-11 store_admin changes the price');
select is(tests.p23_n('a2300000-0000-4000-8000-000000000021', 'product_variant.updated'), 1, 'AC-11 exactly one updated entry');
select is((select details -> 'changes' from tests.p23_rows('a2300000-0000-4000-8000-000000000021') where action = 'product_variant.updated'),
  '{"price_paise": {"old": 4950, "new": 4500}}'::jsonb, 'AC-11 the entry lists only the price {old, new} in paise');
select is((select coalesce(actor_id::text, 'null') || '|' || (details ->> 'source') || '|' || (details ->> 'sku') || '|' || (details ->> 'product_id')
             from tests.p23_rows('a2300000-0000-4000-8000-000000000021') where action = 'product_variant.updated'),
  tests.user_id('p23-sa') || '|app|TST-P23-A|a2300000-0000-4000-8000-000000000011', 'AC-27 actor, source, sku, product_id on an update');
select is(tests.row_count($$ update public.product_variants set mrp_paise = 5500 where id = 'a2300000-0000-4000-8000-000000000021' $$), 1,
  'AC-11 store_admin changes the MRP');
select is((select count(*)::int from tests.p23_rows('a2300000-0000-4000-8000-000000000021')
            where action = 'product_variant.updated' and details -> 'changes' = '{"mrp_paise": {"old": 5000, "new": 5500}}'::jsonb), 1,
  'AC-11 one entry lists only the MRP {old, new}');
select is(tests.row_count($$ update public.product_variants set price_paise = 4000, mrp_paise = 6000, is_active = true
                              where id = 'a2300000-0000-4000-8000-000000000021' $$), 1,
  'AC-27 one UPDATE changes price, MRP and is_active');
select is(tests.p23_n('a2300000-0000-4000-8000-000000000021', 'product_variant.updated'), 3,
  'AC-27 the multi-field UPDATE wrote exactly one more entry (3 updated entries in total)');
select is((select count(*)::int from tests.p23_rows('a2300000-0000-4000-8000-000000000021') where details -> 'changes' =
            '{"price_paise": {"old": 4500, "new": 4000}, "mrp_paise": {"old": 5500, "new": 6000}, "is_active": {"old": false, "new": true}}'::jsonb), 1,
  'AC-27 one entry carries all three changes');

-- same values → nothing
select is(tests.row_count($$ update public.product_variants set price_paise = 4000, mrp_paise = 6000, is_active = true
                              where id = 'a2300000-0000-4000-8000-000000000021' $$), 1,
  'AC-27 an UPDATE to the values the row already has succeeds');
select is(tests.p23_n('a2300000-0000-4000-8000-000000000021'), 4, 'AC-27 … and writes no entry');

-- ===== AC-12 non-audited variant columns =====
select is(tests.row_count($$ update public.product_variants set label = 'A (250 g)' where id = 'a2300000-0000-4000-8000-000000000023' $$), 1,
  'AC-12 label edit');
select is(tests.row_count($$ update public.product_variants set label_ta = 'அ' where id = 'a2300000-0000-4000-8000-000000000023' $$), 1,
  'AC-12 Tamil label edit');
select is(tests.row_count($$ update public.product_variants set sku = 'TST-P23-C2' where id = 'a2300000-0000-4000-8000-000000000023' $$), 1,
  'AC-12 SKU edit (no stock movements)');
select is(tests.row_count($$ update public.product_variants set weight_grams = 250 where id = 'a2300000-0000-4000-8000-000000000023' $$), 1,
  'AC-12 weight edit');
select is(tests.row_count($$ update public.product_variants set low_stock_threshold = 9 where id = 'a2300000-0000-4000-8000-000000000023' $$), 1,
  'AC-12 threshold edit');
select is(tests.row_count($$ update public.product_variants set sort_order = 4 where id = 'a2300000-0000-4000-8000-000000000023' $$), 1,
  'AC-12 sort order edit');
select is(tests.row_count($$ update public.product_variants set price_paise = 700, label = 'C again' where id = 'a2300000-0000-4000-8000-000000000023' $$), 1,
  'AC-12 a same-price UPDATE together with a label edit');
select is(tests.p23_n('a2300000-0000-4000-8000-000000000023'), 1, 'AC-12 none of those wrote an entry (only the created one)');
select tests.as('postgres');
select is((select updated_by from public.product_variants where id = 'a2300000-0000-4000-8000-000000000023'), tests.user_id('p23-sa'),
  'AC-12 non-audited edits still set updated_by to the editor');

-- ===== AC-13 variant toggles =====
select tests.as('p23-sa');
select is(tests.row_count($$ update public.product_variants set is_active = true where id = 'a2300000-0000-4000-8000-000000000023' $$), 1,
  'AC-13 store_admin activates a variant');
select is((select action || '|' || (details -> 'changes')::text from tests.p23_rows('a2300000-0000-4000-8000-000000000023') where action <> 'product_variant.created'),
  'product_variant.updated|{"is_active": {"new": true, "old": false}}', 'AC-13 one updated entry with is_active {old false, new true}');
select is(tests.row_count($$ update public.product_variants set is_active = false where id = 'a2300000-0000-4000-8000-000000000023' $$), 1,
  'AC-13 store_admin deactivates it again');
select is(tests.p23_n('a2300000-0000-4000-8000-000000000023', 'product_variant.updated'), 2, 'AC-13 each toggle wrote one entry');

-- ===== AC-4 categories =====
select is(tests.row_count($$ update public.categories set is_active = true where id = 'a2300000-0000-4000-8000-000000000001' $$), 1,
  'AC-4 store_admin activates the category');
select is((select action || '|' || entity_type || '|' || coalesce(actor_id::text, 'null') from tests.p23_rows('a2300000-0000-4000-8000-000000000001')),
  'category.activated|categories|' || tests.user_id('p23-sa'), 'AC-4 one category.activated entry by the store admin');
select is((select details from tests.p23_rows('a2300000-0000-4000-8000-000000000001') where action = 'category.activated'),
  '{"changes": {"is_active": {"old": false, "new": true}}, "source": "app", "slug": "tst-p23-cat"}'::jsonb,
  'AC-27 category entry details: changes, source, slug');
select is(tests.row_count($$ update public.categories set name = 'P23 Renamed', sort_order = 3 where id = 'a2300000-0000-4000-8000-000000000001' $$), 1,
  'AC-27 non-active category edits');
select is(tests.row_count($$ update public.categories set is_active = true where id = 'a2300000-0000-4000-8000-000000000001' $$), 1,
  'AC-27 same-value category activation');
select is(tests.p23_n('a2300000-0000-4000-8000-000000000001'), 1, 'AC-27 neither wrote an entry');
select is(tests.row_count($$ update public.categories set is_active = false where id = 'a2300000-0000-4000-8000-000000000001' $$), 1,
  'AC-4 store_admin deactivates the category');
select is(tests.p23_n('a2300000-0000-4000-8000-000000000001', 'category.deactivated'), 1, 'AC-4 one category.deactivated entry');

-- ===== AC-8 / AC-9 products =====
select is(tests.row_count($$ update public.products set is_active = true where id = 'a2300000-0000-4000-8000-000000000011' $$), 1,
  'AC-8 store_admin activates the product (it has active variants)');
select is((select action || '|' || entity_type || '|' || (details ->> 'slug') || '|' || (details ->> 'source') || '|' || (details -> 'changes')::text
             from tests.p23_rows('a2300000-0000-4000-8000-000000000011')),
  'product.activated|products|tst-p23-prod|app|{"is_active": {"new": true, "old": false}}', 'AC-8 one product.activated entry with slug');
select is((select (select array_agg(k order by k) from jsonb_object_keys(details) k)
             from tests.p23_rows('a2300000-0000-4000-8000-000000000011') where action = 'product.activated'),
  array['changes', 'slug', 'source'], 'AC-27 product entry details keys: changes, slug, source');
select is(tests.row_count($$ update public.products set name = 'P23 Product renamed', description = 'Plain text',
                                specifications = '[{"label":"Weight","value":"250 g"}]' where id = 'a2300000-0000-4000-8000-000000000011' $$), 1,
  'AC-27 non-active product edits');
select is(tests.p23_n('a2300000-0000-4000-8000-000000000011'), 1, 'AC-27 they wrote no entry');
select is(tests.row_count($$ update public.products set is_active = false where id = 'a2300000-0000-4000-8000-000000000011' $$), 1,
  'AC-9 store_admin deactivates the product');
select is(tests.p23_n('a2300000-0000-4000-8000-000000000011', 'product.deactivated'), 1, 'AC-9 one product.deactivated entry');

-- source on product / category entries for non-app callers
select tests.as('service_role');
select is(tests.row_count($$ update public.products set is_active = true where id = 'a2300000-0000-4000-8000-000000000011' $$), 1,
  'AC-27 service_role activates the product');
select is((select coalesce(actor_id::text, 'null') || '|' || (details ->> 'source') from tests.p23_rows('a2300000-0000-4000-8000-000000000011')
            where action = 'product.activated' and details ->> 'source' <> 'app'),
  'null|service_role', 'AC-27 service_role product entry: actor null, source service_role');
select tests.as('postgres');
update public.categories set is_active = true where id = 'a2300000-0000-4000-8000-000000000001';
select is((select coalesce(actor_id::text, 'null') || '|' || (details ->> 'source') || '|' || action
             from tests.p23_rows('a2300000-0000-4000-8000-000000000001') where details ->> 'source' <> 'app'),
  'null|database|category.activated', 'AC-27 postgres category entry: actor null, source database');
update public.product_variants set price_paise = 650 where id = 'a2300000-0000-4000-8000-000000000023';
select is((select coalesce(actor_id::text, 'null') || '|' || (details ->> 'source') || '|' || (details -> 'changes')::text
             from tests.p23_rows('a2300000-0000-4000-8000-000000000023') where action = 'product_variant.updated' and details -> 'changes' ? 'price_paise'),
  'null|database|{"price_paise": {"new": 650, "old": 700}}', 'AC-27 postgres variant price update: actor null, source database');

-- ===== AC-34 refused / 0-row updates write nothing =====
select tests.as('p23-sa');
select is(tests.row_count($$ update public.product_variants set price_paise = 1 where id = 'a2300000-0000-4000-8000-000000000021'
                                and updated_at = '2000-01-01T00:00:00+00:00' $$), 0,
  'AC-34 a stale expectedUpdatedAt matches 0 rows');
select throws_ok($$ update public.product_variants set price_paise = 9000 where id = 'a2300000-0000-4000-8000-000000000021' $$, '23514', null,
  'AC-11 price above MRP is refused by the CHECK (23514)');
select throws_ok($$ update public.products set is_active = true where id = 'a2300000-0000-4000-8000-000000000012' $$,
  'P0001', 'PRODUCT_NEEDS_ACTIVE_VARIANT', 'AC-8 a refused activation');
select tests.as('p23-io');
select is(tests.row_count($$ update public.product_variants set price_paise = 1 where id = 'a2300000-0000-4000-8000-000000000021' $$), 0,
  'AC-25 inventory_operator update matches 0 rows (RLS)');
select tests.as('postgres');
select is(tests.p23_n('a2300000-0000-4000-8000-000000000021') || '|' || tests.p23_n('a2300000-0000-4000-8000-000000000012'), '4|0',
  'AC-34 none of the refused or 0-row updates wrote an entry');
select ok((select bool_and(action ~ '^[a-z_]+\.[a-z_]+$') from public.audit_log where entity_id::text like 'a2300000-%'),
  'AC-27 every catalogue action matches ^[a-z_]+\.[a-z_]+$');

-- ===== AC-14 only store_admin reads audit_log =====
select tests.as('p23-io');
select is((select count(*)::int from public.audit_log), 0, 'AC-14 inventory_operator reads 0 audit rows');
select tests.as('p23-fo');
select is((select count(*)::int from public.audit_log), 0, 'AC-14 fulfilment_operator reads 0 audit rows');
select tests.as('p23-customer');
select is((select count(*)::int from public.audit_log), 0, 'AC-14 a customer reads 0 audit rows');
select tests.as('p23-sa');
select is((select count(*)::int from public.audit_log where entity_type = 'product_variants'
             and details ->> 'product_id' = 'a2300000-0000-4000-8000-000000000011'), 9,
  'AC-14 store_admin reads the product''s variant entries by details->>product_id (3 created + 6 updated)');

select * from finish();
rollback;
