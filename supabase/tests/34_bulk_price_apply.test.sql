-- 03b step 7 · public.bulk_price_apply(p_mode, p_value, p_apply_to_mrp, p_variant_ids, p_expected_price_paise,
-- p_expected_mrp_paise, p_batch_id) → (variant_id, sku, old_price_paise, new_price_paise, old_mrp_paise,
-- new_mrp_paise, changed, replayed). Spec Part A §4 section 7.
--   early gate: only store_admin (IO, FO, customer → 42501)
--   AC-21 all or nothing: one invalid row of 12 → BULK_PRICE_INVALID with DETAIL rows [{variant_id, sku, code}]
--         for EVERY invalid row, sorted by SKU; 0 prices, 0 audit entries, 0 updated_by changes. A valid batch
--         updates changed rows only (updated_by = the SA), leaves "no change" rows untouched, reprices inactive
--         variants; result rows ordered by id with changed flags
--   AC-19 MRP changes only when ticked
--   AC-22 PRICES_CHANGED (price or MRP moved; DETAIL variant_ids sorted), VARIANT_UNAVAILABLE, INVALID_SELECTION
--         (duplicates, length mismatch, null element, 0 rows), BULK_TOO_MANY (501), INVALID_IDEMPOTENCY_KEY (null
--         batch), INVALID_PRICE_RULE; an active-flag-only change is not stale
--   AC-24 replay (same rows, superset) writes nothing and reports from the audit; a set that does not contain
--         the audited rows → IDEMPOTENCY_CONFLICT; replay after a later single edit still writes nothing
-- Red first: fails on `function public.bulk_price_apply(...) does not exist`.
-- Negative control (run once by the tester, not committed): a reference that updates row by row in a loop and
-- raises at the first bad row without the pre-check turns "0 audit entries" red.
-- Own rows only (ids a3400000-…, SKUs TST-P34-…); passes with or without seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(51);

select tests.create_user('p34-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p34-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p34-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p34-customer');

-- ===== fixtures (postgres) =====
insert into public.categories (id, slug, name, is_active) values
  ('a3400000-0000-4000-8000-000000000001', 'tst-p34-cat', 'P34 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a3400000-0000-4000-8000-000000000011', 'a3400000-0000-4000-8000-000000000001', 'tst-p34-prod', 'P34 Product', true);
-- V01–V09 change (+10 %), V10 inactive changes, V11 rounds back (no change), V12 / V13 break price ≤ MRP, V14 spare
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, sort_order, is_active)
select ('a3400000-0000-4000-8000-0000000001' || lpad(i::text, 2, '0'))::uuid, 'a3400000-0000-4000-8000-000000000011',
       'TST-P34-' || lpad(i::text, 2, '0'), 'V' || i,
       case when i <= 10 then i * 1000 when i = 11 then 100 when i = 12 then 5000 when i = 13 then 3000 else 2000 end,
       case when i <= 10 then i * 1000 + 1000 when i = 11 then 200 when i = 12 then 5000 when i = 13 then 3000 else 4000 end,
       i, i <> 10
from generate_series(1, 14) i;

-- in-file helpers (rolled back)
create function tests.p34_v(i int) returns uuid language sql immutable as $$
  select ('a3400000-0000-4000-8000-0000000001' || lpad(i::text, 2, '0'))::uuid $$;
create function tests.p34_vs(a int, b int) returns uuid[] language sql immutable as $$
  select array_agg(tests.p34_v(i) order by i) from generate_series(a, b) i $$;
-- apply with the CURRENT prices as the expected ones, as the caller (no definer)
create function tests.p34_apply(p_mode text, p_value bigint, p_mrp boolean, p_ids uuid[], p_batch uuid)
returns table (variant_id uuid, sku text, old_price_paise bigint, new_price_paise bigint, old_mrp_paise bigint,
               new_mrp_paise bigint, changed boolean, replayed boolean)
language plpgsql as $$
#variable_conflict use_column
declare ep bigint[]; em bigint[];
begin
  select array_agg(pv.price_paise order by o.n), array_agg(pv.mrp_paise order by o.n) into ep, em
    from unnest(p_ids) with ordinality as o(id, n) join public.product_variants pv on pv.id = o.id;
  return query select * from public.bulk_price_apply(p_mode, p_value, p_mrp, p_ids, ep, em, p_batch);
