-- 03b step 5 · public.admin_stock_history(p_variant_id, p_types, p_from, p_to, p_limit, p_offset) → (movement_id,
-- created_at, movement_type, quantity, on_hand_delta, reserved_delta, on_hand_after, reserved_after, reason_code,
-- note, reference, actor_kind, actor_email, total_count). Spec Part A §4 section 3.
--   AC-8  30 movements of 4 types over 3 dates: newest first (created_at desc, id desc, incl. an equal created_at),
--         default 25, page 2 = 5, limit clamp 1..100, offset clamp 0..100 000, total_count, every column
--   AC-9  actor: staff (email) / former_staff / system for receive and adjust; reserve and release never carry an
--         email: order (actor set) or system (actor null); the customer's email appears in no column
--   AC-10 p_types null / {} / one / two; p_from inclusive, p_to exclusive; p_from >= p_to → INVALID_RANGE, raised
--         before the staff gate (also for a customer)
--   AC-11 SA and IO get rows; FO, PC, PR and a customer get 0 rows
-- Red first: fails on `function public.admin_stock_history(...) does not exist`.
-- The ledger rows are inserted directly as postgres with fixed ids and created_at (the stock functions would all
-- share now() inside this transaction); drift is irrelevant here. Own rows only (ids a3100000-…, TST-P31-…).
begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

select tests.create_user('p31-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p31-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p31-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p31-pc', array['priest_coordinator']::public.staff_role[]);
select tests.create_user('p31-pr', array['prohithar']::public.staff_role[]);
select tests.create_user('p31-customer');

insert into public.categories (id, slug, name, is_active) values
  ('a3100000-0000-4000-8000-000000000001', 'tst-p31-cat', 'P31 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a3100000-0000-4000-8000-000000000011', 'a3100000-0000-4000-8000-000000000001', 'tst-p31-prod', 'P31 Product', false);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a3100000-0000-4000-8000-000000000021', 'a3100000-0000-4000-8000-000000000011', 'TST-P31-HIST', 'History', 1000, 1000, false),
  ('a3100000-0000-4000-8000-000000000022', 'a3100000-0000-4000-8000-000000000011', 'TST-P31-EMPTY', 'Empty', 1000, 1000, false);

-- 30 rows, i = 1..30: i % 4 = 1 adjust (8), 2 reserve (8), 3 release (7), 0 receive (7).
-- created_at = 2026-12-20 04:00 UTC + (i-1)/10 days + (i-1) minutes; row 16 shares row 15's created_at.
-- actors: receive/adjust = the SA, except row 4 (an id with no profile → former_staff) and row 8 (null → system);
-- reserve/release = the customer (→ order), except row 2 (null → system).
insert into public.stock_movements (id, variant_id, movement_type, quantity, on_hand_delta, reserved_delta,
                                    on_hand_after, reserved_after, reason, reason_code, reference, actor_id, created_at)
select ('a3100000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
       'a3100000-0000-4000-8000-000000000021',
       (case i % 4 when 1 then 'adjust' when 2 then 'reserve' when 3 then 'release' else 'receive' end)::public.stock_movement_type,
       1,
       case i % 4 when 1 then -1 when 0 then 1 else 0 end,
       case i % 4 when 2 then 1 when 3 then -1 else 0 end,
       100 + i, 1,
       case i % 4 when 1 then 'Note ' || i when 0 then 'Delivery ' || i end,
       case i % 4 when 1 then 'count_correction' end,
       case i % 4 when 0 then 'receipt:INV-P31-' || i when 2 then 'order:P31-' || i when 3 then 'order:P31-' || i end,
       case when i = 4 then 'a3100000-0000-4000-8000-0000000000ff'::uuid
            when i in (2, 8) then null
            when i % 4 in (0, 1) then tests.user_id('p31-sa')
            else tests.user_id('p31-customer') end,
       timestamptz '2026-12-20 04:00:00+00' + ((i - 1) / 10) * interval '1 day'
         + (case when i = 16 then 14 else i - 1 end) * interval '1 minute'
from generate_series(1, 30) i;

create function tests.p31_ids(p_from int, p_to int) returns uuid[] language sql immutable as $$
  select array_agg(('a3100000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid order by i)
  from generate_series(p_from, p_to) i $$;
grant execute on function tests.p31_ids(int, int) to anon, authenticated, service_role;

-- ===== AC-8 order, paging, clamps (as SA) =====
select tests.as('p31-sa');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021')), 25,
  'AC-8 default page size is 25');
select is((select array_agg(distinct total_count) from public.admin_stock_history('a3100000-0000-4000-8000-000000000021')),
  array[30::bigint], 'AC-8 every row carries total_count 30');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 25, 25)), 5,
  'AC-8 page 2 (offset 25) has the last 5 rows');
