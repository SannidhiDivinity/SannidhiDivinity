-- NEGATIVE CONTROL (tester-owned fixture, never a migration). Loaded only by
-- tests/db/stock-concurrency.test.ts on an ephemeral/local stack.
--
-- A deliberately broken copy of public.reserve_stock (spec §4 migration 2): identical except that it
-- takes NO row locks (`for update` removed) and pauses 50 ms between the availability check and the
-- update, the classic check-then-act race. The concurrency harness must flag it (the 20-way run then
-- ends with rejections that are not INSUFFICIENT_STOCK, or with more than on_hand reserved); if the
-- harness ever passes this function, its calls are not really overlapping and AC-23 proves nothing.
create schema if not exists tests_nc;
grant usage on schema tests_nc to service_role;

create or replace function tests_nc.reserve_stock(p_lines jsonb, p_reference text, p_idempotency_key text default null)
returns table (variant_id uuid, quantity integer, on_hand integer, reserved integer, available integer, replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_ids uuid[];
  v_qty integer[];
  v_bad uuid[];
begin
  perform private.check_stock_call('reserve', p_reference, true, p_idempotency_key);
  select array_agg(l.variant_id order by l.variant_id), array_agg(l.quantity order by l.variant_id)
    into v_ids, v_qty
  from private.parse_stock_lines(p_lines) l;

  -- BROKEN ON PURPOSE: no `perform ... for update` here.

  select array_agg(l.id order by l.id) into v_bad
  from unnest(v_ids) as l(id)
  left join public.product_variants v on v.id = l.id
  left join public.products p on p.id = v.product_id
  left join public.inventory_levels il on il.variant_id = l.id
  where v.id is null or il.id is null or not v.is_active or not p.is_active;
  if v_bad is not null then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  select array_agg(l.id order by l.id) into v_bad
  from unnest(v_ids, v_qty) as l(id, qty)
  join public.inventory_levels il on il.variant_id = l.id
  where il.on_hand - il.reserved < l.qty;
  if v_bad is not null then
    raise exception 'INSUFFICIENT_STOCK' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  perform pg_sleep(0.05);  -- widen the check-then-act window

  perform set_config('sannidhi.stock_write', 'on', true);
  return query
  with upd as (
    update public.inventory_levels il set reserved = il.reserved + l.qty
    from unnest(v_ids, v_qty) as l(id, qty)
    where il.variant_id = l.id
    returning il.variant_id as vid, l.qty as q, il.on_hand as oh, il.reserved as rs
  ), mov as (
    insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta,
                                        on_hand_after, reserved_after, reference, idempotency_key, actor_id)
    select u.vid, 'reserve', u.q, 0, u.q, u.oh, u.rs, p_reference, p_idempotency_key, (select auth.uid())
    from upd u
    returning id
  )
  select u.vid, u.q, u.oh, u.rs, u.oh - u.rs, false from upd u order by u.vid;
  perform set_config('sannidhi.stock_write', 'off', true);
end $$;

revoke execute on function tests_nc.reserve_stock(jsonb, text, text) from public, anon, authenticated;
grant execute on function tests_nc.reserve_stock(jsonb, text, text) to service_role;
