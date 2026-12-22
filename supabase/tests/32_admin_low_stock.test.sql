-- 03b step 5 · public.admin_low_stock(p_status, p_limit, p_offset) → (variant_id, sku, label, label_ta, product_id,
-- product_name, product_name_ta, on_hand, reserved, available, low_stock_threshold, stock_status, total_count,
-- out_count, low_count). Spec Part A §4 section 4.
--   AC-12 active variants of active products with available (on_hand − reserved) ≤ threshold; order available asc,
--         lower(product name), variant sort_order, id; stock_status out_of_stock iff available ≤ 0; p_status
--         out/low/null filters rows and total_count, in_stock → nothing; out_count / low_count always cover the
--         whole list; an active product in an INACTIVE category is listed; inactive variant / product excluded;
--         limit clamp 1..100, offset clamp 0..10 000
--   AC-13 the list equals a direct query of the rule over the whole database, and equals admin_stock_variants'
--         low_stock ∪ out_of_stock restricted to active variant + active product; own boundary rows: threshold 0
--         and available 0 listed, threshold 0 and available 1 not, available = threshold listed, reserved stock
--         reducing available listed
--   AC-11 / AC-29 early gate: FO, PC, PR and a customer get 0 rows (so no out_count / low_count either)
-- Red first: fails on `function public.admin_low_stock(...) does not exist`.
-- The function lists the whole database (seed rows too), so own-row assertions filter by SKU prefix after reading
-- every page; global assertions compare with direct queries. Own rows: ids a3200000-…, SKUs TST-P32-….
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

select tests.create_user('p32-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p32-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p32-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p32-pc', array['priest_coordinator']::public.staff_role[]);
select tests.create_user('p32-pr', array['prohithar']::public.staff_role[]);
select tests.create_user('p32-customer');

-- ===== fixtures (postgres): inactive category, active products "P32 apple" / "P32 Banana" (C-collation order
-- would put Banana first; lower() puts apple first), one inactive product =====
insert into public.categories (id, slug, name, is_active) values
  ('a3200000-0000-4000-8000-000000000001', 'tst-p32-cat', 'P32 Hidden category', false);
insert into public.products (id, category_id, slug, name, name_ta, is_active) values
  ('a3200000-0000-4000-8000-000000000011', 'a3200000-0000-4000-8000-000000000001', 'tst-p32-apple', 'P32 apple', 'பி32 ஆப்பிள்', true),
  ('a3200000-0000-4000-8000-000000000012', 'a3200000-0000-4000-8000-000000000001', 'tst-p32-banana', 'P32 Banana', null, true),
  ('a3200000-0000-4000-8000-000000000013', 'a3200000-0000-4000-8000-000000000001', 'tst-p32-off', 'P32 Off product', null, false);