end $$;
create function tests.p34_err(p_sql text) returns text language plpgsql as $$
declare v_state text; v_msg text; v_detail text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail;
  return v_state || '|' || v_msg || '|' || coalesce(v_detail, '');
end $$;
create function tests.p34_code(p_sql text) returns text language sql as $$ select split_part(tests.p34_err(p_sql), '|', 2) $$;
create function tests.p34_detail(p_sql text) returns jsonb language sql as $$
  select nullif(split_part(tests.p34_err(p_sql), '|', 3), '')::jsonb $$;
-- reads bypassing RLS
create function tests.p34_state() returns text language sql stable security definer set search_path = '' as $$
  select md5(string_agg(pv::text, ',' order by pv.id)) from public.product_variants pv where pv.sku like 'TST-P34-%' $$;
create function tests.p34_updates(p_batch uuid default null) returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.audit_log a
   where a.action = 'product_variant.updated' and a.entity_id::text like 'a3400000-%'
     and (p_batch is null or a.details ->> 'batch_id' = p_batch::text) $$;
create function tests.p34_price(i int) returns text language sql stable security definer set search_path = '' as $$
  select pv.price_paise || '/' || pv.mrp_paise from public.product_variants pv where pv.id = tests.p34_v(i) $$;
grant execute on all functions in schema tests to authenticated, service_role;

create temp table p34_snap on commit drop as select tests.p34_state() as s;
grant select on p34_snap to authenticated;

-- ===== early gate =====
select tests.as('p34-io');
select throws_ok($$ select * from tests.p34_apply('percent', 1000, false, tests.p34_vs(1, 2), 'b3400000-0000-4000-8000-0000000000a0') $$,
  '42501', null, 'AC-29 inventory_operator cannot apply bulk prices (42501)');
select tests.as('p34-fo');
select throws_ok($$ select * from tests.p34_apply('percent', 1000, false, tests.p34_vs(1, 2), 'b3400000-0000-4000-8000-0000000000a0') $$,
  '42501', null, 'AC-29 fulfilment_operator cannot apply bulk prices (42501)');
select tests.as('p34-customer');
select throws_ok($$ select * from tests.p34_apply('percent', 1000, false, tests.p34_vs(1, 2), 'b3400000-0000-4000-8000-0000000000a0') $$,
  '42501', null, 'AC-29 a customer cannot apply bulk prices (42501)');

-- ===== AC-21 all or nothing =====
select tests.as('p34-sa');
select is(tests.p34_code($$ select * from tests.p34_apply('percent', 1000, false, tests.p34_vs(1, 12), 'b3400000-0000-4000-8000-0000000000b1') $$),
  'BULK_PRICE_INVALID', 'AC-21 12 rows with one invalid (+10 % takes V12 above its MRP) → BULK_PRICE_INVALID');
select is(tests.p34_detail($$ select * from tests.p34_apply('percent', 1000, false, tests.p34_vs(1, 12), 'b3400000-0000-4000-8000-0000000000b1') $$),
  jsonb_build_object('rows', jsonb_build_array(jsonb_build_object('variant_id', tests.p34_v(12), 'sku', 'TST-P34-12', 'code', 'PRICE_ABOVE_MRP'))),
  'AC-21 DETAIL lists the invalid row with variant id, SKU and code');
select is(tests.p34_detail($$ select * from tests.p34_apply('percent', 1000, false, tests.p34_vs(1, 13), 'b3400000-0000-4000-8000-0000000000b1') $$),
  jsonb_build_object('rows', jsonb_build_array(
    jsonb_build_object('variant_id', tests.p34_v(12), 'sku', 'TST-P34-12', 'code', 'PRICE_ABOVE_MRP'),
    jsonb_build_object('variant_id', tests.p34_v(13), 'sku', 'TST-P34-13', 'code', 'PRICE_ABOVE_MRP'))),
  'AC-21 DETAIL lists EVERY invalid row, sorted by SKU');
