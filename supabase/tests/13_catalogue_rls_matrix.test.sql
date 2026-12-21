-- 02 step 6 · AC-26 grants and AC-27 RLS: every cell of spec Part A §2.1 (role × table/function × operation),
-- copied literally into tests.p13_matrix below; one generated assertion per cell, so a missing or extra cell
-- changes the count and fails the plan. Storage rows of §2.1 are in 16_catalogue_storage.
-- Definer read functions are called as every principal with inactive category, inactive product,
-- product without an active variant, inactive variant and inactive image present: none may leak.
-- AC-35 (review fix 4, test change approved by Raja 2026-12-21): the four raw catalogue tables are staff-only, so
-- their select cells expect denied (anon) or none (customer, FO, PC, PR) instead of vis.
-- Own rows only (ids a1300000-…, slugs tst-p13-…). Expect values:
--   vis = sees only the visible own rows · all = sees every own row · ok = the write/call succeeds
--   refused = 42501, or 0 rows affected/seen (function calls: must raise 42501)
--   denied = must raise 42501 (no grant) · none = must succeed and see 0 own rows (RLS), including visible rows
begin;
create extension if not exists pgtap with schema extensions;
select plan(283);

select tests.create_user('p13-customer');
select tests.create_user('p13-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p13-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p13-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p13-pc', array['priest_coordinator']::public.staff_role[]);
select tests.create_user('p13-pr', array['prohithar']::public.staff_role[]);

-- ===== own rows (as postgres) =====
-- categories: vis (active) · hid (inactive)
insert into public.categories (id, slug, name, is_active) values
  ('a1300000-0000-4000-8000-000000000001', 'tst-p13-vis', 'P13 Visible', true),
  ('a1300000-0000-4000-8000-000000000002', 'tst-p13-hid', 'P13 Hidden', false);
-- products: vis · inactive · novar (only an inactive variant) · hidcat (active, inactive category)
insert into public.products (id, category_id, slug, name, is_active) values
  ('a1300000-0000-4000-8000-000000000011', 'a1300000-0000-4000-8000-000000000001', 'tst-p13-vis', 'P13 Visible', true),
  ('a1300000-0000-4000-8000-000000000012', 'a1300000-0000-4000-8000-000000000001', 'tst-p13-inactive', 'P13 Inactive', false),
  ('a1300000-0000-4000-8000-000000000013', 'a1300000-0000-4000-8000-000000000001', 'tst-p13-novar', 'P13 No variant', true),
  ('a1300000-0000-4000-8000-000000000014', 'a1300000-0000-4000-8000-000000000002', 'tst-p13-hidcat', 'P13 Hidden cat', true);
-- variants: vis · inactive (on vis) · novar (inactive) · hidcat (active) · offprod (active, inactive product)
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a1300000-0000-4000-8000-000000000021', 'a1300000-0000-4000-8000-000000000011', 'TST-P13-VIS', 'Vis', 4500, 5000, true),
  ('a1300000-0000-4000-8000-000000000022', 'a1300000-0000-4000-8000-000000000011', 'TST-P13-OFF', 'Off', 100, 100, false),
  ('a1300000-0000-4000-8000-000000000023', 'a1300000-0000-4000-8000-000000000013', 'TST-P13-NOVAR', 'Novar', 100, 100, false),
  ('a1300000-0000-4000-8000-000000000024', 'a1300000-0000-4000-8000-000000000014', 'TST-P13-HIDCAT', 'Hidcat', 100, 100, true),
  ('a1300000-0000-4000-8000-000000000025', 'a1300000-0000-4000-8000-000000000012', 'TST-P13-OFFPROD', 'Offprod', 100, 100, true);
-- images: vis · inactive (on vis) · novar (active, invisible product)
insert into public.product_images (id, product_id, storage_path, alt_text, width, height, is_active) values
  ('a1300000-0000-4000-8000-000000000031', 'a1300000-0000-4000-8000-000000000011', 'fixtures/tst-p13-a.svg', 'P13 image', 800, 800, true),
  ('a1300000-0000-4000-8000-000000000032', 'a1300000-0000-4000-8000-000000000011', 'fixtures/tst-p13-b.svg', 'P13 hidden image', 800, 800, false),
  ('a1300000-0000-4000-8000-000000000033', 'a1300000-0000-4000-8000-000000000013', 'fixtures/tst-p13-c.svg', 'P13 novar image', 800, 800, true);
