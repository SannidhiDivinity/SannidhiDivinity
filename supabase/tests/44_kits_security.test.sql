-- 04a step 7 · AC-29 database privilege matrix for the fifteen 04a functions, cell by cell; AC-30 the six kit tables;
-- NFR-S2 definer hygiene. Spec Part A §1 US-6, §3, §4.2 §9–§10; Part C §2.1 rows AC-29, AC-30, §2.3 NFR-S2.
--
--   | Function                                                       | SA   | IO / FO / PC / PR / customer | anon  | service_role |
--   | save_kit_tier, set_kit_tier_active, admin_kit_tier_preview     | ok   | 42501                        | 42501 | 42501        |
--   | admin_kits, admin_kit_tiers, admin_kit_tier_lines,             | rows | 0 rows                       | 42501 | 42501        |
--   |   admin_kit_price_check, admin_kit_usage, admin_kit_variant_search |  |                              |       |              |
--   | catalogue_offerings, catalogue_pooja_types, catalogue_poojas,  | rows | rows                         | rows  | rows         |
--   |   catalogue_pooja, catalogue_kits, catalogue_kit               |      |                              |       |              |
--
--   AC-30 tables: anon 42501 on all six; IO/FO/PC/PR/customer read 0 rows; SA reads, inserts pooja_types / poojas /
--   kits and updates those three and store_settings; nobody (SA, IO, customer, anon, service_role) inserts, updates
--   or deletes kit_tiers / kit_tier_components directly; no DELETE privilege on any of the six; RLS on, never FORCE;
--   exactly the thirteen §10 policies; no column-level grant.
--   NFR-S2: the fifteen public functions are SECURITY DEFINER with search_path = ''; volatility (the two writes
--   volatile, every read stable); each admin function checks has_role('store_admin') itself; the twelve private
--   04a helpers set search_path = '', only the two guards and the audit trigger are SECURITY DEFINER, and none is
--   executable by PUBLIC or an API role.
-- Red first (today's repo, no 04a migration): the setup inserts into public.pooja_types fail with 42P01
-- "relation public.pooja_types does not exist", so the whole file errors before any assertion. Green with the §4.2 SQL.
-- Cells run through an in-file helper that switches principal (tests.as), runs the call, reports 'rows:<n>' or the
-- SQLSTATE and always switches back to postgres. Own rows only (ids a4400000-…, slugs tst-p44-…, SKU TST-P44-…).
begin;
create extension if not exists pgtap with schema extensions;
select plan(267);

select tests.create_user('p44-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p44-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p44-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p44-pc', array['priest_coordinator']::public.staff_role[]);
select tests.create_user('p44-pr', array['prohithar']::public.staff_role[]);
select tests.create_user('p44-customer');

-- ===== fixtures (postgres, FR-12 order: insert inactive, lines, activate tier, set default, activate kit) =====
insert into public.categories (id, slug, name, is_active) values
  ('a4400000-0000-4000-8000-000000000001', 'tst-p44-cat', 'P44 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a4400000-0000-4000-8000-000000000011', 'a4400000-0000-4000-8000-000000000001', 'tst-p44-prod', 'P44 Product', true);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a4400000-0000-4000-8000-000000000021', 'a4400000-0000-4000-8000-000000000011', 'TST-P44-A', 'A', 1000, 2000, true);
select private.receive_stock_core('a4400000-0000-4000-8000-000000000021', 10, 'P44 opening stock', null, 'p44-open');

insert into public.pooja_types (id, slug, name, is_active) values
  ('a4400000-0000-4000-8000-000000000031', 'tst-p44-type', 'P44 Type', false);
update public.pooja_types set is_active = true where id = 'a4400000-0000-4000-8000-000000000031';
insert into public.poojas (id, pooja_type_id, slug, name, is_active) values
  ('a4400000-0000-4000-8000-000000000041', 'a4400000-0000-4000-8000-000000000031', 'tst-p44-pooja', 'P44 Pooja', false);
update public.poojas set is_active = true where id = 'a4400000-0000-4000-8000-000000000041';
insert into public.kits (id, pooja_id, slug, name, is_active) values
  ('a4400000-0000-4000-8000-000000000051', 'a4400000-0000-4000-8000-000000000041', 'tst-p44-kit', 'P44 Kit', false);
-- T1: fixed ₹15 over items ₹10 (MRP ₹20) → above_items_total, active, default. T2: calculated, inactive (activation cell).
insert into public.kit_tiers (id, kit_id, slug, name, sort_order, is_active, pricing_mode, fixed_price_paise) values
  ('a4400000-0000-4000-8000-000000000061', 'a4400000-0000-4000-8000-000000000051', 't1', 'T1', 10, false, 'fixed', 1500);
insert into public.kit_tiers (id, kit_id, slug, name, sort_order, is_active) values
  ('a4400000-0000-4000-8000-000000000062', 'a4400000-0000-4000-8000-000000000051', 't2', 'T2', 20, false);
insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order) values
  ('a4400000-0000-4000-8000-000000000061', 'a4400000-0000-4000-8000-000000000021', 'included', 1, 10),
  ('a4400000-0000-4000-8000-000000000062', 'a4400000-0000-4000-8000-000000000021', 'included', 1, 10);
