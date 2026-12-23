-- 03b-stock-ops-pricing · part 2 of 2: adjust reasons, adjust_stock, stock history, low-stock list,
-- bulk price preview/apply, batch id on catalogue audit.
-- Explicit grants (decision 2026-12-22): every new function is revoked from public, anon, authenticated,
-- service_role before its one grant. Tables: no privilege change.
-- Rollback (manual only): supabase/rollbacks/20261224000200_stock_ops_pricing.down.sql

-- ===== 1. stock_movements: reason code + adjust shape (AC-1, AC-2) =====
alter table public.stock_movements add column reason_code text;

alter table public.stock_movements drop constraint stock_movements_delta_shape;
alter table public.stock_movements add constraint stock_movements_delta_shape check (
     (movement_type = 'receive' and on_hand_delta = quantity and reserved_delta = 0)
  or (movement_type = 'reserve' and on_hand_delta = 0 and reserved_delta = quantity)
  or (movement_type = 'release' and on_hand_delta = 0 and reserved_delta = -quantity)
  or (movement_type = 'adjust'  and reserved_delta = 0 and on_hand_delta in (quantity, -quantity)));

alter table public.stock_movements add constraint stock_movements_adjust_reason check (
     (movement_type <> 'adjust' and reason_code is null)
  or (movement_type = 'adjust' and reason_code is not null and (
          (reason_code in ('damaged', 'expired', 'lost', 'returned_to_supplier') and on_hand_delta < 0)
       or (reason_code = 'found' and on_hand_delta > 0)
       or (reason_code = 'count_correction')
       or (reason_code = 'other' and reason is not null))));