-- stock: receive 10 on vis and on hidcat, reserve 2 on vis → 3 movements on own variants
select * from private.receive_stock_core('a1300000-0000-4000-8000-000000000021', 10, 'p13 setup', null, null);
select * from private.receive_stock_core('a1300000-0000-4000-8000-000000000024', 10, 'p13 setup', null, null);
select * from public.reserve_stock('[{"variant_id":"a1300000-0000-4000-8000-000000000021","quantity":2}]', 'test:p13-setup');

-- ===== the matrix (spec Part A §2.1, literally) =====
create table tests.p13_matrix (seq serial, object text, op text, principal text, expect text);
insert into tests.p13_matrix (object, op, principal, expect)
select o, op, p, case
    when o in ('categories', 'products', 'product_variants', 'product_images') and op = 'select'
      then case when p in ('SA', 'IO', 'service_role') then 'all' when p = 'anon' then 'denied' else 'none' end
    when o in ('categories', 'products', 'product_variants', 'product_images') and op in ('insert', 'update')
      then case when p in ('SA', 'service_role') then 'ok' else 'refused' end
    when o in ('categories', 'products', 'product_variants') and op = 'delete' then 'refused'
    when o = 'product_images' and op = 'delete' then case when p in ('SA', 'service_role') then 'ok' else 'refused' end
    when o in ('inventory_levels', 'stock_movements') and op = 'select'
      then case when p in ('SA', 'IO', 'FO', 'service_role') then 'all' else 'refused' end
    when o in ('inventory_levels', 'stock_movements') then 'refused'
    when o in ('catalogue_products', 'catalogue_category_counts', 'catalogue_price_range', 'catalogue_product') then 'vis'
    when o = 'receive_stock' then case when p in ('SA', 'IO', 'service_role') then 'ok' else 'refused' end
    when o in ('reserve_stock', 'release_stock', 'stock_ledger_drift') then case when p = 'service_role' then 'ok' else 'refused' end
    when o = 'private' then 'refused'
  end
from (values
    (1, 'categories', 'select'), (2, 'products', 'select'), (3, 'product_variants', 'select'), (4, 'product_images', 'select'),
    (5, 'categories', 'insert'), (6, 'products', 'insert'), (7, 'product_variants', 'insert'), (8, 'product_images', 'insert'),
    (9, 'categories', 'update'), (10, 'products', 'update'), (11, 'product_variants', 'update'), (12, 'product_images', 'update'),
    (13, 'categories', 'delete'), (14, 'products', 'delete'), (15, 'product_variants', 'delete'),
    (16, 'product_images', 'delete'),
    (17, 'inventory_levels', 'select'),
    (18, 'inventory_levels', 'insert'), (19, 'inventory_levels', 'update'), (20, 'inventory_levels', 'delete'),
    (21, 'stock_movements', 'select'),
    (22, 'stock_movements', 'insert'), (23, 'stock_movements', 'update'), (24, 'stock_movements', 'delete'), (25, 'stock_movements', 'truncate'),
    (26, 'catalogue_products', 'execute'), (27, 'catalogue_category_counts', 'execute'),
    (28, 'catalogue_price_range', 'execute'), (29, 'catalogue_product', 'execute'),
    (30, 'receive_stock', 'execute'),
    (31, 'reserve_stock', 'execute'), (32, 'release_stock', 'execute'), (33, 'stock_ledger_drift', 'execute'),
    (34, 'private', 'execute')
  ) as cells(n, o, op),
  (values (1, 'anon'), (2, 'customer'), (3, 'SA'), (4, 'IO'), (5, 'FO'), (6, 'PC'), (7, 'PR'), (8, 'service_role')) as ps(m, p)
order by n, m;
grant select on tests.p13_matrix to anon, authenticated, service_role;