update public.kit_tiers set is_active = true where id = 'a4400000-0000-4000-8000-000000000061';
update public.kits set default_tier_id = 'a4400000-0000-4000-8000-000000000061' where id = 'a4400000-0000-4000-8000-000000000051';
update public.kits set is_active = true where id = 'a4400000-0000-4000-8000-000000000051';

-- ===== cell runners =====
create function tests.p44_cell(p_principal text, p_sql text) returns text language plpgsql as $$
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
create function tests.p44_dml(p_principal text, p_sql text) returns text language plpgsql as $$
declare v_n bigint; v_out text;
begin
  perform tests.as(p_principal);
  begin
    execute p_sql;
    get diagnostics v_n = row_count;
    v_out := 'rows:' || v_n;
  exception when others then
    v_out := sqlstate;
  end;
  perform tests.as('postgres');
  return v_out;
end $$;

create temp table p44_principals (ord int, key text) on commit drop;
insert into p44_principals values (1, 'p44-sa'), (2, 'p44-io'), (3, 'p44-fo'), (4, 'p44-pc'), (5, 'p44-pr'),
                                  (6, 'p44-customer'), (7, 'anon'), (8, 'service_role');
-- expected label for the three write-like functions and the six admin reads
create function pg_temp.w(p_ord int) returns text language sql immutable as $$
  select case when p_ord = 1 then 'rows:1' else '42501' end $$;
create function pg_temp.r(p_ord int, p_sa text) returns text language sql immutable as $$
  select case when p_ord = 1 then p_sa when p_ord <= 6 then 'rows:0' else '42501' end $$;

-- ===== AC-29 writes and preview: SA ok, everyone else 42501 (3 × 8) =====
-- save_kit_tier: each principal creates its own new tier (ids …0101–…0108); only SA's call is allowed
select is(tests.p44_cell(p.key, format($$ select * from public.save_kit_tier(%L::uuid, 'a4400000-0000-4000-8000-000000000051',
                                            null, %L, 'P44 new', null, null, 30, false, 'calculated', null, 'none', 0,
                                            '[{"variant_id": "a4400000-0000-4000-8000-000000000021", "role": "included", "quantity": 1}]'::jsonb) $$,
                                       'a4400000-0000-4000-8000-00000000010' || p.ord, 'tst-p44-new-' || p.ord)),
          pg_temp.w(p.ord),
          'AC-29 save_kit_tier as ' || p.key || ' → ' || case when p.ord = 1 then 'ok' else '42501' end)
  from p44_principals p order by p.ord;
