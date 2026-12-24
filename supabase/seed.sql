-- Fixture catalogue (02-catalogue-inventory, spec §6.1 + C11/C13; contract: tests/fixtures/catalogue.ts,
-- checked by supabase/tests/17_fixture_contract.test.sql). Local + CI ephemeral stacks; dev only with Raja's OK
-- (`npm run seed:catalogue -- --target dev`). Never prod.
-- Rules: plain SQL (no psql meta-commands; tests/db/seed-idempotency.test.ts runs it through `pg`); fixed UUIDs;
-- every insert `on conflict (id) do nothing`; stock only through private.receive_stock_core with key
-- seed-fixture-v1-<SKU> plus one reserve through public.reserve_stock, so a re-run writes 0 rows and 0
-- movements and the ledger reconciles. Product names are generic invented catalogue items; images are
-- committed placeholder SVGs in public/catalogue-placeholders/ (800 × 800). Runs as postgres.

-- ===== categories (8 top-level in rail order, 2 sub-categories, 1 inactive) =====
insert into public.categories (id, parent_id, slug, name, name_ta, image_path, sort_order, is_active)
select v.id::uuid, v.parent_id::uuid, v.slug, v.name, v.name_ta, v.image_path, v.sort_order, v.is_active
from (values
  ('5eed0c00-0000-4000-8000-000000000001', null, 'lamps-diyas', 'Lamps & Diyas', 'விளக்குகள்', 'fixtures/lamp.svg', 10, true),
  ('5eed0c00-0000-4000-8000-000000000002', null, 'idols-murtis', 'Idols & Murtis', null, 'fixtures/idol.svg', 20, true),
  ('5eed0c00-0000-4000-8000-000000000003', null, 'pooja-utensils', 'Pooja Utensils', null, 'fixtures/bowl.svg', 30, true),
  ('5eed0c00-0000-4000-8000-000000000004', null, 'pooja-samagri', 'Pooja Samagri', 'பூஜை சாமான்கள்', 'fixtures/kumkum.svg', 40, true),
  ('5eed0c00-0000-4000-8000-000000000005', null, 'incense-fragrances', 'Incense & Fragrances', null, 'fixtures/incense.svg', 50, true),
  ('5eed0c00-0000-4000-8000-000000000006', null, 'books-slokas', 'Books & Slokas', null, 'fixtures/book.svg', 60, true),
  ('5eed0c00-0000-4000-8000-000000000007', null, 'flowers-garlands', 'Flowers & Garlands', null, 'fixtures/flower.svg', 70, true),
  ('5eed0c00-0000-4000-8000-000000000008', null, 'pooja-gifts', 'Pooja Gifts', null, 'fixtures/gift.svg', 80, true),
  ('5eed0c00-0000-4000-8000-000000000009', null, 'seasonal', 'Seasonal', null, 'fixtures/lotus.svg', 90, false),
  ('5eed0c00-0000-4000-8000-000000000010', '5eed0c00-0000-4000-8000-000000000001', 'brass-lamps', 'Brass Lamps', null, 'fixtures/lamp.svg', 10, true),
  ('5eed0c00-0000-4000-8000-000000000011', '5eed0c00-0000-4000-8000-000000000001', 'clay-diyas', 'Clay Diyas', null, 'fixtures/diya.svg', 20, true)
) as v(id, parent_id, slug, name, name_ta, image_path, sort_order, is_active)
order by v.parent_id nulls first, v.sort_order
on conflict (id) do nothing;

-- ===== products (created_at one day apart: deterministic "newest") =====
insert into public.products (id, category_id, slug, name, name_ta, description, specifications, sort_order, is_active, created_at)
select v.id::uuid, c.id, v.slug, v.name, v.name_ta, v.description, v.specifications::jsonb, v.sort_order, v.is_active,
       v.created_at::timestamptz
