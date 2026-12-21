-- Rollback for 20261221000100_catalogue.sql. Run by hand only (local/dev); on dev only with Raja's OK.
-- Run after 20261221000400, 0300 and 0200 rollbacks (reverse order). Runs in one transaction.
begin;
drop table if exists public.product_images, public.product_variants, public.products, public.categories cascade;
drop function if exists public.is_catalogue_staff(), public.product_visible(uuid), public.category_visible(uuid),
  private.categories_check_depth(), public.is_spec_list(jsonb), public.set_row_meta();
drop domain if exists public.catalogue_image_path;
drop schema if exists private;
commit;