insert into public.product_variants (id, product_id, sku, label, label_ta, price_paise, mrp_paise, low_stock_threshold, sort_order, is_active) values
  ('a3200000-0000-4000-8000-000000000021', 'a3200000-0000-4000-8000-000000000011', 'TST-P32-A1', 'A1 out', 'அ1', 1000, 1000, 5, 1, true),
  ('a3200000-0000-4000-8000-000000000022', 'a3200000-0000-4000-8000-000000000011', 'TST-P32-A2', 'A2 at threshold', null, 1000, 1000, 5, 2, true),
  ('a3200000-0000-4000-8000-000000000023', 'a3200000-0000-4000-8000-000000000011', 'TST-P32-A3', 'A3 one above', null, 1000, 1000, 5, 3, true),
  ('a3200000-0000-4000-8000-000000000024', 'a3200000-0000-4000-8000-000000000011', 'TST-P32-A4', 'A4 t0 empty', null, 1000, 1000, 0, 4, true),
  ('a3200000-0000-4000-8000-000000000025', 'a3200000-0000-4000-8000-000000000011', 'TST-P32-A5', 'A5 t0 one', null, 1000, 1000, 0, 5, true),
  ('a3200000-0000-4000-8000-000000000026', 'a3200000-0000-4000-8000-000000000011', 'TST-P32-A6', 'A6 reserved', null, 1000, 1000, 5, 6, true),
  ('a3200000-0000-4000-8000-000000000027', 'a3200000-0000-4000-8000-000000000011', 'TST-P32-A7', 'A7 three', null, 1000, 1000, 5, 7, true),
  ('a3200000-0000-4000-8000-000000000031', 'a3200000-0000-4000-8000-000000000012', 'TST-P32-B1', 'B1 three', null, 1000, 1000, 5, 1, true),
  ('a3200000-0000-4000-8000-000000000032', 'a3200000-0000-4000-8000-000000000012', 'TST-P32-B2', 'B2 three', null, 1000, 1000, 5, 2, true),
  ('a3200000-0000-4000-8000-000000000041', 'a3200000-0000-4000-8000-000000000011', 'TST-P32-X1', 'X1 inactive variant', null, 1000, 1000, 5, 9, false),
  ('a3200000-0000-4000-8000-000000000051', 'a3200000-0000-4000-8000-000000000013', 'TST-P32-Y1', 'Y1 inactive product', null, 1000, 1000, 5, 1, true);
select private.receive_stock_core(v, q, 'P32 stock', null, 'p32-' || v)
  from (values ('a3200000-0000-4000-8000-000000000022'::uuid, 5), ('a3200000-0000-4000-8000-000000000023'::uuid, 6),
               ('a3200000-0000-4000-8000-000000000025'::uuid, 1), ('a3200000-0000-4000-8000-000000000026'::uuid, 10),
               ('a3200000-0000-4000-8000-000000000027'::uuid, 3), ('a3200000-0000-4000-8000-000000000031'::uuid, 3),
               ('a3200000-0000-4000-8000-000000000032'::uuid, 3)) s(v, q);
select public.reserve_stock('[{"variant_id": "a3200000-0000-4000-8000-000000000026", "quantity": 8}]', 'order:P32-ORDER-1', 'p32-res-1');

-- in-file pagers (rolled back; run as the caller): every page of the list, in list order
create function tests.p32_all(p_status public.stock_status) returns table (ord bigint, variant_id uuid, sku text,
  stock_status public.stock_status, available integer, total_count bigint, out_count bigint, low_count bigint)
language plpgsql as $$
declare v_off integer := 0; v_n integer;
begin
  loop
    return query select v_off + row_number() over (), l.variant_id, l.sku, l.stock_status, l.available,
                        l.total_count, l.out_count, l.low_count
                   from public.admin_low_stock(p_status, 100, v_off) l;
    get diagnostics v_n = row_count;
    exit when v_n < 100;
    v_off := v_off + 100;
  end loop;
end $$;
create function tests.p32_asv(p_stock public.stock_status) returns table (variant_id uuid, variant_is_active boolean,
  product_is_active boolean)
language plpgsql as $$
declare v_off integer := 0; v_n integer;
begin
  loop
    return query select s.variant_id, s.variant_is_active, s.product_is_active
                   from public.admin_stock_variants(null, p_stock, 100, v_off) s;
    get diagnostics v_n = row_count;
    exit when v_n < 100;
    v_off := v_off + 100;
  end loop;
end $$;
-- the rule, read directly (postgres bypasses RLS)
create function tests.p32_rule() returns table (variant_id uuid, available integer, st text)
language sql stable security definer set search_path = '' as $$
  select pv.id, il.on_hand - il.reserved,
         case when il.on_hand - il.reserved <= 0 then 'out_of_stock' else 'low_stock' end
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    join public.inventory_levels il on il.variant_id = pv.id
   where pv.is_active and p.is_active and il.on_hand - il.reserved <= pv.low_stock_threshold
   order by il.on_hand - il.reserved, lower(p.name), pv.sort_order, pv.id $$;
