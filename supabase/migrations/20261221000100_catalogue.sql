-- 02-catalogue-inventory · catalogue: categories, products, product_variants, product_images
create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

-- image path: committed placeholder SVG, or an object in Storage bucket product-images
create domain public.catalogue_image_path as text
  check (value ~ '^(fixtures/[a-z0-9-]{1,60}\.svg|(products|categories)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z0-9-]{1,80}\.(webp|png|jpg|jpeg|avif))$');

-- row metadata for admin-editable tables: updated_at/updated_by always server-set;
-- created_at forced for API callers (seeds as postgres may set it, for deterministic "newest")
create function public.set_row_meta() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_by := (select auth.uid());
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if (select auth.uid()) is not null then new.created_at := now(); end if;
  else
    new.created_at := old.created_at;
  end if;
  return new;
end $$;

-- specifications: ordered list of {label, value} strings
create function public.is_spec_list(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) <> 'array' then false
    when jsonb_array_length(p) > 20 then false
    else not exists (
      select 1 from jsonb_array_elements(p) e
      where case when jsonb_typeof(e) <> 'object' then true
                 else not (e ?& array['label','value'])
                   or (select count(*) from jsonb_object_keys(e)) <> 2
                   or jsonb_typeof(e -> 'label') <> 'string'
                   or jsonb_typeof(e -> 'value') <> 'string'
                   or char_length(btrim(e ->> 'label')) not between 1 and 40
                   or char_length(btrim(e ->> 'value')) not between 1 and 120 end)
  end
$$;

create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  parent_id   uuid references public.categories(id) on delete restrict,
  slug        text not null unique check (char_length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  name_ta     text check (name_ta is null or char_length(btrim(name_ta)) between 1 and 80),
  image_path  public.catalogue_image_path,
  sort_order  integer not null default 0,
  is_active   boolean not null default false,
  updated_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint categories_not_own_parent check (parent_id is null or parent_id <> id)
);
create index categories_parent_idx on public.categories (parent_id);
create trigger categories_row_meta before insert or update on public.categories
  for each row execute function public.set_row_meta();

-- at most 2 levels: a child's parent must be top-level, and a category with children cannot get a parent
create function private.categories_check_depth() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.parent_id is not null and (
       exists (select 1 from public.categories c where c.id = new.parent_id and c.parent_id is not null)
       or exists (select 1 from public.categories c where c.parent_id = new.id)) then
    raise exception 'CATEGORY_DEPTH' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger categories_depth before insert or update of parent_id on public.categories
  for each row execute function private.categories_check_depth();

