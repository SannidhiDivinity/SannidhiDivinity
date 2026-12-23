-- Hotfix before 03 · explicit API-role grants (sdlc/features/03-admin-catalogue/fix-explicit-grants.md §2, §3, §5.1).
-- Hosted dev has no Supabase default privileges in `public`, so every privilege an API role holds must come
-- from an explicit migration statement. This file pins the EXACT privilege matrix of §2 for PUBLIC, anon,
-- authenticated and service_role, read straight from the catalogs (pg_class.relacl, pg_attribute.attacl,
-- pg_proc.proacl via aclexplode; grantee 0 = PUBLIC). Extension member objects are out of scope.
--   (a) table/view privileges per relation, exact set; any relation in `public` not listed here FAILS
--   (b) column-only privileges, exact set (only profiles.display_name/preferred_locale UPDATE)
--   (c) function EXECUTE grantees per function, exact set; any function in `public` not listed here FAILS
--   (d) no sequences in `public` (none are listed in the matrix)
--   (e) public: USAGE for the three API roles; private: no privilege for PUBLIC or any API role, and no
--       private function executable by them
--   (f) pg_default_acl for role postgres in `public` grants nothing to anon/authenticated/service_role,
--       proven also by creating a probe table and function (rolled back) and reading their ACLs
--   (g) every table and function in `public` is owned by postgres, so (f) covers them
-- Contract for later features: a feature that adds a table, view, function or sequence to `public` must add its
-- row to the matrix below in the same PR (the tester writes it), and its migration must grant it explicitly.
-- Read-only on catalogue data; the probe objects in (f) are created and rolled back inside this transaction.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_temp;
select plan(78);

