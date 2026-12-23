-- NEGATIVE CONTROL (tester-owned fixture, never a migration). Loaded only by
-- tests/db/kit-tier-race.test.ts on an ephemeral/local stack (04a spec Part C §5, AC-35).
--
-- A deliberately broken copy of public.save_kit_tier (spec Part A §4.2 section 6): identical except that it locks
-- the recipe's product_variants rows FOR SHARE one at a time in DESCENDING id order, pausing 50 ms after each lock
-- (to widen the window). Raced against the real public.bulk_price_apply, which locks in ascending id order, on
-- overlapping variants, the two callers must deadlock (40P01) at least once in 20 runs; otherwise "no 40P01 with
-- id-ordered locks" (AC-35 (d)) proves nothing.
create schema if not exists tests_nc;
grant usage on schema tests_nc to authenticated, service_role;

create or replace function tests_nc.save_kit_tier(
  p_tier_id uuid, p_kit_id uuid, p_expected_updated_at timestamptz,
  p_slug text, p_name text, p_name_ta text, p_description text, p_sort_order integer, p_is_popular boolean,
  p_pricing_mode text, p_fixed_price_paise bigint, p_discount_type text, p_discount_value bigint, p_lines jsonb)
returns table (tier_id uuid, updated_at timestamptz, price_paise bigint, items_total_paise bigint,
               mrp_total_paise bigint, price_check text, replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_old       public.kit_tiers;
  v_popular   uuid;
  v_found     boolean;
  v_new_lines jsonb;
  v_old_lines jsonb;
  v_ids       uuid[];
  v_bad       uuid[];
  v_changes   jsonb := '{}'::jsonb;
  v_q         record;
  v_name_ta   text := nullif(btrim(p_name_ta), '');
  v_desc      text := nullif(btrim(p_description), '');
  v_lock      uuid;
begin
  if not (select public.has_role('store_admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_tier_id is null or p_sort_order is null or p_is_popular is null then
    raise exception 'KIT_INPUT_INVALID' using errcode = 'P0001';
  end if;
  perform private.kit_check_pricing(p_pricing_mode, p_fixed_price_paise, p_discount_type, p_discount_value);
  select coalesce(jsonb_agg(jsonb_build_object('variant_id', l.variant_id, 'role', l.role, 'quantity', l.quantity)
                            order by l.ord), '[]'::jsonb),
         array_agg(distinct l.variant_id)
    into v_new_lines, v_ids
  from private.kit_parse_lines(p_lines) l;

  select k.popular_tier_id into v_popular from public.kits k where k.id = p_kit_id for no key update;
  if not found then
    raise exception 'KIT_NOT_FOUND' using errcode = 'P0001';
  end if;
  select * into v_old from public.kit_tiers t where t.id = p_tier_id for no key update;
  v_found := found;
  if v_found and v_old.kit_id <> p_kit_id then
    raise exception 'KIT_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not v_found and p_expected_updated_at is not null then
    raise exception 'KIT_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_found then
    select coalesce(jsonb_agg(jsonb_build_object('variant_id', c.variant_id, 'role', c.role, 'quantity', c.quantity)
                              order by c.sort_order, c.id), '[]'::jsonb)
      into v_old_lines from public.kit_tier_components c where c.tier_id = p_tier_id;
    -- same values already stored: a retry (create or update) or a save with no change; writes nothing
    if v_old.slug = p_slug and v_old.name = btrim(p_name) and v_old.name_ta is not distinct from v_name_ta
       and v_old.description is not distinct from v_desc and v_old.sort_order = p_sort_order
       and v_old.pricing_mode = p_pricing_mode and v_old.fixed_price_paise is not distinct from p_fixed_price_paise
       and v_old.discount_type = p_discount_type and v_old.discount_value = p_discount_value
       and (v_popular is not distinct from p_tier_id) = p_is_popular and v_old_lines = v_new_lines then
      return query select q.tier_id, v_old.updated_at, q.price_paise, q.items_total_paise, q.mrp_total_paise,
                          q.price_check, true
                   from private.kit_tier_quotes(array[p_tier_id]) q;
      return;
    end if;
    if p_expected_updated_at is null then
      raise exception 'IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
    end if;
    if v_old.updated_at <> p_expected_updated_at then
      raise exception 'KIT_TIER_CHANGED' using errcode = 'P0001',
        detail = jsonb_build_object('updated_at', v_old.updated_at)::text;
    end if;
  end if;

  -- variants: lock in id order (FOR SHARE blocks a concurrent price edit until this commits), all must exist,
  -- and every price the admin saw must still hold
  -- BROKEN ON PURPOSE: rows locked in DESCENDING id order, one at a time, 50 ms apart.
  for v_lock in select v.id from public.product_variants v where v.id = any (v_ids) order by v.id desc loop
    perform 1 from public.product_variants v where v.id = v_lock for share;
    perform pg_sleep(0.05);
  end loop;
  select array_agg(x.id order by x.id) into v_bad
  from unnest(v_ids) as x(id) left join public.product_variants v on v.id = x.id where v.id is null;
  if v_bad is not null then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;
  select array_agg(distinct l.variant_id order by l.variant_id) into v_bad
  from private.kit_parse_lines(p_lines) l join public.product_variants v on v.id = l.variant_id
  where (l.seen_price_paise is not null and l.seen_price_paise <> v.price_paise)
     or (l.seen_mrp_paise is not null and l.seen_mrp_paise <> v.mrp_paise);
  if v_bad is not null then
    raise exception 'PRICES_CHANGED' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;

  if v_found then
    update public.kit_tiers t
       set slug = p_slug, name = btrim(p_name), name_ta = v_name_ta, description = v_desc, sort_order = p_sort_order,
           pricing_mode = p_pricing_mode, fixed_price_paise = p_fixed_price_paise,
           discount_type = p_discount_type, discount_value = p_discount_value
     where t.id = p_tier_id;
    delete from public.kit_tier_components c where c.tier_id = p_tier_id;
  else
    insert into public.kit_tiers (id, kit_id, slug, name, name_ta, description, sort_order, is_active,
                                  pricing_mode, fixed_price_paise, discount_type, discount_value)
    values (p_tier_id, p_kit_id, p_slug, btrim(p_name), v_name_ta, v_desc, p_sort_order, false,
            p_pricing_mode, p_fixed_price_paise, p_discount_type, p_discount_value);
  end if;
  insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order)
  select p_tier_id, l.variant_id, l.role, l.quantity, l.ord * 10 from private.kit_parse_lines(p_lines) l;
  -- "Popular": at most one tier per kit, held on the kit row (ticking it here moves it from another tier)
  if (v_popular is not distinct from p_tier_id) <> p_is_popular then
    update public.kits k set popular_tier_id = case when p_is_popular then p_tier_id end where k.id = p_kit_id;
  end if;

  select * into v_q from private.kit_tier_quotes(array[p_tier_id]) q;
  if v_q.included_count = 0 and v_found and v_old.is_active then
    raise exception 'KIT_TIER_NEEDS_ITEM' using errcode = 'P0001';
  end if;
  if v_q.included_count > 0 and v_q.price_paise > v_q.mrp_total_paise then
    raise exception 'KIT_PRICE_ABOVE_MRP' using errcode = 'P0001',
      detail = jsonb_build_object('price_paise', v_q.price_paise, 'mrp_total_paise', v_q.mrp_total_paise)::text;
  end if;
  if v_q.included_count > 0 and (v_q.price_paise is null or v_q.price_paise < 100) then
    raise exception 'KIT_PRICE_TOO_LOW' using errcode = 'P0001';
  end if;

  -- audit: changed fields {old,new}; the whole recipe before and after when it changed (removals stay visible)
  if v_found then
    select coalesce(jsonb_object_agg(f.k, jsonb_build_object('old', to_jsonb(v_old) -> f.k, 'new', n.v -> f.k)), '{}'::jsonb)
      into v_changes
    from (select to_jsonb(t) as v from public.kit_tiers t where t.id = p_tier_id) n,
         unnest(array['pricing_mode', 'fixed_price_paise', 'discount_type', 'discount_value', 'slug', 'name']) f(k)
    where (to_jsonb(v_old) -> f.k) is distinct from (n.v -> f.k);
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, details)
  values ((select auth.uid()), case when v_found then 'kit_tier.updated' else 'kit_tier.created' end, 'kit_tiers',
          p_tier_id,
          -- A2: strip only absent keys (lines when unchanged; a draft's null price_check); changes is added after
          -- the strip so a field set to or from null keeps {old, new}
          jsonb_strip_nulls(jsonb_build_object(
            'source', case when (select auth.uid()) is not null then 'app'
                           else coalesce(nullif((select auth.jwt()) ->> 'role', ''), 'database') end,
            'kit_id', p_kit_id,
            'lines', case when v_old_lines is distinct from v_new_lines
                          then jsonb_build_object('old', v_old_lines, 'new', v_new_lines) end,
            'quote', jsonb_build_object('price_paise', v_q.price_paise, 'items_total_paise', v_q.items_total_paise,
                                        'mrp_total_paise', v_q.mrp_total_paise, 'price_check', v_q.price_check)))
            || jsonb_build_object('changes', v_changes));

  return query select t.id, t.updated_at, v_q.price_paise, v_q.items_total_paise, v_q.mrp_total_paise,
                      v_q.price_check, false
               from public.kit_tiers t where t.id = p_tier_id;
end $$;

revoke all on function tests_nc.save_kit_tier(uuid, uuid, timestamptz, text, text, text, text, integer, boolean, text, bigint, text, bigint, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function tests_nc.save_kit_tier(uuid, uuid, timestamptz, text, text, text, text, integer, boolean, text, bigint, text, bigint, jsonb) to authenticated;
