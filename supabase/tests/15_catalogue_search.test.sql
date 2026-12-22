-- 02 step 5 · AC-8 search matching (name/Tamil substring, SKU prefix on active variants, typo similarity incl.
-- both C13 typos), AC-9 safe input (% _ literal, 2–100 chars after trim, C6), relevance ordering, C8 'featured'.
-- Own rows only: products in category tst-p15, every query scoped to it (fixture rows may also match unscoped).
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

create function tests.p15_list(p_q text, p_sort text default 'popular', p_in_stock boolean default false)
returns text[] language sql as $$
  select coalesce(array_agg(replace(r.slug, 'tst-p15-', '') order by r.ord), '{}')
  from public.catalogue_products(p_category_slug => 'tst-p15', p_q => p_q, p_sort => p_sort,
                                 p_in_stock_only => p_in_stock, p_limit => 48) with ordinality as r(
    product_id, slug, name, name_ta, category_slug, category_name, price_paise, mrp_paise, variant_count, stock_status,
    image_path, image_alt, image_width, image_height, total_count, ord)
$$;
grant execute on function tests.p15_list(text, text, boolean) to anon, authenticated, service_role;

insert into public.categories (slug, name, is_active) values ('tst-p15', 'P15 Search', true);
insert into public.products (category_id, slug, name, name_ta, sort_order, is_active)
select c.id, 'tst-p15-' || p.slug, p.name, p.name_ta, p.sort_order, true
from (values
  ('kuthu',      'Brass Kuthu Vilakku',        'சோதனை குத்து விளக்கு', 1),
  ('kumkum',     'Kumkum (100 g)',             'சோதனை குங்குமம்',      2),
  ('kumkum-box', 'Kumkum Gift Box',            null,                    0),
  ('camphor',    'Camphor (Pachai Karpooram)', 'சோதனை கற்பூரம்',       0),
  ('burner',     'Camphr Lamp Burner',         null,                    5),
  ('turmeric',   'Turmeric Powder',            null,                    3),
  ('fifty',      '50% Off Lamp Oil',           null,                    4),
  ('bell',       'Brass Hand Bell',            null,                    6)
) as p(slug, name, name_ta, sort_order)
cross join public.categories c where c.slug = 'tst-p15';
insert into public.product_variants (product_id, sku, label, price_paise, mrp_paise, is_active)
select p.id, v.sku, 'One', 1000, 1000, v.active
from (values ('kuthu', 'TSTP15-KUTHU-12IN', true), ('kumkum', 'TSTP15-KUM-100G', true), ('kumkum-box', 'TSTP15-KUM-BOX', true),
             ('camphor', 'TSTP15-CAM-50G', true), ('burner', 'TSTP15-BURN-1', true), ('turmeric', 'TSTP15-TUR-100G', true),
             ('turmeric', 'TSTP15-ZZZ-1', false), ('fifty', 'TSTP15-OIL-1L', true), ('bell', 'TSTP15-BELL-1', true)) as v(slug, sku, active)
join public.products p on p.slug = 'tst-p15-' || v.slug;
select private.receive_stock_core(v.id, 20, 'p15 setup', null, null)
  from public.product_variants v where v.sku like 'TSTP15-%' and v.sku <> 'TSTP15-KUM-BOX';   -- the gift box stays out of stock

