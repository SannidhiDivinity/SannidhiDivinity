-- Rollback for 20261221000200_inventory.sql. Run by hand only (local/dev); on dev only with Raja's OK.
-- Destroys the stock ledger: pg_dump stock_movements first on dev
-- Runs in one transaction. Because the ledger trigger blocks truncate, drop ... cascade is the only removal path.
begin;
drop trigger if exists product_variants_create_inventory on public.product_variants;
drop table if exists public.stock_movements, public.inventory_levels cascade;
drop function if exists public.stock_ledger_drift(), public.release_stock(jsonb, text, text),
  public.reserve_stock(jsonb, text, text), public.receive_stock(uuid, integer, text, text, text),
  private.receive_stock_core(uuid, integer, text, text, text),
  private.replay_stock_call(public.stock_movement_type, text, uuid[], integer[]),
  private.check_stock_call(public.stock_movement_type, text, boolean, text),
  private.parse_stock_lines(jsonb), private.stock_rank(integer, integer, integer),
  private.stock_movements_block_mutation(), private.create_inventory_level(), private.inventory_levels_guard();
drop type if exists public.stock_movement_type, public.stock_status;
commit;
