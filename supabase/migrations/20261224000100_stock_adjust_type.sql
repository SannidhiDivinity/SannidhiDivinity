-- 03b-stock-ops-pricing · part 1 of 2: the 'adjust' movement type.
-- Own file because a new enum value cannot be used in the transaction that adds it (Postgres: "unsafe use of
-- new value"); part 2 (20261224000200) uses it in CHECK constraints and functions.
-- Rollback (manual only): supabase/rollbacks/20261224000100_stock_adjust_type.down.sql
alter type public.stock_movement_type add value if not exists 'adjust' after 'release';
