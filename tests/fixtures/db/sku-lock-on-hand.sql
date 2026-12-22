-- NEGATIVE CONTROL (tester-owned fixture, never a migration). Loaded only by tests/db/sku-lock-race.test.ts on an
-- ephemeral/local stack, inside a try/finally that restores the real trigger.
--
-- A deliberately wrong SKU lock (spec Part A §4 section 3c, Part C §5): it locks the SKU only while
-- inventory_levels.on_hand > 0 instead of "any stock_movements row exists". A variant that was received and is
-- back at on_hand 0 (a later adjust-out, 03b) then lets its SKU change although its ledger names the old SKU.
-- The harness disables the real product_variants_sku_lock trigger, attaches this copy, runs the received-then-zero
-- race, and must flag the result.
create schema if not exists tests_nc;

create or replace function tests_nc.product_variants_sku_lock_on_hand() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.inventory_levels il where il.variant_id = old.id and il.on_hand > 0) then
    raise exception 'SKU_LOCKED' using errcode = 'P0001';
  end if;
  return new;
end $$;

alter table public.product_variants disable trigger product_variants_sku_lock;
create trigger tests_nc_product_variants_sku_lock before update of sku on public.product_variants
  for each row when (old.sku is distinct from new.sku)
  execute function tests_nc.product_variants_sku_lock_on_hand();