select is(tests.p34_detail($$ select * from tests.p34_apply('percent', -9000, false, array[tests.p34_v(11), tests.p34_v(1)], 'b3400000-0000-4000-8000-0000000000b1') $$),
  jsonb_build_object('rows', jsonb_build_array(
    jsonb_build_object('variant_id', tests.p34_v(11), 'sku', 'TST-P34-11', 'code', 'PRICE_NOT_POSITIVE'))),
  'AC-21 apply re-computes the row rules (₹1 − 90 % → PRICE_NOT_POSITIVE)');
select is(tests.p34_state(), (select s from p34_snap), 'AC-21 refused batches changed no price, MRP or updated_by');
select is(tests.p34_updates(), 0, 'AC-21 refused batches wrote 0 audit entries');

select is((select count(*)::int || '/' || count(*) filter (where changed) || '/' || count(*) filter (where replayed)
             from tests.p34_apply('percent', 1000, false, tests.p34_vs(1, 11), 'b3400000-0000-4000-8000-0000000000b2')),
  '11/10/0', 'AC-21 a valid batch of 11: 11 result rows, 10 changed, none replayed');
select is(tests.p34_price(1) || ' ' || tests.p34_price(2) || ' ' || tests.p34_price(9), '1100/2000 2200/3000 9900/10000',
  'AC-21 changed rows get the new price (+10 %); MRP unchanged without the tick (AC-19)');
select is(tests.p34_price(10), '11000/11000', 'AC-21 an inactive variant is repriced');
select is(tests.p34_price(11), '100/200', 'AC-21 a "no change" row keeps its price');
select tests.as('postgres');
select is((select array_agg(distinct coalesce(updated_by::text, 'null')) from public.product_variants
            where id = any (tests.p34_vs(1, 10))), array[tests.user_id('p34-sa')::text],
  'AC-21 every changed row has updated_by = the store admin');
select is((select updated_by from public.product_variants where id = tests.p34_v(11)), null::uuid,
  'AC-21 the unchanged row is untouched (updated_by still null)');
select is(tests.p34_updates('b3400000-0000-4000-8000-0000000000b2'), 10, 'AC-21 / AC-23 one audit entry per changed variant (10)');
select is((select count(*)::int from public.audit_log where entity_id = tests.p34_v(11) and action = 'product_variant.updated'), 0,
  'AC-21 the unchanged row has no audit entry');
select tests.as('p34-sa');
select is((select array_agg(variant_id) from public.bulk_price_apply('amount', 100, false,
             array[tests.p34_v(5), tests.p34_v(4)], array[5500::bigint, 4400], array[6000::bigint, 5000],
             'b3400000-0000-4000-8000-0000000000b9')),
  array[tests.p34_v(4), tests.p34_v(5)], 'AC-21 result rows are ordered by variant id');

-- ===== AC-19 MRP with the tick =====
select is((select new_price_paise || '/' || new_mrp_paise || '|' || changed
             from tests.p34_apply('amount', 100, true, array[tests.p34_v(14)], 'b3400000-0000-4000-8000-0000000000b3')),
  '2100/4100|true', 'AC-19 ticked: price and MRP both take the rule (₹20 + ₹1 → ₹21, ₹40 + ₹1 → ₹41)');
select is(tests.p34_price(14), '2100/4100', 'AC-19 ticked: price and MRP stored');

-- ===== AC-22 preview must still hold =====
select is(tests.p34_code($$ select * from public.bulk_price_apply('percent', 1000, false, array[tests.p34_v(7), tests.p34_v(3), tests.p34_v(2)],
             array[7700::bigint, 3000, 2000], array[8000::bigint, 4000, 3000], 'b3400000-0000-4000-8000-0000000000c1') $$),
  'PRICES_CHANGED', 'AC-22 a previewed price that moved → PRICES_CHANGED');
select is(tests.p34_detail($$ select * from public.bulk_price_apply('percent', 1000, false, array[tests.p34_v(7), tests.p34_v(3), tests.p34_v(2)],
             array[7700::bigint, 3000, 2000], array[8000::bigint, 4000, 3000], 'b3400000-0000-4000-8000-0000000000c1') $$),
  jsonb_build_object('variant_ids', jsonb_build_array(tests.p34_v(2), tests.p34_v(3))),
  'AC-22 DETAIL variant_ids lists only the moved rows, sorted');
