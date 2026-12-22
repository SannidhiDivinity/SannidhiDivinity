-- 03b step 7 · AC-29 database privilege matrix for the five 03b functions, cell by cell, plus NFR-S2.
--
--   | Function            | SA   | IO   | FO / PC / PR / customer | anon  | service_role |
--   | adjust_stock        | ok   | ok   | 42501                   | 42501 | 42501 (D7)   |
--   | admin_stock_history | rows | rows | 0 rows                  | 42501 | 42501        |
--   | admin_low_stock     | rows | rows | 0 rows                  | 42501 | 42501        |
--   | bulk_price_preview  | ok   | 42501| 42501                   | 42501 | 42501        |
--   | bulk_price_apply    | ok   | 42501| 42501                   | 42501 | 42501        |
--
--   NFR-S2 all five SECURITY DEFINER with search_path = ''; volatility (adjust_stock and bulk_price_apply volatile,
--   the three reads stable); the three private.bulk_price_* helpers are executable by no API role and are not
--   SECURITY DEFINER (P8); Q5 the product_variants_update_admin policy (low-stock threshold stays SA-only) is unchanged.
-- Red first: fails on the missing functions (has_function) and every matrix cell.
-- Each cell runs through an in-file helper that switches principal (tests.as), runs the call, and reports
-- 'rows:<n>' or the SQLSTATE; it always switches back to postgres. Own rows only (ids a3600000-…, TST-P36-…).
begin;
create extension if not exists pgtap with schema extensions;
select plan(60);

select tests.create_user('p36-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p36-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p36-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p36-pc', array['priest_coordinator']::public.staff_role[]);
select tests.create_user('p36-pr', array['prohithar']::public.staff_role[]);
select tests.create_user('p36-customer');

-- ===== objects =====
select has_function('public', 'adjust_stock', array['uuid', 'integer', 'text', 'text', 'integer', 'text'], 'AC-29 adjust_stock exists');
select has_function('public', 'admin_stock_history',
  array['uuid', 'stock_movement_type[]', 'timestamp with time zone', 'timestamp with time zone', 'integer', 'integer'],
  'AC-29 admin_stock_history exists');
select has_function('public', 'admin_low_stock', array['stock_status', 'integer', 'integer'], 'AC-29 admin_low_stock exists');
select has_function('public', 'bulk_price_preview', array['text', 'uuid', 'boolean', 'text', 'bigint', 'boolean'], 'AC-29 bulk_price_preview exists');
select has_function('public', 'bulk_price_apply', array['text', 'bigint', 'boolean', 'uuid[]', 'bigint[]', 'bigint[]', 'uuid'], 'AC-29 bulk_price_apply exists');

-- ===== fixtures (postgres): one active low-stock variant with one movement, one variant for price batches =====
insert into public.categories (id, slug, name, is_active) values
  ('a3600000-0000-4000-8000-000000000001', 'tst-p36-cat', 'P36 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a3600000-0000-4000-8000-000000000011', 'a3600000-0000-4000-8000-000000000001', 'tst-p36-prod', 'P36 Product', true);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a3600000-0000-4000-8000-000000000021', 'a3600000-0000-4000-8000-000000000011', 'TST-P36-STOCK', 'Stock', 1000, 1000, true),
  ('a3600000-0000-4000-8000-000000000022', 'a3600000-0000-4000-8000-000000000011', 'TST-P36-PRICE', 'Price', 1000, 100000, true);
select private.receive_stock_core('a3600000-0000-4000-8000-000000000021', 3, 'P36 opening stock', null, 'p36-open');

-- ===== cell runner =====
create function tests.p36_cell(p_principal text, p_sql text) returns text language plpgsql as $$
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

create temp table p36_principals (ord int, key text) on commit drop;
insert into p36_principals values (1, 'p36-sa'), (2, 'p36-io'), (3, 'p36-fo'), (4, 'p36-pc'), (5, 'p36-pr'),
                                  (6, 'p36-customer'), (7, 'anon'), (8, 'service_role');

-- ===== AC-29 adjust_stock (8) =====
select is(tests.p36_cell(p.key, format($$ select * from public.adjust_stock('a3600000-0000-4000-8000-000000000021', 1, 'found', null, null, %L) $$,
                                       'p36-adjust-' || p.key)),
          case when p.ord <= 2 then 'rows:1' else '42501' end,
          'AC-29 adjust_stock as ' || p.key || ' → ' || case when p.ord <= 2 then 'ok' else '42501' end)
  from p36_principals p order by p.ord;

-- ===== AC-29 admin_stock_history (8) =====
select is(tests.p36_cell(p.key, $$ select * from public.admin_stock_history('a3600000-0000-4000-8000-000000000021') $$),
          case when p.ord <= 2 then 'rows:' || (select count(*) from public.stock_movements where variant_id = 'a3600000-0000-4000-8000-000000000021')
               when p.ord <= 6 then 'rows:0' else '42501' end,
          'AC-29 admin_stock_history as ' || p.key || ' → ' || case when p.ord <= 2 then 'rows' when p.ord <= 6 then '0 rows' else '42501' end)
  from p36_principals p order by p.ord;

