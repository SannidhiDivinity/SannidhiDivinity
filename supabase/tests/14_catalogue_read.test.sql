-- 02 step 5 · AC-1 rail, AC-2 new arrivals, AC-3 scope + count, AC-4 filters + facet counts, AC-5 sorts with
-- out-of-stock last and stable paging (walk every page, each id once), AC-12 visibility, AC-13 stock status
-- boundaries (0 / = threshold / threshold + 1, reserved), C8 'newest'. Own rows only (`tst-p14-`), every list
-- scoped to own categories, so the fixture catalogue may or may not be loaded.
--
-- Own tree:  tst-p14-first (top, sort 899, empty) · tst-p14-top (top, sort 900, "P14 Top")
--            · tst-p14-top-b (top, sort 900, "P14 Top B") · tst-p14-sub (child of top) · tst-p14-sub-off (inactive child)
--            · tst-p14-off (inactive top) › tst-p14-off-sub (active child of an inactive parent)
begin;
create extension if not exists pgtap with schema extensions;
select plan(63);

-- ===== helpers (rolled back with the file) =====
create function tests.p14_v(p_product text, p_sku text, p_price bigint, p_mrp bigint, p_sort int, p_active boolean,
                            p_on_hand int, p_reserved int default 0, p_threshold int default 5) returns uuid
language plpgsql as $$
declare v uuid;
begin
  insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise, sort_order, is_active, low_stock_threshold)
  select p.id, p_sku, initcap(lower(p_sku)), p_price, p_mrp, p_sort, p_active, p_threshold
    from public.products p where p.slug = 'tst-p14-' || p_product
  returning id into v;
  if p_on_hand > 0 then
    perform private.receive_stock_core(v, p_on_hand, 'p14 setup', null, null);
  end if;
  if p_reserved > 0 then
    perform public.reserve_stock(jsonb_build_array(jsonb_build_object('variant_id', v, 'quantity', p_reserved)), 'test:p14-setup');
  end if;
  return v;
end $$;

-- slugs (without the tst-p14- prefix) in the order catalogue_products returns them
create function tests.p14_list(p_cat text, p_sort text default 'popular', p_limit int default 48, p_offset int default 0,
                               p_min bigint default null, p_max bigint default null, p_in_stock boolean default false,
                               p_q text default null)
returns text[] language sql as $$
  select coalesce(array_agg(replace(r.slug, 'tst-p14-', '') order by r.ord), '{}')
  from public.catalogue_products(p_category_slug => 'tst-p14-' || p_cat, p_q => p_q, p_min_price_paise => p_min,
                                 p_max_price_paise => p_max, p_in_stock_only => p_in_stock, p_sort => p_sort,
                                 p_limit => p_limit, p_offset => p_offset) with ordinality as r(
    product_id, slug, name, name_ta, category_slug, category_name, price_paise, mrp_paise, variant_count, stock_status,
    image_path, image_alt, image_width, image_height, total_count, ord)
$$;

-- every page of size p_size, concatenated
create function tests.p14_walk(p_cat text, p_sort text, p_size int) returns text[] language sql as $$
  select coalesce(array_agg(x order by o, i), '{}')
  from generate_series(0, 45, p_size) o, unnest(tests.p14_list(p_cat, p_sort, p_size, o)) with ordinality as u(x, i)
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ===== own rows =====
insert into public.categories (slug, name, sort_order, is_active) values
  ('tst-p14-first', 'P14 Z First', 899, true),
  ('tst-p14-top', 'P14 Top', 900, true),
  ('tst-p14-top-b', 'P14 Top B', 900, true),
  ('tst-p14-off', 'P14 Off', 900, false);
insert into public.categories (parent_id, slug, name, sort_order, is_active)
select c.id, s.slug, s.name, 0, s.active from public.categories c,
  (values ('tst-p14-top', 'tst-p14-sub', 'P14 Sub', true), ('tst-p14-top', 'tst-p14-sub-off', 'P14 Sub Off', false),
          ('tst-p14-off', 'tst-p14-off-sub', 'P14 Off Sub', true)) as s(parent, slug, name, active)
where c.slug = s.parent;