select results_eq(
  $$ select movement_id from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0) $$,
  $$ select id from public.stock_movements where variant_id = 'a3100000-0000-4000-8000-000000000021' order by created_at desc, id desc $$,
  'AC-8 newest first: created_at desc, then id desc');
select is((select array_agg(movement_id order by n) from (
             select movement_id, row_number() over () n
               from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)) h
            where movement_id in ('a3100000-0000-4000-8000-000000000015', 'a3100000-0000-4000-8000-000000000016')),
  array['a3100000-0000-4000-8000-000000000016', 'a3100000-0000-4000-8000-000000000015']::uuid[],
  'AC-8 two rows with equal created_at: higher id first');
select is((select movement_id from public.admin_stock_history('a3100000-0000-4000-8000-000000000021') limit 1),
  'a3100000-0000-4000-8000-000000000030'::uuid, 'AC-8 the first row is the newest movement');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 0, 0)), 1,
  'AC-8 limit 0 is clamped to 1');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, -5, 0)), 1,
  'AC-8 a negative limit is clamped to 1');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 500, 0)), 30,
  'AC-8 limit 500 is clamped to 100 (all 30 rows)');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, null, null)), 25,
  'AC-8 null limit and offset fall back to 25 / 0');
select is((select movement_id from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 1, -10)),
  'a3100000-0000-4000-8000-000000000030'::uuid, 'AC-8 a negative offset is clamped to 0');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 25, 1000000000)), 0,
  'AC-8 a huge offset is clamped (100 000) and returns no rows');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000022')), 0,
  'AC-8 a variant with no movements returns 0 rows');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-0000000000fe')), 0,
  'AC-8 an unknown variant returns 0 rows (the page shows 404 from its own header read)');

-- every column of one adjust row (row 29) and one receive row (row 28)
select is((select h.created_at || '|' || h.movement_type::text || '|' || h.quantity || '|' || h.on_hand_delta || '|' || h.reserved_delta
                  || '|' || h.on_hand_after || '|' || h.reserved_after || '|' || h.reason_code || '|' || h.note || '|'
                  || coalesce(h.reference, 'null') || '|' || h.actor_kind || '|' || h.actor_email
             from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0) h
            where h.movement_id = 'a3100000-0000-4000-8000-000000000029'),
  (timestamptz '2026-12-22 04:28:00+00')::text || '|adjust|1|-1|0|129|1|count_correction|Note 29|null|staff|p31-sa@sannidhi.test',
  'AC-8 adjust row: every column (time, type, quantity, deltas, after, reason code, note, no reference, staff + email)');
select is((select h.movement_type::text || '|' || coalesce(h.reason_code, 'null') || '|' || h.note || '|' || h.reference
             from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0) h
            where h.movement_id = 'a3100000-0000-4000-8000-000000000028'),
  'receive|null|Delivery 28|receipt:INV-P31-28', 'AC-8 receive row: no reason code, note = reason, supplier reference');

-- ===== AC-9 actor =====
select is((select actor_kind || '|' || coalesce(actor_email, 'null') from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)
            where movement_id = 'a3100000-0000-4000-8000-000000000012'),
  'staff|p31-sa@sannidhi.test', 'AC-9 receive by a staff user with a profile → staff + email');
select is((select actor_kind || '|' || coalesce(actor_email, 'null') from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)
            where movement_id = 'a3100000-0000-4000-8000-000000000004'),
  'former_staff|null', 'AC-9 receive whose actor has no profile → former_staff, no email');
select is((select actor_kind || '|' || coalesce(actor_email, 'null') from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)
            where movement_id = 'a3100000-0000-4000-8000-000000000008'),
  'system|null', 'AC-9 receive with a null actor → system');
select is((select actor_kind || '|' || coalesce(actor_email, 'null') from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)
            where movement_id = 'a3100000-0000-4000-8000-000000000006'),
  'order|null', 'AC-9 reserve with an actor set → order, never an email');
select is((select actor_kind || '|' || coalesce(actor_email, 'null') from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)
            where movement_id = 'a3100000-0000-4000-8000-000000000002'),
  'system|null', 'AC-9 reserve with a null actor → system');