-- ===== AC-29 admin_low_stock (8) =====
select is(tests.p36_cell(p.key, $$ select * from public.admin_low_stock(null, 100, 0) where sku = 'TST-P36-STOCK' $$),
          case when p.ord <= 2 then 'rows:1' when p.ord <= 6 then 'rows:0' else '42501' end,
          'AC-29 admin_low_stock as ' || p.key || ' → ' || case when p.ord <= 2 then 'rows' when p.ord <= 6 then '0 rows' else '42501' end)
  from p36_principals p order by p.ord;

-- ===== AC-29 bulk_price_preview (8) =====
select is(tests.p36_cell(p.key, $$ select * from public.bulk_price_preview('tst-p36-price', null, null, 'percent', 1000, false) $$),
          case when p.ord = 1 then 'rows:1' else '42501' end,
          'AC-29 bulk_price_preview as ' || p.key || ' → ' || case when p.ord = 1 then 'ok' else '42501' end)
  from p36_principals p order by p.ord;

-- ===== AC-29 bulk_price_apply (8): every principal sends the preview price ₹10 with its own batch id; the role
-- check comes first, so only the store admin's call reaches the stale check (and succeeds, SA runs first) =====
select is(tests.p36_cell(p.key, format($$ select * from public.bulk_price_apply('amount', 100, false,
                                            array['a3600000-0000-4000-8000-000000000022']::uuid[],
                                            array[1000::bigint], array[100000::bigint], %L::uuid) $$,
                                       'd3600000-0000-4000-8000-00000000000' || p.ord)),
          case when p.ord = 1 then 'rows:1' else '42501' end,
          'AC-29 bulk_price_apply as ' || p.key || ' → ' || case when p.ord = 1 then 'ok' else '42501' end)
  from p36_principals p order by p.ord;

-- ===== NFR-S2 definer + search_path (5), volatility (5) =====
select ok(coalesce((select p.prosecdef and 'search_path=""' = any (p.proconfig) from pg_proc p where p.oid = to_regprocedure(f)), false),
  'NFR-S2 ' || f || ' is SECURITY DEFINER with search_path = ''''')
  from unnest(array['public.adjust_stock(uuid, integer, text, text, integer, text)',
                    'public.admin_stock_history(uuid, public.stock_movement_type[], timestamptz, timestamptz, integer, integer)',
                    'public.admin_low_stock(public.stock_status, integer, integer)',
                    'public.bulk_price_preview(text, uuid, boolean, text, bigint, boolean)',
                    'public.bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid)']) f;
select is((select p.provolatile::text from pg_proc p where p.oid = to_regprocedure(f)), v,
  'NFR-S2 ' || f || ' volatility is ' || v)
  from (values ('public.adjust_stock(uuid, integer, text, text, integer, text)', 'v'),
               ('public.admin_stock_history(uuid, public.stock_movement_type[], timestamptz, timestamptz, integer, integer)', 's'),
               ('public.admin_low_stock(public.stock_status, integer, integer)', 's'),
               ('public.bulk_price_preview(text, uuid, boolean, text, bigint, boolean)', 's'),
               ('public.bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid)', 'v')) t(f, v);

-- ===== private helpers (3 + 1) =====
select is((select array_agg(distinct case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end)
             from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
            where p.oid = to_regprocedure(f) and a.privilege_type = 'EXECUTE'
              and (a.grantee = 0 or a.grantee in ('anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole))),
  null::text[], 'AC-29 ' || f || ' is executable by no API role (nor PUBLIC)')
  from unnest(array['private.bulk_price_check_rule(text, bigint, boolean)', 'private.bulk_price_new(bigint, text, bigint)',
                    'private.bulk_price_row_error(bigint, bigint, boolean)']) f
 where to_regprocedure(f) is not null
union all
select fail('AC-29 ' || f || ' exists') from unnest(array['private.bulk_price_check_rule(text, bigint, boolean)',
  'private.bulk_price_new(bigint, text, bigint)', 'private.bulk_price_row_error(bigint, bigint, boolean)']) f
 where to_regprocedure(f) is null;
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'private' and p.proname like 'bulk_price_%' and not p.prosecdef), 3,
  'P8 the three private bulk helpers exist and are not SECURITY DEFINER');

-- ===== Q5 low-stock threshold stays SA-only: policy unchanged =====
select is((select cmd || '|' || array_to_string(roles, ',') || '|' || qual || '|' || with_check from pg_policies
            where schemaname = 'public' and tablename = 'product_variants' and policyname = 'product_variants_update_admin'),
  'UPDATE|authenticated|( SELECT has_role(''store_admin''::staff_role) AS has_role)|( SELECT has_role(''store_admin''::staff_role) AS has_role)',
  'AC-29 / Q5 product_variants_update_admin is unchanged (threshold edits stay store_admin only)');

select * from finish();
rollback;
