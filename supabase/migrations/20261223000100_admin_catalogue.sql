-- 03a-admin-catalogue · activation rules, image guards, SKU lock, catalogue audit triggers,
-- admin product and stock lists, atomic image reorder.
-- No new tables, columns, enum values or stock functions. Explicit grants (decision 2026-12-22): every new
-- function is revoked from public, anon, authenticated, service_role before any grant.
-- Rollback (manual only): supabase/rollbacks/20261223000100_admin_catalogue.down.sql

-- ===== 1. new catalogue rows start inactive for app callers (AC-19) =====
create function private.catalogue_insert_inactive() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.is_active and (select auth.uid()) is not null then
    raise exception 'NEW_ROW_INACTIVE' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger categories_insert_inactive before insert on public.categories
  for each row execute function private.catalogue_insert_inactive();
create trigger products_insert_inactive before insert on public.products
  for each row execute function private.catalogue_insert_inactive();
create trigger product_variants_insert_inactive before insert on public.product_variants
  for each row execute function private.catalogue_insert_inactive();

-- ===== 2. a product needs an active variant to be activated (AC-8); applies to every caller =====
create function private.products_activation_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.product_variants v where v.product_id = new.id and v.is_active) then
    raise exception 'PRODUCT_NEEDS_ACTIVE_VARIANT' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger products_activation_guard before update of is_active on public.products
  for each row when (new.is_active and not old.is_active)
  execute function private.products_activation_guard();

-- ===== 3. image guard: path belongs to the product; ≤ 8 active images per product (AC-16, AC-18) =====
create function private.product_images_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.storage_path like 'products/%' and split_part(new.storage_path, '/', 2) <> new.product_id::text then
    raise exception 'IMAGE_PATH_MISMATCH' using errcode = 'P0001';
  end if;
  if new.is_active and (tg_op = 'INSERT' or not old.is_active or old.product_id <> new.product_id) then
    -- serialise concurrent attaches/reactivations for one product (FK only takes KEY SHARE, which does not conflict)
    perform 1 from public.products p where p.id = new.product_id for no key update;
    if (select count(*) from public.product_images i
        where i.product_id = new.product_id and i.is_active and i.id <> new.id) >= 8 then
      raise exception 'IMAGE_LIMIT' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger product_images_guard before insert or update of storage_path, product_id, is_active
  on public.product_images for each row execute function private.product_images_guard();

-- ===== 3b. category image path belongs to the category (AC-3, AC-40) =====
create function private.categories_image_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.image_path like 'categories/%' and split_part(new.image_path, '/', 2) <> new.id::text then
    raise exception 'IMAGE_PATH_MISMATCH' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger categories_image_guard before insert or update of image_path on public.categories
  for each row when (new.image_path is not null)
  execute function private.categories_image_guard();

-- ===== 3c. SKU locked once the variant has any stock movement (D9, AC-35); applies to every caller =====
create function private.product_variants_sku_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- no extra lock: a SKU change (unique column) locks the variant row FOR UPDATE before this trigger runs,
  -- and inserting a stock_movements row takes FOR KEY SHARE on the same row (FK), so they serialise
  if exists (select 1 from public.stock_movements m where m.variant_id = old.id) then
    raise exception 'SKU_LOCKED' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger product_variants_sku_lock before update of sku on public.product_variants
  for each row when (old.sku is distinct from new.sku)
  execute function private.product_variants_sku_lock();

-- ===== 4. catalogue audit (AC-10, AC-11, AC-13, AC-27); same source rule as 01 audit_staff_role_change =====
create function private.audit_catalogue_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor   uuid := (select auth.uid());
  v_source  text := case when v_actor is not null then 'app'
                         else coalesce(nullif((select auth.jwt()) ->> 'role', ''), 'database') end;
  v_changes jsonb := '{}'::jsonb;
  v_action  text;
  v_details jsonb;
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
create trigger product_variants_audit_insert after insert on public.product_variants
  for each row execute function private.audit_catalogue_change();
create trigger product_variants_audit_update after update of price_paise, mrp_paise, is_active on public.product_variants
  for each row when (old.price_paise is distinct from new.price_paise
                     or old.mrp_paise is distinct from new.mrp_paise
                     or old.is_active is distinct from new.is_active)
  execute function private.audit_catalogue_change();
