-- Rollback for 20261223000100_admin_catalogue.sql. Run by hand only (local/dev); on dev only with Raja's OK.
begin;
drop function if exists public.reorder_product_images(uuid, uuid[], uuid[]);
drop function if exists public.admin_stock_variants(text, public.stock_status, integer, integer);
drop function if exists public.admin_products(text, uuid, boolean, public.stock_status, integer, integer);
drop function if exists private.admin_search_like(text);
drop trigger if exists categories_audit_active on public.categories;
drop trigger if exists products_audit_active on public.products;
drop trigger if exists product_variants_audit_update on public.product_variants;
drop trigger if exists product_variants_audit_insert on public.product_variants;
drop trigger if exists product_variants_sku_lock on public.product_variants;
drop trigger if exists categories_image_guard on public.categories;
drop trigger if exists product_images_guard on public.product_images;
drop trigger if exists products_activation_guard on public.products;
drop trigger if exists product_variants_insert_inactive on public.product_variants;
drop trigger if exists products_insert_inactive on public.products;
drop trigger if exists categories_insert_inactive on public.categories;
drop function if exists private.audit_catalogue_change(), private.product_variants_sku_lock(),
  private.categories_image_guard(), private.product_images_guard(),
  private.products_activation_guard(), private.catalogue_insert_inactive();
commit;
-- audit_log rows written by 03a stay (append-only by design). Storage objects uploaded through 03a stay.