-- set_kit_tier_active on T2 with its current token (SA runs first and activates it)
select is(tests.p44_cell(p.key, $$ select * from public.set_kit_tier_active('a4400000-0000-4000-8000-000000000062', true,
                                     (select t.updated_at from public.kit_tiers t where t.id = 'a4400000-0000-4000-8000-000000000062')) $$),
          pg_temp.w(p.ord),
          'AC-29 set_kit_tier_active as ' || p.key || ' → ' || case when p.ord = 1 then 'ok' else '42501' end)
  from p44_principals p order by p.ord;
select is(tests.p44_cell(p.key, $$ select * from public.admin_kit_tier_preview('00000000-0000-0000-0000-000000000000',
                                     'calculated', null, 'none', 0,
                                     '[{"variant_id": "a4400000-0000-4000-8000-000000000021", "role": "included", "quantity": 2}]'::jsonb) $$),
          pg_temp.w(p.ord),
          'AC-29 admin_kit_tier_preview as ' || p.key || ' → ' || case when p.ord = 1 then 'ok' else '42501' end)
  from p44_principals p order by p.ord;

-- ===== AC-29 admin reads: SA rows, other signed-in users 0 rows, anon and service_role 42501 (6 × 8) =====
select is(tests.p44_cell(p.key, $$ select * from public.admin_kits('tst-p44') $$),
          pg_temp.r(p.ord, 'rows:1'),
          'AC-29 admin_kits as ' || p.key || ' → ' || case when p.ord = 1 then 'rows' when p.ord <= 6 then '0 rows' else '42501' end)
  from p44_principals p order by p.ord;
select is(tests.p44_cell(p.key, $$ select * from public.admin_kit_tiers('a4400000-0000-4000-8000-000000000051') $$),
          pg_temp.r(p.ord, 'rows:' || (select count(*) from public.kit_tiers where kit_id = 'a4400000-0000-4000-8000-000000000051')),
          'AC-29 admin_kit_tiers as ' || p.key || ' → ' || case when p.ord = 1 then 'rows' when p.ord <= 6 then '0 rows' else '42501' end)
  from p44_principals p order by p.ord;
select is(tests.p44_cell(p.key, $$ select * from public.admin_kit_tier_lines('a4400000-0000-4000-8000-000000000061') $$),
          pg_temp.r(p.ord, 'rows:1'),
          'AC-29 admin_kit_tier_lines as ' || p.key || ' → ' || case when p.ord = 1 then 'rows' when p.ord <= 6 then '0 rows' else '42501' end)
  from p44_principals p order by p.ord;
select is(tests.p44_cell(p.key, $$ select * from public.admin_kit_price_check(null, 100, 0)
                                    where kit_id = 'a4400000-0000-4000-8000-000000000051' $$),
          pg_temp.r(p.ord, 'rows:1'),
          'AC-29 admin_kit_price_check as ' || p.key || ' → ' || case when p.ord = 1 then 'rows' when p.ord <= 6 then '0 rows' else '42501' end)
  from p44_principals p order by p.ord;
select is(tests.p44_cell(p.key, $$ select * from public.admin_kit_usage(array['a4400000-0000-4000-8000-000000000021']::uuid[]) $$),
          pg_temp.r(p.ord, 'rows:' || (select count(*) from public.kit_tier_components
                                        where variant_id = 'a4400000-0000-4000-8000-000000000021')),
          'AC-29 admin_kit_usage as ' || p.key || ' → ' || case when p.ord = 1 then 'rows' when p.ord <= 6 then '0 rows' else '42501' end)
  from p44_principals p order by p.ord;
select is(tests.p44_cell(p.key, $$ select * from public.admin_kit_variant_search('TST-P44-A') $$),
          pg_temp.r(p.ord, 'rows:1'),
          'AC-29 admin_kit_variant_search as ' || p.key || ' → ' || case when p.ord = 1 then 'rows' when p.ord <= 6 then '0 rows' else '42501' end)
  from p44_principals p order by p.ord;

-- ===== AC-29 public reads: rows for every principal, anon and service_role included (6 × 8) =====
select is(tests.p44_cell(p.key, $$ select * from public.catalogue_offerings() where has_kits and has_poojas $$), 'rows:1',
          'AC-29 catalogue_offerings as ' || p.key || ' → rows')
  from p44_principals p order by p.ord;