from (values
  ('5eed0a00-0000-4000-8000-000000000001', 'brass-lamps', 'brass-kuthu-vilakku', 'Brass Kuthu Vilakku', 'பித்தளை குத்து விளக்கு',
   'Traditional five-faced standing lamp in polished brass for the home shrine.', '[{"label": "Material", "value": "Brass"}, {"label": "Height", "value": "12 inch"}, {"label": "Weight", "value": "Approx. 1.2 kg"}]', 10, true, '2026-11-01 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000002', 'brass-lamps', 'brass-agal-vilakku', 'Brass Agal Vilakku', null,
   'Small brass oil lamp for daily lighting.', '[{"label": "Material", "value": "Brass"}]', 20, true, '2026-11-02 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000003', 'lamps-diyas', 'panchamukha-deepam', 'Panchamukha Deepam', null,
   'Five-spout lamp for festival evenings.', '[]', 30, true, '2026-11-03 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000004', 'clay-diyas', 'clay-agal-diya-set', 'Clay Agal Diya (Set of 12)', null,
   'Hand-shaped clay diyas for Karthigai Deepam.', '[]', 10, true, '2026-11-04 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000005', 'clay-diyas', 'painted-clay-diya', 'Painted Clay Diya (Set of 6)', null,
   'Clay diyas painted in maroon and gold.', '[]', 20, true, '2026-11-05 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000006', 'idols-murtis', 'brass-ganesha-idol', 'Brass Ganesha Idol', 'பித்தளை விநாயகர் சிலை',
   'Seated Ganesha in solid brass.', '[{"label": "Material", "value": "Brass"}, {"label": "Finish", "value": "Antique"}]', 10, true, '2026-11-06 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000007', 'idols-murtis', 'marble-lakshmi-murti', 'Marble Lakshmi Murti', null,
   'Hand-finished white marble murti.', '[]', 20, true, '2026-11-07 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000008', 'pooja-utensils', 'brass-panchapatra', 'Brass Panchapatra Set', null,
   'Water vessel and spoon for achamanam.', '[]', 10, true, '2026-11-08 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000009', 'pooja-utensils', 'brass-pooja-bell', 'Brass Pooja Bell', null,
   'Hand bell with a clear ring.', '[]', 20, true, '2026-11-09 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000010', 'incense-fragrances', 'sandal-agarbathi', 'Sandal Agarbathi', null,
   'Slow-burning sandal incense sticks.', '[]', 10, true, '2026-11-10 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000011', 'incense-fragrances', 'sambrani-cups', 'Sambrani Cups', null,
   'Benzoin cups for a fragrant home.', '[]', 20, true, '2026-11-11 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000012', 'books-slokas', 'vishnu-sahasranamam-book', 'Vishnu Sahasranamam Book', null,
   'Pocket edition with meanings.', '[]', 10, true, '2026-11-12 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000013', 'books-slokas', 'lalitha-sahasranamam-book', 'Lalitha Sahasranamam Book', null,
   'Pocket edition with meanings.', '[]', 20, true, '2026-11-13 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000014', 'flowers-garlands', 'jasmine-garland', 'Jasmine Garland', null,
   'Fresh jasmine strung by hand.', '[]', 10, true, '2026-11-14 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000015', 'pooja-samagri', 'kumkum-100g', 'Kumkum (100 g)', 'குங்குமம்',
   'Bright red kumkum for tilak.', '[]', 10, true, '2026-11-15 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000016', 'pooja-samagri', 'camphor-pachai-karpooram', 'Camphor (Pachai Karpooram)', 'பச்சை கற்பூரம்',
   'Edible-grade camphor for neivedyam and aarti.', '[]', 20, true, '2026-11-16 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000017', 'pooja-samagri', 'turmeric-powder', 'Turmeric Powder', 'மஞ்சள் தூள்',
   'Pure turmeric powder.', '[]', 30, true, '2026-11-17 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000018', 'pooja-samagri', 'cotton-wicks', 'Cotton Wicks', null,
   'Round cotton wicks for oil lamps.', '[]', 40, true, '2026-11-18 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000019', 'pooja-samagri', 'pure-cow-ghee', 'Pure Cow Ghee', null,
   'Cow ghee for lamps and homam.', '[]', 50, true, '2026-11-19 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000020', 'pooja-samagri', 'chandanam-paste', 'Chandanam Paste', null,
   'Sandal paste for tilak and abhishekam.', '[]', 60, true, '2026-11-20 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000021', 'pooja-samagri', 'vibhuti-holy-ash', 'Vibhuti (Holy Ash)', null,
   'Vibhuti (Holy Ash) for daily and festival poojas.', '[]', 100, true, '2026-11-21 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000022', 'pooja-samagri', 'sandalwood-powder', 'Sandalwood Powder', null,
   'Sandalwood Powder for daily and festival poojas.', '[]', 110, true, '2026-11-22 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000023', 'pooja-samagri', 'akshata-rice', 'Akshata Rice', null,
   'Akshata Rice for daily and festival poojas.', '[]', 120, true, '2026-11-23 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000024', 'pooja-samagri', 'betel-nut-pakku', 'Betel Nut (Pakku)', null,
   'Betel Nut (Pakku) for daily and festival poojas.', '[]', 130, true, '2026-11-24 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000025', 'pooja-samagri', 'navadhanyam-mix', 'Navadhanyam Mix', null,
   'Navadhanyam Mix for daily and festival poojas.', '[]', 140, true, '2026-11-25 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000026', 'pooja-samagri', 'gingelly-oil', 'Gingelly Oil for Lamps', null,
   'Gingelly Oil for Lamps for daily and festival poojas.', '[]', 150, true, '2026-11-26 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000027', 'pooja-samagri', 'rose-water', 'Rose Water', null,
   'Rose Water for daily and festival poojas.', '[]', 160, true, '2026-11-27 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000028', 'pooja-samagri', 'kalasa-thread', 'Kalasa Thread', null,
   'Kalasa Thread for daily and festival poojas.', '[]', 170, true, '2026-11-28 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000029', 'pooja-samagri', 'mango-leaf-thoranam', 'Mango Leaf Thoranam', null,
   'Mango Leaf Thoranam for daily and festival poojas.', '[]', 180, true, '2026-11-29 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000030', 'pooja-samagri', 'dried-coconut-copra', 'Dried Coconut (Copra)', null,
   'Dried Coconut (Copra) for daily and festival poojas.', '[]', 190, true, '2026-11-30 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000031', 'pooja-samagri', 'honey-pooja-grade', 'Honey for Abhishekam', null,
   'Honey for Abhishekam for daily and festival poojas.', '[]', 200, true, '2026-12-01 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000032', 'pooja-samagri', 'jaggery-cubes', 'Jaggery Cubes', null,
   'Jaggery Cubes for daily and festival poojas.', '[]', 210, true, '2026-12-02 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000033', 'pooja-samagri', 'kalkandu-rock-sugar', 'Kalkandu (Rock Sugar)', null,
   'Kalkandu (Rock Sugar) for daily and festival poojas.', '[]', 220, true, '2026-12-03 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000034', 'pooja-samagri', 'darbha-grass', 'Darbha Grass Bundle', null,
   'Darbha Grass Bundle for daily and festival poojas.', '[]', 230, true, '2026-12-04 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000035', 'pooja-samagri', 'sacred-thread-poonal', 'Sacred Thread (Poonal)', null,
   'Sacred Thread (Poonal) for daily and festival poojas.', '[]', 240, true, '2026-12-05 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000036', 'pooja-samagri', 'saffron-strands', 'Saffron Strands', null,
   'Saffron Strands for daily and festival poojas.', '[]', 250, true, '2026-12-06 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000037', 'pooja-samagri', 'panneer-sprinkler-refill', 'Panneer Refill', null,
   'Panneer Refill for daily and festival poojas.', '[]', 260, true, '2026-12-07 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000038', 'pooja-samagri', 'pooja-flower-petals', 'Dried Flower Petals', null,
   'Dried Flower Petals for daily and festival poojas.', '[]', 270, true, '2026-12-08 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000039', 'pooja-samagri', 'homam-samithu-sticks', 'Homam Samithu Sticks', null,
   'Homam Samithu Sticks for daily and festival poojas.', '[]', 280, true, '2026-12-09 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000040', 'pooja-samagri', 'fx-inactive-product', 'Fixture Inactive Product', null,
   null, '[]', 990, false, '2026-12-10 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000041', 'pooja-samagri', 'fx-no-active-variant', 'Fixture Product Without Active Variant', null,
   null, '[]', 991, true, '2026-12-11 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000042', 'seasonal', 'fx-hidden-seasonal', 'Fixture Seasonal Lamp', null,
   null, '[]', 10, true, '2026-12-12 09:00:00+05:30'),
  ('5eed0a00-0000-4000-8000-000000000043', 'pooja-samagri', 'javvadhu-paste', 'Javvadhu Paste', null,
   'Javvadhu Paste for daily and festival poojas.', '[]', 290, true, '2026-12-13 09:00:00+05:30')
) as v(id, category_slug, slug, name, name_ta, description, specifications, sort_order, is_active, created_at)
join public.categories c on c.slug = v.category_slug
on conflict (id) do nothing;