-- ===== expected matrix (§2), copied literally =====
create temp table p19_tables (name text primary key, expected text[] not null) on commit drop;
insert into p19_tables values
  ('profiles',         array['authenticated:SELECT', 'service_role:SELECT']),
  ('staff_roles',      array['authenticated:SELECT', 'authenticated:INSERT', 'authenticated:DELETE',
                             'service_role:SELECT', 'service_role:INSERT', 'service_role:DELETE']),
  ('audit_log',        array['authenticated:SELECT', 'service_role:SELECT']),
  ('categories',       array['authenticated:SELECT', 'authenticated:INSERT', 'authenticated:UPDATE',
                             'service_role:SELECT', 'service_role:INSERT', 'service_role:UPDATE']),
  ('products',         array['authenticated:SELECT', 'authenticated:INSERT', 'authenticated:UPDATE',
                             'service_role:SELECT', 'service_role:INSERT', 'service_role:UPDATE']),
  ('product_variants', array['authenticated:SELECT', 'authenticated:INSERT', 'authenticated:UPDATE',
                             'service_role:SELECT', 'service_role:INSERT', 'service_role:UPDATE']),
  ('product_images',   array['authenticated:SELECT', 'authenticated:INSERT', 'authenticated:UPDATE', 'authenticated:DELETE',
                             'service_role:SELECT', 'service_role:INSERT', 'service_role:UPDATE', 'service_role:DELETE']),
  ('inventory_levels', array['authenticated:SELECT', 'service_role:SELECT']),
  ('stock_movements',  array['authenticated:SELECT', 'service_role:SELECT']),
  -- 04a AC-31 (Raja approved this test change, 2026-12-23, spec S7 / Part C §6 #1): six kit tables, no DELETE.
  ('store_settings',   array['authenticated:SELECT', 'authenticated:UPDATE', 'service_role:SELECT', 'service_role:UPDATE']),
  ('pooja_types',      array['authenticated:SELECT', 'authenticated:INSERT', 'authenticated:UPDATE',
                             'service_role:SELECT', 'service_role:INSERT', 'service_role:UPDATE']),
  ('poojas',           array['authenticated:SELECT', 'authenticated:INSERT', 'authenticated:UPDATE',
                             'service_role:SELECT', 'service_role:INSERT', 'service_role:UPDATE']),
  ('kits',             array['authenticated:SELECT', 'authenticated:INSERT', 'authenticated:UPDATE',
                             'service_role:SELECT', 'service_role:INSERT', 'service_role:UPDATE']),
  ('kit_tiers',        array['authenticated:SELECT', 'service_role:SELECT']),
  ('kit_tier_components', array['authenticated:SELECT', 'service_role:SELECT']);

-- column-only grants (attacl), as 'table.column:grantee:PRIVILEGE'
create temp table p19_columns (entry text primary key) on commit drop;
insert into p19_columns values
  ('profiles.display_name:authenticated:UPDATE'), ('profiles.display_name:service_role:UPDATE'),
  ('profiles.preferred_locale:authenticated:UPDATE'), ('profiles.preferred_locale:service_role:UPDATE');

-- function key = name(argument types as printed with search_path public) → direct EXECUTE grantees
create temp table p19_functions (sig text primary key, expected text[] not null) on commit drop;
insert into p19_functions values
  ('health()',                                                          array['anon', 'authenticated']),
  ('catalogue_products(text, text, bigint, bigint, boolean, text, integer, integer)',
                                                                        array['anon', 'authenticated', 'service_role']),
  ('catalogue_category_counts(text, bigint, bigint, boolean)',          array['anon', 'authenticated', 'service_role']),
  ('catalogue_price_range(text, text)',                                 array['anon', 'authenticated', 'service_role']),
  ('catalogue_product(text)',                                           array['anon', 'authenticated', 'service_role']),
  ('category_visible(uuid)',                                            array['anon', 'authenticated']),
  ('product_visible(uuid)',                                             array['anon', 'authenticated']),
  ('has_role(staff_role)',                                              array['authenticated']),
  ('is_staff()',                                                        array['authenticated']),
  ('is_catalogue_staff()',                                              array['authenticated']),
  ('revoke_staff_role(uuid, text)',                                     array['authenticated']),
  ('is_spec_list(jsonb)',                                               array['authenticated', 'service_role']),
  ('receive_stock(uuid, integer, text, text, text)',                    array['authenticated', 'service_role']),
  ('reserve_stock(jsonb, text, text)',                                  array['service_role']),
  ('release_stock(jsonb, text, text)',                                  array['service_role']),
  ('stock_ledger_drift()',                                              array['service_role']),
  -- 03a AC-30 / C11 (Raja approved this test change, 2026-12-22): three admin functions, authenticated only.
  ('admin_products(text, uuid, boolean, stock_status, integer, integer)', array['authenticated']),
  ('admin_stock_variants(text, stock_status, integer, integer)',        array['authenticated']),
  ('reorder_product_images(uuid, uuid[], uuid[])',                      array['authenticated']),
  -- 03b AC-30 / D8 (Raja approved this test change, 2026-12-22): five stock/price functions, authenticated only.
  ('adjust_stock(uuid, integer, text, text, integer, text)',            array['authenticated']),
  ('admin_stock_history(uuid, stock_movement_type[], timestamp with time zone, timestamp with time zone, integer, integer)',
                                                                        array['authenticated']),
  ('admin_low_stock(stock_status, integer, integer)',                   array['authenticated']),
  ('bulk_price_preview(text, uuid, boolean, text, bigint, boolean)',    array['authenticated']),
  ('bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid)', array['authenticated']),
  -- 04a AC-31 (Raja approved this test change, 2026-12-23, spec S7 / Part C §6 #1): two writes and seven admin reads
  -- authenticated only; six public kit and pooja reads for anon, authenticated and service_role.
  ('save_kit_tier(uuid, uuid, timestamp with time zone, text, text, text, text, integer, boolean, text, bigint, text, bigint, jsonb)',
                                                                        array['authenticated']),
  ('set_kit_tier_active(uuid, boolean, timestamp with time zone)',     array['authenticated']),
  ('admin_kits(text, boolean, uuid, boolean, integer, integer)',        array['authenticated']),
  ('admin_kit_tiers(uuid)',                                             array['authenticated']),
  ('admin_kit_tier_lines(uuid)',                                        array['authenticated']),
  ('admin_kit_tier_preview(uuid, text, bigint, text, bigint, jsonb)',   array['authenticated']),
  ('admin_kit_price_check(text, integer, integer)',                     array['authenticated']),
  ('admin_kit_usage(uuid[])',                                           array['authenticated']),
  ('admin_kit_variant_search(text, integer)',                           array['authenticated']),
  ('catalogue_offerings()',                                             array['anon', 'authenticated', 'service_role']),
  ('catalogue_pooja_types()',                                           array['anon', 'authenticated', 'service_role']),
  ('catalogue_poojas(text, integer, integer)',                          array['anon', 'authenticated', 'service_role']),
  ('catalogue_pooja(text)',                                             array['anon', 'authenticated', 'service_role']),
  ('catalogue_kits(text, integer, integer)',                            array['anon', 'authenticated', 'service_role']),
  ('catalogue_kit(text)',                                               array['anon', 'authenticated', 'service_role']),
  ('set_updated_at()',                                                  '{}'::text[]),
  ('audit_log_block_mutation()',                                        '{}'::text[]),
  ('handle_new_user()',                                                 '{}'::text[]),
  ('handle_user_email_change()',                                        '{}'::text[]),
  ('prevent_last_store_admin_removal()',                                '{}'::text[]),
  ('audit_staff_role_change()',                                         '{}'::text[]),
  ('set_row_meta()',                                                    '{}'::text[]);

-- ===== catalog readers =====
create function pg_temp.api_grantee(p oid) returns text language sql immutable as $$
  select case when p = 0 then 'PUBLIC' else p::regrole::text end $$;
create function pg_temp.is_api(p oid) returns boolean language sql stable as $$
  select p = 0 or p in ('anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole) $$;
create function pg_temp.sorted(p text[]) returns text[] language sql immutable as $$
  select coalesce(array_agg(x order by x), '{}') from unnest(p) x $$;
create function pg_temp.not_extension(p_classid regclass, p_objid oid) returns boolean language sql stable as $$
  select not exists (select 1 from pg_depend d where d.classid = p_classid and d.objid = p_objid and d.deptype = 'e') $$;

-- public relations of interest (tables, partitioned tables, views, matviews, foreign tables)
create function pg_temp.public_relations() returns table (oid oid, name text, owner oid, acl aclitem[])
language sql stable as $$
  select c.oid, c.relname::text, c.relowner, c.relacl
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and pg_temp.not_extension('pg_class', c.oid) $$;
create function pg_temp.public_functions() returns table (oid oid, sig text, owner oid, acl aclitem[])
language sql stable as $$
  select p.oid, p.proname::text || '(' || oidvectortypes(p.proargtypes) || ')', p.proowner, p.proacl
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and pg_temp.not_extension('pg_proc', p.oid) $$;

create function pg_temp.table_grants(p_name text) returns text[] language sql stable as $$
  select pg_temp.sorted(array_agg(distinct pg_temp.api_grantee(a.grantee) || ':' || a.privilege_type))
    from pg_temp.public_relations() r, aclexplode(coalesce(r.acl, acldefault('r', r.owner))) a
   where r.name = p_name and pg_temp.is_api(a.grantee) $$;
create function pg_temp.function_grants(p_sig text) returns text[] language sql stable as $$
  select pg_temp.sorted(array_agg(distinct pg_temp.api_grantee(a.grantee)))
    from pg_temp.public_functions() f, aclexplode(coalesce(f.acl, acldefault('f', f.owner))) a
   where f.sig = p_sig and a.privilege_type = 'EXECUTE' and pg_temp.is_api(a.grantee) $$;

-- ===== (a) table privileges: exact set per relation (15) + no unlisted relation (1) =====
select is(pg_temp.table_grants(t.name), pg_temp.sorted(t.expected),
          'FIX-GRANTS (a) ' || t.name || ' grants exactly ' || array_to_string(pg_temp.sorted(t.expected), ', '))
  from p19_tables t order by t.name;
select is(
  (select pg_temp.sorted(array_agg(r.name)) from pg_temp.public_relations() r
    where r.name not in (select name from p19_tables)),
  '{}'::text[], 'FIX-GRANTS (a) every relation in public has a row in the grant matrix');

-- ===== (b) column-only privileges: exact set (1) =====
select is(
  (select pg_temp.sorted(array_agg(distinct r.name || '.' || att.attname || ':' || pg_temp.api_grantee(a.grantee)
                                     || ':' || a.privilege_type))
     from pg_temp.public_relations() r
     join pg_attribute att on att.attrelid = r.oid and att.attnum > 0 and not att.attisdropped
     cross join lateral aclexplode(att.attacl) a
    where att.attacl is not null and pg_temp.is_api(a.grantee)),
  (select pg_temp.sorted(array_agg(entry)) from p19_columns),
  'FIX-GRANTS (b) the only column-level grants are UPDATE(display_name, preferred_locale) on profiles');

-- ===== (c) function EXECUTE: exact grantees per function (46) + no unlisted function (1) =====
select is(pg_temp.function_grants(f.sig), pg_temp.sorted(f.expected),
          'FIX-GRANTS (c) ' || f.sig || ' executable by exactly ['
            || array_to_string(pg_temp.sorted(f.expected), ', ') || ']')
  from p19_functions f order by f.sig;
select is(
  (select pg_temp.sorted(array_agg(f.sig)) from pg_temp.public_functions() f
    where f.sig not in (select sig from p19_functions)),
  '{}'::text[], 'FIX-GRANTS (c) every function in public has a row in the grant matrix');

-- ===== (d) sequences (1) =====
select is(
  (select pg_temp.sorted(array_agg(c.relname::text)) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'S' and pg_temp.not_extension('pg_class', c.oid)),
  '{}'::text[], 'FIX-GRANTS (d) no sequences in public (none are in the grant matrix)');

-- ===== (e) schemas (8) =====
select ok(has_schema_privilege(r, 'public', 'USAGE'), 'FIX-GRANTS (e) ' || r || ' has USAGE on schema public')
  from unnest(array['anon', 'authenticated', 'service_role']) r order by r;
select ok(not has_schema_privilege(r, 'private', 'USAGE') and not has_schema_privilege(r, 'private', 'CREATE'),
          'FIX-GRANTS (e) ' || r || ' has no privilege on schema private')
  from unnest(array['anon', 'authenticated', 'service_role']) r order by r;
select is(
  (select pg_temp.sorted(array_agg(a.privilege_type)) from pg_namespace n,
          aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
    where n.nspname = 'private' and a.grantee = 0),
  '{}'::text[], 'FIX-GRANTS (e) PUBLIC has no privilege on schema private');
select is(
  (select pg_temp.sorted(array_agg(distinct p.proname || ':' || pg_temp.api_grantee(a.grantee)))
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
          aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where n.nspname = 'private' and a.privilege_type = 'EXECUTE' and pg_temp.is_api(a.grantee)),
  '{}'::text[], 'FIX-GRANTS (e) no private function is executable by PUBLIC, anon, authenticated or service_role');

-- ===== (g) ownership (2): checked before the (f) probes exist =====
select is(
  (select pg_temp.sorted(array_agg(r.name || ':' || r.owner::regrole::text)) from pg_temp.public_relations() r
    where r.owner <> 'postgres'::regrole),
  '{}'::text[], 'FIX-GRANTS (g) every relation in public is owned by postgres');
select is(
  (select pg_temp.sorted(array_agg(f.sig || ':' || f.owner::regrole::text)) from pg_temp.public_functions() f
    where f.owner <> 'postgres'::regrole),
  '{}'::text[], 'FIX-GRANTS (g) every function in public is owned by postgres');

-- ===== (f) default privileges fail closed (3) =====
select is(
  (select pg_temp.sorted(array_agg(distinct d.defaclobjtype::text || ':' || pg_temp.api_grantee(a.grantee)
                                     || ':' || a.privilege_type))
     from pg_default_acl d, aclexplode(d.defaclacl) a
    where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'public'::regnamespace
      and a.grantee in ('anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole)),
  '{}'::text[], 'FIX-GRANTS (f) default privileges for postgres in public grant nothing to the API roles');

-- probes: objects created by postgres now get no API-role privilege (the global PUBLIC EXECUTE default on
-- functions is intentionally kept, §3, so only the three API roles are checked for the function)
create table public.p19_probe (id integer);
create function public.p19_probe_fn() returns integer language sql as $$ select 1 $$;
select is(
  (select pg_temp.sorted(array_agg(distinct pg_temp.api_grantee(a.grantee) || ':' || a.privilege_type))
     from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    where c.oid = 'public.p19_probe'::regclass and pg_temp.is_api(a.grantee)),
  '{}'::text[], 'FIX-GRANTS (f) a new table created by postgres in public grants nothing to PUBLIC or the API roles');
select is(
  (select pg_temp.sorted(array_agg(distinct pg_temp.api_grantee(a.grantee)))
     from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = 'public.p19_probe_fn()'::regprocedure
      and a.grantee in ('anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole)),
  '{}'::text[], 'FIX-GRANTS (f) a new function created by postgres in public grants nothing to the API roles');

select * from finish();
rollback;
