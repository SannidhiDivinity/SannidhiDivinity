-- Rollback for 20261221000400_catalogue_storage.sql. Run by hand only (local/dev); on dev only with Raja's OK.
-- Objects must be emptied through the Storage API first
-- Runs in one transaction.
begin;
do $$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage schema absent; nothing to roll back';
    return;
  end if;
  drop policy if exists product_images_objects_select_admin on storage.objects;
  drop policy if exists product_images_objects_insert_admin on storage.objects;
  drop policy if exists product_images_objects_update_admin on storage.objects;
  drop policy if exists product_images_objects_delete_admin on storage.objects;
  delete from storage.buckets where id = 'product-images';
end $$;
commit;