-- ===== AC-8 matching =====
select ok('kumkum' = any(tests.p15_list('kumkum')), 'AC-8 "kumkum" finds "Kumkum (100 g)"');
select ok('kumkum' = any(tests.p15_list('KUMKUM')), 'AC-8 matching is case-insensitive');
select ok('camphor' = any(tests.p15_list('camphr')), 'AC-8 the typo "camphr" finds "Camphor (Pachai Karpooram)"');
select ok('kuthu' = any(tests.p15_list('kutu vilakku')), 'AC-8/C13 "kutu vilakku" finds "Brass Kuthu Vilakku"');
select ok('kuthu' = any(tests.p15_list('kuthu vilaku')), 'AC-8/C13 "kuthu vilaku" finds "Brass Kuthu Vilakku"');
select ok('kuthu' = any(tests.p15_list('vilakku')), 'AC-8 a word inside the name matches (substring)');
select is(tests.p15_list('tstp15-tur'), array['turmeric'], 'AC-8 a SKU prefix finds its product (lower-case input)');
select is(tests.p15_list('TSTP15-TUR'), array['turmeric'], 'AC-8 a SKU prefix finds its product (upper-case input)');
select is(tests.p15_list('tstp15-zzz'), '{}'::text[], 'AC-8 the SKU of an inactive variant does not match');
select is(tests.p15_list('குங்குமம்'), array['kumkum'], 'AC-8 a Tamil name substring finds its product');
select ok('kuthu' = any(tests.p15_list('குத்து விளக்கு')), 'AC-8 a multi-word Tamil substring finds its product');
select is(tests.p15_list('harmonium'), '{}'::text[], 'AC-8 an unrelated word finds nothing');
select is(tests.p15_list('  kumkum  ', 'relevance'), tests.p15_list('kumkum', 'relevance'), 'AC-8 q is trimmed');
select is((select count(*)::int from public.catalogue_products(p_q => 'tstp15-kum', p_limit => 48) where slug like 'tst-p15-%'), 2,
  'AC-8 search works across the whole catalogue (no category)');

-- ===== relevance =====
select is(tests.p15_list('camphr', 'relevance'), array['burner', 'camphor'],
  'FR-4 relevance: a prefix match on the name (1.0) ranks above a typo similarity');
select is(tests.p15_list('camphr', 'popular'), array['camphor', 'burner'], 'FR-4 popular ignores relevance (sort_order 0 before 5)');
select is(tests.p15_list('kumkum', 'relevance'), array['kumkum', 'kumkum-box'],
  'AC-5 out of stock last under relevance too (the gift box is a prefix match but out of stock)');
select is(tests.p15_list('kumkum', 'relevance', true), array['kumkum'], 'AC-4 search combines with "in stock only"');
select is((select array_agg(slug || ':' || product_count) from public.catalogue_category_counts(p_q => 'kumkum') where slug = 'tst-p15'),
  array['tst-p15:2'], 'AC-4 facet counts follow the query');

-- ===== AC-9 safe input =====
select is(tests.p15_list('%%'), '{}'::text[], 'AC-9 "%%" matches literally: 0 products, not all');
select is(tests.p15_list('__'), '{}'::text[], 'AC-9 "__" matches literally: 0 products, not all');
select is(tests.p15_list('50%'), array['fifty'], 'AC-9 "50%" finds the product whose name contains "50%"');
select is(tests.p15_list('\\'), '{}'::text[], 'AC-9 a backslash query matches literally and does not error');
select throws_ok($$ select * from public.catalogue_products(p_q => 'a') $$, '22023', null, 'AC-9 a 1-character query is rejected (22023)');
select throws_ok($$ select * from public.catalogue_products(p_q => '  a  ') $$, '22023', null, 'AC-9 length is counted after trim');
select throws_ok($$ select * from public.catalogue_products(p_q => repeat('x', 101)) $$, '22023', null, 'AC-9/C6 a 101-character query is rejected');
select lives_ok($$ select * from public.catalogue_products(p_q => repeat('x', 100)) $$, 'AC-9/C6 a 100-character query is accepted');
select lives_ok($$ select * from public.catalogue_products(p_q => 'ab') $$, 'AC-9 a 2-character query is accepted');
select throws_ok($$ select * from public.catalogue_category_counts(p_q => 'a') $$, '22023', null, 'AC-9 the facet function applies the same rule');
select is(cardinality(tests.p15_list('')), 8, 'AC-9 an empty q means no search (all own products)');
select is(cardinality(tests.p15_list('   ')), 8, 'AC-9 a blank q means no search');
select throws_ok($$ select * from public.catalogue_products(p_q => 'kumkum', p_sort => 'featured') $$, '22023', null,
  'C8 sort ''featured'' is rejected (22023)');

select tests.as('anon');
select ok('camphor' = any(tests.p15_list('camphr')), 'FR-1 anon gets the same search results');
select tests.as('postgres');

select * from finish();
rollback;