select is((select actor_kind || '|' || coalesce(actor_email, 'null') from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)
            where movement_id = 'a3100000-0000-4000-8000-000000000007'),
  'order|null', 'AC-9 release with an actor set → order, never an email');
select is((select array_agg(distinct actor_kind order by actor_kind) from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)
            where movement_type::text in ('reserve', 'release')),
  array['order', 'system'], 'AC-9 reserve and release rows are only ever order or system');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0) h
            where h::text like '%p31-customer%'), 0,
  'AC-9 the customer''s email appears in no column of any row');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)
            where actor_email is not null and movement_type::text not in ('receive', 'adjust')), 0,
  'AC-9 no email on any row that is not receive or adjust');

-- ===== AC-10 filters =====
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)), 30,
  'AC-10 p_types null = all types');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', '{}', null, null, 100, 0)), 30,
  'AC-10 p_types {} = all types');
select is((select count(*)::int || '/' || min(total_count) from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', '{adjust}', null, null, 100, 0)),
  '8/8', 'AC-10 p_types {adjust} → the 8 adjust rows, total_count 8');
select is((select array_agg(distinct movement_type::text order by movement_type::text) from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', '{receive,release}', null, null, 100, 0)),
  array['receive', 'release'], 'AC-10 p_types {receive,release} → only those two types');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', '{receive,release}', null, null, 100, 0)),
  14, 'AC-10 p_types {receive,release} → 7 + 7 rows');
select is((select array_agg(movement_id order by movement_id) from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null,
             timestamptz '2026-12-21 04:10:00+00', null, 100, 0)),
  tests.p31_ids(11, 30), 'AC-10 p_from is inclusive (the row at exactly p_from is listed)');
select is((select array_agg(movement_id order by movement_id) from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null,
             null, timestamptz '2026-12-22 04:20:00+00', 100, 0)),
  tests.p31_ids(1, 20), 'AC-10 p_to is exclusive (the row at exactly p_to is not listed)');
select is((select array_agg(movement_id order by movement_id) from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null,
             timestamptz '2026-12-21 04:10:00+00', timestamptz '2026-12-22 04:20:00+00', 100, 0)),
  tests.p31_ids(11, 20), 'AC-10 a range = [p_from, p_to)');
select is((select count(*)::int || '/' || min(total_count) from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', '{adjust}',
             timestamptz '2026-12-21 00:00:00+00', timestamptz '2026-12-22 00:00:00+00', 100, 0)),
  '2/2', 'AC-10 type and range combine (adjust rows 13 and 17 on 21 Dec UTC); total_count follows the filters');
select throws_ok($$ select * from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null,
                      timestamptz '2026-12-22 00:00:00+00', timestamptz '2026-12-22 00:00:00+00', 25, 0) $$,
  'P0001', 'INVALID_RANGE', 'AC-10 p_from = p_to → INVALID_RANGE');
select throws_ok($$ select * from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null,
                      timestamptz '2026-12-23 00:00:00+00', timestamptz '2026-12-22 00:00:00+00', 25, 0) $$,
  'P0001', 'INVALID_RANGE', 'AC-10 p_from after p_to → INVALID_RANGE');
select tests.as('p31-customer');
select throws_ok($$ select * from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null,
                      timestamptz '2026-12-23 00:00:00+00', timestamptz '2026-12-22 00:00:00+00', 25, 0) $$,
  'P0001', 'INVALID_RANGE', 'AC-10 INVALID_RANGE is raised before the staff gate, also for a customer (reveals no data)');

-- ===== AC-11 who =====
select tests.as('p31-io');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)), 30,
  'AC-11 inventory_operator gets every row');
select is((select actor_email from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)
            where movement_id = 'a3100000-0000-4000-8000-000000000029'),
  'p31-sa@sannidhi.test', 'AC-9 / D3 inventory_operator also sees the staff email on adjust rows');
select tests.as('p31-fo');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)), 0,
  'AC-11 fulfilment_operator gets 0 rows');
select tests.as('p31-pc');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)), 0,
  'AC-11 priest_coordinator gets 0 rows');
select tests.as('p31-pr');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)), 0,
  'AC-11 prohithar gets 0 rows');
select tests.as('p31-customer');
select is((select count(*)::int from public.admin_stock_history('a3100000-0000-4000-8000-000000000021', null, null, null, 100, 0)), 0,
  'AC-11 a customer gets 0 rows');

select tests.as('postgres');
select * from finish();
rollback;