select is(tests.p34_detail($$ select * from public.bulk_price_apply('percent', 1000, false, array[tests.p34_v(4)],
             array[4500::bigint], array[4999::bigint], 'b3400000-0000-4000-8000-0000000000c2') $$),
  jsonb_build_object('variant_ids', jsonb_build_array(tests.p34_v(4))), 'AC-22 an MRP that moved alone is stale too');
select is(tests.p34_code($$ select * from public.bulk_price_apply('percent', 1000, false, array[tests.p34_v(4), 'a3400000-0000-4000-8000-0000000001ff'],
             array[4400::bigint, 1000], array[5000::bigint, 1000], 'b3400000-0000-4000-8000-0000000000c3') $$),
  'VARIANT_UNAVAILABLE', 'AC-22 an unknown variant id → VARIANT_UNAVAILABLE');
select is(tests.p34_detail($$ select * from public.bulk_price_apply('percent', 1000, false, array[tests.p34_v(4), 'a3400000-0000-4000-8000-0000000001ff'],
             array[4400::bigint, 1000], array[5000::bigint, 1000], 'b3400000-0000-4000-8000-0000000000c3') $$),
  jsonb_build_object('variant_ids', jsonb_build_array('a3400000-0000-4000-8000-0000000001ff')), 'AC-22 VARIANT_UNAVAILABLE DETAIL lists the unknown id');
select is(tests.p34_code(format($$ select * from public.bulk_price_apply('percent', 1000, false, %L::uuid[], %L::bigint[], %L::bigint[],
             'b3400000-0000-4000-8000-0000000000c4') $$, ids, ps, ms)),
  'INVALID_SELECTION', 'AC-22 ' || label || ' → INVALID_SELECTION')
  from (values
    ('duplicate ids', array[tests.p34_v(4), tests.p34_v(4)]::text, '{4400,4400}', '{5000,5000}'),
    ('fewer prices than ids', array[tests.p34_v(4), tests.p34_v(5)]::text, '{4400}', '{5000,6000}'),
    ('fewer MRPs than ids', array[tests.p34_v(4), tests.p34_v(5)]::text, '{4400,5500}', '{5000}'),
    ('a null id', array[tests.p34_v(4), null]::text, '{4400,4400}', '{5000,5000}'),
    ('a null price', array[tests.p34_v(4)]::text, '{NULL}', '{5000}'),
    ('a null MRP', array[tests.p34_v(4)]::text, '{4400}', '{NULL}'),
    ('0 rows', '{}', '{}', '{}'),
    ('null arrays', null, null, null)) t(label, ids, ps, ms);
select is(tests.p34_detail($$ select * from public.bulk_price_apply('percent', 1000, false,
             (select array_agg(gen_random_uuid()) from generate_series(1, 501)),
             (select array_agg(1000::bigint) from generate_series(1, 501)),
             (select array_agg(1000::bigint) from generate_series(1, 501)), 'b3400000-0000-4000-8000-0000000000c5') $$),
  '{"count": 501, "max": 500}'::jsonb, 'AC-22 501 rows → BULK_TOO_MANY with DETAIL {count 501, max 500}');
select is(tests.p34_code($$ select * from public.bulk_price_apply('percent', 1000, false,
             (select array_agg(gen_random_uuid()) from generate_series(1, 501)),
             (select array_agg(1000::bigint) from generate_series(1, 501)),
             (select array_agg(1000::bigint) from generate_series(1, 501)), 'b3400000-0000-4000-8000-0000000000c5') $$),
  'BULK_TOO_MANY', 'AC-22 501 rows → BULK_TOO_MANY');
select throws_ok($$ select * from public.bulk_price_apply('percent', 1000, false, array['a3400000-0000-4000-8000-000000000104'::uuid],
                      array[4400::bigint], array[5000::bigint], null) $$,
  'P0001', 'INVALID_IDEMPOTENCY_KEY', 'AC-22 a null batch id → INVALID_IDEMPOTENCY_KEY');