insert into public.products (category_id, slug, name, sort_order, is_active, created_at, specifications)
select c.id, 'tst-p14-' || p.slug, p.name, p.sort_order, p.active, p.created_at::timestamptz, p.specs::jsonb
from (values
  ('alpha',   'P14 Alpha',   'top',     1, true,  '2020-01-08', '[]'),
  ('bravo',   'P14 Bravo',   'top',     1, true,  '2020-01-09', '[]'),
  ('charlie', 'P14 Charlie', 'sub',     2, true,  '2020-01-05', '[]'),
  ('delta',   'P14 Delta',   'top',     2, true,  '2020-01-06', '[{"label":"Material","value":"Brass"},{"label":"Height","value":"6 inch"}]'),
  ('echo',    'P14 Echo',    'sub',     3, true,  '2020-01-07', '[]'),
  ('foxtrot', 'P14 Foxtrot', 'top',     3, true,  '2020-01-03', '[]'),
  ('golf',    'P14 Golf',    'top',     0, true,  '2020-01-02', '[]'),
  ('hotel',   'P14 Hotel',   'top',     0, true,  '2020-01-01', '[]'),
  ('india',   'P14 India',   'top',     0, false, '2020-01-10', '[]'),
  ('juliet',  'P14 Juliet',  'top',     0, true,  '2020-01-10', '[]'),
  ('kilo',    'P14 Kilo',    'sub-off', 0, true,  '2020-01-10', '[]'),
  ('lima',    'P14 Lima',    'off-sub', 0, true,  '2020-01-10', '[]'),
  ('mike',    'P14 Mike',    'top-b',   0, true,  '2020-01-10', '[]')
) as p(slug, name, cat, sort_order, active, created_at, specs)
join public.categories c on c.slug = 'tst-p14-' || p.cat;

select tests.p14_v('alpha',   'TST-P14-A',  10000, 12000, 0, true,  20);
select tests.p14_v('bravo',   'TST-P14-B',   5000,  5000, 0, true,   0);
select tests.p14_v('charlie', 'TST-P14-C1', 20000, 20000, 0, true,   5);          -- available = threshold → low
select tests.p14_v('charlie', 'TST-P14-C2', 21000, 21000, 1, true,   0);          -- out of stock
select tests.p14_v('delta',   'TST-P14-D1', 15000, 18000, 1, true,   0);          -- cheapest, out of stock
select tests.p14_v('delta',   'TST-P14-D2', 40000, 40000, 0, true,  50);
select tests.p14_v('delta',   'TST-P14-D3',   100,   100, 2, false, 50);          -- inactive: ignored everywhere
select tests.p14_v('echo',    'TST-P14-E',   7500,  9000, 0, true,  50);
select tests.p14_v('foxtrot', 'TST-P14-F',  60000, 60000, 0, true,   2, 2);       -- all reserved → out of stock
select tests.p14_v('golf',    'TST-P14-G',   2500,  2500, 0, true,   6);          -- threshold + 1 → in stock
select tests.p14_v('hotel',   'TST-P14-H',  10000, 10000, 0, true,  30);
select tests.p14_v('india',   'TST-P14-I',      1,     1, 0, true,   5);
select tests.p14_v('juliet',  'TST-P14-J',      1,     1, 0, false,  5);
select tests.p14_v('kilo',    'TST-P14-K',      1,     1, 0, true,   5);
select tests.p14_v('lima',    'TST-P14-L',      1,     1, 0, true,   5);
select tests.p14_v('mike',    'TST-P14-M',   3000,  3000, 0, true,   9);

insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order, is_active)
select p.id, i.path, i.alt, 800, 600, i.sort_order, i.active
from (values ('fixtures/tst-p14-a0.svg', 'Alpha hidden', 0, false),
             ('fixtures/tst-p14-a1.svg', 'Alpha front', 1, true),
             ('fixtures/tst-p14-a2.svg', 'Alpha side', 2, true)) as i(path, alt, sort_order, active),
     public.products p where p.slug = 'tst-p14-alpha';

-- ===== AC-1 rail / facet =====
select is((select array_agg(slug || ':' || product_count) from public.catalogue_category_counts() where slug like 'tst-p14-%'),
  array['tst-p14-first:0', 'tst-p14-top:8', 'tst-p14-top-b:1', 'tst-p14-sub:2'],
  'AC-1 visible categories only, top-level first by sort_order then name, counts rolled up (children included)');
select is((select array_agg(slug) from public.catalogue_category_counts() where slug like 'tst-p14-%' and parent_id is not null),
  array['tst-p14-sub'], 'AC-1 inactive sub-categories and children of an inactive parent never appear');
