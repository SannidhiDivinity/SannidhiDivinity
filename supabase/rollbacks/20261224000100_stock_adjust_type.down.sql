-- Rollback for 20261224000100_stock_adjust_type.sql. Run by hand only (local/dev); on dev only with Raja's OK.
-- Postgres cannot drop an enum value in place. The 'adjust' label is harmless without rollback 2's objects
-- (no constraint admits it once 20261224000200 is rolled back), so this rollback is a deliberate no-op.
begin;
commit;