-- one cell: run its statement as the principal, judge, return a TAP line
create function tests.p13_cell(p_object text, p_op text, p_principal text, p_expect text) returns text
language plpgsql as $f$
declare
  k_vis   constant uuid := 'a1300000-0000-4000-8000-000000000021';
  v_key   text := case p_principal when 'customer' then 'p13-customer' when 'SA' then 'p13-sa' when 'IO' then 'p13-io'
                       when 'FO' then 'p13-fo' when 'PC' then 'p13-pc' when 'PR' then 'p13-pr' else p_principal end;
  v_tag   text := replace(lower(p_principal), '_', '-');
  v_sql   text;
  v_img   uuid;
  v_n     bigint;
  v_state text;
  v_vis   bigint;
  v_all   bigint;
  v_pass  boolean;
begin
  if p_object = 'product_images' and p_op = 'delete' then
    insert into public.product_images (product_id, storage_path, alt_text, width, height, is_active)
      values ('a1300000-0000-4000-8000-000000000011', 'fixtures/tst-p13-del.svg', 'P13 delete me', 800, 800, false) returning id into v_img;
  end if;

  v_sql := case
    -- selects: count own rows
    when p_op = 'select' and p_object = 'categories' then
      $$select count(*) from public.categories where id::text like 'a1300000-%'$$
    when p_op = 'select' and p_object = 'products' then
      $$select count(*) from public.products where id::text like 'a1300000-%'$$
    when p_op = 'select' and p_object = 'product_variants' then
      $$select count(*) from public.product_variants where id::text like 'a1300000-%'$$
    when p_op = 'select' and p_object = 'product_images' then
      $$select count(*) from public.product_images where id::text like 'a1300000-%'$$
    when p_op = 'select' and p_object = 'inventory_levels' then
      $$select count(*) from public.inventory_levels where variant_id::text like 'a1300000-%'$$
    when p_op = 'select' and p_object = 'stock_movements' then
      $$select count(*) from public.stock_movements where variant_id::text like 'a1300000-%'$$
    -- inserts: valid rows, so only privileges can refuse them
    when p_op = 'insert' and p_object = 'categories' then
      format($$insert into public.categories (slug, name) values ('tst-p13w-%s', 'P13 write')$$, v_tag)
    when p_op = 'insert' and p_object = 'products' then
      format($$insert into public.products (category_id, slug, name) values ('a1300000-0000-4000-8000-000000000001', 'tst-p13w-%s', 'P13 write')$$, v_tag)
    when p_op = 'insert' and p_object = 'product_variants' then
      format($$insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise)
               values ('a1300000-0000-4000-8000-000000000011', 'TST-P13W-%s', 'W', 100, 100)$$, upper(v_tag))
    when p_op = 'insert' and p_object = 'product_images' then
      $$insert into public.product_images (product_id, storage_path, alt_text, width, height, is_active)
        values ('a1300000-0000-4000-8000-000000000011', 'fixtures/tst-p13-w.svg', 'P13 write', 800, 800, false)$$
    when p_op = 'insert' and p_object = 'inventory_levels' then
      $$insert into public.inventory_levels (variant_id) values ('a1300000-0000-4000-8000-000000000021')$$
    when p_op = 'insert' and p_object = 'stock_movements' then
      $$insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta, on_hand_after, reserved_after)
        values ('a1300000-0000-4000-8000-000000000021', 'receive', 1, 1, 0, 11, 2)$$
    -- updates on the visible row
    when p_op = 'update' and p_object in ('categories', 'products') then
      format($$update public.%I set sort_order = sort_order + 1 where id = '%s'$$, p_object,
             case p_object when 'categories' then 'a1300000-0000-4000-8000-000000000001' else 'a1300000-0000-4000-8000-000000000011' end)
    when p_op = 'update' and p_object = 'product_variants' then
      $$update public.product_variants set sort_order = sort_order + 1 where id = 'a1300000-0000-4000-8000-000000000021'$$
    when p_op = 'update' and p_object = 'product_images' then
      $$update public.product_images set sort_order = sort_order + 1 where id = 'a1300000-0000-4000-8000-000000000031'$$
    when p_op = 'update' and p_object = 'inventory_levels' then
      $$update public.inventory_levels set on_hand = on_hand + 1 where variant_id = 'a1300000-0000-4000-8000-000000000021'$$
    when p_op = 'update' and p_object = 'stock_movements' then
      $$update public.stock_movements set quantity = quantity where variant_id = 'a1300000-0000-4000-8000-000000000021'$$
    -- deletes
    when p_op = 'delete' and p_object = 'categories' then
      $$delete from public.categories where id = 'a1300000-0000-4000-8000-000000000002'$$
    when p_op = 'delete' and p_object = 'products' then
      $$delete from public.products where id = 'a1300000-0000-4000-8000-000000000012'$$
    when p_op = 'delete' and p_object = 'product_variants' then
      $$delete from public.product_variants where id = 'a1300000-0000-4000-8000-000000000022'$$
    when p_op = 'delete' and p_object = 'product_images' then
      format($$delete from public.product_images where id = '%s'$$, v_img)
    when p_op = 'delete' and p_object = 'inventory_levels' then
      $$delete from public.inventory_levels where variant_id = 'a1300000-0000-4000-8000-000000000022'$$
    when p_op = 'delete' and p_object = 'stock_movements' then
      $$delete from public.stock_movements where variant_id = 'a1300000-0000-4000-8000-000000000021'$$
    when p_op = 'truncate' then
      $$truncate public.stock_movements$$
    -- definer read functions: 1 when the result holds exactly the visible own rows and no stock numbers, else 0
    when p_object = 'catalogue_products' then
      $$select (count(*) = 1 and bool_and(product_id = 'a1300000-0000-4000-8000-000000000011' and total_count = 1
                                           and price_paise = 4500 and variant_count = 1))::int
          from public.catalogue_products(p_category_slug => 'tst-p13-vis')$$
    when p_object = 'catalogue_category_counts' then
      $$select (array_agg(slug || ':' || product_count) = array['tst-p13-vis:1'])::int
          from public.catalogue_category_counts() where slug like 'tst-p13-%'$$
    when p_object = 'catalogue_price_range' then
      $$select (min_price_paise = 4500 and max_price_paise = 4500)::int from public.catalogue_price_range('tst-p13-vis')$$
    when p_object = 'catalogue_product' then
      $$select (public.catalogue_product('tst-p13-inactive') is null
            and public.catalogue_product('tst-p13-novar') is null
            and public.catalogue_product('tst-p13-hidcat') is null
            and jsonb_array_length(d -> 'variants') = 1
            and jsonb_array_length(d -> 'images') = 1
            and d -> 'images' -> 0 ->> 'path' = 'fixtures/tst-p13-a.svg'
            and d::text !~ '"(on_hand|reserved|available|low_stock_threshold)"')::int
          from (select public.catalogue_product('tst-p13-vis') d) x$$
    -- stock functions
    when p_object = 'receive_stock' then
      $$select count(*) from public.receive_stock('a1300000-0000-4000-8000-000000000021', 1, 'p13 matrix receive')$$
    when p_object = 'reserve_stock' then
      $$select count(*) from public.reserve_stock('[{"variant_id":"a1300000-0000-4000-8000-000000000021","quantity":1}]', 'test:p13-matrix')$$
    when p_object = 'release_stock' then
      $$select count(*) from public.release_stock('[{"variant_id":"a1300000-0000-4000-8000-000000000021","quantity":1}]', 'test:p13-matrix')$$
    when p_object = 'stock_ledger_drift' then
      $$select 1 + count(*) from public.stock_ledger_drift()$$
    when p_object = 'private' then
      $$select 1 + private.stock_rank(1, 0, 5)$$
  end;

  begin
    perform tests.as(v_key);
    if p_op in ('select', 'execute') then
      execute v_sql into v_n;
    else
      execute v_sql;
      get diagnostics v_n = row_count;
    end if;
    v_state := null;
  exception when others then
    v_state := sqlstate;
  end;
  perform tests.as('postgres');

  v_vis := case p_object when 'categories' then 1 when 'products' then 1 when 'product_variants' then 1
                         when 'product_images' then 1 else 1 end;
  v_all := case p_object when 'categories' then 2 when 'products' then 4 when 'product_variants' then 5
                         when 'product_images' then 3 when 'inventory_levels' then 5 when 'stock_movements' then 3 end;

  v_pass := case p_expect
    when 'vis' then v_state is null and v_n = v_vis
    when 'all' then v_state is null and v_n = v_all
    when 'ok' then v_state is null and v_n >= 1
    when 'denied' then v_state = '42501'
    when 'none' then v_state is null and v_n = 0
    when 'refused' then
      case when p_op = 'execute' then v_state = '42501'
           else v_state = '42501' or (v_state is null and v_n = 0) end
  end;
  return ok(coalesce(v_pass, false),
            format('AC-27 %s %s as %s → %s (got rows=%s, sqlstate=%s)', p_object, p_op, p_principal, p_expect,
                   coalesce(v_n::text, '-'), coalesce(v_state, '-')));
