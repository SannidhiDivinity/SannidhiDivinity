-- Volume seed (02-catalogue-inventory, spec §6.2, AC-30/AC-31). EPHEMERAL STACKS ONLY: loaded by
-- scripts/seed-volume.ts (refuses any host but 127.0.0.1/localhost), which the perf suite runs and times
-- (tests/fixtures/perf.ts). Never listed in supabase/config.toml sql_paths; never run on dev, staging or prod.
-- Deterministic (setseed 0.42): 8 top-level + 16 sub-categories, 2 500 products x 2 variants = 5 000 variants
-- (`vol-` slugs, `VOL-` SKUs), names built from a word list so trigram search is realistic, one fixture SVG
-- image per product. Stock is set-based: one update of inventory_levels under the sannidhi.stock_write flag
-- with a matching `receive` ledger row per variant (stock_ledger_drift() stays empty); ~10 % of variants out of
-- stock, ~10 % low. Plain SQL (runs through `pg`). Runs as postgres. Ends with analyze.

begin;

select setseed(0.42);

-- ===== categories: 8 top-level, 2 sub-categories each =====
insert into public.categories (id, parent_id, slug, name, image_path, sort_order, is_active)
select gen_random_uuid(), null, 'vol-' || t.slug, 'Volume ' || t.name, t.img, 1000 + t.n * 10, true
from (values
  (1, 'lamps', 'Lamps', 'fixtures/lamp.svg'),
  (2, 'idols', 'Idols', 'fixtures/idol.svg'),
  (3, 'utensils', 'Utensils', 'fixtures/bowl.svg'),
  (4, 'samagri', 'Samagri', 'fixtures/kumkum.svg'),
  (5, 'incense', 'Incense', 'fixtures/incense.svg'),
  (6, 'books', 'Books', 'fixtures/book.svg'),
  (7, 'flowers', 'Flowers', 'fixtures/flower.svg'),
  (8, 'gifts', 'Gifts', 'fixtures/gift.svg')
) as t(n, slug, name, img);

insert into public.categories (id, parent_id, slug, name, image_path, sort_order, is_active)
select gen_random_uuid(), top.id, top.slug || '-' || s.slug, top.name || ' ' || s.name, top.image_path, s.n * 10, true
from public.categories top
cross join (values (1, 'classic', 'Classic'), (2, 'festive', 'Festive')) as s(n, slug, name)
where top.slug like 'vol-%' and top.parent_id is null;

-- ===== products: 2 500, spread over the 24 vol- categories =====
create temporary table vol_words (kind text, n integer, word text) on commit drop;
insert into vol_words (kind, n, word)
select 'adj', row_number() over (), w from unnest(array[
  'Antique', 'Polished', 'Handmade', 'Traditional', 'Classic', 'Premium', 'Temple', 'Festive',
  'Carved', 'Golden', 'Engraved', 'Heritage', 'Royal', 'Village', 'Ornate', 'Chettinad'
]) as w
union all
select 'mat', row_number() over (), w from unnest(array[
  'Brass', 'Copper', 'Silver', 'Marble', 'Wooden', 'Panchaloha', 'Sandalwood', 'Terracotta',
  'Crystal', 'Bronze', 'Pewter', 'Rosewood'
]) as w
union all
select 'item', row_number() over (), w from unnest(array[
  'Kuthu Vilakku', 'Agal Diya', 'Kamakshi Deepam', 'Ganesha Idol', 'Lakshmi Murti', 'Panchapatra',
  'Aarti Plate', 'Pooja Bell', 'Kalasam', 'Incense Stand', 'Kumkum Box', 'Camphor Holder',
  'Thambalam', 'Sambrani Stand', 'Abhishekam Vessel', 'Pooja Thali', 'Shankha', 'Nandi Idol',
  'Mandapam', 'Garland Hook', 'Murugan Vel', 'Tulsi Planter', 'Uruli Bowl', 'Hanging Lamp'
]) as w;

