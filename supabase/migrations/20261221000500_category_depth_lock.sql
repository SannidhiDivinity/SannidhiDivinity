-- 02-catalogue-inventory · review fix 3: category depth check (AC-16) holds under concurrency.
-- The parent row read is locked FOR SHARE, so a concurrent parent_id change on that parent (which takes
-- FOR NO KEY UPDATE) waits for this transaction instead of both passing the check and committing a 3-level tree.
-- Same signature, security definer, search_path '' and errcode as 20261221000100_catalogue.sql; the trigger is unchanged.
create or replace function private.categories_check_depth() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.parent_id is not null and (
       exists (select 1 from public.categories c where c.id = new.parent_id and c.parent_id is not null for share)
       or exists (select 1 from public.categories c where c.parent_id = new.id)) then
    raise exception 'CATEGORY_DEPTH' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function private.categories_check_depth() from public, anon, authenticated, service_role;
