-- NEGATIVE CONTROL (tester-owned fixture, never a migration). Loaded only by
-- tests/db/bulk-price-race.test.ts on an ephemeral/local stack (03b spec Part C §5).
--
-- A deliberately broken copy of public.bulk_price_apply (spec Part A §4 migration 2, section 7): identical except
-- that it locks the selected product_variants rows one at a time in DESCENDING id order, pausing 50 ms after each
-- lock (to widen the window). Racing the real function, which locks in ascending id order, on overlapping row
-- sets, the two callers must deadlock (40P01) at least once in 10 runs; otherwise the overlapping-batches harness
-- is not really overlapping and "no 40P01 with id-ordered locks" proves nothing (AC-25).
create schema if not exists tests_nc;
grant usage on schema tests_nc to authenticated, service_role;

create or replace function tests_nc.bulk_price_apply(p_mode text, p_value bigint, p_apply_to_mrp boolean,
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
  v_lock   uuid;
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

  -- BROKEN ON PURPOSE: rows locked in DESCENDING id order, one at a time, 50 ms apart.
  for v_lock in select pv.id from public.product_variants pv where pv.id = any (p_variant_ids) order by pv.id desc loop
    perform 1 from public.product_variants pv where pv.id = v_lock for no key update;
    perform pg_sleep(0.05);
  end loop;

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

revoke all on function tests_nc.bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid)
  from public, anon, authenticated, service_role;
grant execute on function tests_nc.bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid)
  to authenticated;
