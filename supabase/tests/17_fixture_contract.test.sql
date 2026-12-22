-- 02 step 7 · AC-29 fixture catalogue contract (spec §6.1 + C11/C13). Literals mirror tests/fixtures/catalogue.ts;
-- change both together. Reads only the rows supabase/seed.sql loads (CI db job: `psql -f supabase/seed.sql`
-- before `npm run test:db`); rows whose slug starts with `tst-` belong to tests and are ignored.
begin;
create extension if not exists pgtap with schema extensions;
select plan(49);

create function tests.p17_slugs(p_q text default null, p_cat text default null, p_sort text default 'popular',
                                p_limit int default 48, p_offset int default 0)
returns text[] language sql as $$
  select coalesce(array_agg(r.slug order by r.ord), '{}')
  from public.catalogue_products(p_category_slug => p_cat, p_q => p_q, p_sort => p_sort, p_limit => p_limit, p_offset => p_offset)
       with ordinality as r(product_id, slug, name, name_ta, category_slug, category_name, price_paise, mrp_paise, variant_count,
                            stock_status, image_path, image_alt, image_width, image_height, total_count, ord)
  where r.slug not like 'tst-%'
$$;
create function tests.p17_status(p_slug text) returns text language sql as $$
  select (select r.stock_status::text from generate_series(0, 480, 48) o,
                 lateral public.catalogue_products(p_limit => 48, p_offset => o) r where r.slug = p_slug limit 1)
$$;
create function tests.p17_vstatus(p_sku text) returns text language sql as $$
  select v ->> 'stock_status' from public.product_variants pv join public.products p on p.id = pv.product_id,
         lateral jsonb_array_elements(public.catalogue_product(p.slug) -> 'variants') v
   where pv.sku = p_sku and v ->> 'sku' = p_sku
$$;

-- ===== categories =====
select is((select array_agg(slug || '|' || name) from public.catalogue_category_counts() where parent_id is null and slug not like 'tst-%'),
  array['lamps-diyas|Lamps & Diyas', 'idols-murtis|Idols & Murtis', 'pooja-utensils|Pooja Utensils', 'pooja-samagri|Pooja Samagri',
        'incense-fragrances|Incense & Fragrances', 'books-slokas|Books & Slokas', 'flowers-garlands|Flowers & Garlands',
        'pooja-gifts|Pooja Gifts'],
  'AC-29 the 8 visible top-level categories, in rail order, with their names');
select is((select array_agg(c.slug || '|' || c.name || '|' || pc.slug) from public.catalogue_category_counts() c
             join public.categories pc on pc.id = c.parent_id where c.slug not like 'tst-%'),
  array['brass-lamps|Brass Lamps|lamps-diyas', 'clay-diyas|Clay Diyas|lamps-diyas'],
  'AC-29 sub-categories brass-lamps and clay-diyas under lamps-diyas, in order');
select is((select array_agg(slug || ':' || product_count order by slug) from public.catalogue_category_counts() where slug not like 'tst-%'),
  array['books-slokas:2', 'brass-lamps:2', 'clay-diyas:2', 'flowers-garlands:1', 'idols-murtis:2', 'incense-fragrances:2',
        'lamps-diyas:5', 'pooja-gifts:0', 'pooja-samagri:26', 'pooja-utensils:2'],
  'AC-29 visible product counts per category (rolled up); pooja-gifts is the empty category (C13)');
select is((select count(*)::int from public.products p where public.product_visible(p.id) and p.slug not like 'tst-%'), 40,
  'AC-29 40 visible products');
select ok((select not is_active from public.categories where slug = 'seasonal'), 'AC-29 category seasonal exists and is inactive');
select ok((select p.is_active and c.slug = 'seasonal' and exists (select 1 from public.product_variants v where v.product_id = p.id and v.is_active)
             from public.products p join public.categories c on c.id = p.category_id where p.slug = 'fx-hidden-seasonal'),
  'AC-29 fx-hidden-seasonal is an active product with an active variant in the inactive category');
select is((select count(*)::int from public.catalogue_category_counts() where slug = 'seasonal'), 0, 'AC-1 seasonal never shows');

-- ===== invisible products =====
select ok((select not is_active from public.products where slug = 'fx-inactive-product'), 'AC-29 fx-inactive-product exists, inactive');
select ok((select p.is_active and exists (select 1 from public.product_variants v where v.product_id = p.id)
                  and not exists (select 1 from public.product_variants v where v.product_id = p.id and v.is_active)
             from public.products p where p.slug = 'fx-no-active-variant'),
  'AC-29 fx-no-active-variant is active with variants, none of them active');
select is((select array_agg(public.catalogue_product(s) is null) from unnest(array['fx-inactive-product', 'fx-no-active-variant', 'fx-hidden-seasonal']) s),
  array[true, true, true], 'AC-12 the three invisible fixture products have no product page');