select throws_ok($$ select * from public.bulk_price_apply('set', 9900, true, array['a3400000-0000-4000-8000-000000000104'::uuid],
                      array[4400::bigint], array[5000::bigint], 'b3400000-0000-4000-8000-0000000000c6') $$,
  'P0001', 'INVALID_PRICE_RULE', 'AC-19 set with the MRP tick → INVALID_PRICE_RULE');
select throws_ok($$ select * from public.bulk_price_apply('percent', 15, false, array['a3400000-0000-4000-8000-000000000104'::uuid],
                      array[4400::bigint], array[5000::bigint], 'b3400000-0000-4000-8000-0000000000c7') $$,
  'P0001', 'INVALID_PRICE_RULE', 'AC-18 an invalid rule (two decimals) → INVALID_PRICE_RULE');
select is(tests.p34_price(2) || ' ' || tests.p34_price(3) || ' ' || tests.p34_price(4) || ' ' || tests.p34_price(7),
  '2200/3000 3300/4000 4500/5000 7700/8000', 'AC-22 refused applies changed nothing');
select is(tests.p34_updates(), 13, 'AC-22 refused applies wrote no audit entry (10 from b2 + 2 from b9 + 1 from b3)');
select tests.as('postgres');
update public.product_variants set is_active = false where id = tests.p34_v(8);
select tests.as('p34-sa');
select is((select new_price_paise || '|' || changed from tests.p34_apply('amount', 100, false, array[tests.p34_v(8)], 'b3400000-0000-4000-8000-0000000000c8')),
  '8900|true', 'AC-22 a variant deactivated after the preview is not stale: apply succeeds (₹88 + ₹1 → ₹89)');

-- ===== AC-24 idempotent apply =====
select is((select count(*)::int || '/' || count(*) filter (where replayed) || '/' || count(*) filter (where changed)
             from tests.p34_apply('percent', 1000, false, tests.p34_vs(1, 11), 'b3400000-0000-4000-8000-0000000000b2')),
  '11/11/10', 'AC-24 same batch id + same rows → replayed on every row; changed = the audited rows');
select is((select old_price_paise || '>' || new_price_paise from tests.p34_apply('percent', 1000, false, tests.p34_vs(1, 11), 'b3400000-0000-4000-8000-0000000000b2')
            where variant_id = tests.p34_v(2)),
  '2000>2200', 'AC-24 a replay reports old price from the audit entry and new = current');
select is(tests.p34_updates('b3400000-0000-4000-8000-0000000000b2'), 10, 'AC-24 replays wrote nothing (still 10 entries for the batch)');
select is((select count(*)::int || '/' || count(*) filter (where replayed) || '/' || count(*) filter (where changed)
             from tests.p34_apply('percent', 1000, false, tests.p34_vs(1, 12), 'b3400000-0000-4000-8000-0000000000b2')),
  '12/12/10', 'AC-24 a superset of the audited rows is a replay (the extra row is reported unchanged)');
select is(tests.p34_price(12), '5000/5000', 'AC-24 the extra row of a superset replay is not written (and not validated)');
select throws_ok($$ select * from tests.p34_apply('percent', 1000, false, tests.p34_vs(1, 5), 'b3400000-0000-4000-8000-0000000000b2') $$,
  'P0001', 'IDEMPOTENCY_CONFLICT', 'AC-24 a row set that does not contain the audited rows → IDEMPOTENCY_CONFLICT');
select is(tests.row_count($$ update public.product_variants set price_paise = 3500 where id = 'a3400000-0000-4000-8000-000000000103' $$), 1,
  'AC-24 a later single edit (₹35) on a batched variant');
select is((select new_price_paise || '|' || replayed from tests.p34_apply('percent', 1000, false, tests.p34_vs(1, 11), 'b3400000-0000-4000-8000-0000000000b2')
            where variant_id = tests.p34_v(3)),
  '3500|true', 'AC-24 a replay after a later single edit returns the current price and writes nothing');
select is(tests.p34_updates('b3400000-0000-4000-8000-0000000000b2'), 10, 'AC-24 still exactly 10 entries for the batch');
select is(tests.p34_price(3), '3500/4000', 'AC-24 the replay did not re-apply the rule over the single edit');

select tests.as('postgres');
select * from finish();
rollback;
