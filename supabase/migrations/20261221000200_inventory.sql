-- 02-catalogue-inventory · inventory_levels, stock_movements ledger, stock functions
create type public.stock_status as enum ('in_stock','low_stock','out_of_stock');
create type public.stock_movement_type as enum ('receive','reserve','release');  -- 03 adds 'adjust', 07 'commit'

create table public.inventory_levels (
  id         uuid primary key default gen_random_uuid(),
  variant_id uuid not null unique references public.product_variants(id) on delete restrict,
  on_hand    integer not null default 0 check (on_hand >= 0),
  reserved   integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inventory_levels_reserved_bounds check (reserved >= 0 and reserved <= on_hand)
);
create trigger inventory_levels_set_updated_at before update on public.inventory_levels
  for each row execute function public.set_updated_at();

-- every change must come from a stock function (they set sannidhi.stock_write = on for their own statements)
create function private.inventory_levels_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'STOCK_WRITE_VIA_FUNCTION' using errcode = 'P0001';
  end if;
  if coalesce(current_setting('sannidhi.stock_write', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' and new.on_hand = 0 and new.reserved = 0 then return new; end if;
  raise exception 'STOCK_WRITE_VIA_FUNCTION' using errcode = 'P0001';
end $$;
create trigger inventory_levels_guard before insert or update or delete on public.inventory_levels
  for each row execute function private.inventory_levels_guard();

-- one inventory row per variant, created with the variant
create function private.create_inventory_level() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.inventory_levels (variant_id) values (new.id);
  return new;
end $$;
create trigger product_variants_create_inventory after insert on public.product_variants
  for each row execute function private.create_inventory_level();

create table public.stock_movements (
  id              uuid primary key default gen_random_uuid(),
  variant_id      uuid not null references public.product_variants(id) on delete restrict,
  movement_type   public.stock_movement_type not null,
  quantity        integer not null check (quantity > 0),
  on_hand_delta   integer not null,
  reserved_delta  integer not null,
  on_hand_after   integer not null check (on_hand_after >= 0),
  reserved_after  integer not null check (reserved_after >= 0 and reserved_after <= on_hand_after),
  reason          text check (reason is null or char_length(reason) between 3 and 200),
  reference       text check (reference is null or reference ~ '^[a-z_]{1,30}:[A-Za-z0-9._:-]{1,100}$'),
  idempotency_key text check (idempotency_key is null or char_length(idempotency_key) between 1 and 255),
  actor_id        uuid,  -- auth.uid(); null = service_role / database. No FK (audit pattern from 01)
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),  -- never changes (append-only)
  constraint stock_movements_delta_shape check (
       (movement_type = 'receive' and on_hand_delta = quantity and reserved_delta = 0)
    or (movement_type = 'reserve' and on_hand_delta = 0 and reserved_delta = quantity)
    or (movement_type = 'release' and on_hand_delta = 0 and reserved_delta = -quantity))
);
create index stock_movements_variant_idx on public.stock_movements (variant_id, created_at desc);
create index stock_movements_reference_idx on public.stock_movements (reference) where reference is not null;
create unique index stock_movements_idempotency_key
  on public.stock_movements (movement_type, idempotency_key, variant_id) where idempotency_key is not null;

create function private.stock_movements_block_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'STOCK_LEDGER_APPEND_ONLY' using errcode = 'P0001'; end $$;
create trigger stock_movements_no_update_delete before update or delete on public.stock_movements
  for each row execute function private.stock_movements_block_mutation();
create trigger stock_movements_no_truncate before truncate on public.stock_movements
  for each statement execute function private.stock_movements_block_mutation();

-- ===== helpers (private) =====
create function private.stock_rank(p_on_hand integer, p_reserved integer, p_threshold integer)
returns integer language sql immutable set search_path = '' as $$
  select case when p_on_hand - p_reserved <= 0 then 2
              when p_on_hand - p_reserved <= p_threshold then 1
              else 0 end
$$;

-- lines: [{ "variant_id": uuid, "quantity": 1..1000 }], 1..50 lines, no duplicate variants
create function private.parse_stock_lines(p_lines jsonb)
returns table (variant_id uuid, quantity integer)
language plpgsql immutable set search_path = '' as $$
#variable_conflict use_column
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'INVALID_LINES' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'INVALID_LINES' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e
             where case when jsonb_typeof(e) <> 'object' then true
                        else jsonb_typeof(e -> 'variant_id') is distinct from 'string'
                          or (e ->> 'variant_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                          or jsonb_typeof(e -> 'quantity') is distinct from 'number'
                          or (e ->> 'quantity') !~ '^[1-9][0-9]{0,3}$' end) then
    raise exception 'INVALID_LINES' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e where (e ->> 'quantity')::integer > 1000)
     or (select count(*) <> count(distinct lower(e ->> 'variant_id')) from jsonb_array_elements(p_lines) e) then
    raise exception 'INVALID_LINES' using errcode = 'P0001';
  end if;
  return query
    select (e ->> 'variant_id')::uuid, (e ->> 'quantity')::integer
    from jsonb_array_elements(p_lines) e order by 1;