-- ===== variants (inventory_levels rows are created by trigger, on_hand 0) =====
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, low_stock_threshold, sort_order, is_active)
select v.id::uuid, p.id, v.sku, v.label, v.price_paise, v.mrp_paise, v.low_stock_threshold, v.sort_order, v.is_active
from (values
  ('5eed0b00-0000-4000-8000-000000000001', 'brass-kuthu-vilakku', 'LMP-KUTHU-6IN', '6 inch', 89900, 99900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000002', 'brass-kuthu-vilakku', 'LMP-KUTHU-9IN', '9 inch', 129900, 149900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000003', 'brass-kuthu-vilakku', 'LMP-KUTHU-12IN', '12 inch', 179900, 219900, 5, 30, true),
  ('5eed0b00-0000-4000-8000-000000000004', 'brass-agal-vilakku', 'LMP-AGAL-SMALL', 'Small', 34900, 39900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000005', 'brass-agal-vilakku', 'LMP-AGAL-LARGE', 'Large', 54900, 59900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000006', 'panchamukha-deepam', 'LMP-PANCHA-SMALL', 'Small', 64900, 74900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000007', 'panchamukha-deepam', 'LMP-PANCHA-LARGE', 'Large', 109900, 129900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000008', 'clay-agal-diya-set', 'LMP-CLAY-12PC', 'Set of 12', 14900, 19900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000009', 'clay-agal-diya-set', 'LMP-CLAY-24PC', 'Set of 24', 27900, 35900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000010', 'painted-clay-diya', 'LMP-PAINT-6PC', 'Set of 6', 19900, 24900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000011', 'brass-ganesha-idol', 'IDL-GANESHA-4IN', '4 inch', 99900, 119900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000012', 'brass-ganesha-idol', 'IDL-GANESHA-8IN', '8 inch', 249900, 279900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000013', 'brass-ganesha-idol', 'IDL-GANESHA-12IN', '12 inch', 500000, 560000, 5, 30, true),
  ('5eed0b00-0000-4000-8000-000000000014', 'marble-lakshmi-murti', 'IDL-LAKSHMI-6IN', '6 inch', 189900, 219900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000015', 'marble-lakshmi-murti', 'IDL-LAKSHMI-9IN', '9 inch', 289900, 329900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000016', 'brass-panchapatra', 'UTN-PANCHA-SMALL', 'Small', 44900, 49900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000017', 'brass-panchapatra', 'UTN-PANCHA-LARGE', 'Large', 69900, 79900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000018', 'brass-pooja-bell', 'UTN-BELL-SMALL', 'Small', 29900, 34900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000019', 'brass-pooja-bell', 'UTN-BELL-LARGE', 'Large', 59900, 64900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000020', 'sandal-agarbathi', 'INC-SANDAL-50G', '50 g', 6000, 7500, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000021', 'sandal-agarbathi', 'INC-SANDAL-100G', '100 g', 11000, 13500, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000022', 'sandal-agarbathi', 'INC-SANDAL-250G', '250 g', 25000, 30000, 5, 30, true),
  ('5eed0b00-0000-4000-8000-000000000023', 'sambrani-cups', 'INC-SAMBRANI-12PC', '12 cups', 9900, 12000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000024', 'sambrani-cups', 'INC-SAMBRANI-24PC', '24 cups', 18900, 22000, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000025', 'vishnu-sahasranamam-book', 'BKS-VISHNU-TAMIL', 'Tamil', 12000, 15000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000026', 'vishnu-sahasranamam-book', 'BKS-VISHNU-ENGLISH', 'English', 12000, 15000, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000027', 'lalitha-sahasranamam-book', 'BKS-LALITHA-TAMIL', 'Tamil', 13000, 16000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000028', 'jasmine-garland', 'FLW-JASMINE-1M', '1 metre', 8000, 10000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000029', 'jasmine-garland', 'FLW-JASMINE-2M', '2 metres', 15000, 19000, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000030', 'kumkum-100g', 'SAM-KUM-100G', '100 g', 6000, 7000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000031', 'camphor-pachai-karpooram', 'SAM-CAMPHOR-10G', '10 g', 9900, 11000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000032', 'camphor-pachai-karpooram', 'SAM-CAMPHOR-25G', '25 g', 21900, 24900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000033', 'camphor-pachai-karpooram', 'SAM-CAMPHOR-50G', '50 g', 39900, 44900, 5, 30, true),
  ('5eed0b00-0000-4000-8000-000000000034', 'turmeric-powder', 'SAM-TUR-100G', '100 g', 4900, 6000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000035', 'cotton-wicks', 'SAM-WICK-100', '100 wicks', 2000, 2000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000036', 'pure-cow-ghee', 'SAM-GHEE-200ML', '200 ml', 18000, 20000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000037', 'pure-cow-ghee', 'SAM-GHEE-500ML', '500 ml', 42000, 46000, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000038', 'chandanam-paste', 'SAM-CHANDAN-25G', '25 g', 8900, 9900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000039', 'chandanam-paste', 'SAM-CHANDAN-50G', '50 g', 16900, 18900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000040', 'vibhuti-holy-ash', 'SAM-VIBHUTI-100G', '100 g', 4500, 5000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000041', 'vibhuti-holy-ash', 'SAM-VIBHUTI-250G', '250 g', 9900, 11000, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000042', 'sandalwood-powder', 'SAM-SANDAL-50G', '50 g', 24900, 29900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000043', 'sandalwood-powder', 'SAM-SANDAL-100G', '100 g', 45900, 54900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000044', 'akshata-rice', 'SAM-AKSHATA-250G', '250 g', 6900, 7900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000045', 'akshata-rice', 'SAM-AKSHATA-500G', '500 g', 12900, 14900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000046', 'betel-nut-pakku', 'SAM-PAKKU-100G', '100 g', 8900, 9900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000047', 'betel-nut-pakku', 'SAM-PAKKU-250G', '250 g', 19900, 22900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000048', 'navadhanyam-mix', 'SAM-NAVA-250G', '250 g', 11900, 13900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000049', 'navadhanyam-mix', 'SAM-NAVA-500G', '500 g', 21900, 24900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000050', 'gingelly-oil', 'SAM-OIL-500ML', '500 ml', 18900, 21900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000051', 'gingelly-oil', 'SAM-OIL-1L', '1 litre', 34900, 39900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000052', 'rose-water', 'SAM-ROSE-200ML', '200 ml', 9900, 11900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000053', 'kalasa-thread', 'SAM-THREAD-1ROLL', '1 roll', 3500, 4000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000054', 'kalasa-thread', 'SAM-THREAD-3ROLL', '3 rolls', 9500, 11000, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000055', 'mango-leaf-thoranam', 'SAM-THORANAM-1M', '1 metre', 14900, 17900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000056', 'dried-coconut-copra', 'SAM-COPRA-2PC', '2 pieces', 9000, 10000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000057', 'dried-coconut-copra', 'SAM-COPRA-4PC', '4 pieces', 17000, 19000, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000058', 'honey-pooja-grade', 'SAM-HONEY-250G', '250 g', 22900, 25900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000059', 'honey-pooja-grade', 'SAM-HONEY-500G', '500 g', 42900, 47900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000060', 'jaggery-cubes', 'SAM-JAGGERY-500G', '500 g', 7900, 8900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000061', 'jaggery-cubes', 'SAM-JAGGERY-1KG', '1 kg', 14900, 16900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000062', 'kalkandu-rock-sugar', 'SAM-KALKANDU-250G', '250 g', 8500, 9500, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000063', 'kalkandu-rock-sugar', 'SAM-KALKANDU-500G', '500 g', 15900, 17900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000064', 'darbha-grass', 'SAM-DARBHA-1PC', '1 bundle', 5900, 6900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000065', 'sacred-thread-poonal', 'SAM-POONAL-3PC', '3 threads', 4900, 5900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000066', 'sacred-thread-poonal', 'SAM-POONAL-9PC', '9 threads', 12900, 14900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000067', 'saffron-strands', 'SAM-SAFFRON-1G', '1 g', 34900, 39900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000068', 'panneer-sprinkler-refill', 'SAM-PANNEER-100ML', '100 ml', 6900, 7900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000069', 'panneer-sprinkler-refill', 'SAM-PANNEER-200ML', '200 ml', 12900, 14900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000070', 'pooja-flower-petals', 'SAM-PETALS-100G', '100 g', 9900, 11900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000071', 'pooja-flower-petals', 'SAM-PETALS-250G', '250 g', 21900, 25900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000072', 'homam-samithu-sticks', 'SAM-SAMITHU-1KG', '1 kg', 19900, 22900, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000073', 'homam-samithu-sticks', 'SAM-SAMITHU-2KG', '2 kg', 37900, 42900, 5, 20, true),
  ('5eed0b00-0000-4000-8000-000000000074', 'fx-inactive-product', 'SAM-INACTIVE-1PC', '1 piece', 5000, 5000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000075', 'fx-no-active-variant', 'SAM-NOVAR-1PC', '1 piece', 5000, 5000, 5, 10, false),
  ('5eed0b00-0000-4000-8000-000000000076', 'fx-hidden-seasonal', 'SSN-HIDDEN-1PC', '1 piece', 25000, 30000, 5, 10, true),
  ('5eed0b00-0000-4000-8000-000000000077', 'javvadhu-paste', 'SAM-JAVVADHU-5G', '5 g', 29900, 34900, 5, 10, true)
) as v(id, product_slug, sku, label, price_paise, mrp_paise, low_stock_threshold, sort_order, is_active)
join public.products p on p.slug = v.product_slug
on conflict (id) do nothing;

-- ===== images (placeholders; chandanam-paste has none on purpose: C13) =====
insert into public.product_images (id, product_id, storage_path, alt_text, width, height, sort_order, is_active)
select v.id::uuid, p.id, v.storage_path, v.alt_text, 800, 800, v.sort_order, true
from (values
  ('5eed0d00-0000-4000-8000-000000000001', 'brass-kuthu-vilakku', 'fixtures/lamp.svg', 'Brass Kuthu Vilakku, front view', 10),
  ('5eed0d00-0000-4000-8000-000000000002', 'brass-kuthu-vilakku', 'fixtures/lamp-top.svg', 'Brass Kuthu Vilakku, five-faced top with wicks', 20),
  ('5eed0d00-0000-4000-8000-000000000003', 'brass-kuthu-vilakku', 'fixtures/lamp-base.svg', 'Brass Kuthu Vilakku, round base', 30),
  ('5eed0d00-0000-4000-8000-000000000004', 'brass-agal-vilakku', 'fixtures/diya.svg', 'Brass agal vilakku with a lit wick', 10),
  ('5eed0d00-0000-4000-8000-000000000005', 'panchamukha-deepam', 'fixtures/lamp.svg', 'Panchamukha deepam with five spouts', 10),
  ('5eed0d00-0000-4000-8000-000000000006', 'clay-agal-diya-set', 'fixtures/diya.svg', 'Twelve plain clay diyas', 10),
  ('5eed0d00-0000-4000-8000-000000000007', 'painted-clay-diya', 'fixtures/diya.svg', 'Six painted clay diyas', 10),
  ('5eed0d00-0000-4000-8000-000000000008', 'brass-ganesha-idol', 'fixtures/idol.svg', 'Seated brass Ganesha idol', 10),
  ('5eed0d00-0000-4000-8000-000000000009', 'marble-lakshmi-murti', 'fixtures/idol.svg', 'White marble Lakshmi murti', 10),
  ('5eed0d00-0000-4000-8000-000000000010', 'brass-panchapatra', 'fixtures/bowl.svg', 'Brass panchapatra with uddharani spoon', 10),
  ('5eed0d00-0000-4000-8000-000000000011', 'brass-pooja-bell', 'fixtures/bell.svg', 'Brass hand bell with a Nandi handle', 10),
  ('5eed0d00-0000-4000-8000-000000000012', 'sandal-agarbathi', 'fixtures/incense.svg', 'Sandal incense sticks in a stand', 10),
  ('5eed0d00-0000-4000-8000-000000000013', 'sambrani-cups', 'fixtures/incense.svg', 'Sambrani cups with smoke', 10),
  ('5eed0d00-0000-4000-8000-000000000014', 'vishnu-sahasranamam-book', 'fixtures/book.svg', 'Vishnu Sahasranamam book cover', 10),
  ('5eed0d00-0000-4000-8000-000000000015', 'lalitha-sahasranamam-book', 'fixtures/book.svg', 'Lalitha Sahasranamam book cover', 10),
  ('5eed0d00-0000-4000-8000-000000000016', 'jasmine-garland', 'fixtures/flower.svg', 'Strung jasmine garland', 10),
  ('5eed0d00-0000-4000-8000-000000000017', 'kumkum-100g', 'fixtures/kumkum.svg', 'Bowl of red kumkum', 10),
  ('5eed0d00-0000-4000-8000-000000000018', 'camphor-pachai-karpooram', 'fixtures/camphor.svg', 'Camphor crystals in a small dish', 10),
  ('5eed0d00-0000-4000-8000-000000000019', 'turmeric-powder', 'fixtures/turmeric.svg', 'Turmeric powder in a brass bowl', 10),
  ('5eed0d00-0000-4000-8000-000000000020', 'cotton-wicks', 'fixtures/wick.svg', 'Bundle of round cotton wicks', 10),
  ('5eed0d00-0000-4000-8000-000000000021', 'pure-cow-ghee', 'fixtures/ghee.svg', 'Jar of cow ghee', 10),
  ('5eed0d00-0000-4000-8000-000000000022', 'vibhuti-holy-ash', 'fixtures/lotus.svg', 'Vibhuti (Holy Ash), product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000023', 'sandalwood-powder', 'fixtures/bowl.svg', 'Sandalwood Powder, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000024', 'akshata-rice', 'fixtures/bowl.svg', 'Akshata Rice, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000025', 'betel-nut-pakku', 'fixtures/bowl.svg', 'Betel Nut (Pakku), product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000026', 'navadhanyam-mix', 'fixtures/bowl.svg', 'Navadhanyam Mix, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000027', 'gingelly-oil', 'fixtures/ghee.svg', 'Gingelly Oil for Lamps, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000028', 'rose-water', 'fixtures/flower.svg', 'Rose Water, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000029', 'kalasa-thread', 'fixtures/wick.svg', 'Kalasa Thread, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000030', 'mango-leaf-thoranam', 'fixtures/flower.svg', 'Mango Leaf Thoranam, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000031', 'dried-coconut-copra', 'fixtures/bowl.svg', 'Dried Coconut (Copra), product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000032', 'honey-pooja-grade', 'fixtures/ghee.svg', 'Honey for Abhishekam, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000033', 'jaggery-cubes', 'fixtures/bowl.svg', 'Jaggery Cubes, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000034', 'kalkandu-rock-sugar', 'fixtures/bowl.svg', 'Kalkandu (Rock Sugar), product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000035', 'darbha-grass', 'fixtures/flower.svg', 'Darbha Grass Bundle, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000036', 'sacred-thread-poonal', 'fixtures/wick.svg', 'Sacred Thread (Poonal), product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000037', 'saffron-strands', 'fixtures/kumkum.svg', 'Saffron Strands, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000038', 'panneer-sprinkler-refill', 'fixtures/flower.svg', 'Panneer Refill, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000039', 'pooja-flower-petals', 'fixtures/flower.svg', 'Dried Flower Petals, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000040', 'homam-samithu-sticks', 'fixtures/incense.svg', 'Homam Samithu Sticks, product photo placeholder', 10),
  ('5eed0d00-0000-4000-8000-000000000041', 'fx-inactive-product', 'fixtures/lotus.svg', 'Inactive fixture product', 10),
  ('5eed0d00-0000-4000-8000-000000000042', 'fx-no-active-variant', 'fixtures/lotus.svg', 'Fixture product without variants', 10),
  ('5eed0d00-0000-4000-8000-000000000043', 'fx-hidden-seasonal', 'fixtures/lotus.svg', 'Seasonal fixture lamp', 10),
  ('5eed0d00-0000-4000-8000-000000000044', 'javvadhu-paste', 'fixtures/kumkum.svg', 'Javvadhu Paste, product photo placeholder', 10)
) as v(id, product_slug, storage_path, alt_text, sort_order)
join public.products p on p.slug = v.product_slug
on conflict (id) do nothing;

-- ===== stock: receives through the ledger (idempotency key per SKU), then one reservation =====
-- Unlisted variants stay at 0 (out of stock). SAM-GHEE-200ML = threshold (low), SAM-GHEE-500ML = threshold + 1.
do $$
declare
  r record;
begin
  for r in
    select pv.id, s.sku, s.qty
    from (values
      ('LMP-KUTHU-6IN', 25),
      ('LMP-KUTHU-12IN', 12),
      ('LMP-AGAL-SMALL', 30),
      ('LMP-AGAL-LARGE', 18),
      ('LMP-PANCHA-SMALL', 14),
      ('LMP-PANCHA-LARGE', 8),
      ('LMP-CLAY-12PC', 60),
      ('LMP-CLAY-24PC', 40),
      ('IDL-GANESHA-4IN', 10),
      ('IDL-GANESHA-8IN', 6),
      ('IDL-GANESHA-12IN', 3),
      ('IDL-LAKSHMI-6IN', 2),
      ('IDL-LAKSHMI-9IN', 1),
      ('UTN-BELL-SMALL', 22),
      ('UTN-BELL-LARGE', 9),
      ('INC-SANDAL-50G', 80),
      ('INC-SANDAL-100G', 45),
      ('INC-SANDAL-250G', 20),
      ('INC-SAMBRANI-12PC', 50),
      ('INC-SAMBRANI-24PC', 25),
      ('BKS-VISHNU-TAMIL', 30),
      ('BKS-VISHNU-ENGLISH', 25),
      ('FLW-JASMINE-1M', 40),
      ('FLW-JASMINE-2M', 20),
      ('SAM-KUM-100G', 70),
      ('SAM-CAMPHOR-10G', 45),
      ('SAM-CAMPHOR-25G', 30),
      ('SAM-CAMPHOR-50G', 12),
      ('SAM-TUR-100G', 40),
      ('SAM-WICK-100', 90),
      ('SAM-GHEE-200ML', 5),
      ('SAM-GHEE-500ML', 6),
      ('SAM-CHANDAN-25G', 26),
      ('SAM-CHANDAN-50G', 14),
      ('SAM-VIBHUTI-100G', 50),
      ('SAM-VIBHUTI-250G', 30),
      ('SAM-SANDAL-50G', 15),
      ('SAM-SANDAL-100G', 8),
      ('SAM-AKSHATA-250G', 35),
      ('SAM-AKSHATA-500G', 20),
      ('SAM-PAKKU-100G', 28),
      ('SAM-PAKKU-250G', 10),
      ('SAM-NAVA-250G', 20),
      ('SAM-NAVA-500G', 11),
      ('SAM-OIL-500ML', 24),
      ('SAM-OIL-1L', 12),
      ('SAM-ROSE-200ML', 3),
      ('SAM-THREAD-1ROLL', 60),
      ('SAM-THREAD-3ROLL', 25),
      ('SAM-THORANAM-1M', 16),
      ('SAM-COPRA-2PC', 30),
      ('SAM-COPRA-4PC', 15),
      ('SAM-HONEY-250G', 18),
      ('SAM-HONEY-500G', 9),
      ('SAM-JAGGERY-500G', 26),
      ('SAM-JAGGERY-1KG', 13),
      ('SAM-KALKANDU-250G', 22),
      ('SAM-KALKANDU-500G', 9),
      ('SAM-DARBHA-1PC', 4),
      ('SAM-POONAL-3PC', 40),
      ('SAM-POONAL-9PC', 15),
      ('SAM-SAFFRON-1G', 2),
      ('SAM-PANNEER-100ML', 33),
      ('SAM-PANNEER-200ML', 17),
      ('SAM-PETALS-100G', 19),
      ('SAM-PETALS-250G', 8),
      ('SAM-SAMITHU-1KG', 14),
      ('SAM-SAMITHU-2KG', 7),
      ('SAM-INACTIVE-1PC', 10),
      ('SSN-HIDDEN-1PC', 10)
    ) as s(sku, qty)
    join public.product_variants pv on pv.sku = s.sku
    order by s.sku
  loop
    perform private.receive_stock_core(r.id, r.qty, 'fixture seed', 'seed:fixture-v1', 'seed-fixture-v1-' || r.sku);
  end loop;

  -- the one fixture variant with reserved > 0 (still in stock: 40 on hand, 2 reserved)
  perform public.reserve_stock(
    (select jsonb_build_array(jsonb_build_object('variant_id', pv.id, 'quantity', 2))
       from public.product_variants pv where pv.sku = 'SAM-TUR-100G'),
    'seed:fixture-v1', 'seed-fixture-v1-reserve');
end $$;

-- ===== kits (04a-poojas-kits, spec Part A FR-12, Part C §3.1; contract: tests/fixtures/kits.ts, checked by
-- supabase/tests/45_kit_fixture_contract.test.sql) =====
-- Reuses existing fixture variants only (never LMP-KUTHU-*); no product, variant, price, MRP or stock row changes.
-- Order: insert types, poojas, kits and tiers inactive; insert the recipe lines; then activate where not active and
-- set each kit's default / popular tier where different, so the guards run once and a re-run updates nothing and
-- writes no audit entry. Kit C "Over MRP" (above_mrp_total) stays inactive for ever. Tamil strings are invented.
insert into public.pooja_types (id, slug, name, sort_order, is_active)
values
  ('5eed1a00-0000-4000-8000-000000000001', 'homam', 'Homam', 10, false),
  ('5eed1a00-0000-4000-8000-000000000002', 'vratam', 'Vratam', 20, false),
  ('5eed1a00-0000-4000-8000-000000000003', 'house-pooja', 'House pooja', 30, false)
on conflict (id) do nothing;

insert into public.poojas (id, pooja_type_id, slug, name, name_ta, image_path, sort_order, is_active)
values
  ('5eed1b00-0000-4000-8000-000000000001', '5eed1a00-0000-4000-8000-000000000001', 'ganapathy-homam', 'Ganapathy Homam',
   'கணபதி ஹோமம்', 'fixtures/lotus.svg', 10, false),
  ('5eed1b00-0000-4000-8000-000000000002', '5eed1a00-0000-4000-8000-000000000002', 'varalakshmi-vratam',
   'Varalakshmi Vratam', null, null, 20, false),
  ('5eed1b00-0000-4000-8000-000000000003', '5eed1a00-0000-4000-8000-000000000003', 'griha-pravesam', 'Griha Pravesam',
   null, null, 30, false),
  ('5eed1b00-0000-4000-8000-000000000004', null, 'fx-inactive-pooja', 'Fixture Inactive Pooja', null, null, 990, false)
on conflict (id) do nothing;

insert into public.kits (id, pooja_id, slug, name, name_ta, image_path, sort_order, is_active)
values
  ('5eed1c00-0000-4000-8000-000000000001', '5eed1b00-0000-4000-8000-000000000001', 'ganapathy-homam-kit',
   'Ganapathy Homam Kit', 'கணபதி ஹோமம் பொருட்கள்', 'fixtures/camphor.svg', 10, false),
  ('5eed1c00-0000-4000-8000-000000000002', '5eed1b00-0000-4000-8000-000000000004', 'navagraha-shanti-kit',
   'Navagraha Shanti Kit', null, null, 20, false),
  ('5eed1c00-0000-4000-8000-000000000003', '5eed1b00-0000-4000-8000-000000000002', 'fx-inactive-kit',
   'Fixture Inactive Kit', null, null, 990, false)
on conflict (id) do nothing;

insert into public.kit_tiers (id, kit_id, slug, name, name_ta, sort_order, is_active, pricing_mode, fixed_price_paise,
                              discount_type, discount_value)
values
  ('5eed1d00-0000-4000-8000-000000000001', '5eed1c00-0000-4000-8000-000000000001', 'basic', 'Basic', null, 10, false,
   'calculated', null, 'none', 0),
  ('5eed1d00-0000-4000-8000-000000000002', '5eed1c00-0000-4000-8000-000000000001', 'standard', 'Standard',
   'நடுத்தர தொகுப்பு', 20, false, 'calculated', null, 'percent', 1000),
  ('5eed1d00-0000-4000-8000-000000000003', '5eed1c00-0000-4000-8000-000000000001', 'complete', 'Complete', null, 30,
   false, 'calculated', null, 'percent', 2000),
  ('5eed1d00-0000-4000-8000-000000000004', '5eed1c00-0000-4000-8000-000000000002', 'standard', 'Standard', null, 10,
   false, 'fixed', 49900, 'none', 0),
  ('5eed1d00-0000-4000-8000-000000000005', '5eed1c00-0000-4000-8000-000000000003', 'draft', 'Draft', null, 10, false,
   'calculated', null, 'none', 0),
  ('5eed1d00-0000-4000-8000-000000000006', '5eed1c00-0000-4000-8000-000000000003', 'over-mrp', 'Over MRP', null, 20,
   false, 'fixed', 30000, 'none', 0)
on conflict (id) do nothing;

-- recipe lines in display order (included first, then optional); kit C "Draft" has none
insert into public.kit_tier_components (id, tier_id, variant_id, role, quantity, sort_order)
select l.id::uuid, l.tier_id::uuid, pv.id, l.role, l.quantity, l.sort_order
from (values
  -- kit A · Basic
  ('5eed1e00-0000-4000-8000-000000000001', '5eed1d00-0000-4000-8000-000000000001', 'SAM-CAMPHOR-10G', 'included', 1, 10),
  ('5eed1e00-0000-4000-8000-000000000002', '5eed1d00-0000-4000-8000-000000000001', 'SAM-KUM-100G', 'included', 1, 20),
  ('5eed1e00-0000-4000-8000-000000000003', '5eed1d00-0000-4000-8000-000000000001', 'SAM-WICK-100', 'included', 2, 30),
  ('5eed1e00-0000-4000-8000-000000000004', '5eed1d00-0000-4000-8000-000000000001', 'SAM-VIBHUTI-100G', 'included', 1, 40),
  -- kit A · Standard (Basic + 8 included; extras: kumkum, small panchapatra)
  ('5eed1e00-0000-4000-8000-000000000011', '5eed1d00-0000-4000-8000-000000000002', 'SAM-CAMPHOR-10G', 'included', 1, 10),
  ('5eed1e00-0000-4000-8000-000000000012', '5eed1d00-0000-4000-8000-000000000002', 'SAM-KUM-100G', 'included', 1, 20),
  ('5eed1e00-0000-4000-8000-000000000013', '5eed1d00-0000-4000-8000-000000000002', 'SAM-WICK-100', 'included', 2, 30),
  ('5eed1e00-0000-4000-8000-000000000014', '5eed1d00-0000-4000-8000-000000000002', 'SAM-VIBHUTI-100G', 'included', 1, 40),
  ('5eed1e00-0000-4000-8000-000000000015', '5eed1d00-0000-4000-8000-000000000002', 'INC-SANDAL-50G', 'included', 1, 50),
  ('5eed1e00-0000-4000-8000-000000000016', '5eed1d00-0000-4000-8000-000000000002', 'INC-SAMBRANI-12PC', 'included', 1, 60),
  ('5eed1e00-0000-4000-8000-000000000017', '5eed1d00-0000-4000-8000-000000000002', 'FLW-JASMINE-1M', 'included', 1, 70),
  ('5eed1e00-0000-4000-8000-000000000018', '5eed1d00-0000-4000-8000-000000000002', 'SAM-THREAD-1ROLL', 'included', 1, 80),
  ('5eed1e00-0000-4000-8000-000000000019', '5eed1d00-0000-4000-8000-000000000002', 'SAM-POONAL-3PC', 'included', 1, 90),
  ('5eed1e00-0000-4000-8000-00000000001a', '5eed1d00-0000-4000-8000-000000000002', 'SAM-COPRA-2PC', 'included', 1, 100),
  ('5eed1e00-0000-4000-8000-00000000001b', '5eed1d00-0000-4000-8000-000000000002', 'SAM-AKSHATA-250G', 'included', 1, 110),
  ('5eed1e00-0000-4000-8000-00000000001c', '5eed1d00-0000-4000-8000-000000000002', 'SAM-PANNEER-100ML', 'included', 1, 120),
  ('5eed1e00-0000-4000-8000-00000000001d', '5eed1d00-0000-4000-8000-000000000002', 'SAM-KUM-100G', 'optional', 1, 130),
  ('5eed1e00-0000-4000-8000-00000000001e', '5eed1d00-0000-4000-8000-000000000002', 'UTN-PANCHA-SMALL', 'optional', 1, 140),
  -- kit A · Complete (Standard included + large panchapatra, which has no stock)
  ('5eed1e00-0000-4000-8000-000000000021', '5eed1d00-0000-4000-8000-000000000003', 'SAM-CAMPHOR-10G', 'included', 1, 10),
  ('5eed1e00-0000-4000-8000-000000000022', '5eed1d00-0000-4000-8000-000000000003', 'SAM-KUM-100G', 'included', 1, 20),
  ('5eed1e00-0000-4000-8000-000000000023', '5eed1d00-0000-4000-8000-000000000003', 'SAM-WICK-100', 'included', 2, 30),
  ('5eed1e00-0000-4000-8000-000000000024', '5eed1d00-0000-4000-8000-000000000003', 'SAM-VIBHUTI-100G', 'included', 1, 40),
  ('5eed1e00-0000-4000-8000-000000000025', '5eed1d00-0000-4000-8000-000000000003', 'INC-SANDAL-50G', 'included', 1, 50),
  ('5eed1e00-0000-4000-8000-000000000026', '5eed1d00-0000-4000-8000-000000000003', 'INC-SAMBRANI-12PC', 'included', 1, 60),
  ('5eed1e00-0000-4000-8000-000000000027', '5eed1d00-0000-4000-8000-000000000003', 'FLW-JASMINE-1M', 'included', 1, 70),
  ('5eed1e00-0000-4000-8000-000000000028', '5eed1d00-0000-4000-8000-000000000003', 'SAM-THREAD-1ROLL', 'included', 1, 80),
  ('5eed1e00-0000-4000-8000-000000000029', '5eed1d00-0000-4000-8000-000000000003', 'SAM-POONAL-3PC', 'included', 1, 90),
  ('5eed1e00-0000-4000-8000-00000000002a', '5eed1d00-0000-4000-8000-000000000003', 'SAM-COPRA-2PC', 'included', 1, 100),
  ('5eed1e00-0000-4000-8000-00000000002b', '5eed1d00-0000-4000-8000-000000000003', 'SAM-AKSHATA-250G', 'included', 1, 110),
  ('5eed1e00-0000-4000-8000-00000000002c', '5eed1d00-0000-4000-8000-000000000003', 'SAM-PANNEER-100ML', 'included', 1, 120),
  ('5eed1e00-0000-4000-8000-00000000002d', '5eed1d00-0000-4000-8000-000000000003', 'UTN-PANCHA-LARGE', 'included', 1, 130),
  -- kit B · Standard (rose water low stock; a hidden-category item)
  ('5eed1e00-0000-4000-8000-000000000031', '5eed1d00-0000-4000-8000-000000000004', 'SAM-ROSE-200ML', 'included', 1, 10),
  ('5eed1e00-0000-4000-8000-000000000032', '5eed1d00-0000-4000-8000-000000000004', 'SSN-HIDDEN-1PC', 'included', 1, 20),
  ('5eed1e00-0000-4000-8000-000000000033', '5eed1d00-0000-4000-8000-000000000004', 'SAM-CAMPHOR-10G', 'included', 1, 30),
  -- kit C · Over MRP (₹300 on an MRP total of ₹249; never activated)
  ('5eed1e00-0000-4000-8000-000000000041', '5eed1d00-0000-4000-8000-000000000006', 'SAM-CAMPHOR-25G', 'included', 1, 10)
) as l(id, tier_id, sku, role, quantity, sort_order)
join public.product_variants pv on pv.sku = l.sku
on conflict (id) do nothing;

-- activation (guards run; each statement touches only rows not yet in their final state)
update public.pooja_types set is_active = true
 where id in ('5eed1a00-0000-4000-8000-000000000001', '5eed1a00-0000-4000-8000-000000000002') and not is_active;
update public.poojas set is_active = true
 where id in ('5eed1b00-0000-4000-8000-000000000001', '5eed1b00-0000-4000-8000-000000000002',
              '5eed1b00-0000-4000-8000-000000000003') and not is_active;
update public.kit_tiers set is_active = true
 where id in ('5eed1d00-0000-4000-8000-000000000001', '5eed1d00-0000-4000-8000-000000000002',
              '5eed1d00-0000-4000-8000-000000000003', '5eed1d00-0000-4000-8000-000000000004') and not is_active;
update public.kits k set default_tier_id = v.default_tier_id, popular_tier_id = v.popular_tier_id
from (values
  ('5eed1c00-0000-4000-8000-000000000001'::uuid, '5eed1d00-0000-4000-8000-000000000002'::uuid,
   '5eed1d00-0000-4000-8000-000000000002'::uuid),
  ('5eed1c00-0000-4000-8000-000000000002'::uuid, '5eed1d00-0000-4000-8000-000000000004'::uuid, null::uuid)
) as v(kit_id, default_tier_id, popular_tier_id)
where k.id = v.kit_id and (k.default_tier_id, k.popular_tier_id) is distinct from (v.default_tier_id, v.popular_tier_id);
update public.kits set is_active = true
 where id in ('5eed1c00-0000-4000-8000-000000000001', '5eed1c00-0000-4000-8000-000000000002') and not is_active;