create table public.products (
  id             uuid primary key default gen_random_uuid(),
  category_id    uuid not null references public.categories(id) on delete restrict,
  slug           text not null unique check (char_length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name           text not null check (char_length(btrim(name)) between 1 and 120),
  name_ta        text check (name_ta is null or char_length(btrim(name_ta)) between 1 and 120),
  description    text check (description is null or char_length(description) <= 5000),
  specifications jsonb not null default '[]'::jsonb check (public.is_spec_list(specifications)),
  sort_order     integer not null default 0,
  is_active      boolean not null default false,
  updated_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create trigger products_row_meta before insert or update on public.products
  for each row execute function public.set_row_meta();

create table public.product_variants (
  id                  uuid primary key default gen_random_uuid(),
  product_id          uuid not null references public.products(id) on delete restrict,
  sku                 text not null unique check (sku ~ '^[A-Z0-9][A-Z0-9-]{1,39}$'),
  label               text not null check (char_length(btrim(label)) between 1 and 60),
  label_ta            text check (label_ta is null or char_length(btrim(label_ta)) between 1 and 60),
  price_paise         bigint not null check (price_paise > 0 and price_paise <= 100000000),
  mrp_paise           bigint not null,
  weight_grams        integer check (weight_grams is null or weight_grams between 1 and 1000000),
  low_stock_threshold integer not null default 5 check (low_stock_threshold between 0 and 100000),
  sort_order          integer not null default 0,
  is_active           boolean not null default false,
  updated_by          uuid references public.profiles(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint product_variants_price_le_mrp check (mrp_paise >= price_paise)
);
create index product_variants_product_idx on public.product_variants (product_id, sort_order);
create index product_variants_sku_prefix_idx on public.product_variants (sku text_pattern_ops);
create trigger product_variants_row_meta before insert or update on public.product_variants
  for each row execute function public.set_row_meta();

create table public.product_images (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references public.products(id) on delete cascade,
  storage_path public.catalogue_image_path not null,
  alt_text     text not null check (char_length(btrim(alt_text)) between 3 and 200),
  width        integer not null check (width between 1 and 10000),
  height       integer not null check (height between 1 and 10000),
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  updated_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index product_images_product_idx on public.product_images (product_id, sort_order);
create trigger product_images_row_meta before insert or update on public.product_images
  for each row execute function public.set_row_meta();

-- visibility helpers (used by RLS and read functions)
create function public.category_visible(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.categories c
                 left join public.categories pc on pc.id = c.parent_id
                 where c.id = p_id and c.is_active and (c.parent_id is null or pc.is_active))
$$;
create function public.product_visible(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.products p
                 where p.id = p_id and p.is_active and public.category_visible(p.category_id)
                   and exists (select 1 from public.product_variants v
                               where v.product_id = p.id and v.is_active))
$$;
create function public.is_catalogue_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_role('store_admin') or public.has_role('inventory_operator')
$$;

-- ===== privileges =====
revoke all on public.categories, public.products, public.product_variants, public.product_images
  from anon, authenticated;
grant select on public.categories, public.products, public.product_variants, public.product_images
  to anon, authenticated;
grant insert, update on public.categories, public.products, public.product_variants, public.product_images
  to authenticated;
grant delete on public.product_images to authenticated;
revoke delete, truncate on public.categories, public.products, public.product_variants from service_role;

revoke execute on function public.category_visible(uuid), public.product_visible(uuid),
  public.is_catalogue_staff(), public.set_row_meta() from public, anon, authenticated;
grant execute on function public.category_visible(uuid), public.product_visible(uuid) to anon, authenticated;
grant execute on function public.is_catalogue_staff() to authenticated;
revoke execute on function private.categories_check_depth() from public, anon, authenticated, service_role;

-- ===== RLS (has_role is not executable by anon, so anon policies never call it) =====
alter table public.categories       enable row level security;
alter table public.products         enable row level security;
alter table public.product_variants enable row level security;
alter table public.product_images   enable row level security;

create policy categories_select_anon on public.categories for select to anon
  using (public.category_visible(id));
create policy categories_select_auth on public.categories for select to authenticated
  using (public.category_visible(id) or (select public.is_catalogue_staff()));
create policy categories_insert_admin on public.categories for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy categories_update_admin on public.categories for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));

create policy products_select_anon on public.products for select to anon
  using (public.product_visible(id));
create policy products_select_auth on public.products for select to authenticated
  using (public.product_visible(id) or (select public.is_catalogue_staff()));
create policy products_insert_admin on public.products for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy products_update_admin on public.products for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));

create policy product_variants_select_anon on public.product_variants for select to anon
  using (is_active and public.product_visible(product_id));
create policy product_variants_select_auth on public.product_variants for select to authenticated
  using ((is_active and public.product_visible(product_id)) or (select public.is_catalogue_staff()));
create policy product_variants_insert_admin on public.product_variants for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy product_variants_update_admin on public.product_variants for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));

create policy product_images_select_anon on public.product_images for select to anon
  using (is_active and public.product_visible(product_id));
create policy product_images_select_auth on public.product_images for select to authenticated
  using ((is_active and public.product_visible(product_id)) or (select public.is_catalogue_staff()));
create policy product_images_insert_admin on public.product_images for insert to authenticated
  with check ((select public.has_role('store_admin')));
create policy product_images_update_admin on public.product_images for update to authenticated
  using ((select public.has_role('store_admin'))) with check ((select public.has_role('store_admin')));
create policy product_images_delete_admin on public.product_images for delete to authenticated
  using ((select public.has_role('store_admin')));
