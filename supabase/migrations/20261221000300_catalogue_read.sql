-- 02-catalogue-inventory · search indexes and public read functions
create extension if not exists pg_trgm with schema extensions;

create index products_name_trgm_idx    on public.products using gin (name extensions.gin_trgm_ops);
create index products_name_ta_trgm_idx on public.products using gin (name_ta extensions.gin_trgm_ops);
create index products_listing_idx      on public.products (category_id, sort_order, name) where is_active;
create index products_created_idx      on public.products (created_at desc) where is_active;
create index product_variants_active_price_idx on public.product_variants (product_id, price_paise) where is_active;

-- matching products with listing price, MRP, best stock rank and relevance (ignores category filter)
create function private.catalogue_matches(p_q text, p_min bigint, p_max bigint, p_in_stock_only boolean)
returns table (product_id uuid, category_id uuid, price_paise bigint, mrp_paise bigint,
               variant_count integer, status_rank integer, relevance real)
language plpgsql stable set search_path = ''
set pg_trgm.word_similarity_threshold = 0.4
as $$
#variable_conflict use_column
declare
  v_q    text := nullif(btrim(p_q), '');
  v_like text;
begin
  if v_q is not null then
    if char_length(v_q) not between 2 and 100 then  -- C6
      raise exception 'INVALID_QUERY' using errcode = '22023';
    end if;
    v_like := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  end if;
  return query
  with vis_cat as (
    select c.id from public.categories c
    left join public.categories pc on pc.id = c.parent_id
    where c.is_active and (c.parent_id is null or pc.is_active)
  ), hits as (
    select p.id from public.products p
    where p.is_active
      and p.category_id in (select vc.id from vis_cat vc)
      and (v_q is null
           or p.name ilike '%' || v_like || '%'
           or p.name_ta ilike '%' || v_like || '%'
           or v_q operator(extensions.<%) p.name
           or v_q operator(extensions.<%) p.name_ta
           or exists (select 1 from public.product_variants sv
                      where sv.product_id = p.id and sv.is_active and sv.sku like upper(v_like) || '%'))
  ), agg as (
    select v.product_id as pid,
           min(v.price_paise) as price,
           (array_agg(v.mrp_paise order by v.price_paise, v.sort_order, v.id))[1] as mrp,
           count(*)::integer as n,
           min(private.stock_rank(il.on_hand, il.reserved, v.low_stock_threshold)) as srank
    from public.product_variants v
    join public.inventory_levels il on il.variant_id = v.id
    where v.is_active and v.product_id in (select h.id from hits h)
    group by v.product_id
  )
  select a.pid, p.category_id, a.price, a.mrp, a.n, a.srank,
         case when v_q is null then 0::real
              else greatest(case when p.name ilike v_like || '%' then 1::real else 0::real end,
                            extensions.word_similarity(v_q, p.name),
                            coalesce(extensions.word_similarity(v_q, p.name_ta), 0::real)) end
  from agg a
  join public.products p on p.id = a.pid
  where (p_min is null or a.price >= p_min)
    and (p_max is null or a.price <= p_max)
    and (not coalesce(p_in_stock_only, false) or a.srank < 2);
end $$;

-- listing / search / new arrivals: one page plus the total count
create function public.catalogue_products(
  p_category_slug   text    default null,
  p_q               text    default null,
  p_min_price_paise bigint  default null,
  p_max_price_paise bigint  default null,
  p_in_stock_only   boolean default false,
  p_sort            text    default 'popular',
  p_limit           integer default 24,
  p_offset          integer default 0)