end $$;

-- validates reference/key; serialises calls that share an idempotency key
create function private.check_stock_call(p_kind public.stock_movement_type, p_reference text,
                                         p_reference_required boolean, p_idempotency_key text)
returns void language plpgsql volatile set search_path = '' as $$
begin
  if (p_reference is null and p_reference_required)
     or (p_reference is not null and p_reference !~ '^[a-z_]{1,30}:[A-Za-z0-9._:-]{1,100}$') then
    raise exception 'INVALID_REFERENCE' using errcode = 'P0001';
  end if;
  if p_idempotency_key is not null then
    if char_length(p_idempotency_key) not between 1 and 255 then
      raise exception 'INVALID_IDEMPOTENCY_KEY' using errcode = 'P0001';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('stock:' || p_kind::text || ':' || p_idempotency_key, 0));
  end if;
end $$;

-- same key + same lines → current levels, replayed = true; same key + other lines → conflict
create function private.replay_stock_call(p_kind public.stock_movement_type, p_key text,
                                          p_ids uuid[], p_qty integer[])
returns table (variant_id uuid, quantity integer, on_hand integer, reserved integer, available integer, replayed boolean)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_column
begin
  if exists (
       (select l.id, l.qty from unnest(p_ids, p_qty) as l(id, qty)
        except
        select m.variant_id, m.quantity from public.stock_movements m
        where m.movement_type = p_kind and m.idempotency_key = p_key)
       union all
       (select m.variant_id, m.quantity from public.stock_movements m
        where m.movement_type = p_kind and m.idempotency_key = p_key
        except
        select l.id, l.qty from unnest(p_ids, p_qty) as l(id, qty))) then
    raise exception 'IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
  end if;
  return query
    select m.variant_id, m.quantity, il.on_hand, il.reserved, il.on_hand - il.reserved, true
    from public.stock_movements m
    join public.inventory_levels il on il.variant_id = m.variant_id
    where m.movement_type = p_kind and m.idempotency_key = p_key
    order by m.variant_id;
end $$;

-- receive core: also used by supabase/seed.sql and the volume seed (run as postgres)
create function private.receive_stock_core(p_variant_id uuid, p_quantity integer, p_reason text,
                                           p_reference text, p_idempotency_key text)
returns table (variant_id uuid, quantity integer, on_hand integer, reserved integer, available integer, replayed boolean)
language plpgsql volatile set search_path = '' as $$
#variable_conflict use_column
begin
  if p_quantity is null or p_quantity not between 1 and 100000 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 200 then
    raise exception 'INVALID_REASON' using errcode = 'P0001';
  end if;
  perform private.check_stock_call('receive', p_reference, false, p_idempotency_key);
  if p_idempotency_key is not null and exists (
       select 1 from public.stock_movements m
       where m.movement_type = 'receive' and m.idempotency_key = p_idempotency_key) then
    return query select * from private.replay_stock_call('receive', p_idempotency_key,
                                                         array[p_variant_id], array[p_quantity]);
    return;
  end if;

  perform 1 from public.inventory_levels il where il.variant_id = p_variant_id for update;
  if not found then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', array[p_variant_id])::text;
  end if;

  perform set_config('sannidhi.stock_write', 'on', true);
  return query
  with upd as (
    update public.inventory_levels il set on_hand = il.on_hand + p_quantity
    where il.variant_id = p_variant_id
    returning il.variant_id as vid, il.on_hand as oh, il.reserved as rs
  ), mov as (
    insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta,
                                        on_hand_after, reserved_after, reason, reference, idempotency_key, actor_id)
    select u.vid, 'receive', p_quantity, p_quantity, 0, u.oh, u.rs, btrim(p_reason), p_reference,
           p_idempotency_key, (select auth.uid())
    from upd u
    returning id
  )
  select u.vid, p_quantity, u.oh, u.rs, u.oh - u.rs, false from upd u;
  perform set_config('sannidhi.stock_write', 'off', true);
end $$;

-- ===== public stock functions =====
-- staff/service receive (03's "receive stock" screen calls this with the user's JWT)
create function public.receive_stock(p_variant_id uuid, p_quantity integer, p_reason text,
                                     p_reference text default null, p_idempotency_key text default null)
