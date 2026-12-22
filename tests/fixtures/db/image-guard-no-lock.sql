-- NEGATIVE CONTROL (tester-owned fixture, never a migration). Loaded only by
-- tests/db/image-limit-concurrency.test.ts on an ephemeral/local stack, inside a try/finally that restores the
-- real trigger.
--
-- A deliberately broken copy of private.product_images_guard (spec Part A §4 section 3): identical except that it
-- does NOT lock the product row (`for no key update` removed) and pauses 50 ms between the count and the insert,
-- the classic check-then-act race. The harness disables the real product_images_guard trigger, attaches this
-- copy as tests_nc_product_images_guard, runs the same race, and must flag the result (two attaches succeed,
-- 9 active images); if it ever passes, the race is not really overlapping and AC-16's pass would be luck.
create schema if not exists tests_nc;

create or replace function tests_nc.product_images_guard_no_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.storage_path like 'products/%' and split_part(new.storage_path, '/', 2) <> new.product_id::text then
    raise exception 'IMAGE_PATH_MISMATCH' using errcode = 'P0001';
  end if;
  if new.is_active and (tg_op = 'INSERT' or not old.is_active or old.product_id <> new.product_id) then
    if (select count(*) from public.product_images i
        where i.product_id = new.product_id and i.is_active and i.id <> new.id) >= 8 then
      raise exception 'IMAGE_LIMIT' using errcode = 'P0001';
    end if;
    perform pg_sleep(0.05);
  end if;
  return new;
end $$;

alter table public.product_images disable trigger product_images_guard;
create trigger tests_nc_product_images_guard before insert or update of storage_path, product_id, is_active
  on public.product_images for each row execute function tests_nc.product_images_guard_no_lock();