end $f$;
grant execute on function tests.p13_cell(text, text, text, text) to anon, authenticated, service_role;

select is((select count(*)::int from tests.p13_matrix), 272, 'AC-27 the matrix has 34 rows × 8 principals = 272 cells');
select tests.p13_cell(object, op, principal, expect) from tests.p13_matrix order by seq;

-- ===== beyond the cells =====
select is(
  (select array_agg(r order by r) from unnest(array['anon', 'authenticated', 'service_role']) r
    where has_schema_privilege(r, 'private', 'usage')),
  null::text[], 'NFR-S5 no API role has usage on schema private');
select is(
  (select array_agg(p.oid::regprocedure::text order by 1) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
           or has_function_privilege('service_role', p.oid, 'execute'))),
  null::text[], 'AC-26 no function in schema private is executable by anon, authenticated or service_role');
select is(
  (select array_agg(distinct a order by a) from pg_proc p, unnest(p.proargnames) a
    where p.oid in ('public.catalogue_products(text, text, bigint, bigint, boolean, text, integer, integer)'::regprocedure,
                    'public.catalogue_category_counts(text, bigint, bigint, boolean)'::regprocedure,
                    'public.catalogue_price_range(text, text)'::regprocedure)
      and a in ('on_hand', 'reserved', 'available', 'low_stock_threshold')),
  null::text[], 'AC-13 no catalogue read function returns a stock-number column');