-- ===== 2. adjust_stock (AC-1–AC-7, D2): definer, SA/IO only, one locked row, one ledger row =====
create function public.adjust_stock(p_variant_id uuid, p_delta integer, p_reason_code text, p_note text,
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
  perform private.check_stock_call('adjust', null, false, p_idempotency_key);   -- length check + advisory lock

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

-- ===== 3. stock history (AC-8–AC-11, D3): definer read, catalogue staff only, 0 rows otherwise =====
create function public.admin_stock_history(p_variant_id uuid, p_types public.stock_movement_type[] default null,
                                           p_from timestamptz default null, p_to timestamptz default null,
                                           p_limit integer default 25, p_offset integer default 0)
returns table (movement_id uuid, created_at timestamptz, movement_type public.stock_movement_type,
               quantity integer, on_hand_delta integer, reserved_delta integer,
               on_hand_after integer, reserved_after integer, reason_code text, note text, reference text,
               actor_kind text, actor_email text, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_from is not null and p_to is not null and p_from >= p_to then
    raise exception 'INVALID_RANGE' using errcode = 'P0001';
  end if;
  if not (select public.is_catalogue_staff()) then
    return;
  end if;
  return query
  select m.id, m.created_at, m.movement_type, m.quantity, m.on_hand_delta, m.reserved_delta,
         m.on_hand_after, m.reserved_after, m.reason_code, m.reason, m.reference,
         case when m.actor_id is null then 'system'
              when m.movement_type not in ('receive', 'adjust') then 'order'
              when pr.id is null then 'former_staff'
              else 'staff' end,
         case when m.movement_type in ('receive', 'adjust') then pr.email end,
         count(*) over ()
  from public.stock_movements m
  left join public.profiles pr on pr.id = m.actor_id and m.movement_type in ('receive', 'adjust')
  where m.variant_id = p_variant_id
    and (p_types is null or cardinality(p_types) = 0 or m.movement_type = any (p_types))
    and (p_from is null or m.created_at >= p_from)
    and (p_to is null or m.created_at < p_to)
  order by m.created_at desc, m.id desc
  limit least(greatest(coalesce(p_limit, 25), 1), 100)
  offset least(greatest(coalesce(p_offset, 0), 0), 100000);
end $$;

-- ===== 4. low-stock list (AC-12–AC-15): definer read, catalogue staff only, 0 rows otherwise =====
-- out_count / low_count cover the whole list whatever p_status is (admin card, sub-nav, summary line)
create function public.admin_low_stock(p_status public.stock_status default null,
                                       p_limit integer default 25, p_offset integer default 0)
returns table (variant_id uuid, sku text, label text, label_ta text, product_id uuid, product_name text,
               product_name_ta text, on_hand integer, reserved integer, available integer,
               low_stock_threshold integer, stock_status public.stock_status, total_count bigint,
               out_count bigint, low_count bigint)
language sql stable security definer set search_path = '' as $$
  with l as (
    select pv.id, pv.sku, pv.label, pv.label_ta, p.id as pid, p.name, p.name_ta, il.on_hand, il.reserved,
           il.on_hand - il.reserved as avail, pv.low_stock_threshold as thr, pv.sort_order,
           (case when il.on_hand - il.reserved <= 0 then 'out_of_stock' else 'low_stock' end)::public.stock_status as st
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    join public.inventory_levels il on il.variant_id = pv.id
    where (select public.is_catalogue_staff())
      and pv.is_active and p.is_active
      and il.on_hand - il.reserved <= pv.low_stock_threshold
  ), c as (
    select l.*, count(*) filter (where l.st = 'out_of_stock') over () as oc,
                count(*) filter (where l.st = 'low_stock') over () as lc
    from l
  )
  select c.id, c.sku, c.label, c.label_ta, c.pid, c.name, c.name_ta, c.on_hand, c.reserved, c.avail, c.thr, c.st,
         count(*) over (), c.oc, c.lc
  from c
  where p_status is null or c.st = p_status          -- 'in_stock' matches nothing
  order by c.avail, lower(c.name), c.sort_order, c.id
  limit least(greatest(coalesce(p_limit, 25), 1), 100)
  offset least(greatest(coalesce(p_offset, 0), 0), 10000)
$$;

-- ===== 5. bulk price helpers (private; AC-18–AC-20, D4, D5) =====
-- rule: percent = signed basis points, one decimal (-9000..10000, multiple of 10, not 0); amount = signed
-- paise, whole rupees (|v| 100..10000000); set = paise, whole rupees (100..100000000), MRP never changes with set (D4)
create function private.bulk_price_check_rule(p_mode text, p_value bigint, p_apply_to_mrp boolean)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_mode is null or p_value is null or p_apply_to_mrp is null
     or not ((p_mode = 'percent' and p_value between -9000 and 10000 and p_value <> 0 and p_value % 10 = 0)
          or (p_mode = 'amount' and abs(p_value) between 100 and 10000000 and p_value % 100 = 0)
          or (p_mode = 'set' and p_value between 100 and 100000000 and p_value % 100 = 0 and not p_apply_to_mrp)) then
    raise exception 'INVALID_PRICE_RULE' using errcode = 'P0001';
  end if;
end $$;

-- new amount in paise, rounded to the nearest whole rupee, halves up (round(numeric) rounds half away from 0)
create function private.bulk_price_new(p_old bigint, p_mode text, p_value bigint)
returns bigint language sql immutable set search_path = '' as $$
  select case p_mode
    when 'percent' then (round(p_old::numeric * (10000 + p_value) / 1000000) * 100)::bigint
    when 'amount'  then (round((p_old + p_value)::numeric / 100) * 100)::bigint
    when 'set'     then p_value
  end
$$;

create function private.bulk_price_row_error(p_new_price bigint, p_new_mrp bigint, p_mrp_changed boolean)
returns text language sql immutable set search_path = '' as $$
  select case when p_new_price < 100 then 'PRICE_NOT_POSITIVE'
              when p_new_price > 100000000 then 'PRICE_TOO_HIGH'
              when p_mrp_changed and p_new_mrp > 100000000 then 'MRP_TOO_HIGH'
              when p_new_price > p_new_mrp then 'PRICE_ABOVE_MRP' end
$$;

-- ===== 6. bulk price preview (AC-17–AC-20): definer, SA only, writes nothing =====
create function public.bulk_price_preview(p_q text, p_category_id uuid, p_active boolean,
                                          p_mode text, p_value bigint, p_apply_to_mrp boolean)
returns table (variant_id uuid, sku text, label text, product_id uuid, product_name text,
               variant_is_active boolean, old_price_paise bigint, new_price_paise bigint,
               old_mrp_paise bigint, new_mrp_paise bigint, changed boolean, error_code text, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_q     text;
  v_count bigint;
begin
  if not (select public.has_role('store_admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_mode is not null or p_value is not null or coalesce(p_apply_to_mrp, false) then
    perform private.bulk_price_check_rule(p_mode, p_value, p_apply_to_mrp);   -- a rule
  end if;                                                                     -- else: selection only (step 1)
  v_q := private.admin_search_like(p_q);   -- 03a: blank → null; 1 or > 100 chars → 22023

  select count(*) into v_count
  from public.product_variants pv
  join public.products p on p.id = pv.product_id
  join public.categories c on c.id = p.category_id
  where (p_category_id is null or p.category_id = p_category_id or c.parent_id = p_category_id)
    and (p_active is null or pv.is_active = p_active)
    and (v_q is null or pv.sku like upper(v_q) || '%' escape '\'
         or p.name ilike '%' || v_q || '%' escape '\' or p.name_ta ilike '%' || v_q || '%' escape '\');
  if v_count > 500 then
    raise exception 'BULK_TOO_MANY' using errcode = 'P0001',
      detail = jsonb_build_object('count', v_count, 'max', 500)::text;
  end if;

  return query
  with s as (
    select pv.id, pv.sku, pv.label, p.id as pid, p.name, pv.is_active, pv.price_paise as op, pv.mrp_paise as om,
           pv.sort_order
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    join public.categories c on c.id = p.category_id
    where (p_category_id is null or p.category_id = p_category_id or c.parent_id = p_category_id)
      and (p_active is null or pv.is_active = p_active)
      and (v_q is null or pv.sku like upper(v_q) || '%' escape '\'
           or p.name ilike '%' || v_q || '%' escape '\' or p.name_ta ilike '%' || v_q || '%' escape '\')
  ), n as (
    select s.*, case when p_mode is null then s.op else private.bulk_price_new(s.op, p_mode, p_value) end as np,
           case when p_mode is not null and p_apply_to_mrp then private.bulk_price_new(s.om, p_mode, p_value)
                else s.om end as nm
    from s
  )
  select n.id, n.sku, n.label, n.pid, n.name, n.is_active, n.op, n.np, n.om, n.nm,
         (n.np <> n.op or n.nm <> n.om), private.bulk_price_row_error(n.np, n.nm, n.nm <> n.om), v_count
  from n
  order by lower(n.name), n.sort_order, n.id;
end $$;

-- ===== 7. bulk price apply (AC-21–AC-25, D6): definer, SA only, all or nothing =====
create function public.bulk_price_apply(p_mode text, p_value bigint, p_apply_to_mrp boolean,
                                        p_variant_ids uuid[], p_expected_price_paise bigint[],
                                        p_expected_mrp_paise bigint[], p_batch_id uuid)
returns table (variant_id uuid, sku text, old_price_paise bigint, new_price_paise bigint,
               old_mrp_paise bigint, new_mrp_paise bigint, changed boolean, replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_n      integer := coalesce(cardinality(p_variant_ids), 0);
  v_done   uuid[];
  v_bad    uuid[];
  v_errors jsonb;
begin
  if not (select public.has_role('store_admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform private.bulk_price_check_rule(p_mode, p_value, p_apply_to_mrp);
  if p_batch_id is null then
    raise exception 'INVALID_IDEMPOTENCY_KEY' using errcode = 'P0001';
  end if;
  if v_n > 500 then
    raise exception 'BULK_TOO_MANY' using errcode = 'P0001',
      detail = jsonb_build_object('count', v_n, 'max', 500)::text;
  end if;
  if v_n = 0
     or coalesce(cardinality(p_expected_price_paise), -1) <> v_n
     or coalesce(cardinality(p_expected_mrp_paise), -1) <> v_n
     or array_position(p_variant_ids, null) is not null
     or array_position(p_expected_price_paise, null) is not null
     or array_position(p_expected_mrp_paise, null) is not null
     or (select count(distinct x) from unnest(p_variant_ids) x) <> v_n then
    raise exception 'INVALID_SELECTION' using errcode = 'P0001';
  end if;

  -- idempotency: one batch per key; a replay returns what the batch did
  perform pg_advisory_xact_lock(hashtextextended('price-batch:' || p_batch_id::text, 0));
  select array_agg(a.entity_id) into v_done
  from public.audit_log a
  where a.details ? 'batch_id' and a.details ->> 'batch_id' = p_batch_id::text
    and a.entity_type = 'product_variants';
  if v_done is not null then
    if not (v_done <@ p_variant_ids) then
      raise exception 'IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
    end if;
    return query
      select pv.id, pv.sku,
             coalesce((a.details -> 'changes' -> 'price_paise' ->> 'old')::bigint, pv.price_paise), pv.price_paise,
             coalesce((a.details -> 'changes' -> 'mrp_paise' ->> 'old')::bigint, pv.mrp_paise), pv.mrp_paise,
             a.id is not null, true
      from unnest(p_variant_ids) as l(id)
      join public.product_variants pv on pv.id = l.id
      left join public.audit_log a on a.entity_id = pv.id and a.entity_type = 'product_variants'
                                  and a.details ? 'batch_id' and a.details ->> 'batch_id' = p_batch_id::text
      order by pv.id;
    return;
  end if;

  -- lock in id order (deadlock-free between batches); NO KEY UPDATE does not block stock FK key-share locks
  perform 1 from public.product_variants pv where pv.id = any (p_variant_ids) order by pv.id for no key update;

  select array_agg(l.id order by l.id) into v_bad
  from unnest(p_variant_ids) as l(id) left join public.product_variants pv on pv.id = l.id
  where pv.id is null;
  if v_bad is not null then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  select array_agg(l.id order by l.id) into v_bad
  from unnest(p_variant_ids, p_expected_price_paise, p_expected_mrp_paise) as l(id, ep, em)
  join public.product_variants pv on pv.id = l.id
  where pv.price_paise <> l.ep or pv.mrp_paise <> l.em;
  if v_bad is not null then
    raise exception 'PRICES_CHANGED' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  select jsonb_agg(jsonb_build_object('variant_id', x.id, 'sku', x.sku, 'code', x.err) order by x.sku) into v_errors
  from (select pv.id, pv.sku,
               private.bulk_price_row_error(
                 private.bulk_price_new(pv.price_paise, p_mode, p_value),
                 case when p_apply_to_mrp then private.bulk_price_new(pv.mrp_paise, p_mode, p_value) else pv.mrp_paise end,
                 p_apply_to_mrp and private.bulk_price_new(pv.mrp_paise, p_mode, p_value) <> pv.mrp_paise) as err
        from public.product_variants pv where pv.id = any (p_variant_ids)) x
  where x.err is not null;
  if v_errors is not null then
    raise exception 'BULK_PRICE_INVALID' using errcode = 'P0001',
      detail = jsonb_build_object('rows', v_errors)::text;
  end if;

  perform set_config('sannidhi.price_batch',
    jsonb_build_object('id', p_batch_id,
                       'rule', jsonb_build_object('mode', p_mode, 'value', p_value, 'apply_to_mrp', p_apply_to_mrp))::text,
    true);
  return query
  with calc as (
    select pv.id, pv.sku, pv.price_paise as op, pv.mrp_paise as om,
           private.bulk_price_new(pv.price_paise, p_mode, p_value) as np,
           case when p_apply_to_mrp then private.bulk_price_new(pv.mrp_paise, p_mode, p_value) else pv.mrp_paise end as nm
    from public.product_variants pv where pv.id = any (p_variant_ids)
  ), upd as (
    update public.product_variants pv set price_paise = c.np, mrp_paise = c.nm
    from calc c
    where pv.id = c.id and (c.np <> c.op or c.nm <> c.om)
    returning pv.id
  )
  select c.id, c.sku, c.op, c.np, c.om, c.nm, (u.id is not null), false
  from calc c left join upd u on u.id = c.id
  order by c.id;
  perform set_config('sannidhi.price_batch', '', true);
end $$;

-- ===== 8. catalogue audit: batch marker on variant updates (AC-23, D7) =====
-- Same body as 03a section 4 plus the v_batch lines; entries outside a batch keep exactly the 03a keys.
create or replace function private.audit_catalogue_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor   uuid := (select auth.uid());
  v_source  text := case when v_actor is not null then 'app'
                         else coalesce(nullif((select auth.jwt()) ->> 'role', ''), 'database') end;
  v_changes jsonb := '{}'::jsonb;
  v_action  text;
  v_details jsonb;
  v_batch   jsonb := nullif(current_setting('sannidhi.price_batch', true), '')::jsonb;
begin
  if tg_table_name = 'product_variants' then
    if tg_op = 'INSERT' then
      v_action  := 'product_variant.created';
      v_changes := jsonb_build_object(
        'price_paise', jsonb_build_object('old', null, 'new', new.price_paise),
        'mrp_paise',   jsonb_build_object('old', null, 'new', new.mrp_paise),
        'is_active',   jsonb_build_object('old', null, 'new', new.is_active));
    else
      v_action := 'product_variant.updated';
      if old.price_paise is distinct from new.price_paise then
        v_changes := v_changes || jsonb_build_object('price_paise', jsonb_build_object('old', old.price_paise, 'new', new.price_paise));
      end if;
      if old.mrp_paise is distinct from new.mrp_paise then
        v_changes := v_changes || jsonb_build_object('mrp_paise', jsonb_build_object('old', old.mrp_paise, 'new', new.mrp_paise));
      end if;
      if old.is_active is distinct from new.is_active then
        v_changes := v_changes || jsonb_build_object('is_active', jsonb_build_object('old', old.is_active, 'new', new.is_active));
      end if;
    end if;
    v_details := jsonb_build_object('changes', v_changes, 'source', v_source,
                                    'sku', new.sku, 'product_id', new.product_id);
    if tg_op = 'UPDATE' and v_batch is not null then
      v_details := v_details || jsonb_build_object('batch_id', v_batch ->> 'id', 'batch_rule', v_batch -> 'rule');
    end if;
  else
    v_action  := case tg_table_name when 'products' then 'product' else 'category' end
                 || case when new.is_active then '.activated' else '.deactivated' end;
    v_details := jsonb_build_object('changes', jsonb_build_object('is_active',
                                      jsonb_build_object('old', old.is_active, 'new', new.is_active)),
                                    'source', v_source, 'slug', new.slug);
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, details)
  values (v_actor, v_action, tg_table_name, new.id, v_details);
  return null;
end $$;

create index audit_log_batch_idx on public.audit_log ((details ->> 'batch_id')) where details ? 'batch_id';

-- ===== privileges =====
revoke all on function
  public.adjust_stock(uuid, integer, text, text, integer, text),
  public.admin_stock_history(uuid, public.stock_movement_type[], timestamptz, timestamptz, integer, integer),
  public.admin_low_stock(public.stock_status, integer, integer),
  public.bulk_price_preview(text, uuid, boolean, text, bigint, boolean),
  public.bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.adjust_stock(uuid, integer, text, text, integer, text),
  public.admin_stock_history(uuid, public.stock_movement_type[], timestamptz, timestamptz, integer, integer),
  public.admin_low_stock(public.stock_status, integer, integer),
  public.bulk_price_preview(text, uuid, boolean, text, bigint, boolean),
  public.bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid)
  to authenticated;
revoke all on function private.bulk_price_check_rule(text, bigint, boolean),
  private.bulk_price_new(bigint, text, bigint), private.bulk_price_row_error(bigint, bigint, boolean),
  private.audit_catalogue_change()
  from public, anon, authenticated, service_role;
-- private helpers: no grant (called only inside the definer functions, which run as their owner).
-- tables: no privilege change; reason_code is covered by the existing table-level SELECT grants.