select is(tests.p44_cell(p.key, $$ select * from public.catalogue_pooja_types() where slug = 'tst-p44-type' $$), 'rows:1',
          'AC-29 catalogue_pooja_types as ' || p.key || ' → rows')
  from p44_principals p order by p.ord;
select is(tests.p44_cell(p.key, $$ select * from public.catalogue_poojas('tst-p44-type', 48, 0) $$), 'rows:1',
          'AC-29 catalogue_poojas as ' || p.key || ' → rows')
  from p44_principals p order by p.ord;
select is(tests.p44_cell(p.key, $$ select j from (select public.catalogue_pooja('tst-p44-pooja') as j) s where j is not null $$), 'rows:1',
          'AC-29 catalogue_pooja as ' || p.key || ' → rows')
  from p44_principals p order by p.ord;
select is(tests.p44_cell(p.key, $$ select * from public.catalogue_kits('tst-p44-pooja', 48, 0) $$), 'rows:1',
          'AC-29 catalogue_kits as ' || p.key || ' → rows')
  from p44_principals p order by p.ord;
select is(tests.p44_cell(p.key, $$ select j from (select public.catalogue_kit('tst-p44-kit') as j) s where j is not null $$), 'rows:1',
          'AC-29 catalogue_kit as ' || p.key || ' → rows')
  from p44_principals p order by p.ord;

-- ===== AC-30 tables =====
create temp table p44_tables (ord int, name text) on commit drop;
insert into p44_tables values (1, 'store_settings'), (2, 'pooja_types'), (3, 'poojas'), (4, 'kits'), (5, 'kit_tiers'),
                              (6, 'kit_tier_components');

-- anon: no privilege at all (6)
select is(tests.p44_cell('anon', format('select * from public.%I', t.name)), '42501',
          'AC-30 anon selecting public.' || t.name || ' → 42501')
  from p44_tables t order by t.ord;
-- other signed-in users: 0 rows through RLS (5 × 6)
select is(tests.p44_cell(p.key, format('select * from public.%I', t.name)), 'rows:0',
          'AC-30 ' || p.key || ' reads 0 rows of public.' || t.name)
  from p44_principals p cross join p44_tables t where p.ord between 2 and 6 order by p.ord, t.ord;
-- store_admin reads every row (6)
create function pg_temp.n_rows(p_table text) returns bigint language plpgsql as $$
declare v bigint;
begin
  execute format('select count(*) from public.%I', p_table) into v;
  return v;
end $$;
select is(tests.p44_cell('p44-sa', format('select * from public.%I', t.name)),
          'rows:' || pg_temp.n_rows(t.name),
          'AC-30 store_admin reads every row of public.' || t.name)
  from p44_tables t order by t.ord;

-- store_admin inserts (inactive) and updates the admin-editable tables (3 + 4)
select is(tests.p44_dml('p44-sa', $$ insert into public.pooja_types (slug, name) values ('tst-p44-sa-type', 'P44 SA type') $$), 'rows:1',
          'AC-30 store_admin inserts a pooja type');
select is(tests.p44_dml('p44-sa', $$ insert into public.poojas (slug, name) values ('tst-p44-sa-pooja', 'P44 SA pooja') $$), 'rows:1',
          'AC-30 store_admin inserts a pooja');
select is(tests.p44_dml('p44-sa', $$ insert into public.kits (slug, name) values ('tst-p44-sa-kit', 'P44 SA kit') $$), 'rows:1',
          'AC-30 store_admin inserts a kit');
select is(tests.p44_dml('p44-sa', $$ update public.store_settings set kit_discount_warn_bp = kit_discount_warn_bp $$), 'rows:1',
          'AC-30 store_admin updates store_settings (one row)');
select is(tests.p44_dml('p44-sa', $$ update public.pooja_types set name = 'P44 Type' where slug = 'tst-p44-type' $$), 'rows:1',
          'AC-30 store_admin updates a pooja type');
