-- NEGATIVE CONTROL (tester-owned fixture, never a migration). Loaded only by
-- tests/db/image-reorder-concurrency.test.ts on an ephemeral/local stack.
--
-- A deliberately broken copy of public.reorder_product_images (spec Part A §4 section 7): identical except that it
-- does NOT lock the product row (`for no key update` removed; existence is checked with a plain read). Two
-- sessions sending the same expected order then both pass the STALE_WRITE check and both "succeed". The harness
-- must flag it; if it ever passes, the race is not really overlapping and AC-38's pass would be luck.
create schema if not exists tests_nc;
grant usage on schema tests_nc to authenticated;

create or replace function tests_nc.reorder_product_images(p_product_id uuid, p_expected_ids uuid[], p_new_ids uuid[])
returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_current uuid[];
begin
  if not (select public.has_role('store_admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform 1 from public.products p where p.id = p_product_id;
  if not found then
    raise exception 'PRODUCT_NOT_FOUND' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(i.id order by i.sort_order, i.id), '{}'::uuid[]) into v_current
  from public.product_images i where i.product_id = p_product_id and i.is_active;
  if v_current is distinct from coalesce(p_expected_ids, '{}'::uuid[]) then
    raise exception 'STALE_WRITE' using errcode = 'P0001';
  end if;
  if coalesce(cardinality(p_new_ids), 0) <> cardinality(v_current)
     or (select count(distinct x) from unnest(p_new_ids) x) <> cardinality(v_current)
     or exists (select unnest(p_new_ids) except select unnest(v_current)) then
    raise exception 'INVALID_IMAGE_ORDER' using errcode = 'P0001';
  end if;
  update public.product_images i
     set sort_order = (o.ord * 10)::integer
    from unnest(p_new_ids) with ordinality as o(id, ord)
   where i.id = o.id and i.sort_order is distinct from (o.ord * 10)::integer;
end $$;
revoke all on function tests_nc.reorder_product_images(uuid, uuid[], uuid[]) from public, anon, service_role;
grant execute on function tests_nc.reorder_product_images(uuid, uuid[], uuid[]) to authenticated;
