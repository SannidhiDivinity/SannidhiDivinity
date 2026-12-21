-- 02 step 6 · AC-28 Storage bucket product-images: public read, store_admin-only writes (spec §2.1 storage rows).
-- Skips with a diagnostic when the storage schema is absent (bare Postgres, e.g. the throwaway local cluster);
-- runs in CI/local Supabase stacks, where the Postgres image ships the storage schema.
-- MIME/size limits are checked by the hosted nightly bucket probe (spec §7), not here.
-- Everything runs through tests.p16_run() with dynamic SQL so the file compiles without the storage schema.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

select tests.create_user('p16-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p16-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p16-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p16-pc', array['priest_coordinator']::public.staff_role[]);
select tests.create_user('p16-pr', array['prohithar']::public.staff_role[]);
select tests.create_user('p16-customer');

create function tests.p16_try(p_sql text) returns text language plpgsql as $$
declare n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return 'rows:' || n;
exception when others then
  return 'err:' || sqlstate;
end $$;
create function tests.p16_count(p_sql text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute p_sql into n;
  return n;
exception when others then
  return -1;
end $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

create function tests.p16_run() returns setof text language plpgsql as $f$
declare
  k_insert constant text := $$insert into storage.objects (bucket_id, name) values ('product-images', 'products/tst-p16/%s.webp')$$;
  k_count  constant text := $$select count(*) from storage.objects where bucket_id = 'product-images' and name like 'products/tst-p16/%'$$;
  p text;
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    return next skip('storage schema absent (bare Postgres): AC-28 runs on Supabase stacks only', 15);
    return;
  end if;

  return next ok((select count(*) = 1 from storage.buckets where id = 'product-images' and public),
                 'AC-28 bucket product-images exists and is public');
  return next is((select array_agg(policyname::text order by policyname) from pg_policies
                   where schemaname = 'storage' and tablename = 'objects' and policyname like 'product_images_objects_%'),
                 array['product_images_objects_delete_admin', 'product_images_objects_insert_admin',
                       'product_images_objects_select_admin', 'product_images_objects_update_admin'],
                 'AC-28 four store-admin policies on storage.objects');
  return next is((select array_agg(distinct r::text) from pg_policies, unnest(roles) r
                   where schemaname = 'storage' and tablename = 'objects' and policyname like 'product_images_objects_%'),
                 array['authenticated'], 'AC-28 the bucket policies apply to authenticated only (anon gets none)');
  return next ok((select bool_and(coalesce(qual, '') || coalesce(with_check, '') ~ 'has_role\(''store_admin''' and
                                  coalesce(qual, '') || coalesce(with_check, '') ~ 'product-images')
                    from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'product_images_objects_%'),
                 'AC-28 every bucket policy checks the bucket and has_role(''store_admin'')');

  -- store_admin uploads and lists
  perform tests.as('p16-sa');
  return next is(tests.p16_try(format(k_insert, 'sa')), 'rows:1', 'AC-28 store_admin can upload into product-images');
  return next is(tests.p16_count(k_count), 1::bigint, 'AC-28 store_admin can list objects in product-images');
  return next is(tests.p16_try($$update storage.objects set metadata = '{"p16":true}' where name = 'products/tst-p16/sa.webp'$$), 'rows:1',
                 'AC-28 store_admin can replace object metadata');
  perform tests.as('postgres');

  -- everyone else: no upload, no listing, no update
  foreach p in array array['p16-io', 'p16-fo', 'p16-pc', 'p16-pr', 'p16-customer'] loop
    perform tests.as(p);
    return next ok(tests.p16_try(format(k_insert, p)) = 'err:42501' and tests.p16_count(k_count) = 0
                     and tests.p16_try($$update storage.objects set metadata = '{}' where name like 'products/tst-p16/%'$$) = 'rows:0',
                   format('AC-28 %s cannot upload, list or update product images', p));
    perform tests.as('postgres');
  end loop;
  perform tests.as('anon');
  return next ok(tests.p16_try(format(k_insert, 'anon')) like 'err:42501' and tests.p16_count(k_count) in (0, -1),
                 'AC-28 anon cannot upload or list product images');
  perform tests.as('postgres');

  perform tests.as('p16-io');
  return next ok(tests.p16_try($$delete from storage.objects where name like 'products/tst-p16/%'$$) in ('rows:0', 'err:42501'),
                 'AC-28 inventory_operator cannot delete product images (0 rows or refused)');
  perform tests.as('postgres');
  return next is(tests.p16_count(k_count), 1::bigint, 'AC-28 refused writes left exactly the store admin''s object');
  return;
end $f$;

select * from tests.p16_run();

select * from finish();
rollback;
