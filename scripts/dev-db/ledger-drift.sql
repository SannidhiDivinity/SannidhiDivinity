-- Stock ledger drift (apply-dev-migrations.yml, before and after). Read only; must return 0 rows.
select * from public.stock_ledger_drift();
