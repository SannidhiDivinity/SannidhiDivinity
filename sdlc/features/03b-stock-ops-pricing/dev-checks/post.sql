-- 03b dev post-checks (deploy-dev.md step 4). One read-only SELECT: the apply-dev-migrations workflow runs it
-- with `supabase db query --read-only` after db push and fails if it returns any row. Each row names one failed
-- expectation. Row counts and ledger drift are compared by the workflow itself (before and after).
with fn as (
  select p.proname, p.prosecdef, p.proconfig,
         has_function_privilege('anon', p.oid, 'execute')          as anon,
         has_function_privilege('authenticated', p.oid, 'execute') as authed,
         has_function_privilege('service_role', p.oid, 'execute')  as service
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('adjust_stock', 'admin_stock_history', 'admin_low_stock',
                       'bulk_price_preview', 'bulk_price_apply')
), helper as (
  select p.proname,
         has_function_privilege('anon', p.oid, 'execute')
      or has_function_privilege('authenticated', p.oid, 'execute')
      or has_function_privilege('service_role', p.oid, 'execute') as granted
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname like 'bulk_price_%'
)
select v.failure
  from (values
    (not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
                  where t.typname = 'stock_movement_type' and e.enumlabel = 'adjust'),
     'stock_movement_type has no adjust'),
    (not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'stock_movements'
                    and column_name = 'reason_code' and data_type = 'text' and is_nullable = 'YES'),
     'stock_movements.reason_code is missing or not nullable text'),
    ((select count(*) from pg_constraint
       where conrelid = 'public.stock_movements'::regclass
         and conname in ('stock_movements_delta_shape', 'stock_movements_adjust_reason')) <> 2,
     'the two stock_movements CHECKs are not both present'),
    ((select count(*) from fn) <> 5, 'the five 03b functions are not all present'),
    (exists (select 1 from fn
              where not (prosecdef and proconfig = array['search_path=""']
                         and not anon and authed and not service)),
     'a 03b function is not definer with search_path "" and execute for authenticated only'),
    ((select count(*) from helper) <> 3, 'expected 3 private bulk_price_ helpers'),
    (exists (select 1 from helper where granted), 'a private price helper is executable by an API role'),
    (position('sannidhi.price_batch' in
              pg_get_functiondef('private.audit_catalogue_change()'::regprocedure)) = 0,
     'the audit trigger has no batch branch'),
    (not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'audit_log_batch_idx'),
     'audit_log_batch_idx is missing'),
    (exists (select 1 from public.stock_movements where movement_type = 'adjust' or reason_code is not null),
     'adjust or reason-coded stock rows exist (nothing should have written them)')
  ) as v(failed, failure)
 where v.failed;
