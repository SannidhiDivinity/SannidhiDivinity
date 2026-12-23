-- 04a dev post-checks (deploy-dev.md, spec §4.5 step 2). One read-only SELECT: the apply-dev-migrations workflow
-- runs it with `supabase db query --read-only` after db push and fails if it returns any row. Each row names one
-- failed expectation. Row counts of the tables that existed before and ledger drift are compared by the workflow
-- itself. This file checks the six new tables (present, RLS on, empty except the one store_settings row; kit
-- fixtures are seeded only later, deploy step 3) and the spec §4.3 grants, read with has_*_privilege. It calls no
-- 04a function.
with tbl(name, can_insert, can_update) as (
  values ('store_settings', false, true),
         ('pooja_types', true, true),
         ('poojas', true, true),
         ('kits', true, true),
         ('kit_tiers', false, false),
         ('kit_tier_components', false, false)
), api_role(name) as (
  values ('anon'), ('authenticated'), ('service_role'), ('public')
), priv(name, per_column) as (
  values ('SELECT', true), ('INSERT', true), ('UPDATE', true), ('REFERENCES', true),
         ('DELETE', false), ('TRUNCATE', false), ('TRIGGER', false)
), tbl_priv as (
  select t.name as tbl, r.name as role, p.name as priv,
         r.name in ('authenticated', 'service_role')
           and (p.name = 'SELECT' or (p.name = 'INSERT' and t.can_insert) or (p.name = 'UPDATE' and t.can_update))
           as expected,
         has_table_privilege(r.name, format('public.%I', t.name), p.name) as held,
         p.per_column and has_any_column_privilege(r.name, format('public.%I', t.name), p.name) as held_by_column
    from tbl t cross join api_role r cross join priv p
), fn_expected(sig, is_public_read) as (
  values ('public.save_kit_tier(uuid, uuid, timestamp with time zone, text, text, text, text, integer, boolean, text, bigint, text, bigint, jsonb)', false),
         ('public.set_kit_tier_active(uuid, boolean, timestamp with time zone)', false),
         ('public.admin_kits(text, boolean, uuid, boolean, integer, integer)', false),
         ('public.admin_kit_tiers(uuid)', false),
         ('public.admin_kit_tier_lines(uuid)', false),
         ('public.admin_kit_tier_preview(uuid, text, bigint, text, bigint, jsonb)', false),
         ('public.admin_kit_price_check(text, integer, integer)', false),
         ('public.admin_kit_usage(uuid[])', false),
         ('public.admin_kit_variant_search(text, integer)', false),
         ('public.catalogue_offerings()', true),
         ('public.catalogue_pooja_types()', true),
         ('public.catalogue_poojas(text, integer, integer)', true),
         ('public.catalogue_pooja(text)', true),
         ('public.catalogue_kits(text, integer, integer)', true),
         ('public.catalogue_kit(text)', true)
), fn as (
  select e.sig, e.is_public_read, to_regprocedure(e.sig) as oid
    from fn_expected e
), fn_bad as (
  select f.sig
    from fn f join pg_proc p on p.oid = f.oid
   where not (p.prosecdef and p.proconfig @> array['search_path=""'])
      or has_function_privilege('public', f.oid, 'execute')
      or has_function_privilege('anon', f.oid, 'execute') <> f.is_public_read
      or not has_function_privilege('authenticated', f.oid, 'execute')
      or has_function_privilege('service_role', f.oid, 'execute') <> f.is_public_read
), kit_fn_names as (
  select p.oid, n.nspname, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where (n.nspname = 'public'
          and (p.proname in ('save_kit_tier', 'set_kit_tier_active', 'catalogue_offerings', 'catalogue_pooja_types',
                             'catalogue_poojas', 'catalogue_pooja', 'catalogue_kits', 'catalogue_kit')
               or p.proname like 'admin\_kit%'))
      or (n.nspname = 'private' and (p.proname like 'kit\_%' or p.proname in ('kits_guard', 'audit_kit_change')))
), helper as (
  select k.proname,
         has_function_privilege('public', k.oid, 'execute')
      or has_function_privilege('anon', k.oid, 'execute')
      or has_function_privilege('authenticated', k.oid, 'execute')
      or has_function_privilege('service_role', k.oid, 'execute') as granted
    from kit_fn_names k
   where k.nspname = 'private'
)
select v.failure
  from (values
    ((select count(*) from public.store_settings) <> 1, 'public.store_settings does not hold exactly one row'),
    ((select count(*) from public.pooja_types) <> 0, 'public.pooja_types is not empty'),
    ((select count(*) from public.poojas) <> 0, 'public.poojas is not empty'),
    ((select count(*) from public.kits) <> 0, 'public.kits is not empty'),
    ((select count(*) from public.kit_tiers) <> 0, 'public.kit_tiers is not empty'),
    ((select count(*) from public.kit_tier_components) <> 0, 'public.kit_tier_components is not empty'),
    ((select count(*) from tbl t join pg_class c on c.oid = to_regclass(format('public.%I', t.name))
       where c.relrowsecurity) <> 6,
     'row level security is not on for all six kit tables'),
    (exists (select 1 from tbl_priv where held <> expected or held_by_column <> (expected and held)),
     'a kit table privilege differs from spec §4.3: '
       || coalesce((select string_agg(format('%s %s %s=%s', role, priv, tbl, held or held_by_column), ', '
                                       order by tbl, role, priv)
                      from tbl_priv where held <> expected or held_by_column <> (expected and held)), '')),
    ((select count(*) from fn where oid is not null) <> 15,
     'not all 15 kit functions exist with the spec §4.3 signatures: '
       || coalesce((select string_agg(sig, ', ') from fn where oid is null), '')),
    ((select count(*) from kit_fn_names where nspname = 'public') <> 15,
     'public holds kit functions beyond the 15 of spec §4.3 (an extra overload or name)'),
    (exists (select 1 from fn_bad),
     'a kit function is not definer with search_path "" or its execute privileges differ from spec §4.3: '
       || coalesce((select string_agg(sig, ', ') from fn_bad), '')),
    ((select count(*) from helper) <> 12, 'expected 12 private kit helper functions'),
    (exists (select 1 from helper where granted),
     'a private kit helper is executable by an API role: '
       || coalesce((select string_agg(proname, ', ') from helper where granted), ''))
  ) as v(failed, failure)
 where v.failed;
