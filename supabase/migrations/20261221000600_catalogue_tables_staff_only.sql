-- 02-catalogue-inventory · review fix 4 (AC-35, NFR-S1): raw catalogue tables are catalogue-staff only.
-- Before: anon and every signed-in user could read visible rows of the four tables through PostgREST, including
-- product_variants.low_stock_threshold and updated_by (staff UUIDs). Public and customer catalogue reads now go only
-- through the SECURITY DEFINER read functions (20261221000300), which run as the owner and are unaffected.
-- authenticated keeps its SELECT grant because staff (SA, IO) read the tables and UPDATE ... WHERE needs it;
-- RLS gives every other signed-in user 0 rows. anon keeps no privilege at all (42501).

revoke all on public.categories, public.products, public.product_variants, public.product_images from anon;

drop policy categories_select_anon       on public.categories;
drop policy products_select_anon         on public.products;
drop policy product_variants_select_anon on public.product_variants;
drop policy product_images_select_anon   on public.product_images;

drop policy categories_select_auth       on public.categories;
drop policy products_select_auth         on public.products;
drop policy product_variants_select_auth on public.product_variants;
drop policy product_images_select_auth   on public.product_images;

create policy categories_select_staff on public.categories for select to authenticated
  using ((select public.is_catalogue_staff()));
create policy products_select_staff on public.products for select to authenticated
  using ((select public.is_catalogue_staff()));
create policy product_variants_select_staff on public.product_variants for select to authenticated
  using ((select public.is_catalogue_staff()));
create policy product_images_select_staff on public.product_images for select to authenticated
  using ((select public.is_catalogue_staff()));