select is((select array_agg(slug || ':' || product_count) from public.catalogue_category_counts(p_min_price_paise => 7500, p_max_price_paise => 15000)
            where slug like 'tst-p14-%'),
  array['tst-p14-first:0', 'tst-p14-top:4', 'tst-p14-top-b:0', 'tst-p14-sub:1'],
  'AC-4 facet counts respect the price filter (inclusive bounds)');
select is((select array_agg(slug || ':' || product_count) from public.catalogue_category_counts(p_in_stock_only => true)
            where slug like 'tst-p14-%'),
  array['tst-p14-first:0', 'tst-p14-top:6', 'tst-p14-top-b:1', 'tst-p14-sub:2'],
  'AC-4 facet counts respect "in stock only" (low stock counts as in stock)');

-- ===== AC-3 scope and count =====
select is((select distinct total_count from public.catalogue_products(p_category_slug => 'tst-p14-top')), 8::bigint,
  'AC-3 a top-level category lists its own and its sub-categories'' visible products (total 8)');
select is(tests.p14_list('sub'), array['charlie', 'echo'], 'AC-3 a sub-category lists only its own products');
select is(tests.p14_list('top-b'), array['mike'], 'AC-3 another top-level category is separate');
select is(tests.p14_list('first'), '{}'::text[], 'AC-3 an empty visible category returns no rows (and no error)');
select is((select price_paise || '/' || mrp_paise || '/' || variant_count from public.catalogue_products(p_category_slug => 'tst-p14-top')
            where slug = 'tst-p14-delta'),
  '15000/18000/2', 'FR-3 listing price = lowest active variant price (any stock), MRP of that variant, active variant count');
select is((select price_paise || '/' || variant_count from public.catalogue_products(p_category_slug => 'tst-p14-top')
            where slug = 'tst-p14-charlie'),
  '20000/2', 'FR-3 charlie: lowest price 20000 over 2 active variants');
select is((select category_slug || '|' || category_name from public.catalogue_products(p_category_slug => 'tst-p14-top')
            where slug = 'tst-p14-echo'),
  'tst-p14-sub|P14 Sub', 'AC-3 each row names its own (sub-)category');
select is((select image_path || '|' || image_alt || '|' || image_width || 'x' || image_height
             from public.catalogue_products(p_category_slug => 'tst-p14-top') where slug = 'tst-p14-alpha'),
  'fixtures/tst-p14-a1.svg|Alpha front|800x600', 'AC-2 the card image is the first active image by sort order');
select is((select image_path from public.catalogue_products(p_category_slug => 'tst-p14-top') where slug = 'tst-p14-golf'),
  null::text, 'C13 a product without images has a null card image');

-- ===== AC-13 status rule =====
select is((select array_agg(replace(slug, 'tst-p14-', '') || ':' || stock_status order by slug)
             from public.catalogue_products(p_category_slug => 'tst-p14-top')),
  array['alpha:in_stock', 'bravo:out_of_stock', 'charlie:low_stock', 'delta:in_stock', 'echo:in_stock',
        'foxtrot:out_of_stock', 'golf:in_stock', 'hotel:in_stock'],
  'AC-13 product status = best active variant: 0 → out, = threshold → low, threshold+1 → in, all reserved → out');
select is((select array_agg(v ->> 'sku' || ':' || (v ->> 'stock_status')) from jsonb_array_elements(public.catalogue_product('tst-p14-charlie') -> 'variants') v),
  array['TST-P14-C1:low_stock', 'TST-P14-C2:out_of_stock'], 'AC-13 per-variant status on the product page');

-- ===== AC-5 sorts (out of stock always last; ties on sort_order, name, id) =====
select is(tests.p14_list('top', 'popular'), array['golf', 'hotel', 'alpha', 'charlie', 'delta', 'echo', 'bravo', 'foxtrot'],
  'AC-5 popular: sort_order, then name; out of stock last');
select is(tests.p14_list('top', 'price_asc'), array['golf', 'echo', 'hotel', 'alpha', 'delta', 'charlie', 'bravo', 'foxtrot'],
  'AC-5 price_asc on the listing price; equal prices fall back to sort_order; out of stock last');
select is(tests.p14_list('top', 'price_desc'), array['charlie', 'delta', 'hotel', 'alpha', 'echo', 'golf', 'foxtrot', 'bravo'],
  'AC-5 price_desc; out of stock last (also price-descending among themselves)');