grant execute on function tests.p32_all(public.stock_status), tests.p32_asv(public.stock_status), tests.p32_rule()
  to anon, authenticated, service_role;

-- ===== AC-12 own rows (as SA) =====
select tests.as('p32-sa');
select is((select array_agg(sku order by ord) from tests.p32_all(null) where sku like 'TST-P32-%'),
  array['TST-P32-A1', 'TST-P32-A4', 'TST-P32-A6', 'TST-P32-A7', 'TST-P32-B1', 'TST-P32-B2', 'TST-P32-A2'],
  'AC-12 own rows in order: available asc, then lower(product name) (apple before Banana), sort_order');
select is((select array_agg(sku || ':' || stock_status::text order by ord) from tests.p32_all(null) where sku like 'TST-P32-%'),
  array['TST-P32-A1:out_of_stock', 'TST-P32-A4:out_of_stock', 'TST-P32-A6:low_stock', 'TST-P32-A7:low_stock',
        'TST-P32-B1:low_stock', 'TST-P32-B2:low_stock', 'TST-P32-A2:low_stock'],
  'AC-12 stock_status is out_of_stock iff available ≤ 0, else low_stock');
select is((select l.sku || '|' || l.label || '|' || l.label_ta || '|' || l.product_id || '|' || l.product_name || '|' || l.product_name_ta
                  || '|' || l.on_hand || '|' || l.reserved || '|' || l.available || '|' || l.low_stock_threshold
             from public.admin_low_stock(null, 100, 0) l where l.variant_id = 'a3200000-0000-4000-8000-000000000021'),
  'TST-P32-A1|A1 out|அ1|a3200000-0000-4000-8000-000000000011|P32 apple|பி32 ஆப்பிள்|0|0|0|5',
  'AC-12 every column of a row (SKU, labels incl. Tamil, product, figures, threshold)');
select is((select on_hand || '/' || reserved || '/' || available from tests.p32_all(null) a
             join public.inventory_levels il using (variant_id) where a.sku = 'TST-P32-A6'),
  '10/8/2', 'AC-13 reserved stock reduces available: on hand 10 > threshold 5, but 10 − 8 = 2 is listed');
select ok(exists (select 1 from tests.p32_all(null) where sku = 'TST-P32-A2'), 'AC-13 available exactly = threshold is listed');
select ok(not exists (select 1 from tests.p32_all(null) where sku = 'TST-P32-A3'), 'AC-13 available threshold + 1 is not listed');
select ok(exists (select 1 from tests.p32_all(null) where sku = 'TST-P32-A4'), 'AC-13 threshold 0 and available 0 is listed (out of stock)');
select ok(not exists (select 1 from tests.p32_all(null) where sku = 'TST-P32-A5'), 'AC-13 threshold 0 and available 1 is not listed');
select ok(not exists (select 1 from tests.p32_all(null) where sku = 'TST-P32-X1'), 'AC-12 an inactive variant is excluded');
select ok(not exists (select 1 from tests.p32_all(null) where sku = 'TST-P32-Y1'), 'AC-12 a variant of an inactive product is excluded');
select ok(exists (select 1 from tests.p32_all(null) where sku like 'TST-P32-%'), 'AC-12 an active product in an inactive category is listed');

-- ===== AC-12 p_status and counts =====
select is((select array_agg(sku order by ord) from tests.p32_all('out_of_stock') where sku like 'TST-P32-%'),
  array['TST-P32-A1', 'TST-P32-A4'], 'AC-12 p_status out_of_stock → only out-of-stock rows');
select is((select array_agg(sku order by ord) from tests.p32_all('low_stock') where sku like 'TST-P32-%'),
  array['TST-P32-A6', 'TST-P32-A7', 'TST-P32-B1', 'TST-P32-B2', 'TST-P32-A2'], 'AC-12 p_status low_stock → only low rows');