create temporary table vol_products on commit drop as
with cats as (
  select c.id, c.slug, row_number() over (order by c.slug) - 1 as k
  from public.categories c where c.slug like 'vol-%'
), gen as (
  select g.n,
         1 + floor(random() * 16)::int as a,
         1 + floor(random() * 12)::int as m,
         1 + floor(random() * 24)::int as i
  from generate_series(1, 2500) as g(n)
)
select gen_random_uuid() as id, g.n, cats.id as category_id,
       adj.word || ' ' || mat.word || ' ' || item.word as name
from gen g
join cats on cats.k = g.n % 24
join vol_words adj on adj.kind = 'adj' and adj.n = g.a
join vol_words mat on mat.kind = 'mat' and mat.n = g.m
join vol_words item on item.kind = 'item' and item.n = g.i;

insert into public.products (id, category_id, slug, name, description, specifications, sort_order, is_active, created_at)
select p.id, p.category_id,
       'vol-' || lpad(p.n::text, 5, '0') || '-' || trim(both '-' from regexp_replace(lower(p.name), '[^a-z0-9]+', '-', 'g')),
       p.name,
       'Volume test product ' || p.n || ': ' || p.name || '.',
       jsonb_build_array(jsonb_build_object('label', 'Material', 'value', split_part(p.name, ' ', 2))),
       p.n, true,
       timestamptz '2026-01-01 00:00:00+05:30' + make_interval(mins => p.n)
from vol_products p;

-- ===== variants: 2 per product (Small / Large), price ₹20 – ₹5,000 =====
create temporary table vol_variants on commit drop as
select gen_random_uuid() as id, p.id as product_id, p.n, s.k,
       s.label,
       (2000 + floor(random() * 248000)::bigint) * s.k as price_paise
from vol_products p
cross join (values (1, 'Small'), (2, 'Large')) as s(k, label);

insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, sort_order, is_active)
select v.id, v.product_id, 'VOL-' || lpad(v.n::text, 5, '0') || '-' || case v.k when 1 then 'S' else 'L' end,
       v.label, v.price_paise,
       case when v.n % 3 = 0 then v.price_paise else v.price_paise + (v.price_paise * (5 + v.n % 25)) / 100 end,
       v.k * 10, true
from vol_variants v;

-- ===== images: one committed placeholder SVG per product =====
insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order, is_active)
select p.id,
       (array['fixtures/lamp.svg', 'fixtures/diya.svg', 'fixtures/idol.svg', 'fixtures/bowl.svg',
              'fixtures/bell.svg', 'fixtures/incense.svg', 'fixtures/book.svg', 'fixtures/flower.svg',
              'fixtures/gift.svg', 'fixtures/kumkum.svg', 'fixtures/camphor.svg', 'fixtures/wick.svg',
              'fixtures/lotus.svg', 'fixtures/ghee.svg', 'fixtures/turmeric.svg'])[1 + p.n % 15],
       p.name, 800, 800, 0, true
from vol_products p;

-- ===== stock: one set-based receive with matching ledger rows =====
-- variant number rn (1..5000): rn % 10 = 0 → out of stock (no receive), rn % 10 = 1 → low (1..5), else 10..200.
select set_config('sannidhi.stock_write', 'on', true);

with qty as (
  select v.id as variant_id,
         case when r.rn % 10 = 1 then 1 + floor(random() * 5)::int
              else 10 + floor(random() * 191)::int end as quantity
  from vol_variants v
  join (select id, row_number() over (order by n, k) as rn from vol_variants) r on r.id = v.id
  where r.rn % 10 <> 0
), upd as (
  update public.inventory_levels il set on_hand = il.on_hand + q.quantity
  from qty q
  where il.variant_id = q.variant_id
  returning il.variant_id, q.quantity, il.on_hand, il.reserved
)
insert into public.stock_movements (variant_id, movement_type, quantity, on_hand_delta, reserved_delta,
                                    on_hand_after, reserved_after, reason, reference, idempotency_key)
select u.variant_id, 'receive', u.quantity, u.quantity, 0, u.on_hand, u.reserved,
       'volume seed', 'seed:volume-v1', 'seed-volume-v1-' || u.variant_id
from upd u;

select set_config('sannidhi.stock_write', 'off', true);

commit;

analyze;