select is(tests.p14_list('top', 'newest'), array['alpha', 'echo', 'delta', 'charlie', 'golf', 'hotel', 'bravo', 'foxtrot'],
  'AC-5/C8 newest: created_at descending, the newest product is out of stock so it comes last');
select is(tests.p14_list('top', 'newest', 3), array['alpha', 'echo', 'delta'], 'AC-2/C8 "New arrivals" = newest with a limit');
select is(tests.p14_walk('top', 'popular', 3), tests.p14_list('top', 'popular'), 'AC-5 popular: walking pages of 3 returns every product once, in order');
select is(tests.p14_walk('top', 'price_asc', 3), tests.p14_list('top', 'price_asc'), 'AC-5 price_asc: page walk returns every product once');
select is(tests.p14_walk('top', 'price_desc', 3), tests.p14_list('top', 'price_desc'), 'AC-5 price_desc: page walk returns every product once');
select is(tests.p14_walk('top', 'newest', 3), tests.p14_list('top', 'newest'), 'AC-5 newest: page walk returns every product once');
select is(tests.p14_walk('top', 'popular', 5), tests.p14_list('top', 'popular'), 'AC-5 page walk with a page size that does not divide the total');
select is(tests.p14_list('top', 'popular', 3, 9), '{}'::text[], 'C5 a page past the last returns no rows (no error)');
select is((select distinct total_count from public.catalogue_products(p_category_slug => 'tst-p14-top', p_limit => 3, p_offset => 6)),
  8::bigint, 'AC-3 total_count is the full match count on every page');

-- ===== AC-4 filters =====
select is(tests.p14_list('top', p_min => 7500, p_max => 15000), array['hotel', 'alpha', 'delta', 'echo'],
  'AC-4 price range on the listing price, bounds inclusive');
select is((select distinct total_count from public.catalogue_products(p_category_slug => 'tst-p14-top', p_min_price_paise => 7500, p_max_price_paise => 15000)),
  4::bigint, 'AC-4 total_count follows the filters');
select is(tests.p14_list('top', p_in_stock => true), array['golf', 'hotel', 'alpha', 'charlie', 'delta', 'echo'],
  'AC-4/FR-5 in stock only hides out-of-stock products and keeps low stock');
select is(tests.p14_list('top', p_min => 5000, p_max => 10000, p_in_stock => true), array['hotel', 'alpha', 'echo'],
  'AC-4 filters combine (price + in stock)');
select is(tests.p14_list('top', p_min => 60000), array['foxtrot'], 'AC-4 a min price alone; out-of-stock products stay without the stock filter');
select is(tests.p14_list('top', p_max => 2499), '{}'::text[], 'AC-4 a max below every price returns nothing');

-- ===== price range =====
select is((select min_price_paise || '-' || max_price_paise from public.catalogue_price_range('tst-p14-top')), '2500-60000',
  'AC-4 price range of a top-level category includes its sub-categories');
select is((select min_price_paise || '-' || max_price_paise from public.catalogue_price_range('tst-p14-sub')), '7500-20000',
  'AC-4 price range of a sub-category');
select is((select min_price_paise from public.catalogue_price_range('tst-p14-first')), null::bigint,
  'AC-4 price range of an empty category is null');

-- ===== AC-7 / AC-12 visibility =====
select throws_ok($$ select * from public.catalogue_products(p_category_slug => 'tst-p14-nope') $$,
  'P0001', 'CATEGORY_NOT_FOUND', 'AC-7 an unknown category slug → CATEGORY_NOT_FOUND');
select throws_ok($$ select * from public.catalogue_products(p_category_slug => 'tst-p14-off') $$,
  'P0001', 'CATEGORY_NOT_FOUND', 'AC-7 an inactive category → CATEGORY_NOT_FOUND');
select throws_ok($$ select * from public.catalogue_products(p_category_slug => 'tst-p14-off-sub') $$,
  'P0001', 'CATEGORY_NOT_FOUND', 'AC-7 a sub-category of an inactive parent → CATEGORY_NOT_FOUND');
select throws_ok($$ select * from public.catalogue_products(p_category_slug => 'tst-p14-sub-off') $$,
  'P0001', 'CATEGORY_NOT_FOUND', 'AC-7 an inactive sub-category → CATEGORY_NOT_FOUND');