select is(tests.p44_dml('p44-sa', $$ update public.poojas set name = 'P44 Pooja' where slug = 'tst-p44-pooja' $$), 'rows:1',
          'AC-30 store_admin updates a pooja');
select is(tests.p44_dml('p44-sa', $$ update public.kits set name = 'P44 Kit' where slug = 'tst-p44-kit' $$), 'rows:1',
          'AC-30 store_admin updates a kit');

-- inventory operator and customer: inserts refused by RLS (42501), updates touch 0 rows (2 × 7)
select is(tests.p44_dml(k, $$ insert into public.pooja_types (slug, name) values ('tst-p44-x-type', 'P44 x') $$), '42501',
          'AC-30 ' || k || ' cannot insert a pooja type') from unnest(array['p44-io', 'p44-customer']) k;
select is(tests.p44_dml(k, $$ insert into public.poojas (slug, name) values ('tst-p44-x-pooja', 'P44 x') $$), '42501',
          'AC-30 ' || k || ' cannot insert a pooja') from unnest(array['p44-io', 'p44-customer']) k;
select is(tests.p44_dml(k, $$ insert into public.kits (slug, name) values ('tst-p44-x-kit', 'P44 x') $$), '42501',
          'AC-30 ' || k || ' cannot insert a kit') from unnest(array['p44-io', 'p44-customer']) k;
select is(tests.p44_dml(k, $$ update public.store_settings set kit_discount_warn_bp = 9000 $$), 'rows:0',
          'AC-30 ' || k || ' updates 0 store_settings rows') from unnest(array['p44-io', 'p44-customer']) k;
select is(tests.p44_dml(k, $$ update public.pooja_types set name = 'P44 x' where slug = 'tst-p44-type' $$), 'rows:0',
          'AC-30 ' || k || ' updates 0 pooja types') from unnest(array['p44-io', 'p44-customer']) k;
select is(tests.p44_dml(k, $$ update public.poojas set name = 'P44 x' where slug = 'tst-p44-pooja' $$), 'rows:0',
          'AC-30 ' || k || ' updates 0 poojas') from unnest(array['p44-io', 'p44-customer']) k;
select is(tests.p44_dml(k, $$ update public.kits set name = 'P44 x' where slug = 'tst-p44-kit' $$), 'rows:0',
          'AC-30 ' || k || ' updates 0 kits') from unnest(array['p44-io', 'p44-customer']) k;

-- kit_tiers and kit_tier_components: nobody writes directly; only the two definer functions do (2 × 3 × 5)
create temp table p44_writers (ord int, key text) on commit drop;
insert into p44_writers values (1, 'p44-sa'), (2, 'p44-io'), (3, 'p44-customer'), (4, 'anon'), (5, 'service_role');
select is(tests.p44_dml(w.key, $$ insert into public.kit_tiers (kit_id, slug, name) values ('a4400000-0000-4000-8000-000000000051', 'tst-x', 'X') $$),
          '42501', 'AC-30 ' || w.key || ' cannot insert into kit_tiers directly') from p44_writers w order by w.ord;
select is(tests.p44_dml(w.key, $$ update public.kit_tiers set name = 'X' where id = 'a4400000-0000-4000-8000-000000000061' $$),
          '42501', 'AC-30 ' || w.key || ' cannot update kit_tiers directly') from p44_writers w order by w.ord;
select is(tests.p44_dml(w.key, $$ delete from public.kit_tiers where id = 'a4400000-0000-4000-8000-000000000062' $$),
          '42501', 'AC-30 ' || w.key || ' cannot delete from kit_tiers') from p44_writers w order by w.ord;
select is(tests.p44_dml(w.key, $$ insert into public.kit_tier_components (tier_id, variant_id, role, quantity)
                                  values ('a4400000-0000-4000-8000-000000000062', 'a4400000-0000-4000-8000-000000000021', 'optional', 1) $$),
          '42501', 'AC-30 ' || w.key || ' cannot insert into kit_tier_components directly') from p44_writers w order by w.ord;
