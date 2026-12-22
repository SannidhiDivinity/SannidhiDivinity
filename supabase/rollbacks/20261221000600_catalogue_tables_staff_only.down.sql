-- Rollback for 20261221000600_catalogue_tables_staff_only.sql. Run by hand only (local/dev); on dev only with Raja's OK.
-- Restores the 20261221000100_catalogue.sql read access (anon SELECT grant, *_select_anon and *_select_auth policies).
-- Warning: this re-exposes low_stock_threshold and updated_by to the anon key. Runs in one transaction.
begin;
drop policy if exists categories_select_staff       on public.categories;
drop policy if exists products_select_staff         on public.products;
drop policy if exists product_variants_select_staff on public.product_variants;
drop policy if exists product_images_select_staff   on public.product_images;

grant select on public.categories, public.products, public.product_variants, public.product_images to anon;

create policy categories_select_anon on public.categories for select to anon
  using (public.category_visible(id));
create policy categories_select_auth on public.categories for select to authenticated
  using (public.category_visible(id) or (select public.is_catalogue_staff()));
create policy products_select_anon on public.products for select to anon
  using (public.product_visible(id));
create policy products_select_auth on public.products for select to authenticated
  using (public.product_visible(id) or (select public.is_catalogue_staff()));
create policy product_variants_select_anon on public.product_variants for select to anon
  using (is_active and public.product_visible(product_id));
create policy product_variants_select_auth on public.product_variants for select to authenticated
  using ((is_active and public.product_visible(product_id)) or (select public.is_catalogue_staff()));
create policy product_images_select_anon on public.product_images for select to anon
  using (is_active and public.product_visible(product_id));
create policy product_images_select_auth on public.product_images for select to authenticated
  using ((is_active and public.product_visible(product_id)) or (select public.is_catalogue_staff()));
commit;