-- ===== pagination =====
select is(cardinality(tests.p17_slugs(p_cat => 'pooja-samagri', p_limit => 24, p_offset => 0)), 24, 'AC-3 pooja-samagri page 1 has 24');
select is(cardinality(tests.p17_slugs(p_cat => 'pooja-samagri', p_limit => 24, p_offset => 24)), 2, 'AC-3 pooja-samagri page 2 has 2');

-- ===== variants and prices =====
select ok((select count(*) between 60 and 100 from public.product_variants v join public.products p on p.id = v.product_id
            where p.slug not like 'tst-%' and v.is_active), 'AC-29 about 80 active fixture variants (60–100)');
select is((select array_agg(v.sku) from public.product_variants v join public.products p on p.id = v.product_id
            where p.slug not like 'tst-%' and v.sku !~ '^[A-Z]{3}-[A-Z0-9]+-[A-Z0-9]+$'),
  null::text[], 'AC-29 every fixture SKU looks like <CAT3>-<WORD>-<SIZE>');
select is((select min(v.price_paise) || '-' || max(v.price_paise) from public.product_variants v join public.products p on p.id = v.product_id
            where public.product_visible(p.id) and p.slug not like 'tst-%' and v.is_active),
  '2000-500000', 'AC-29 active prices on visible products span ₹20 – ₹5,000');
select is((select v.price_paise || '/' || v.mrp_paise from public.product_variants v where v.sku = 'SAM-WICK-100'), '2000/2000',
  'AC-29 cotton wicks: MRP = price (no "% off")');
select is((select p.slug from public.product_variants v join public.products p on p.id = v.product_id where v.sku = 'SAM-WICK-100'),
  'cotton-wicks', 'AC-29 SAM-WICK-100 belongs to cotton-wicks');

-- ===== anchors =====
select is((select name || '|' || name_ta from public.products where slug = 'brass-kuthu-vilakku'),
  'Brass Kuthu Vilakku|பித்தளை குத்து விளக்கு', 'AC-29 Kuthu Vilakku name and Tamil name');