select is(tests.p44_dml(w.key, $$ update public.kit_tier_components set quantity = 2 where tier_id = 'a4400000-0000-4000-8000-000000000061' $$),
          '42501', 'AC-30 ' || w.key || ' cannot update kit_tier_components directly') from p44_writers w order by w.ord;
select is(tests.p44_dml(w.key, $$ delete from public.kit_tier_components where tier_id = 'a4400000-0000-4000-8000-000000000061' $$),
          '42501', 'AC-30 ' || w.key || ' cannot delete from kit_tier_components') from p44_writers w order by w.ord;

-- no DELETE anywhere (1 + 2 behavioural)
select is(
  (select array_agg(r || ':' || t.name order by t.ord, r) from p44_tables t, unnest(array['anon', 'authenticated', 'service_role']) r
    where has_table_privilege(r, 'public.' || t.name, 'DELETE') or has_table_privilege(r, 'public.' || t.name, 'TRUNCATE')),
  null::text[], 'AC-30 no API role holds DELETE or TRUNCATE on any of the six kit tables');
select is(tests.p44_dml('p44-sa', $$ delete from public.kits where slug = 'tst-p44-sa-kit' $$), '42501',
          'AC-30 store_admin cannot delete a kit (rows are deactivated, never deleted)');
select is(tests.p44_dml('service_role', $$ delete from public.pooja_types where slug = 'tst-p44-sa-type' $$), '42501',
          'AC-30 service_role cannot delete a pooja type');

-- RLS on, never forced (6); exactly the §10 policies (1); no column-level grant (1)
select ok(coalesce((select c.relrowsecurity and not c.relforcerowsecurity from pg_class c
                     where c.oid = to_regclass('public.' || t.name)), false),
          'AC-30 public.' || t.name || ' has row level security enabled and not forced')
  from p44_tables t order by t.ord;
select is(
  (select array_agg(tablename || '.' || policyname || ':' || cmd || ':' || array_to_string(roles, ',') order by tablename, policyname)
     from pg_policies where schemaname = 'public' and tablename in (select name from p44_tables)),
  array['kit_tier_components.kit_tier_components_select_admin:SELECT:authenticated',
        'kit_tiers.kit_tiers_select_admin:SELECT:authenticated',
        'kits.kits_insert_admin:INSERT:authenticated', 'kits.kits_select_admin:SELECT:authenticated',
        'kits.kits_update_admin:UPDATE:authenticated',
        'pooja_types.pooja_types_insert_admin:INSERT:authenticated', 'pooja_types.pooja_types_select_admin:SELECT:authenticated',
        'pooja_types.pooja_types_update_admin:UPDATE:authenticated',
        'poojas.poojas_insert_admin:INSERT:authenticated', 'poojas.poojas_select_admin:SELECT:authenticated',
        'poojas.poojas_update_admin:UPDATE:authenticated',
        'store_settings.store_settings_select_admin:SELECT:authenticated',
        'store_settings.store_settings_update_admin:UPDATE:authenticated'],
  'AC-30 exactly the thirteen store_admin policies on the kit tables (no write policy on kit_tiers or kit_tier_components)');
select is(
  (select array_agg(distinct c.relname::text) from pg_class c join pg_attribute a on a.attrelid = c.oid
    where c.relnamespace = 'public'::regnamespace and c.relname in (select name from p44_tables)
      and a.attnum > 0 and a.attacl is not null),
  null::text[], 'AC-30 / AC-31 no column-level grant on the kit tables');

