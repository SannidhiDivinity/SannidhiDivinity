-- 04a-poojas-kits · pooja types, poojas, kits, tiers, recipe lines, store settings; one price/availability core;
-- tier save/activate; admin and public read functions; guards and audit.
-- Explicit grants (decision 2026-12-22): every new table and function is revoked from public, anon, authenticated,
-- service_role before its grants. anon gets no table privilege; public reads only via the definer read functions.
-- Rollback (manual only): supabase/rollbacks/20261225000100_poojas_kits.down.sql

-- ===== 1. tables =====
create table public.store_settings (
  id                   uuid primary key default gen_random_uuid(),
  singleton            boolean not null default true unique check (singleton),
  kit_discount_warn_bp integer not null default 1500
                       check (kit_discount_warn_bp between 10 and 9000 and kit_discount_warn_bp % 10 = 0),
  updated_by           uuid references public.profiles(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
insert into public.store_settings default values;

create domain public.kit_image_path as text
  check (value ~ '^(fixtures/[a-z0-9-]{1,60}\.svg|(poojas|kits)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z0-9-]{1,80}\.(webp|png|jpg|jpeg|avif))$');

create table public.pooja_types (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (char_length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name       text not null check (char_length(btrim(name)) between 1 and 40),
  name_ta    text check (name_ta is null or char_length(btrim(name_ta)) between 1 and 40),
  sort_order integer not null default 0,
  is_active  boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.poojas (
  id            uuid primary key default gen_random_uuid(),
  pooja_type_id uuid references public.pooja_types(id) on delete restrict,
  slug          text not null unique check (char_length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  name_ta       text check (name_ta is null or char_length(btrim(name_ta)) between 1 and 120),
  description   text check (description is null or char_length(description) <= 2000),
  image_path    public.kit_image_path,
  sort_order    integer not null default 0,
  is_active     boolean not null default false,
  updated_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index poojas_type_idx on public.poojas (pooja_type_id);

create table public.kits (
  id              uuid primary key default gen_random_uuid(),
  pooja_id        uuid references public.poojas(id) on delete restrict,
  slug            text not null unique check (char_length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name            text not null check (char_length(btrim(name)) between 1 and 120),
  name_ta         text check (name_ta is null or char_length(btrim(name_ta)) between 1 and 120),
  description     text check (description is null or char_length(description) <= 2000),
  image_path      public.kit_image_path,
  sort_order      integer not null default 0,
  is_active       boolean not null default false,
  default_tier_id uuid,
  popular_tier_id uuid,
  updated_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index kits_pooja_idx on public.kits (pooja_id);
create index kits_listing_idx on public.kits (sort_order, name) where is_active;

create table public.kit_tiers (
  id                uuid primary key default gen_random_uuid(),
  kit_id            uuid not null references public.kits(id) on delete restrict,
  slug              text not null check (char_length(slug) <= 40 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name              text not null check (char_length(btrim(name)) between 1 and 40),
  name_ta           text check (name_ta is null or char_length(btrim(name_ta)) between 1 and 40),
  description       text check (description is null or char_length(btrim(description)) between 1 and 80),
  sort_order        integer not null default 0,
  is_active         boolean not null default false,
  pricing_mode      text not null default 'calculated' check (pricing_mode in ('fixed', 'calculated')),
  fixed_price_paise bigint,
  discount_type     text not null default 'none' check (discount_type in ('none', 'percent', 'amount')),
  discount_value    bigint not null default 0,   -- percent: basis points; amount: paise
  updated_by        uuid references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint kit_tiers_kit_slug_key unique (kit_id, slug),
  constraint kit_tiers_id_kit_key unique (id, kit_id),
  constraint kit_tiers_pricing_shape check (coalesce(   -- A2: a NULL result fails (a CHECK lets NULL through)
       (pricing_mode = 'fixed' and fixed_price_paise between 100 and 100000000 and fixed_price_paise % 100 = 0
        and discount_type = 'none' and discount_value = 0)
    or (pricing_mode = 'calculated' and fixed_price_paise is null and (
            (discount_type = 'none' and discount_value = 0)
         or (discount_type = 'percent' and discount_value between 10 and 9000 and discount_value % 10 = 0)
         or (discount_type = 'amount' and discount_value between 100 and 10000000 and discount_value % 100 = 0))),
    false))
);
alter table public.kits add constraint kits_default_tier_fk
  foreign key (default_tier_id, id) references public.kit_tiers (id, kit_id);
alter table public.kits add constraint kits_popular_tier_fk
  foreign key (popular_tier_id, id) references public.kit_tiers (id, kit_id);

create table public.kit_tier_components (
  id         uuid primary key default gen_random_uuid(),
  tier_id    uuid not null references public.kit_tiers(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  role       text not null check (role in ('included', 'optional')),
  quantity   integer not null check (quantity between 1 and 999),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kit_tier_components_line_key unique (tier_id, variant_id, role)
);
create index kit_tier_components_variant_idx on public.kit_tier_components (variant_id);

-- ===== 2. row triggers: metadata, new rows inactive (03a function), image path =====
create trigger store_settings_row_meta before insert or update on public.store_settings
  for each row execute function public.set_row_meta();
create trigger pooja_types_row_meta before insert or update on public.pooja_types
  for each row execute function public.set_row_meta();
create trigger poojas_row_meta before insert or update on public.poojas
  for each row execute function public.set_row_meta();
create trigger kits_row_meta before insert or update on public.kits
  for each row execute function public.set_row_meta();
create trigger kit_tiers_row_meta before insert or update on public.kit_tiers
  for each row execute function public.set_row_meta();
create trigger kit_tier_components_set_updated_at before update on public.kit_tier_components
  for each row execute function public.set_updated_at();

create trigger pooja_types_insert_inactive before insert on public.pooja_types
  for each row execute function private.catalogue_insert_inactive();
create trigger poojas_insert_inactive before insert on public.poojas
  for each row execute function private.catalogue_insert_inactive();
create trigger kits_insert_inactive before insert on public.kits
  for each row execute function private.catalogue_insert_inactive();
create trigger kit_tiers_insert_inactive before insert on public.kit_tiers
  for each row execute function private.catalogue_insert_inactive();

create function private.kit_image_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.image_path not like 'fixtures/%'
     and (split_part(new.image_path, '/', 1) <> tg_table_name or split_part(new.image_path, '/', 2) <> new.id::text) then
    raise exception 'IMAGE_PATH_MISMATCH' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger poojas_image_guard before insert or update of image_path on public.poojas
  for each row when (new.image_path is not null) execute function private.kit_image_guard();
create trigger kits_image_guard before insert or update of image_path on public.kits
  for each row when (new.image_path is not null) execute function private.kit_image_guard();

-- ===== 3. price and availability core (the only place kit money and stock maths happen) =====
-- calculated: items total less discount, rounded once to whole rupees half up; never above the items total
-- (rounding goes down instead), never below 0. fixed: the stored price.
create function private.kit_price(p_mode text, p_fixed bigint, p_discount_type text, p_discount_value bigint,
                                  p_items_total bigint)
returns bigint language sql immutable set search_path = '' as $$
  select case when p_mode = 'fixed' then p_fixed
    else (select (case when b.base <= 0 then 0
                       when round(b.base / 100) * 100 > p_items_total then floor(b.base / 100) * 100
                       else round(b.base / 100) * 100 end)::bigint
          from (select p_items_total::numeric - case p_discount_type
                         when 'percent' then p_items_total::numeric * p_discount_value / 10000
                         when 'amount'  then p_discount_value::numeric
                         else 0 end as base) b)
  end
$$;

-- null when the tier has no included item; otherwise the first problem in this order, else ok
create function private.kit_price_check(p_price bigint, p_items_total bigint, p_mrp_total bigint,
                                        p_included integer, p_limit_bp integer)
returns text language sql immutable set search_path = '' as $$
  select case when p_included = 0 or p_price is null then null   -- A2: no price is "not priced yet", never ok
              when p_price > p_mrp_total then 'above_mrp_total'
              when p_price > p_items_total then 'above_items_total'
              when (p_items_total - p_price) * 10000 > p_limit_bp::bigint * p_items_total then 'discount_over_limit'
              else 'ok' end
$$;

-- 2 = cannot supply p_quantity (not sellable or short), 1 = item in its own low-stock zone, 0 = fine
create function private.kit_line_rank(p_sellable boolean, p_available integer, p_threshold integer, p_quantity integer)
returns integer language sql immutable set search_path = '' as $$
  select case when not p_sellable or p_available < p_quantity then 2
              when p_available <= p_threshold then 1 else 0 end
$$;

create function private.kit_check_pricing(p_mode text, p_fixed bigint, p_discount_type text, p_discount_value bigint)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if not coalesce(
       (p_mode = 'fixed' and p_fixed between 100 and 100000000 and p_fixed % 100 = 0
        and p_discount_type = 'none' and p_discount_value = 0)
    or (p_mode = 'calculated' and p_fixed is null and (
            (p_discount_type = 'none' and p_discount_value = 0)
         or (p_discount_type = 'percent' and p_discount_value between 10 and 9000 and p_discount_value % 10 = 0)
         or (p_discount_type = 'amount' and p_discount_value between 100 and 10000000 and p_discount_value % 100 = 0))),
       false) then
    raise exception 'KIT_PRICING_INVALID' using errcode = 'P0001';
  end if;
end $$;

-- recipe lines: [{variant_id, role, quantity, price_paise?, mrp_paise?}], 0..40, unique (variant, role).
-- price_paise / mrp_paise are the values the admin saw (stale check in save_kit_tier); optional.
create function private.kit_parse_lines(p_lines jsonb)
returns table (variant_id uuid, role text, quantity integer, seen_price_paise bigint, seen_mrp_paise bigint, ord integer)
language plpgsql immutable set search_path = '' as $$
#variable_conflict use_column
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 40 then
    raise exception 'KIT_LINES_INVALID' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e
             where case when jsonb_typeof(e) <> 'object' then true
                        else jsonb_typeof(e -> 'variant_id') is distinct from 'string'
                          or (e ->> 'variant_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                          or coalesce(e ->> 'role', '') not in ('included', 'optional')
                          or jsonb_typeof(e -> 'quantity') is distinct from 'number'
                          or (e ->> 'quantity') !~ '^[1-9][0-9]{0,2}$'
                          or (e ? 'price_paise' and ((e ->> 'price_paise') is null
                              or jsonb_typeof(e -> 'price_paise') <> 'number' or (e ->> 'price_paise') !~ '^[0-9]{1,12}$'))
                          or (e ? 'mrp_paise' and ((e ->> 'mrp_paise') is null
                              or jsonb_typeof(e -> 'mrp_paise') <> 'number' or (e ->> 'mrp_paise') !~ '^[0-9]{1,12}$')) end)
     or (select count(*) <> count(distinct (lower(e ->> 'variant_id'), e ->> 'role')) from jsonb_array_elements(p_lines) e) then
    raise exception 'KIT_LINES_INVALID' using errcode = 'P0001';
  end if;
  return query
    select (x.e ->> 'variant_id')::uuid, x.e ->> 'role', (x.e ->> 'quantity')::integer,
           (x.e ->> 'price_paise')::bigint, (x.e ->> 'mrp_paise')::bigint, x.o::integer
    from jsonb_array_elements(p_lines) with ordinality as x(e, o)
    order by x.o;
end $$;

-- One row per tier: totals, price, saving, price check, kits available, stock status. Stored tiers by id, or
-- one unsaved draft ({pricing_mode, fixed_price_paise, discount_type, discount_value, lines:[{variant_id, role,
-- quantity}]}) keyed by p_tier_ids[1] (or the nil uuid). Sellable = variant and product active (= reserve_stock).
-- A tier with no included item, a price under ₹1 or a price above its MRP total is out of stock (D2).
create function private.kit_tier_quotes(p_tier_ids uuid[], p_draft jsonb default null)
returns table (tier_id uuid, included_count integer, optional_count integer, items_total_paise bigint,
               mrp_total_paise bigint, price_paise bigint, saving_paise bigint, discount_bp integer,
               price_check text, available_kits integer, stock_status public.stock_status)
language plpgsql stable set search_path = '' set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
begin
  return query
  with dk as (select coalesce(p_tier_ids[1], '00000000-0000-0000-0000-000000000000'::uuid) as id),
  t as (
    select kt.id, kt.pricing_mode, kt.fixed_price_paise, kt.discount_type, kt.discount_value
    from public.kit_tiers kt where p_draft is null and kt.id = any (p_tier_ids)
    union all
    select dk.id, p_draft ->> 'pricing_mode', (p_draft ->> 'fixed_price_paise')::bigint,
           p_draft ->> 'discount_type', coalesce((p_draft ->> 'discount_value')::bigint, 0)
    from dk where p_draft is not null
  ), l as (
    select c.tier_id, c.variant_id, c.role, c.quantity
    from public.kit_tier_components c where p_draft is null and c.tier_id = any (p_tier_ids)
    union all
    select dk.id, (e ->> 'variant_id')::uuid, e ->> 'role', (e ->> 'quantity')::integer
    from dk, jsonb_array_elements(coalesce(p_draft -> 'lines', '[]'::jsonb)) e where p_draft is not null
  ), lv as (
    select l.tier_id, l.role, l.quantity, v.price_paise, v.mrp_paise,
           private.kit_line_rank(v.is_active and p.is_active, il.on_hand - il.reserved, v.low_stock_threshold,
                                 l.quantity) as rnk,
           case when v.is_active and p.is_active then greatest(il.on_hand - il.reserved, 0) / l.quantity else 0 end
             as kits
    from l
    join public.product_variants v on v.id = l.variant_id
    join public.products p on p.id = v.product_id
    join public.inventory_levels il on il.variant_id = v.id
  ), agg as (
    select t.id, t.pricing_mode, t.fixed_price_paise, t.discount_type, t.discount_value,
           (count(lv.role) filter (where lv.role = 'included'))::integer as inc,
           (count(lv.role) filter (where lv.role = 'optional'))::integer as opt,
           coalesce(sum(lv.price_paise * lv.quantity) filter (where lv.role = 'included'), 0)::bigint as items,
           coalesce(sum(lv.mrp_paise * lv.quantity) filter (where lv.role = 'included'), 0)::bigint as mrp,
           coalesce(max(lv.rnk) filter (where lv.role = 'included'), 2) as rnk,
           coalesce(min(lv.kits) filter (where lv.role = 'included'), 0)::integer as kits
    from t left join lv on lv.tier_id = t.id
    group by t.id, t.pricing_mode, t.fixed_price_paise, t.discount_type, t.discount_value
  ), ap as (   -- price once per tier (offset 0 keeps the planner from copying the call into each use)
    select a.*, private.kit_price(a.pricing_mode, a.fixed_price_paise, a.discount_type, a.discount_value, a.items) as price
    from agg a offset 0
  ), q as (
    select ap.*, (ap.inc = 0 or ap.price is null or ap.price < 100 or ap.price > ap.mrp) as blocked
    from ap
  )
  select q.id, q.inc, q.opt, q.items, q.mrp, q.price, greatest(q.items - q.price, 0),
         case when q.items > 0 then ((q.items - q.price) * 10000 / q.items)::integer end,
         private.kit_price_check(q.price, q.items, q.mrp, q.inc,
                                 (select s.kit_discount_warn_bp from public.store_settings s limit 1)),
         case when q.blocked then 0 else q.kits end,
         (array['in_stock', 'low_stock', 'out_of_stock']::public.stock_status[])[(case when q.blocked then 2 else q.rnk end) + 1]
  from q;
end $$;

-- Fixed or calculated tier price split over its included lines in proportion to price × quantity, to the exact
-- paise (largest remainder; ties by line order). For 05 order lines and GST (intent "things to know" 2).
create function private.kit_tier_allocation(p_tier_id uuid)
returns table (component_id uuid, variant_id uuid, quantity integer, line_total_paise bigint, share_paise bigint)
language sql stable set search_path = '' as $$
  with q as (select k.price_paise as price from private.kit_tier_quotes(array[p_tier_id]) k),
  l as (
    select c.id, c.variant_id, c.quantity, c.sort_order, (v.price_paise * c.quantity)::numeric as w
    from public.kit_tier_components c join public.product_variants v on v.id = c.variant_id
    where c.tier_id = p_tier_id and c.role = 'included'
  ), s as (
    select l.*, q.price, sum(l.w) over () as total from l cross join q
  ), b as (
    select s.*, floor(s.price * s.w / s.total) as base, (s.price * s.w) % s.total as rem from s
  ), r as (
    select b.*, b.price - sum(b.base) over () as left_over,
           row_number() over (order by b.rem desc, b.sort_order, b.variant_id) as rn
    from b
  )
  select r.id, r.variant_id, r.quantity, r.w::bigint, (r.base + case when r.rn <= r.left_over then 1 else 0 end)::bigint
  from r order by r.sort_order, r.variant_id
$$;

-- ===== 4. guards (every caller, including postgres) =====
create function private.kit_tiers_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_q record;
begin
  if new.is_active and not old.is_active then
    select q.included_count, q.price_paise, q.mrp_total_paise into v_q
    from private.kit_tier_quotes(array[new.id], jsonb_build_object(
           'pricing_mode', new.pricing_mode, 'fixed_price_paise', new.fixed_price_paise,
           'discount_type', new.discount_type, 'discount_value', new.discount_value,
           'lines', (select coalesce(jsonb_agg(jsonb_build_object('variant_id', c.variant_id, 'role', c.role,
                                                                 'quantity', c.quantity)), '[]'::jsonb)
                     from public.kit_tier_components c where c.tier_id = new.id))) q;
    if v_q.included_count = 0 then
      raise exception 'KIT_TIER_NEEDS_ITEM' using errcode = 'P0001';
    elsif v_q.price_paise > v_q.mrp_total_paise then
      raise exception 'KIT_PRICE_ABOVE_MRP' using errcode = 'P0001',
        detail = jsonb_build_object('price_paise', v_q.price_paise, 'mrp_total_paise', v_q.mrp_total_paise)::text;
    elsif v_q.price_paise is null or v_q.price_paise < 100 then   -- A2: no price never passes
      raise exception 'KIT_PRICE_TOO_LOW' using errcode = 'P0001';
    end if;
  elsif old.is_active and not new.is_active
        and exists (select 1 from public.kits k where k.default_tier_id = new.id and k.is_active) then
    raise exception 'KIT_DEFAULT_TIER' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger kit_tiers_guard before update of is_active on public.kit_tiers
  for each row when (old.is_active is distinct from new.is_active)
  execute function private.kit_tiers_guard();

create function private.kits_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.default_tier_id is null
     or not exists (select 1 from public.kit_tiers t where t.id = new.default_tier_id and t.is_active) then
    raise exception 'KIT_NEEDS_ACTIVE_DEFAULT_TIER' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger kits_tier_guard before insert or update of is_active, default_tier_id on public.kits
  for each row when (new.is_active) execute function private.kits_guard();

-- ===== 5. audit (03a source rule); tier saves are audited inside save_kit_tier =====
create function private.audit_kit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor   uuid := (select auth.uid());
  v_source  text := case when v_actor is not null then 'app'
                         else coalesce(nullif((select auth.jwt()) ->> 'role', ''), 'database') end;
  v_old     jsonb := to_jsonb(old);
  v_new     jsonb := to_jsonb(new);
  v_changes jsonb := '{}'::jsonb;
  v_col     text;
  v_entity  text := case tg_table_name when 'pooja_types' then 'pooja_type' when 'poojas' then 'pooja'
                                       when 'kits' then 'kit' when 'kit_tiers' then 'kit_tier'
                                       else 'store_setting' end;
begin
  foreach v_col in array tg_argv loop
    if (v_old -> v_col) is distinct from (v_new -> v_col) then
      v_changes := v_changes || jsonb_build_object(v_col, jsonb_build_object('old', v_old -> v_col, 'new', v_new -> v_col));
    end if;
  end loop;
  if v_changes = '{}'::jsonb then
    return null;
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, details)
  values (v_actor,
          v_entity || case when not v_changes ? 'is_active' then '.updated'
                           when (v_new ->> 'is_active')::boolean then '.activated' else '.deactivated' end,
          tg_table_name, new.id,
          -- A2: strip only the absent top-level keys; changes keeps {old, new} even when one side is null
          jsonb_strip_nulls(jsonb_build_object('source', v_source, 'slug', v_new ->> 'slug', 'kit_id', v_new ->> 'kit_id'))
            || jsonb_build_object('changes', v_changes));
  return null;
end $$;
create trigger store_settings_audit after update on public.store_settings
  for each row execute function private.audit_kit_change('kit_discount_warn_bp');
create trigger pooja_types_audit after update of is_active on public.pooja_types
  for each row execute function private.audit_kit_change('is_active');
create trigger poojas_audit after update of is_active on public.poojas
  for each row execute function private.audit_kit_change('is_active');
create trigger kits_audit after update of is_active, default_tier_id, popular_tier_id, pooja_id on public.kits
  for each row execute function private.audit_kit_change('is_active', 'default_tier_id', 'popular_tier_id', 'pooja_id');
create trigger kit_tiers_audit after update of is_active on public.kit_tiers
  for each row execute function private.audit_kit_change('is_active');

-- ===== 6. writes: tier details + price + recipe in one call; tier activation =====
-- Lock order everywhere: kits row → kit_tiers row → product_variants (FOR SHARE, id order). Direct kits updates
-- (PostgREST) lock the kits row first too, so a kit activation and a tier change always serialise.
create function public.save_kit_tier(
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
  perform 1 from public.product_variants v where v.id = any (v_ids) order by v.id for share;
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

-- Activating a tier makes it the kit's default when the kit has none. Deactivating the default tier hands
-- "shown first" to the first other active tier (display order); when none is left, an active kit is deactivated
-- in the same transaction (audited by the kits trigger). The UI warns before either happens (Part B §10.5).
create function public.set_kit_tier_active(p_tier_id uuid, p_active boolean, p_expected_updated_at timestamptz)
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
  select * into v_kit from public.kits k where k.id = v_t.kit_id for no key update;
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

-- ===== 7. admin reads (store_admin only: 0 rows / null otherwise) =====
create function public.admin_kits(p_q text default null, p_active boolean default null, p_pooja_id uuid default null,
                                  p_without_pooja boolean default false, p_limit integer default 25,
                                  p_offset integer default 0)
returns table (kit_id uuid, slug text, name text, name_ta text, pooja_id uuid, pooja_name text, is_active boolean,
               image_path text, tier_count integer, active_tier_count integer, min_price_paise bigint,
               max_price_paise bigint, default_tier_name text, default_stock_status public.stock_status,
               attention_count integer, updated_at timestamptz, total_count bigint)
language sql stable security definer set search_path = '' as $$
  with params as (
    select private.admin_search_like(p_q) as q,
           least(greatest(coalesce(p_limit, 25), 1), 100) as lim,
           least(greatest(coalesce(p_offset, 0), 0), 10000) as off
  ), k as (
    select k.*, po.name as pooja_name
    from public.kits k left join public.poojas po on po.id = k.pooja_id cross join params x
    where (select public.has_role('store_admin'))
      and (p_active is null or k.is_active = p_active)
      and (p_pooja_id is null or k.pooja_id = p_pooja_id)
      and (not coalesce(p_without_pooja, false) or k.pooja_id is null)
      and (x.q is null or k.name ilike '%' || x.q || '%' escape '\' or k.name_ta ilike '%' || x.q || '%' escape '\'
           or k.slug ilike '%' || x.q || '%' escape '\')
  ), q as (
    select qq.*, t.kit_id, t.is_active as t_active
    from private.kit_tier_quotes(array(select t.id from public.kit_tiers t where t.kit_id in (select k.id from k))) qq
    join public.kit_tiers t on t.id = qq.tier_id
  )
  select k.id, k.slug, k.name, k.name_ta, k.pooja_id, k.pooja_name, k.is_active, k.image_path::text,
         (select count(*) from q where q.kit_id = k.id)::integer,
         (select count(*) from q where q.kit_id = k.id and q.t_active)::integer,
         (select min(q.price_paise) from q where q.kit_id = k.id and q.included_count > 0),
         (select max(q.price_paise) from q where q.kit_id = k.id and q.included_count > 0),
         dt.name, dq.stock_status,
         (select count(*) from q where q.kit_id = k.id and q.price_check <> 'ok')::integer,
         k.updated_at, count(*) over ()
  from k
  left join public.kit_tiers dt on dt.id = k.default_tier_id
  left join q dq on dq.tier_id = k.default_tier_id
  order by lower(k.name), k.id
  limit (select lim from params) offset (select off from params)
$$;

create function public.admin_kit_tiers(p_kit_id uuid)
returns table (tier_id uuid, slug text, name text, name_ta text, description text, sort_order integer,
               is_active boolean, is_default boolean, is_popular boolean, pricing_mode text, fixed_price_paise bigint,
               discount_type text, discount_value bigint, included_count integer, optional_count integer,
               items_total_paise bigint, mrp_total_paise bigint, price_paise bigint, saving_paise bigint,
               discount_bp integer, price_check text, available_kits integer, limiting_sku text,
               stock_status public.stock_status, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id, t.slug, t.name, t.name_ta, t.description, t.sort_order, t.is_active,
         t.id is not distinct from k.default_tier_id, t.id is not distinct from k.popular_tier_id, t.pricing_mode,
         t.fixed_price_paise,
         t.discount_type, t.discount_value, q.included_count, q.optional_count, q.items_total_paise,
         q.mrp_total_paise, q.price_paise, q.saving_paise, q.discount_bp, q.price_check, q.available_kits,
         lim.sku, q.stock_status, t.updated_at
  from public.kits k
  join public.kit_tiers t on t.kit_id = k.id
  join private.kit_tier_quotes(array(select t2.id from public.kit_tiers t2 where t2.kit_id = p_kit_id)) q
    on q.tier_id = t.id
  left join lateral (   -- the included item that limits availability (first in line order on a tie)
    select v.sku from public.kit_tier_components c
    join public.product_variants v on v.id = c.variant_id
    join public.products p on p.id = v.product_id
    join public.inventory_levels il on il.variant_id = v.id
    where c.tier_id = t.id and c.role = 'included'
    order by case when v.is_active and p.is_active then greatest(il.on_hand - il.reserved, 0) / c.quantity else -1 end,
             c.sort_order, c.id
    limit 1) lim on true
  where k.id = p_kit_id and (select public.has_role('store_admin'))
  order by t.sort_order, t.name, t.id
$$;

create function public.admin_kit_tier_lines(p_tier_id uuid)
returns table (component_id uuid, variant_id uuid, sku text, variant_label text, product_id uuid, product_name text,
               product_name_ta text, role text, quantity integer, sort_order integer, price_paise bigint,
               mrp_paise bigint, line_total_paise bigint, share_paise bigint, on_hand integer, reserved integer,
               available integer, low_stock_threshold integer, line_status public.stock_status,
               variant_is_active boolean, product_is_active boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, v.id, v.sku, v.label, p.id, p.name, p.name_ta, c.role, c.quantity, c.sort_order, v.price_paise,
         v.mrp_paise, v.price_paise * c.quantity, a.share_paise, il.on_hand, il.reserved, il.on_hand - il.reserved,
         v.low_stock_threshold,
         (array['in_stock', 'low_stock', 'out_of_stock']::public.stock_status[])[
           private.kit_line_rank(v.is_active and p.is_active, il.on_hand - il.reserved, v.low_stock_threshold, c.quantity) + 1],
         v.is_active, p.is_active
  from public.kit_tier_components c
  join public.product_variants v on v.id = c.variant_id
  join public.products p on p.id = v.product_id
  join public.inventory_levels il on il.variant_id = v.id
  left join private.kit_tier_allocation(p_tier_id) a on a.component_id = c.id
  where c.tier_id = p_tier_id and (select public.has_role('store_admin'))
  order by c.sort_order, c.id
$$;

-- live price check for unsaved values: same core as everything else, writes nothing
create function public.admin_kit_tier_preview(p_tier_id uuid, p_pricing_mode text, p_fixed_price_paise bigint,
                                              p_discount_type text, p_discount_value bigint, p_lines jsonb)
returns table (included_count integer, optional_count integer, items_total_paise bigint, mrp_total_paise bigint,
               price_paise bigint, saving_paise bigint, discount_bp integer, price_check text,
               available_kits integer, stock_status public.stock_status)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_bad uuid[];
begin
  if not (select public.has_role('store_admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform private.kit_check_pricing(p_pricing_mode, p_fixed_price_paise, p_discount_type, p_discount_value);
  select array_agg(distinct l.variant_id) into v_bad
  from private.kit_parse_lines(p_lines) l left join public.product_variants v on v.id = l.variant_id
  where v.id is null;
  if v_bad is not null then
    raise exception 'VARIANT_UNAVAILABLE' using errcode = 'P0001',
      detail = jsonb_build_object('variant_ids', v_bad)::text;
  end if;
  return query
    select q.included_count, q.optional_count, q.items_total_paise, q.mrp_total_paise, q.price_paise,
           q.saving_paise, q.discount_bp, q.price_check, q.available_kits, q.stock_status
    from private.kit_tier_quotes(array[p_tier_id], jsonb_build_object(
           'pricing_mode', p_pricing_mode, 'fixed_price_paise', p_fixed_price_paise,
           'discount_type', p_discount_type, 'discount_value', p_discount_value, 'lines', p_lines)) q;
end $$;

-- tiers needing attention (status ≠ ok; tiers without an included item are not listed)
create function public.admin_kit_price_check(p_status text default null, p_limit integer default 25,
                                             p_offset integer default 0)
returns table (kit_id uuid, kit_name text, kit_is_active boolean, tier_id uuid, tier_name text,
               tier_is_active boolean, pricing_mode text, price_paise bigint, items_total_paise bigint,
               mrp_total_paise bigint, discount_bp integer, price_check text, limit_bp integer, total_count bigint)
language sql stable security definer set search_path = '' as $$
  select k.id, k.name, k.is_active, t.id, t.name, t.is_active, t.pricing_mode, q.price_paise, q.items_total_paise,
         q.mrp_total_paise, q.discount_bp, q.price_check,
         (select s.kit_discount_warn_bp from public.store_settings s limit 1), count(*) over ()
  from private.kit_tier_quotes(array(select t2.id from public.kit_tiers t2)) q
  join public.kit_tiers t on t.id = q.tier_id
  join public.kits k on k.id = t.kit_id
  where (select public.has_role('store_admin'))
    and q.price_check <> 'ok'
    and (p_status is null or q.price_check = p_status)
  order by (k.is_active and t.is_active) desc,
           array_position(array['above_mrp_total', 'above_items_total', 'discount_over_limit'], q.price_check),
           lower(k.name), t.sort_order, t.id
  limit least(greatest(coalesce(p_limit, 25), 1), 100)
  offset least(greatest(coalesce(p_offset, 0), 0), 10000)
$$;

-- "used in kits" warning for the 03a product/variant screens and the 03b bulk price preview
create function public.admin_kit_usage(p_variant_ids uuid[])
returns table (variant_id uuid, kit_id uuid, kit_name text, kit_is_active boolean, tier_id uuid, tier_name text,
               tier_is_active boolean, role text, pricing_mode text)
language sql stable security definer set search_path = '' as $$
  select c.variant_id, k.id, k.name, k.is_active, t.id, t.name, t.is_active, c.role, t.pricing_mode
  from public.kit_tier_components c
  join public.kit_tiers t on t.id = c.tier_id
  join public.kits k on k.id = t.kit_id
  where (select public.has_role('store_admin')) and c.variant_id = any (p_variant_ids)
  order by lower(k.name), k.id, t.sort_order, t.id, c.variant_id, c.role
$$;

-- recipe item search (any variant, inactive included), price and staff status; ≤ 20 rows, exact SKU first
create function public.admin_kit_variant_search(p_q text, p_limit integer default 10)
returns table (variant_id uuid, sku text, label text, label_ta text, product_id uuid, product_name text,
               product_name_ta text, price_paise bigint, mrp_paise bigint, variant_is_active boolean,
               product_is_active boolean, stock_status public.stock_status)
language sql stable security definer set search_path = '' as $$
  with x as (select private.admin_search_like(p_q) as q, upper(btrim(coalesce(p_q, ''))) as exact_sku)
  select v.id, v.sku, v.label, v.label_ta, p.id, p.name, p.name_ta, v.price_paise, v.mrp_paise, v.is_active,
         p.is_active,
         (array['in_stock', 'low_stock', 'out_of_stock']::public.stock_status[])[
           private.stock_rank(il.on_hand, il.reserved, v.low_stock_threshold) + 1]
  from public.product_variants v
  join public.products p on p.id = v.product_id
  join public.inventory_levels il on il.variant_id = v.id
  cross join x
  where (select public.has_role('store_admin')) and x.q is not null
    and (v.sku like upper(x.q) || '%' escape '\' or p.name ilike '%' || x.q || '%' escape '\'
         or p.name_ta ilike '%' || x.q || '%' escape '\')
  order by (v.sku = x.exact_sku) desc, lower(p.name), v.sort_order, v.id
  limit least(greatest(coalesce(p_limit, 10), 1), 20)
$$;

-- ===== 8. public reads (anon, authenticated, service_role); never a stock number or staff id =====
create function private.kit_lines_json(p_tier_id uuid, p_role text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'product_name', p.name, 'product_name_ta', p.name_ta,
           'product_slug', case when public.product_visible(p.id) and v.is_active then p.slug end,
           'variant_label', v.label, 'variant_label_ta', v.label_ta,
           'sku', case when public.product_visible(p.id) and v.is_active then v.sku end,
           'quantity', c.quantity,
           'price_paise', case when public.product_visible(p.id) and v.is_active then v.price_paise end,
           'image_path', (select i.storage_path::text from public.product_images i
                          where i.product_id = p.id and i.is_active and v.is_active and public.product_visible(p.id)
                          order by i.sort_order, i.id limit 1),   -- A2: same visibility as slug, SKU, price (AC-24)
           'stock_status', (array['in_stock', 'low_stock', 'out_of_stock'])[
             private.kit_line_rank(v.is_active and p.is_active, il.on_hand - il.reserved, v.low_stock_threshold,
                                   c.quantity) + 1])
         order by c.sort_order, c.id), '[]'::jsonb)
  from public.kit_tier_components c
  join public.product_variants v on v.id = c.variant_id
  join public.products p on p.id = v.product_id
  join public.inventory_levels il on il.variant_id = v.id
  where c.tier_id = p_tier_id and c.role = p_role
$$;

create function public.catalogue_offerings()
returns table (has_kits boolean, has_poojas boolean)
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.kits k where k.is_active), exists (select 1 from public.poojas p where p.is_active)
$$;

create function public.catalogue_pooja_types()
returns table (slug text, name text, name_ta text, pooja_count bigint)
language sql stable security definer set search_path = '' as $$
  select t.slug, t.name, t.name_ta, count(*)
  from public.pooja_types t join public.poojas p on p.pooja_type_id = t.id and p.is_active
  where t.is_active
  group by t.id, t.slug, t.name, t.name_ta, t.sort_order
  order by t.sort_order, t.name
$$;

create function public.catalogue_poojas(p_type_slug text default null, p_limit integer default 24,
                                        p_offset integer default 0)
returns table (slug text, name text, name_ta text, type_slug text, type_name text, image_path text,
               kit_count bigint, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_limit is null or p_limit not between 1 and 48 or p_offset is null or p_offset not between 0 and 10000 then
    raise exception 'INVALID_PAGE' using errcode = '22023';
  end if;
  return query
  select p.slug, p.name, p.name_ta, t.slug, t.name, p.image_path::text,
         (select count(*) from public.kits k where k.pooja_id = p.id and k.is_active), count(*) over ()
  from public.poojas p
  left join public.pooja_types t on t.id = p.pooja_type_id and t.is_active
  where p.is_active and (p_type_slug is null or t.slug = p_type_slug)
  order by p.sort_order, p.name, p.id
  limit p_limit offset p_offset;
end $$;

-- card price = lowest price among in-stock tiers (all active tiers when none is in stock); status = best tier status
create function public.catalogue_kits(p_pooja_slug text default null, p_limit integer default 24,
                                      p_offset integer default 0)
returns table (slug text, name text, name_ta text, pooja_slug text, pooja_name text, image_path text,
               tier_count integer, price_paise bigint, price_varies boolean,
               stock_status public.stock_status, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_limit is null or p_limit not between 1 and 48 or p_offset is null or p_offset not between 0 and 10000 then
    raise exception 'INVALID_PAGE' using errcode = '22023';
  end if;
  return query
  with k as (
    select k.id, k.slug, k.name, k.name_ta, k.image_path, k.sort_order, po.slug as pslug, po.name as pname
    from public.kits k left join public.poojas po on po.id = k.pooja_id and po.is_active
    where k.is_active and (p_pooja_slug is null or po.slug = p_pooja_slug)
  ), t as (
    select t.id, t.kit_id from public.kit_tiers t join k on k.id = t.kit_id where t.is_active
  ), a as (
    select t.kit_id, count(*)::integer as n,
           coalesce(min(q.price_paise) filter (where q.stock_status <> 'out_of_stock'), min(q.price_paise)) as price,
           max(q.price_paise) > coalesce(min(q.price_paise) filter (where q.stock_status <> 'out_of_stock'),
                                         min(q.price_paise)) as varies, min(q.stock_status) as best  -- enum order: in, low, out
    from private.kit_tier_quotes(array(select t.id from t)) q join t on t.id = q.tier_id
    group by t.kit_id
  )
  select k.slug, k.name, k.name_ta, k.pslug, k.pname, k.image_path::text, a.n, a.price, a.varies, a.best,
         count(*) over ()
  from k join a on a.kit_id = k.id
  order by (a.best = 'out_of_stock'), k.sort_order, k.name, k.id
  limit p_limit offset p_offset;
end $$;

create function public.catalogue_kit(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', k.slug, 'name', k.name, 'name_ta', k.name_ta, 'description', k.description,
    'image_path', k.image_path,
    'pooja', (select jsonb_build_object('slug', po.slug, 'name', po.name, 'name_ta', po.name_ta)
              from public.poojas po where po.id = k.pooja_id and po.is_active),
    'tiers', (select jsonb_agg(jsonb_build_object(
                       'slug', t.slug, 'name', t.name, 'name_ta', t.name_ta, 'description', t.description,
                       'is_default', t.id is not distinct from k.default_tier_id, 'is_popular', t.id is not distinct from k.popular_tier_id,
                       'price_paise', q.price_paise, 'items_total_paise', q.items_total_paise,
                       'saving_paise', q.saving_paise, 'stock_status', q.stock_status,
                       'included', private.kit_lines_json(t.id, 'included'),
                       'optional', private.kit_lines_json(t.id, 'optional'))
                     order by t.sort_order, t.name, t.id)
              from public.kit_tiers t
              join private.kit_tier_quotes(array(select t2.id from public.kit_tiers t2
                                                 where t2.kit_id = k.id and t2.is_active)) q on q.tier_id = t.id
              where t.kit_id = k.id and t.is_active))
  from public.kits k
  where k.slug = p_slug and k.is_active
$$;

create function public.catalogue_pooja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', p.slug, 'name', p.name, 'name_ta', p.name_ta, 'description', p.description, 'image_path', p.image_path,
    'type', (select jsonb_build_object('slug', t.slug, 'name', t.name, 'name_ta', t.name_ta)
             from public.pooja_types t where t.id = p.pooja_type_id and t.is_active),
    'kits', (select coalesce(jsonb_agg(to_jsonb(c) - 'total_count' - 'pooja_slug' - 'pooja_name' - 'o' order by c.o), '[]'::jsonb)
             from public.catalogue_kits(p.slug, 48, 0) with ordinality as c(slug, name, name_ta, pooja_slug,
                  pooja_name, image_path, tier_count, price_paise, price_varies, stock_status, total_count, o)))
  from public.poojas p
  where p.slug = p_slug and p.is_active
$$;

-- ===== 9. privileges (explicit; anon nothing on tables) =====
revoke all on table public.store_settings, public.pooja_types, public.poojas, public.kits, public.kit_tiers,
  public.kit_tier_components from public, anon, authenticated, service_role;
grant select, update on public.store_settings to authenticated, service_role;
grant select, insert, update on public.pooja_types, public.poojas, public.kits to authenticated, service_role;
grant select on public.kit_tiers, public.kit_tier_components to authenticated, service_role;

revoke all on function
  public.save_kit_tier(uuid, uuid, timestamptz, text, text, text, text, integer, boolean, text, bigint, text, bigint, jsonb),
  public.set_kit_tier_active(uuid, boolean, timestamptz),
  public.admin_kits(text, boolean, uuid, boolean, integer, integer),
  public.admin_kit_tiers(uuid),
  public.admin_kit_tier_lines(uuid),
  public.admin_kit_tier_preview(uuid, text, bigint, text, bigint, jsonb),
  public.admin_kit_price_check(text, integer, integer),
  public.admin_kit_usage(uuid[]),
  public.admin_kit_variant_search(text, integer),
  public.catalogue_offerings(),
  public.catalogue_pooja_types(),
  public.catalogue_poojas(text, integer, integer),
  public.catalogue_kits(text, integer, integer),
  public.catalogue_kit(text),
  public.catalogue_pooja(text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.save_kit_tier(uuid, uuid, timestamptz, text, text, text, text, integer, boolean, text, bigint, text, bigint, jsonb),
  public.set_kit_tier_active(uuid, boolean, timestamptz),
  public.admin_kits(text, boolean, uuid, boolean, integer, integer),
  public.admin_kit_tiers(uuid),
  public.admin_kit_tier_lines(uuid),
  public.admin_kit_tier_preview(uuid, text, bigint, text, bigint, jsonb),
  public.admin_kit_price_check(text, integer, integer),
  public.admin_kit_usage(uuid[]),
  public.admin_kit_variant_search(text, integer)
  to authenticated;
grant execute on function
  public.catalogue_offerings(), public.catalogue_pooja_types(), public.catalogue_poojas(text, integer, integer),
  public.catalogue_kits(text, integer, integer), public.catalogue_kit(text), public.catalogue_pooja(text)
  to anon, authenticated, service_role;
revoke all on function private.kit_image_guard(), private.kit_price(text, bigint, text, bigint, bigint),
  private.kit_price_check(bigint, bigint, bigint, integer, integer),
  private.kit_line_rank(boolean, integer, integer, integer),
  private.kit_check_pricing(text, bigint, text, bigint), private.kit_parse_lines(jsonb),
  private.kit_tier_quotes(uuid[], jsonb), private.kit_tier_allocation(uuid), private.kit_tiers_guard(),
  private.kits_guard(), private.audit_kit_change(), private.kit_lines_json(uuid, text)
  from public, anon, authenticated, service_role;

-- ===== 10. RLS: raw tables store_admin only (other signed-in users 0 rows; anon has no grant) =====
alter table public.store_settings      enable row level security;
alter table public.pooja_types         enable row level security;
alter table public.poojas              enable row level security;
alter table public.kits                enable row level security;
alter table public.kit_tiers           enable row level security;
alter table public.kit_tier_components enable row level security;

create policy store_settings_select_admin on public.store_settings for select to authenticated
  using ((select public.has_role('store_admin')));
create policy store_settings_update_admin on public.store_settings for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));
create policy pooja_types_select_admin on public.pooja_types for select to authenticated
  using ((select public.has_role('store_admin')));
create policy pooja_types_insert_admin on public.pooja_types for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy pooja_types_update_admin on public.pooja_types for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));
create policy poojas_select_admin on public.poojas for select to authenticated
  using ((select public.has_role('store_admin')));
create policy poojas_insert_admin on public.poojas for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy poojas_update_admin on public.poojas for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));
create policy kits_select_admin on public.kits for select to authenticated
  using ((select public.has_role('store_admin')));
create policy kits_insert_admin on public.kits for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy kits_update_admin on public.kits for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));
create policy kit_tiers_select_admin on public.kit_tiers for select to authenticated
  using ((select public.has_role('store_admin')));
create policy kit_tier_components_select_admin on public.kit_tier_components for select to authenticated
  using ((select public.has_role('store_admin')));
-- no insert/update/delete policies on kit_tiers / kit_tier_components: only save_kit_tier and set_kit_tier_active write