returns table (variant_id uuid, quantity integer, on_hand integer, reserved integer, available integer, replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not (coalesce((select auth.jwt()) ->> 'role', '') = 'service_role'
          or (select public.has_role('store_admin'))
          or (select public.has_role('inventory_operator'))) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return query select * from private.receive_stock_core(p_variant_id, p_quantity, p_reason,
                                                        p_reference, p_idempotency_key);
end $$;

-- all-or-nothing reservation; rows locked in variant_id order (deadlock-free); refuses rather than oversells
create function public.reserve_stock(p_lines jsonb, p_reference text, p_idempotency_key text default null)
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

  if p_idempotency_key is not null and exists (
       select 1 from public.stock_movements m
       where m.movement_type = 'reserve' and m.idempotency_key = p_idempotency_key) then
    return query select * from private.replay_stock_call('reserve', p_idempotency_key, v_ids, v_qty);
    return;
  end if;

  perform 1 from public.inventory_levels il
  where il.variant_id = any (v_ids) order by il.variant_id for update;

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

-- all-or-nothing release; allowed on inactive variants
create function public.release_stock(p_lines jsonb, p_reference text, p_idempotency_key text default null)
returns table (variant_id uuid, quantity integer, on_hand integer, reserved integer, available integer, replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_ids uuid[];
  v_qty integer[];
  v_bad uuid[];
begin
  perform private.check_stock_call('release', p_reference, true, p_idempotency_key);
  select array_agg(l.variant_id order by l.variant_id), array_agg(l.quantity order by l.variant_id)
    into v_ids, v_qty
  from private.parse_stock_lines(p_lines) l;

  if p_idempotency_key is not null and exists (
       select 1 from public.stock_movements m
       where m.movement_type = 'release' and m.idempotency_key = p_idempotency_key) then
    return query select * from private.replay_stock_call('release', p_idempotency_key, v_ids, v_qty);
    return;
  end if;

  perform 1 from public.inventory_levels il
  where il.variant_id = any (v_ids) order by il.variant_id for update;

  select array_agg(l.id order by l.id) into v_bad
  from unnest(v_ids) as l(id)
  left join public.inventory_levels il on il.variant_id = l.id
  where il.id is null;
  if v_bad is not null then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  select array_agg(l.id order by l.id) into v_bad
  from unnest(v_ids, v_qty) as l(id, qty)
  join public.inventory_levels il on il.variant_id = l.id
  where il.reserved < l.qty;
  if v_bad is not null then
    raise exception 'RELEASE_EXCEEDS_RESERVED' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  perform set_config('sannidhi.stock_write', 'on', true);
  return query
  with upd as (
    update public.inventory_levels il set reserved = il.reserved - l.qty
    from unnest(v_ids, v_qty) as l(id, qty)
    where il.variant_id = l.id
    returning il.variant_id as vid, l.qty as q, il.on_hand as oh, il.reserved as rs
  ), mov as (
    insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta,
                                        on_hand_after, reserved_after, reference, idempotency_key, actor_id)
    select u.vid, 'release', u.q, 0, -u.q, u.oh, u.rs, p_reference, p_idempotency_key, (select auth.uid())
    from upd u
    returning id
  )
  select u.vid, u.q, u.oh, u.rs, u.oh - u.rs, false from upd u order by u.vid;
  perform set_config('sannidhi.stock_write', 'off', true);
end $$;

-- ledger reconciliation (tests + nightly read-only check)
create function public.stock_ledger_drift()
returns table (variant_id uuid, on_hand integer, reserved integer, ledger_on_hand bigint, ledger_reserved bigint)
language sql stable security definer set search_path = '' as $$
  select il.variant_id, il.on_hand, il.reserved, coalesce(s.oh, 0), coalesce(s.rs, 0)
  from public.inventory_levels il
  left join (select m.variant_id, sum(m.on_hand_delta) as oh, sum(m.reserved_delta) as rs
             from public.stock_movements m group by m.variant_id) s on s.variant_id = il.variant_id
  where il.on_hand <> coalesce(s.oh, 0) or il.reserved <> coalesce(s.rs, 0)
$$;

-- ===== privileges =====
revoke all on public.inventory_levels, public.stock_movements from anon, authenticated, service_role;
grant select on public.inventory_levels, public.stock_movements to authenticated, service_role;

revoke execute on function
  public.receive_stock(uuid, integer, text, text, text),
  public.reserve_stock(jsonb, text, text),
  public.release_stock(jsonb, text, text),
  public.stock_ledger_drift()
  from public, anon, authenticated, service_role;
grant execute on function public.receive_stock(uuid, integer, text, text, text) to authenticated, service_role;
grant execute on function public.reserve_stock(jsonb, text, text), public.release_stock(jsonb, text, text),
  public.stock_ledger_drift() to service_role;
revoke execute on all functions in schema private from public, anon, authenticated, service_role;

-- ===== RLS =====
alter table public.inventory_levels enable row level security;
alter table public.stock_movements  enable row level security;

create policy inventory_levels_select_staff on public.inventory_levels for select to authenticated
  using ((select public.has_role('store_admin')) or (select public.has_role('inventory_operator'))
         or (select public.has_role('fulfilment_operator')));
create policy stock_movements_select_staff on public.stock_movements for select to authenticated
  using ((select public.has_role('store_admin')) or (select public.has_role('inventory_operator'))
         or (select public.has_role('fulfilment_operator')));
-- no insert/update/delete policies: only the SECURITY DEFINER stock functions write
