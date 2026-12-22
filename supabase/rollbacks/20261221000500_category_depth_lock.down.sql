-- Rollback for 20261221000500_category_depth_lock.sql. Run by hand only (local/dev); on dev only with Raja's OK.
-- Restores the 20261221000100_catalogue.sql body (no row lock on the parent read).
-- Runs in one transaction.
begin;
create or replace function private.categories_check_depth() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.parent_id is not null and (
       exists (select 1 from public.categories c where c.id = new.parent_id and c.parent_id is not null)
       or exists (select 1 from public.categories c where c.parent_id = new.id)) then
    raise exception 'CATEGORY_DEPTH' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function private.categories_check_depth() from public, anon, authenticated, service_role;
commit;
