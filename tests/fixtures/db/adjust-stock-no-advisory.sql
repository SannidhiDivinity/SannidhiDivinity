-- NEGATIVE CONTROL (tester-owned fixture, never a migration). Loaded only by
-- tests/db/stock-adjust-race.test.ts on an ephemeral/local stack (03b spec Part C §5).
--
-- A deliberately broken copy of public.adjust_stock (spec Part A §4 migration 2, section 2): identical except
-- that it takes NO idempotency advisory lock (only check_stock_call's length check is kept, inline) and pauses
-- 20 ms after the replay lookup. Two calls with one key then both miss each other's uncommitted movement: the
-- second either writes a second movement, hits the stock_movements_idempotency_key unique index (23505), or is
-- refused as STOCK_CHANGED instead of replaying. The race harness must flag it at least once in 20 runs (AC-36 (c));
-- otherwise the same-key calls are not really overlapping and the pass would be luck.
create schema if not exists tests_nc;
grant usage on schema tests_nc to authenticated, service_role;

create or replace function tests_nc.adjust_stock(p_variant_id uuid, p_delta integer, p_reason_code text, p_note text,
                                                 p_expected_on_hand integer, p_idempotency_key text)
returns table (variant_id uuid, on_hand_delta integer, on_hand integer, reserved integer, available integer,
               replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_note     text := nullif(btrim(p_note), '');
  v_prev     record;
  v_on_hand  integer;
  v_reserved integer;
begin
  if not ((select public.has_role('store_admin')) or (select public.has_role('inventory_operator'))) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_delta is null or p_delta = 0 or p_delta not between -100000 and 100000 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  if p_reason_code is null
     or not ((p_reason_code in ('damaged', 'expired', 'lost', 'returned_to_supplier') and p_delta < 0)
             or (p_reason_code = 'found' and p_delta > 0)
             or p_reason_code in ('count_correction', 'other')) then
    raise exception 'INVALID_ADJUST_REASON' using errcode = 'P0001';
  end if;
  if (v_note is not null and char_length(v_note) not between 3 and 200)
     or (v_note is null and p_reason_code = 'other') then
    raise exception 'INVALID_REASON' using errcode = 'P0001';
  end if;
  if p_idempotency_key is null then
    raise exception 'INVALID_IDEMPOTENCY_KEY' using errcode = 'P0001';
  end if;
  -- BROKEN ON PURPOSE: the length check of private.check_stock_call without its pg_advisory_xact_lock.
  if char_length(p_idempotency_key) not between 1 and 255 then
    raise exception 'INVALID_IDEMPOTENCY_KEY' using errcode = 'P0001';
  end if;

  select m.variant_id, m.on_hand_delta, m.reason_code into v_prev
  from public.stock_movements m
  where m.movement_type = 'adjust' and m.idempotency_key = p_idempotency_key
  limit 1;
  if found then
    if v_prev.variant_id <> p_variant_id or v_prev.on_hand_delta <> p_delta
       or v_prev.reason_code <> p_reason_code then
      raise exception 'IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
    end if;
    return query
      select il.variant_id, p_delta, il.on_hand, il.reserved, il.on_hand - il.reserved, true
      from public.inventory_levels il where il.variant_id = p_variant_id;
    return;
  end if;

  perform pg_sleep(0.02);  -- widen the lookup-then-insert window

  select il.on_hand, il.reserved into v_on_hand, v_reserved
  from public.inventory_levels il where il.variant_id = p_variant_id for update;
  if not found then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', array[p_variant_id])::text;
  end if;
  if p_expected_on_hand is not null and p_expected_on_hand <> v_on_hand then
    raise exception 'STOCK_CHANGED' using errcode = 'P0001',
      detail = jsonb_build_object('on_hand', v_on_hand, 'reserved', v_reserved,
                                  'available', v_on_hand - v_reserved)::text;
  end if;
  if v_on_hand + p_delta < v_reserved then
    raise exception 'ADJUST_BELOW_RESERVED' using errcode = 'P0001',
      detail = jsonb_build_object('on_hand', v_on_hand, 'reserved', v_reserved,
                                  'max_decrease', v_on_hand - v_reserved)::text;
  end if;

  perform set_config('sannidhi.stock_write', 'on', true);
  return query
  with upd as (
    update public.inventory_levels il set on_hand = il.on_hand + p_delta
    where il.variant_id = p_variant_id
    returning il.variant_id as vid, il.on_hand as oh, il.reserved as rs
  ), mov as (
    insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta,
                                        on_hand_after, reserved_after, reason, reason_code, idempotency_key, actor_id)
    select u.vid, 'adjust', abs(p_delta), p_delta, 0, u.oh, u.rs, v_note, p_reason_code,
           p_idempotency_key, (select auth.uid())
    from upd u
    returning id
  )
  select u.vid, p_delta, u.oh, u.rs, u.oh - u.rs, false from upd u;
  perform set_config('sannidhi.stock_write', 'off', true);
end $$;

revoke all on function tests_nc.adjust_stock(uuid, integer, text, text, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function tests_nc.adjust_stock(uuid, integer, text, text, integer, text) to authenticated;