-- ===== NFR-S2 public functions: definer + search_path (15), volatility (15), own role check (9) =====
create temp table p44_functions (ord int, sig text, vol "char", is_admin boolean) on commit drop;
insert into p44_functions values
  (1,  'public.save_kit_tier(uuid, uuid, timestamptz, text, text, text, text, integer, boolean, text, bigint, text, bigint, jsonb)', 'v', true),
  (2,  'public.set_kit_tier_active(uuid, boolean, timestamptz)', 'v', true),
  (3,  'public.admin_kits(text, boolean, uuid, boolean, integer, integer)', 's', true),
  (4,  'public.admin_kit_tiers(uuid)', 's', true),
  (5,  'public.admin_kit_tier_lines(uuid)', 's', true),
  (6,  'public.admin_kit_tier_preview(uuid, text, bigint, text, bigint, jsonb)', 's', true),
  (7,  'public.admin_kit_price_check(text, integer, integer)', 's', true),
  (8,  'public.admin_kit_usage(uuid[])', 's', true),
  (9,  'public.admin_kit_variant_search(text, integer)', 's', true),
  (10, 'public.catalogue_offerings()', 's', false),
  (11, 'public.catalogue_pooja_types()', 's', false),
  (12, 'public.catalogue_poojas(text, integer, integer)', 's', false),
  (13, 'public.catalogue_pooja(text)', 's', false),
  (14, 'public.catalogue_kits(text, integer, integer)', 's', false),
  (15, 'public.catalogue_kit(text)', 's', false);
select ok(coalesce((select p.prosecdef and 'search_path=""' = any (p.proconfig) from pg_proc p where p.oid = to_regprocedure(f.sig)), false),
          'NFR-S2 ' || f.sig || ' is SECURITY DEFINER with search_path = ''''')
  from p44_functions f order by f.ord;
select is((select p.provolatile from pg_proc p where p.oid = to_regprocedure(f.sig)), f.vol,
          'NFR-S2 ' || f.sig || ' volatility is ' || case f.vol when 'v' then 'volatile' else 'stable' end)
  from p44_functions f order by f.ord;
select ok(coalesce((select p.prosrc ~ 'public\.has_role\(''store_admin''\)' from pg_proc p where p.oid = to_regprocedure(f.sig)), false),
          'NFR-S2 ' || f.sig || ' checks has_role(''store_admin'') itself')
  from p44_functions f where f.is_admin order by f.ord;

-- ===== NFR-S2 private 04a helpers (4) =====
create temp table p44_private (sig text) on commit drop;
insert into p44_private values
  ('private.kit_image_guard()'), ('private.kit_price(text, bigint, text, bigint, bigint)'),
  ('private.kit_price_check(bigint, bigint, bigint, integer, integer)'), ('private.kit_line_rank(boolean, integer, integer, integer)'),
  ('private.kit_check_pricing(text, bigint, text, bigint)'), ('private.kit_parse_lines(jsonb)'),
  ('private.kit_tier_quotes(uuid[], jsonb)'), ('private.kit_tier_allocation(uuid)'), ('private.kit_tiers_guard()'),
  ('private.kits_guard()'), ('private.audit_kit_change()'), ('private.kit_lines_json(uuid, text)');
select is((select count(*)::int from p44_private where to_regprocedure(sig) is not null), 12,
          'NFR-S2 the twelve private 04a helpers exist');
select is(
  (select array_agg(f.sig order by f.sig) from p44_private f join pg_proc p on p.oid = to_regprocedure(f.sig)
    where not ('search_path=""' = any (coalesce(p.proconfig, '{}')))),
  null::text[], 'NFR-S2 every private 04a helper sets search_path = ''''');
select is(
  (select array_agg(f.sig order by f.sig) from p44_private f join pg_proc p on p.oid = to_regprocedure(f.sig) where p.prosecdef),
  array['private.audit_kit_change()', 'private.kit_tiers_guard()', 'private.kits_guard()'],
  'NFR-S2 only the two guards and the audit trigger among the private 04a helpers are SECURITY DEFINER');
select is(
  (select array_agg(distinct f.sig || ':' || case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end)
     from p44_private f join pg_proc p on p.oid = to_regprocedure(f.sig),
          aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where a.privilege_type = 'EXECUTE'
      and (a.grantee = 0 or a.grantee in ('anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole))),
  null::text[], 'NFR-S2 no private 04a helper is executable by PUBLIC, anon, authenticated or service_role');

select * from finish();
rollback;