select is((select count(*)::int from public.admin_low_stock('in_stock', 100, 0)), 0, 'AC-12 p_status in_stock matches nothing');
select is((select array_agg(distinct stock_status::text) from tests.p32_all('out_of_stock')), array['out_of_stock'],
  'AC-12 p_status out_of_stock returns no low row (whole list)');
select is((select array_agg(distinct total_count) from tests.p32_all(null)),
  array[(select count(*) from tests.p32_rule())], 'AC-12 total_count (no filter) = the rule count over the whole database');
select is((select array_agg(distinct total_count) from tests.p32_all('out_of_stock')),
  array[(select count(*) from tests.p32_rule() where st = 'out_of_stock')], 'AC-12 total_count follows p_status (out)');
select is((select array_agg(distinct total_count) from tests.p32_all('low_stock')),
  array[(select count(*) from tests.p32_rule() where st = 'low_stock')], 'AC-12 total_count follows p_status (low)');
select is((select array_agg(distinct out_count::text || '/' || low_count::text) from tests.p32_all(s))
          , array[(select count(*) filter (where st = 'out_of_stock') || '/' || count(*) filter (where st = 'low_stock') from tests.p32_rule())],
  'AC-12 out_count / low_count cover the whole list with p_status ' || coalesce(s::text, 'null'))
  from unnest(array[null, 'out_of_stock', 'low_stock']::public.stock_status[]) s;

-- ===== AC-12 clamps =====
select is((select count(*)::int from public.admin_low_stock(null, 0, 0)), 1, 'AC-12 limit 0 is clamped to 1');
select is((select count(*)::int from public.admin_low_stock(null, 1000, 0)),
  least((select count(*) from tests.p32_rule()), 100)::int, 'AC-12 limit 1000 is clamped to 100');
select is((select count(*)::int from public.admin_low_stock(null, null, null)),
  least((select count(*) from tests.p32_rule()), 25)::int, 'AC-12 null limit / offset fall back to 25 / 0');
select is((select variant_id from public.admin_low_stock(null, 1, -5)), (select variant_id from public.admin_low_stock(null, 1, 0)),
  'AC-12 a negative offset is clamped to 0');
select is((select count(*)::int from public.admin_low_stock(null, 100, 1000000000)), 0,
  'AC-12 a huge offset is clamped (10 000) and returns no rows');

-- ===== AC-13 same rule as everywhere =====
select results_eq($$ select variant_id from tests.p32_all(null) order by ord $$,
                  $$ select variant_id from tests.p32_rule() $$,
  'AC-13 the whole list (all pages, in order) equals a direct query of the rule');
select set_eq($$ select variant_id from tests.p32_all(null) $$,
              $$ select variant_id from tests.p32_asv('low_stock') where variant_is_active and product_is_active
                 union all
                 select variant_id from tests.p32_asv('out_of_stock') where variant_is_active and product_is_active $$,
  'AC-13 the list = admin_stock_variants low_stock ∪ out_of_stock on active variants of active products');
select tests.as('p32-io');
select results_eq($$ select variant_id from tests.p32_all(null) order by ord $$,
                  $$ select variant_id from tests.p32_rule() $$,
  'AC-11 inventory_operator gets the same list');

-- ===== AC-11 / AC-29 early gate =====
select tests.as('p32-fo');
select is((select count(*)::int from public.admin_low_stock(null, 100, 0)), 0, 'AC-11 fulfilment_operator gets 0 rows (no counts either)');
select tests.as('p32-pc');
select is((select count(*)::int from public.admin_low_stock(null, 100, 0)), 0, 'AC-11 priest_coordinator gets 0 rows');
select tests.as('p32-pr');
select is((select count(*)::int from public.admin_low_stock(null, 100, 0)), 0, 'AC-11 prohithar gets 0 rows');
select tests.as('p32-customer');
select is((select count(*)::int from public.admin_low_stock(null, 1, 0)), 0, 'AC-11 a customer gets 0 rows (no out_count / low_count)');

select tests.as('postgres');
select * from finish();
rollback;
