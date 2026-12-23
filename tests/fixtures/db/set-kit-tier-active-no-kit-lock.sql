-- NEGATIVE CONTROL (tester-owned fixture, never a migration). Loaded only by
-- tests/db/kit-tier-race.test.ts on an ephemeral/local stack (04a spec Part C §5, AC-35).
--
-- A deliberately broken copy of public.set_kit_tier_active (spec Part A §4.2 section 6): identical except that the
-- kits row is read without `for no key update`. Raced (×20 held) against a kit activation (AC-35 (c)) or against the
-- deactivation of the kit's other active tier (AC-35 (e)), it must leave an ACTIVE kit whose default tier is
-- inactive at least once; otherwise the race harness is not overlapping and "never an active kit without an active
-- default" proves nothing.
create schema if not exists tests_nc;
grant usage on schema tests_nc to authenticated, service_role;

create or replace function tests_nc.set_kit_tier_active(p_tier_id uuid, p_active boolean, p_expected_updated_at timestamptz)
returns table (tier_id uuid, is_active boolean, updated_at timestamptz, default_tier_id uuid, kit_is_active boolean,
               replayed boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_kit public.kits;
  v_t   public.kit_tiers;
  v_next uuid;
begin
  if not (select public.has_role('store_admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'KIT_INPUT_INVALID' using errcode = 'P0001';
  end if;
  select * into v_t from public.kit_tiers t where t.id = p_tier_id;      -- kit_id never changes
  if not found then
    raise exception 'KIT_NOT_FOUND' using errcode = 'P0001';
  end if;
  -- BROKEN ON PURPOSE: the kits row is read WITHOUT `for no key update`, so a kit activation (PostgREST update)
  -- or a change to another tier of the same kit no longer serialises with this call.
  select * into v_kit from public.kits k where k.id = v_t.kit_id;
  select * into v_t from public.kit_tiers t where t.id = p_tier_id for no key update;
  if v_t.is_active = p_active then
    return query select v_t.id, v_t.is_active, v_t.updated_at, v_kit.default_tier_id, v_kit.is_active, true;
    return;
  end if;
  if p_expected_updated_at is null or v_t.updated_at <> p_expected_updated_at then
    raise exception 'KIT_TIER_CHANGED' using errcode = 'P0001',
      detail = jsonb_build_object('updated_at', v_t.updated_at)::text;
  end if;
  if not p_active and v_kit.default_tier_id = p_tier_id then          -- hand over first, so the guard passes
    select t.id into v_next from public.kit_tiers t
    where t.kit_id = v_kit.id and t.is_active and t.id <> p_tier_id
    order by t.sort_order, t.name, t.id limit 1;
    update public.kits k
       set default_tier_id = coalesce(v_next, k.default_tier_id), is_active = k.is_active and v_next is not null
     where k.id = v_kit.id
       and (k.default_tier_id is distinct from coalesce(v_next, k.default_tier_id) or (k.is_active and v_next is null));
  end if;
  update public.kit_tiers t set is_active = p_active where t.id = p_tier_id;   -- kit_tiers_guard decides activation
  if p_active and not exists (select 1 from public.kit_tiers d where d.id = v_kit.default_tier_id and d.is_active) then
    -- no default, or an inactive one (only possible while the kit is inactive)
    update public.kits k set default_tier_id = p_tier_id where k.id = v_kit.id;
  end if;
  return query
    select t.id, t.is_active, t.updated_at, k.default_tier_id, k.is_active, false
    from public.kit_tiers t join public.kits k on k.id = t.kit_id where t.id = p_tier_id;
end $$;

revoke all on function tests_nc.set_kit_tier_active(uuid, boolean, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function tests_nc.set_kit_tier_active(uuid, boolean, timestamptz) to authenticated;