select is(public.catalogue_product('brass-kuthu-vilakku') #>> '{category,slug}', 'brass-lamps', 'AC-29 Kuthu Vilakku is in brass-lamps');
select is(public.catalogue_product('brass-kuthu-vilakku') #>> '{parent_category,slug}', 'lamps-diyas', 'AC-29 under lamps-diyas');
select is((select array_agg(v ->> 'sku' || '|' || (v ->> 'label') || '|' || (v ->> 'price_paise') || '|' || (v ->> 'mrp_paise') || '|' || (v ->> 'stock_status'))
             from jsonb_array_elements(public.catalogue_product('brass-kuthu-vilakku') -> 'variants') v),
  array['LMP-KUTHU-6IN|6 inch|89900|99900|in_stock', 'LMP-KUTHU-9IN|9 inch|129900|149900|out_of_stock',
        'LMP-KUTHU-12IN|12 inch|179900|219900|in_stock'],
  'AC-29 Kuthu Vilakku variants 6/9/12 inch in order, 12 inch ₹1,799 / MRP ₹2,199, 9 inch out of stock');
select is(jsonb_array_length(public.catalogue_product('brass-kuthu-vilakku') -> 'images'), 3, 'C11 Kuthu Vilakku has 3 images');
select is(public.catalogue_product('brass-kuthu-vilakku') -> 'specifications',
  '[{"label":"Material","value":"Brass"},{"label":"Height","value":"12 inch"},{"label":"Weight","value":"Approx. 1.2 kg"}]'::jsonb,
  'AC-29 Kuthu Vilakku specifications in order');
select is((select p.name || '|' || p.name_ta || '|' || string_agg(v.sku, ',') from public.products p
             join public.product_variants v on v.product_id = p.id and v.is_active where p.slug = 'kumkum-100g' group by p.id),
  'Kumkum (100 g)|குங்குமம்|SAM-KUM-100G', 'AC-29 Kumkum (100 g): Tamil name, single active variant');
select is((select name || '|' || name_ta from public.products where slug = 'camphor-pachai-karpooram'),
  'Camphor (Pachai Karpooram)|பச்சை கற்பூரம்', 'AC-29 Camphor anchor');
select is((select p.slug || '|' || p.name || '|' || v.price_paise || '/' || v.mrp_paise from public.product_variants v
             join public.products p on p.id = v.product_id where v.sku = 'SAM-TUR-100G'),
  'turmeric-powder|Turmeric Powder|4900/6000', 'AC-29 Turmeric Powder SAM-TUR-100G ₹49 / ₹60');
select ok((select count(*) >= 3 from public.products p where public.product_visible(p.id) and p.slug not like 'tst-%' and p.name_ta is not null),
  'AC-29 at least 3 visible products carry a Tamil name');

-- ===== search anchors (AC-8, C13) =====
select ok('kumkum-100g' = any(tests.p17_slugs('kumkum')), 'AC-8 "kumkum" finds kumkum-100g');
select ok('camphor-pachai-karpooram' = any(tests.p17_slugs('camphr')), 'AC-8 "camphr" finds the camphor');
select ok('brass-kuthu-vilakku' = any(tests.p17_slugs('kutu vilakku')), 'AC-8 "kutu vilakku" finds the lamp');
select ok('brass-kuthu-vilakku' = any(tests.p17_slugs('kuthu vilaku')), 'C13 "kuthu vilaku" finds the lamp');
select ok('turmeric-powder' = any(tests.p17_slugs('SAM-TUR')), 'AC-8 "SAM-TUR" finds the turmeric');
select ok('turmeric-powder' = any(tests.p17_slugs('sam-tur')), 'AC-8 "sam-tur" (lower case) finds the turmeric');
select ok('kumkum-100g' = any(tests.p17_slugs('குங்குமம்')), 'AC-8 the Tamil name finds kumkum-100g');

-- ===== stock states =====
select ok((select count(*) >= 3 from public.products p where public.product_visible(p.id) and p.slug not like 'tst-%'
             and tests.p17_status(p.slug) = 'in_stock'), 'AC-29 at least 3 visible products in stock');
select ok((select count(*) >= 3 from public.products p where public.product_visible(p.id) and p.slug not like 'tst-%'
             and tests.p17_status(p.slug) = 'low_stock'), 'AC-29 at least 3 visible products low on stock');
select ok((select count(*) >= 3 from public.products p where public.product_visible(p.id) and p.slug not like 'tst-%'
             and tests.p17_status(p.slug) = 'out_of_stock'), 'AC-29 at least 3 visible products out of stock');
select is(tests.p17_status('brass-panchapatra'), 'out_of_stock', 'AC-29 brass-panchapatra is fully out of stock');
select is((select il.on_hand - il.reserved || '/' || v.low_stock_threshold || '/' || tests.p17_vstatus('SAM-GHEE-200ML')
             from public.product_variants v join public.inventory_levels il on il.variant_id = v.id where v.sku = 'SAM-GHEE-200ML'),
  '5/5/low_stock', 'C13 SAM-GHEE-200ML: available = threshold (5) → low_stock');
select is((select il.on_hand - il.reserved || '/' || v.low_stock_threshold || '/' || tests.p17_vstatus('SAM-GHEE-500ML')
             from public.product_variants v join public.inventory_levels il on il.variant_id = v.id where v.sku = 'SAM-GHEE-500ML'),
  '6/5/in_stock', 'C13 SAM-GHEE-500ML: available = threshold + 1 (6) → in_stock');
select is((select array_agg(v.sku) from public.product_variants v join public.inventory_levels il on il.variant_id = v.id
            join public.products p on p.id = v.product_id where il.reserved > 0 and p.slug not like 'tst-%'),
  array['SAM-TUR-100G'], 'AC-29 exactly one fixture variant has reserved stock: SAM-TUR-100G');
select is((select tests.p17_vstatus('SAM-TUR-100G')), 'in_stock', 'AC-29 the reserved turmeric is still in stock');
select is((select count(*)::int from public.stock_movements where movement_type = 'reserve' and idempotency_key = 'seed-fixture-v1-reserve'), 1,
  'AC-29 the seed reserve is one movement with key seed-fixture-v1-reserve');

-- ===== C13 no images, new arrivals =====
select ok(public.catalogue_product('chandanam-paste') is not null and public.catalogue_product('chandanam-paste') -> 'images' = '[]'::jsonb,
  'C13 chandanam-paste is visible and has no images');
select is((select count(distinct created_at) = count(*) from public.products where slug not like 'tst-%'), true,
  'C8 every fixture product has a distinct created_at (deterministic "newest")');
select ok((select bool_or(tests.p17_status(n.slug) = 'out_of_stock') from (
             select p.slug from public.products p where public.product_visible(p.id) and p.slug not like 'tst-%'
              order by p.created_at desc limit 8) n),
  'C8 at least one of the 8 newest visible products is out of stock');

-- ===== images and ledger =====
select is((select array_agg(i.storage_path::text) from public.product_images i join public.products p on p.id = i.product_id
            where p.slug not like 'tst-%' and (i.storage_path::text !~ '^fixtures/[a-z0-9-]+\.svg$' or i.width <> 800 or i.height <> 800)),
  null::text[], 'FR-9 every fixture image is fixtures/<name>.svg at 800 × 800');
select is((select array_agg(v.sku) from public.stock_movements m join public.product_variants v on v.id = m.variant_id
            join public.products p on p.id = v.product_id
            where p.slug not like 'tst-%' and m.movement_type = 'receive'
              and (m.idempotency_key is distinct from 'seed-fixture-v1-' || v.sku or m.reason is distinct from 'fixture seed'
                   or m.reference is distinct from 'seed:fixture-v1')),
  null::text[], 'AC-29 every fixture receive uses reason "fixture seed", reference seed:fixture-v1 and key seed-fixture-v1-<SKU>');
select is((select count(*)::int from public.stock_ledger_drift()), 0, 'AC-29 stock_ledger_drift() returns 0 rows');

select * from finish();
rollback;