select ok((select bool_and(p.prosecdef and 'search_path=""' = any(p.proconfig)) from pg_proc p
            where p.oid in ('public.catalogue_products(text, text, bigint, bigint, boolean, text, integer, integer)'::regprocedure,
                            'public.catalogue_category_counts(text, bigint, bigint, boolean)'::regprocedure,
                            'public.catalogue_price_range(text, text)'::regprocedure,
                            'public.catalogue_product(text)'::regprocedure)),
  'NFR-S2 catalogue read functions are SECURITY DEFINER with search_path = ''''');
select ok((select not bool_or(c.relforcerowsecurity) and bool_and(c.relrowsecurity) from pg_class c
            where c.oid in ('public.categories'::regclass, 'public.products'::regclass, 'public.product_variants'::regclass,
                            'public.product_images'::regclass, 'public.inventory_levels'::regclass, 'public.stock_movements'::regclass)),
  'NFR-S1 RLS on (not forced) for all six 02 tables');
select is(
  (select array_agg(t || ':' || p order by t, p)
     from unnest(array['public.categories', 'public.products', 'public.product_variants', 'public.product_images']) t,
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
    where has_table_privilege('anon', t, p)),
  null::text[], 'AC-35 anon holds no SELECT, INSERT, UPDATE or DELETE privilege on the four catalogue tables');
select is(
  (select array_agg(tablename || '.' || policyname order by 1) from pg_policies
    where schemaname = 'public' and tablename in ('categories', 'products', 'product_variants', 'product_images')
      and cmd in ('SELECT', 'ALL') and roles && array['anon', 'public']::name[]),
  null::text[], 'AC-35 no select policy on the four catalogue tables targets anon');
select tests.as('anon');
select throws_ok(
  $$select sku, low_stock_threshold, updated_by from public.product_variants where sku = 'TST-P13-VIS'$$,
  '42501', null, 'AC-35 anon reading product_variants (sku, low_stock_threshold, updated_by) is refused with 42501');
select tests.as('p13-customer');
select is((select count(*)::int from public.product_variants v where v.id = 'a1300000-0000-4000-8000-000000000021'), 0,
  'AC-35 customer reads 0 rows of product_variants, even the active visible variant (no low_stock_threshold or updated_by)');
select tests.as('postgres');
select is((select on_hand || '/' || reserved from public.inventory_levels where variant_id = 'a1300000-0000-4000-8000-000000000021'),
  '13/2', 'AC-27 net effect on stock: 3 allowed receives (SA, IO, service_role), 1 reserve and 1 release by service_role');

select * from finish();
rollback;
