-- 02-catalogue-inventory · Storage bucket product-images (public read, store_admin writes)
-- Guarded: the e2e CI stack excludes storage-api; the storage schema comes from the Postgres image.
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema absent; product-images bucket skipped';
    return;
  end if;

  insert into storage.buckets (id, name, public) values ('product-images', 'product-images', true)
  on conflict (id) do update set public = true;

  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets
               set file_size_limit = 5242880,
                   allowed_mime_types = array['image/jpeg','image/png','image/webp','image/avif']
               where id = 'product-images'$q$;
  end if;

  execute $q$create policy product_images_objects_select_admin on storage.objects for select to authenticated
             using (bucket_id = 'product-images' and (select public.has_role('store_admin')))$q$;
  execute $q$create policy product_images_objects_insert_admin on storage.objects for insert to authenticated
             with check (bucket_id = 'product-images' and (select public.has_role('store_admin')))$q$;
  execute $q$create policy product_images_objects_update_admin on storage.objects for update to authenticated
             using (bucket_id = 'product-images' and (select public.has_role('store_admin')))
             with check (bucket_id = 'product-images' and (select public.has_role('store_admin')))$q$;
  execute $q$create policy product_images_objects_delete_admin on storage.objects for delete to authenticated
             using (bucket_id = 'product-images' and (select public.has_role('store_admin')))$q$;
end $$;
