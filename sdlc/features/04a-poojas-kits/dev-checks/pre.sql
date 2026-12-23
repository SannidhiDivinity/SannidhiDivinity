-- 04a dev pre-checks (deploy-dev.md, spec §4.5 step 2). One read-only SELECT: the apply-dev-migrations workflow
-- runs it with `supabase db query --read-only` and stops before db push if it returns any row. Each row names one
-- failed expectation. It calls no function that writes, and none an API role lacks: the drift query is written
-- out (as in scripts/dev-db/ledger-drift.sql) because the hosted read-only role has no execute grant on
-- public.stock_ledger_drift().
with drift as (
  select il.variant_id
    from public.inventory_levels il
    left join (select m.variant_id, sum(m.on_hand_delta) as oh, sum(m.reserved_delta) as rs
                 from public.stock_movements m group by m.variant_id) s on s.variant_id = il.variant_id
   where il.on_hand <> coalesce(s.oh, 0) or il.reserved <> coalesce(s.rs, 0)
)
select v.failure
  from (values
    -- 03a and 03b are on dev first (deploy order, spec §4.5).
    ((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in ('admin_products', 'admin_stock_variants', 'reorder_product_images')) <> 3,
     'the 03a functions are not all on dev'),
    ((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in ('adjust_stock', 'admin_stock_history', 'admin_low_stock',
                           'bulk_price_preview', 'bulk_price_apply')) <> 5,
     'the 03b functions are not all on dev'),
    (not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'stock_movements' and column_name = 'reason_code'),
     'stock_movements.reason_code is missing (03b not applied)'),
    -- 04a is not on dev yet.
    (to_regclass('public.store_settings') is not null, 'public.store_settings already exists'),
    (to_regclass('public.pooja_types') is not null, 'public.pooja_types already exists'),
    (to_regclass('public.poojas') is not null, 'public.poojas already exists'),
    (to_regclass('public.kits') is not null, 'public.kits already exists'),
    (to_regclass('public.kit_tiers') is not null, 'public.kit_tiers already exists'),
    (to_regclass('public.kit_tier_components') is not null, 'public.kit_tier_components already exists'),
    (to_regtype('public.kit_image_path') is not null, 'the domain public.kit_image_path already exists'),
    (exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where (n.nspname = 'public'
                     and (p.proname in ('save_kit_tier', 'set_kit_tier_active', 'catalogue_offerings',
                                        'catalogue_pooja_types', 'catalogue_poojas', 'catalogue_pooja',
                                        'catalogue_kits', 'catalogue_kit')
                          or p.proname like 'admin\_kit%'))
                 or (n.nspname = 'private' and (p.proname like 'kit\_%' or p.proname in ('kits_guard', 'audit_kit_change')))),
     'a 04a function already exists'),
    -- Stock ledger drift is 0 rows.
    (exists (select 1 from drift), 'stock ledger drift is not 0 rows (the rows of public.stock_ledger_drift())')
  ) as v(failed, failure)
 where v.failed;