select is(public.catalogue_product('tst-p14-india'), null::jsonb, 'AC-12 an inactive product → null');
select is(public.catalogue_product('tst-p14-juliet'), null::jsonb, 'AC-12 a product with no active variant → null');
select is(public.catalogue_product('tst-p14-kilo'), null::jsonb, 'AC-12 a product in an inactive sub-category → null');
select is(public.catalogue_product('tst-p14-lima'), null::jsonb, 'AC-12 a product under an inactive parent category → null');
select is(public.catalogue_product('tst-p14-nope'), null::jsonb, 'AC-12 an unknown slug → null');
select is((select count(*)::int from generate_series(0, 9984, 48) o,
                   lateral public.catalogue_products(p_limit => 48, p_offset => o) r
            where r.slug in ('tst-p14-india', 'tst-p14-juliet', 'tst-p14-kilo', 'tst-p14-lima')), 0,
  'FR-2 invisible products never appear in the unscoped listing');

-- ===== AC-10 product document =====
select is((select array_agg(k order by k) from jsonb_object_keys(public.catalogue_product('tst-p14-delta')) k),
  array['category', 'description', 'id', 'images', 'name', 'name_ta', 'parent_category', 'slug', 'specifications', 'variants'],
  'AC-10 product document keys');
select is((select array_agg(v ->> 'sku' || ':' || (v ->> 'price_paise') || ':' || (v ->> 'stock_status'))
             from jsonb_array_elements(public.catalogue_product('tst-p14-delta') -> 'variants') v),
  array['TST-P14-D2:40000:in_stock', 'TST-P14-D1:15000:out_of_stock'],
  'AC-10 active variants only, in sort order, with price and status');
select is(public.catalogue_product('tst-p14-delta') -> 'specifications',
  '[{"label":"Material","value":"Brass"},{"label":"Height","value":"6 inch"}]'::jsonb, 'AC-10 specifications in stored order');
select is((select array_agg(i ->> 'path' || '|' || (i ->> 'alt') || '|' || (i ->> 'width') || 'x' || (i ->> 'height'))
             from jsonb_array_elements(public.catalogue_product('tst-p14-alpha') -> 'images') i),
  array['fixtures/tst-p14-a1.svg|Alpha front|800x600', 'fixtures/tst-p14-a2.svg|Alpha side|800x600'],
  'AC-10 gallery = active images in sort order with alt and size');
select is(public.catalogue_product('tst-p14-golf') -> 'images', '[]'::jsonb, 'C13 a product without images has an empty gallery');
select is(public.catalogue_product('tst-p14-echo') #>> '{parent_category,slug}', 'tst-p14-top', 'AC-10 breadcrumb data: parent category');
select is(public.catalogue_product('tst-p14-delta') -> 'parent_category', 'null'::jsonb, 'AC-10 a top-level product has no parent category');
select is(public.catalogue_product('tst-p14-delta') #>> '{category,slug}', 'tst-p14-top', 'AC-10 breadcrumb data: category');
select ok(public.catalogue_product('tst-p14-foxtrot')::text !~ '"(on_hand|reserved|available|low_stock_threshold)"',
  'AC-13 the product document carries no stock numbers');

-- ===== argument guards =====
select throws_ok($$ select * from public.catalogue_products(p_sort => 'featured') $$, '22023', null, 'C8 sort ''featured'' is rejected (22023)');
select throws_ok($$ select * from public.catalogue_products(p_sort => null) $$, '22023', null, 'AC-15 a null sort is rejected');
select throws_ok($$ select * from public.catalogue_products(p_limit => 0) $$, '22023', null, 'AC-15 limit 0 is rejected');
select throws_ok($$ select * from public.catalogue_products(p_limit => 49) $$, '22023', null, 'AC-15 limit 49 is rejected');
select lives_ok($$ select * from public.catalogue_products(p_limit => 48) $$, 'AC-15 limit 48 is accepted');
select throws_ok($$ select * from public.catalogue_products(p_offset => -1) $$, '22023', null, 'AC-15 a negative offset is rejected');
select throws_ok($$ select * from public.catalogue_products(p_offset => 10001) $$, '22023', null, 'AC-15 offset above 10000 is rejected');

-- ===== same answer for anon =====
select tests.as('anon');
select is(tests.p14_list('top', 'popular'), array['golf', 'hotel', 'alpha', 'charlie', 'delta', 'echo', 'bravo', 'foxtrot'],
  'FR-1 anon gets exactly the same listing');
select tests.as('postgres');

select * from finish();
rollback;
