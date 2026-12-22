-- Rollback for 20261221000300_catalogue_read.sql. Run by hand only (local/dev); on dev only with Raja's OK.
-- Runs in one transaction.
begin;
drop function if exists public.catalogue_product(text), public.catalogue_price_range(text, text),
  public.catalogue_category_counts(text, bigint, bigint, boolean),
  public.catalogue_products(text, text, bigint, bigint, boolean, text, integer, integer),
  private.catalogue_matches(text, bigint, bigint, boolean);
drop index if exists public.products_name_trgm_idx, public.products_name_ta_trgm_idx,
  public.products_listing_idx, public.products_created_idx, public.product_variants_active_price_idx;
-- pg_trgm stays installed (harmless; other features may use it)
commit;
