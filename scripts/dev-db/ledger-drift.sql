-- Stock ledger drift (apply-dev-migrations.yml, before and after). Read only; must return 0 rows.
-- The same query as public.stock_ledger_drift(), written out because `supabase db query --read-only` on a hosted
-- project runs as a read-only role that may read tables but has no execute grant on that function.
select il.variant_id, il.on_hand, il.reserved,
       coalesce(s.oh, 0) as ledger_on_hand, coalesce(s.rs, 0) as ledger_reserved
  from public.inventory_levels il
  left join (select m.variant_id, sum(m.on_hand_delta) as oh, sum(m.reserved_delta) as rs
               from public.stock_movements m group by m.variant_id) s on s.variant_id = il.variant_id
 where il.on_hand <> coalesce(s.oh, 0) or il.reserved <> coalesce(s.rs, 0);
