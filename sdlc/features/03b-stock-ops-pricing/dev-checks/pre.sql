-- 03b dev pre-checks (deploy-dev.md step 2.4). One read-only SELECT: the apply-dev-migrations workflow runs it
-- with `supabase db query --read-only` and stops before db push if it returns any row. Each row names one
-- failed expectation.
select v.failure
  from (values
    ((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in ('admin_products', 'admin_stock_variants', 'reorder_product_images')) <> 3,
     'the 03a functions are not all on dev'),
    ((select count(*) from pg_trigger
       where tgname in ('product_variants_audit_insert', 'product_variants_audit_update',
                        'products_audit_active', 'categories_audit_active')) <> 4,
     'the 03a audit triggers are not all on dev'),
    (exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
              where t.typname = 'stock_movement_type' and e.enumlabel = 'adjust'),
     'stock_movement_type already has adjust'),
    (exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'stock_movements' and column_name = 'reason_code'),
     'stock_movements.reason_code already exists')
  ) as v(failed, failure)
 where v.failed;