create trigger products_audit_active after update of is_active on public.products
  for each row when (old.is_active is distinct from new.is_active)
  execute function private.audit_catalogue_change();
create trigger categories_audit_active after update of is_active on public.categories
  for each row when (old.is_active is distinct from new.is_active)
  execute function private.audit_catalogue_change();

-- ===== 5a. admin search term (AC-5, AC-39; C18): same length rule as 02 private.catalogue_matches =====
-- blank → null (no search); 1 or > 100 chars after trim → 22023; else LIKE-escaped. Not definer: touches no table.
create function private.admin_search_like(p_q text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v_q text := nullif(btrim(p_q), '');
begin
  if v_q is null then
    return null;
  end if;
  if char_length(v_q) not between 2 and 100 then
    raise exception 'INVALID_QUERY' using errcode = '22023';
  end if;
  return replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
end $$;

-- ===== 5. admin product list (AC-5, AC-26, AC-32, AC-36 list form; C6): definer, catalogue staff only, 0 rows otherwise =====
create function public.admin_products(p_q text default null, p_category_id uuid default null,
                                      p_active boolean default null, p_stock public.stock_status default null,
                                      p_limit integer default 25, p_offset integer default 0)
returns table (product_id uuid, product_slug text, product_name text, product_name_ta text,
               category_id uuid, category_name text, category_visible boolean, is_active boolean,
               variant_count integer, active_variant_count integer, out_of_stock_variant_count integer,
               min_price_paise bigint, max_price_paise bigint,
               stock_status public.stock_status, image_path text, updated_at timestamptz, total_count bigint)
language sql stable security definer set search_path = '' as $$
  with params as (
    select private.admin_search_like(p_q) as q,
           least(greatest(coalesce(p_limit, 25), 1), 100) as lim,
           least(greatest(coalesce(p_offset, 0), 0), 10000) as off
  ), v as (
    select pv.product_id, pv.is_active, pv.price_paise,
           case when il.on_hand - il.reserved <= 0 then 2
                when il.on_hand - il.reserved <= pv.low_stock_threshold then 1 else 0 end as rnk
    from public.product_variants pv
    join public.inventory_levels il on il.variant_id = pv.id
  ), agg as (
    select v.product_id, count(*)::int as vc, (count(*) filter (where v.is_active))::int as avc,
           (count(*) filter (where v.is_active and v.rnk = 2))::int as oosc,
           min(v.price_paise) filter (where v.is_active) as minp,
           max(v.price_paise) filter (where v.is_active) as maxp,
           coalesce(min(v.rnk) filter (where v.is_active), min(v.rnk)) as rnk
    from v group by v.product_id
  ), r as (
    select p.id, p.slug, p.name, p.name_ta, p.category_id, c.name as cname,
           (c.is_active and coalesce(pc.is_active, true)) as cvis, p.is_active,
           coalesce(a.vc, 0) as vc, coalesce(a.avc, 0) as avc, coalesce(a.oosc, 0) as oosc, a.minp, a.maxp,
           (case a.rnk when 0 then 'in_stock' when 1 then 'low_stock' when 2 then 'out_of_stock' end)::public.stock_status as st,
           (select i.storage_path::text from public.product_images i
             where i.product_id = p.id and i.is_active order by i.sort_order, i.id limit 1) as img,
           p.updated_at
    from public.products p
    join public.categories c on c.id = p.category_id
    left join public.categories pc on pc.id = c.parent_id
    left join agg a on a.product_id = p.id
    cross join params x
    where (select public.is_catalogue_staff())
      and (p_category_id is null or p.category_id = p_category_id or c.parent_id = p_category_id)
      and (p_active is null or p.is_active = p_active)
      and (x.q is null
           or p.name ilike '%' || x.q || '%' escape '\'
           or p.name_ta ilike '%' || x.q || '%' escape '\'
           or p.slug ilike '%' || x.q || '%' escape '\'
           or exists (select 1 from public.product_variants s
                      where s.product_id = p.id and s.sku like upper(x.q) || '%' escape '\'))
  )
  select r.id, r.slug, r.name, r.name_ta, r.category_id, r.cname, r.cvis, r.is_active, r.vc, r.avc, r.oosc,
         r.minp, r.maxp, r.st, r.img, r.updated_at, count(*) over ()
  from r
  where p_stock is null or r.st = p_stock
  order by lower(r.name), r.id
  limit (select lim from params) offset (select off from params)
$$;

-- ===== 6. admin stock list (AC-21, AC-26, AC-39; C9): definer, catalogue staff only, 0 rows otherwise =====
create function public.admin_stock_variants(p_q text default null, p_stock public.stock_status default null,
                                            p_limit integer default 25, p_offset integer default 0)
returns table (variant_id uuid, sku text, label text, label_ta text, variant_is_active boolean,
               product_id uuid, product_name text, product_name_ta text, product_is_active boolean,
               on_hand integer, reserved integer, available integer, low_stock_threshold integer,
               stock_status public.stock_status, total_count bigint)
language sql stable security definer set search_path = '' as $$
  with params as (
    select private.admin_search_like(p_q) as q,
           upper(btrim(coalesce(p_q, ''))) as exact_sku,
           least(greatest(coalesce(p_limit, 25), 1), 100) as lim,
           least(greatest(coalesce(p_offset, 0), 0), 10000) as off
  ), r as (
    select pv.id, pv.sku, pv.label, pv.label_ta, pv.is_active as v_active,
           p.id as pid, p.name, p.name_ta, p.is_active as p_active,
           il.on_hand, il.reserved, il.on_hand - il.reserved as avail, pv.low_stock_threshold as thr,
           case when il.on_hand - il.reserved <= 0 then 2
                when il.on_hand - il.reserved <= pv.low_stock_threshold then 1 else 0 end as rnk,
           (x.q is not null and pv.sku = x.exact_sku) as exact, pv.sort_order
    from public.product_variants pv
    join public.inventory_levels il on il.variant_id = pv.id
    join public.products p on p.id = pv.product_id
    cross join params x
    where (select public.is_catalogue_staff())
      and (x.q is null
           or pv.sku like upper(x.q) || '%' escape '\'
           or p.name ilike '%' || x.q || '%' escape '\'
           or p.name_ta ilike '%' || x.q || '%' escape '\')
  )
  select r.id, r.sku, r.label, r.label_ta, r.v_active, r.pid, r.name, r.name_ta, r.p_active,
         r.on_hand, r.reserved, r.avail, r.thr,
         (case r.rnk when 0 then 'in_stock' when 1 then 'low_stock' else 'out_of_stock' end)::public.stock_status,
         count(*) over ()
  from r
  where p_stock is null
     or r.rnk = case p_stock when 'in_stock' then 0 when 'low_stock' then 1 else 2 end
  order by r.exact desc, r.rnk desc, lower(r.name), r.sort_order, r.id
  limit (select lim from params) offset (select off from params)
$$;

-- ===== 7. atomic image reorder (AC-38; C8): security INVOKER, so RLS and the SA update policy still apply =====
create function public.reorder_product_images(p_product_id uuid, p_expected_ids uuid[], p_new_ids uuid[])
returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_current uuid[];
begin
  if not (select public.has_role('store_admin')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  -- same lock the image guard takes, so a concurrent attach or show and a reorder serialise
  perform 1 from public.products p where p.id = p_product_id for no key update;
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

-- ===== privileges =====
revoke all on function public.admin_products(text, uuid, boolean, public.stock_status, integer, integer),
  public.admin_stock_variants(text, public.stock_status, integer, integer),
  public.reorder_product_images(uuid, uuid[], uuid[])
  from public, anon, authenticated, service_role;
grant execute on function public.admin_products(text, uuid, boolean, public.stock_status, integer, integer),
  public.admin_stock_variants(text, public.stock_status, integer, integer),
  public.reorder_product_images(uuid, uuid[], uuid[])
  to authenticated;
revoke all on function private.catalogue_insert_inactive(), private.products_activation_guard(),
  private.product_images_guard(), private.categories_image_guard(), private.product_variants_sku_lock(),
  private.audit_catalogue_change(), private.admin_search_like(text)
  from public, anon, authenticated, service_role;
-- trigger functions: no grant (EXECUTE is checked at CREATE TRIGGER, not when the trigger fires);
-- admin_search_like: no grant (called only inside the two definer functions, which run as its owner)
-- tables: no privilege change (02 + 20261222000100 matrix stands; 19_api_grants rows unchanged)