returns table (product_id uuid, slug text, name text, name_ta text, category_slug text, category_name text,
               price_paise bigint, mrp_paise bigint, variant_count integer, stock_status public.stock_status,
               image_path text, image_alt text, image_width integer, image_height integer, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_cat uuid;
begin
  if p_sort is null or p_sort not in ('popular','price_asc','price_desc','newest','relevance') then
    raise exception 'INVALID_SORT' using errcode = '22023';
  end if;
  if p_limit is null or p_limit not between 1 and 48 or p_offset is null or p_offset not between 0 and 10000 then
    raise exception 'INVALID_PAGE' using errcode = '22023';
  end if;
  if p_category_slug is not null then
    select c.id into v_cat from public.categories c
    where c.slug = p_category_slug and public.category_visible(c.id);
    if v_cat is null then
      raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;
  return query
  with page as (
    select m.product_id as pid, p.slug as pslug, p.name as pname, p.name_ta as pname_ta,
           c.slug as cslug, c.name as cname, m.price_paise as price, m.mrp_paise as mrp,
           m.variant_count as n, m.status_rank as srank,
           count(*) over () as total,
           row_number() over (order by
             (m.status_rank = 2),
             case when p_sort = 'price_asc'  then m.price_paise end asc,
             case when p_sort = 'price_desc' then m.price_paise end desc,
             case when p_sort = 'newest'     then p.created_at end desc,
             case when p_sort = 'relevance'  then m.relevance end desc,
             p.sort_order, p.name, p.id) as rn
    from private.catalogue_matches(p_q, p_min_price_paise, p_max_price_paise, p_in_stock_only) m
    join public.products p on p.id = m.product_id
    join public.categories c on c.id = m.category_id
    where v_cat is null or c.id = v_cat or c.parent_id = v_cat
    order by rn
    limit p_limit offset p_offset
  )
  select pg.pid, pg.pslug, pg.pname, pg.pname_ta, pg.cslug, pg.cname, pg.price, pg.mrp, pg.n,
         (array['in_stock','low_stock','out_of_stock']::public.stock_status[])[pg.srank + 1],
         img.storage_path::text, img.alt_text, img.width, img.height, pg.total
  from page pg
  left join lateral (select i.storage_path, i.alt_text, i.width, i.height
                     from public.product_images i
                     where i.product_id = pg.pid and i.is_active
                     order by i.sort_order, i.id limit 1) img on true
  order by pg.rn;
end $$;

-- category facet + home rail: every visible category with a rolled-up count (children included)
create function public.catalogue_category_counts(
  p_q text default null, p_min_price_paise bigint default null,
  p_max_price_paise bigint default null, p_in_stock_only boolean default false)
returns table (category_id uuid, parent_id uuid, slug text, name text, name_ta text,
               image_path text, sort_order integer, product_count bigint)
language sql stable security definer set search_path = '' as $$
  with vis as (
    select c.* from public.categories c
    left join public.categories pc on pc.id = c.parent_id
    where c.is_active and (c.parent_id is null or pc.is_active)
  ), m as (
    select * from private.catalogue_matches(p_q, p_min_price_paise, p_max_price_paise, p_in_stock_only)
  )
  select v.id, v.parent_id, v.slug, v.name, v.name_ta, v.image_path::text, v.sort_order,
         (select count(*) from m join vis vc on vc.id = m.category_id
          where vc.id = v.id or vc.parent_id = v.id)
  from vis v
  order by v.parent_id nulls first, v.sort_order, v.name
$$;

-- price slider bounds for the current category / query
create function public.catalogue_price_range(p_category_slug text default null, p_q text default null)
returns table (min_price_paise bigint, max_price_paise bigint)
language sql stable security definer set search_path = '' as $$
  select min(m.price_paise), max(m.price_paise)
  from private.catalogue_matches(p_q, null, null, false) m
  join public.categories c on c.id = m.category_id
  where p_category_slug is null
     or c.slug = p_category_slug
     or c.parent_id = (select c2.id from public.categories c2 where c2.slug = p_category_slug)
$$;

-- product page: one JSON document, or null when not visible
create function public.catalogue_product(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'slug', p.slug, 'name', p.name, 'name_ta', p.name_ta,
    'description', p.description, 'specifications', p.specifications,
    'category', jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name),
    'parent_category', (select jsonb_build_object('id', pc.id, 'slug', pc.slug, 'name', pc.name)
                        from public.categories pc where pc.id = c.parent_id),
    'images', coalesce((select jsonb_agg(jsonb_build_object('path', i.storage_path, 'alt', i.alt_text,
                                                            'width', i.width, 'height', i.height)
                                         order by i.sort_order, i.id)
                        from public.product_images i
                        where i.product_id = p.id and i.is_active), '[]'::jsonb),
    'variants', (select jsonb_agg(jsonb_build_object(
                          'id', v.id, 'sku', v.sku, 'label', v.label, 'label_ta', v.label_ta,
                          'price_paise', v.price_paise, 'mrp_paise', v.mrp_paise, 'weight_grams', v.weight_grams,
                          'stock_status', (array['in_stock','low_stock','out_of_stock'])
                                          [private.stock_rank(il.on_hand, il.reserved, v.low_stock_threshold) + 1])
                        order by v.sort_order, v.price_paise, v.id)
                 from public.product_variants v
                 join public.inventory_levels il on il.variant_id = v.id
                 where v.product_id = p.id and v.is_active))
  from public.products p
  join public.categories c on c.id = p.category_id
  where p.slug = p_slug and public.product_visible(p.id)
$$;

-- ===== privileges =====
revoke execute on function
  public.catalogue_products(text, text, bigint, bigint, boolean, text, integer, integer),
  public.catalogue_category_counts(text, bigint, bigint, boolean),
  public.catalogue_price_range(text, text),
  public.catalogue_product(text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.catalogue_products(text, text, bigint, bigint, boolean, text, integer, integer),
  public.catalogue_category_counts(text, bigint, bigint, boolean),
  public.catalogue_price_range(text, text),
  public.catalogue_product(text)
  to anon, authenticated, service_role;
revoke execute on all functions in schema private from public, anon, authenticated, service_role;
