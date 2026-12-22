-- 02 step 3 · AC-21 receive_stock, AC-22 reserve_stock all-or-nothing, AC-24 release_stock, AC-25 idempotency,
-- AC-26 execute grants on the stock functions. Own rows only (`tst-p12-`, ids a1200000-…).
begin;
create extension if not exists pgtap with schema extensions;
select plan(75);

-- in-file helper (rolled back with the file): run SQL, return 'SQLSTATE|message|detail' or 'ok'
create function tests.p12_error(p_sql text) returns text language plpgsql as $$
declare v_state text; v_msg text; v_detail text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail;
  return v_state || '|' || v_msg || '|' || coalesce(v_detail, '');
end $$;
grant execute on function tests.p12_error(text) to anon, authenticated, service_role;

select tests.create_user('p12-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p12-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p12-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p12-pc', array['priest_coordinator']::public.staff_role[]);
select tests.create_user('p12-pr', array['prohithar']::public.staff_role[]);
select tests.create_user('p12-customer');

insert into public.categories (id, slug, name, is_active)
  values ('a1200000-0000-4000-8000-000000000001', 'tst-p12-cat', 'P12', true);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a1200000-0000-4000-8000-000000000011', 'a1200000-0000-4000-8000-000000000001', 'tst-p12-prod', 'P12 Product', true),
  ('a1200000-0000-4000-8000-000000000012', 'a1200000-0000-4000-8000-000000000001', 'tst-p12-off', 'P12 Off', false);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a1200000-0000-4000-8000-000000000021', 'a1200000-0000-4000-8000-000000000011', 'TST-P12-A', 'A', 1000, 1000, true),
  ('a1200000-0000-4000-8000-000000000022', 'a1200000-0000-4000-8000-000000000011', 'TST-P12-B', 'B', 1000, 1000, true),
  ('a1200000-0000-4000-8000-000000000023', 'a1200000-0000-4000-8000-000000000011', 'TST-P12-C', 'C', 1000, 1000, false),
  ('a1200000-0000-4000-8000-000000000024', 'a1200000-0000-4000-8000-000000000012', 'TST-P12-D', 'D', 1000, 1000, true),
  ('a1200000-0000-4000-8000-000000000025', 'a1200000-0000-4000-8000-000000000011', 'TST-P12-E', 'E', 1000, 1000, true);

-- ===== signatures =====
select has_function('public', 'receive_stock', array['uuid', 'integer', 'text', 'text', 'text'], 'AC-21 receive_stock(uuid, int, text, text, text) exists');
select has_function('public', 'reserve_stock', array['jsonb', 'text', 'text'], 'AC-22 reserve_stock(jsonb, text, text) exists');
select has_function('public', 'release_stock', array['jsonb', 'text', 'text'], 'AC-24 release_stock(jsonb, text, text) exists');
select has_function('public', 'stock_ledger_drift', array[]::text[], 'AC-20 stock_ledger_drift() exists');
select ok((select bool_and(p.prosecdef and 'search_path=""' = any(p.proconfig)) from pg_proc p
            where p.oid in ('public.receive_stock(uuid, integer, text, text, text)'::regprocedure,
                            'public.reserve_stock(jsonb, text, text)'::regprocedure,
                            'public.release_stock(jsonb, text, text)'::regprocedure,
                            'public.stock_ledger_drift()'::regprocedure)),
  'NFR-S2 stock functions are SECURITY DEFINER with search_path = ''''');

-- ===== AC-21 receive_stock =====
select tests.as('p12-sa');
select is((select on_hand || '/' || reserved || '/' || available || '/' || replayed
             from public.receive_stock('a1200000-0000-4000-8000-000000000021', 10, '  New stock in  ')),
  '10/0/10/false', 'AC-21 store_admin receive 10 → on_hand 10, available 10, not a replay');
select tests.as('postgres');
select is((select movement_type || '|' || quantity || '|' || coalesce(actor_id::text, 'null') || '|' || reason
             from public.stock_movements where variant_id = 'a1200000-0000-4000-8000-000000000021'),
  'receive|10|' || tests.user_id('p12-sa') || '|New stock in',
  'AC-21 one receive movement with actor = the store admin and the trimmed reason');
select tests.as('p12-io');
select is((select on_hand from public.receive_stock('a1200000-0000-4000-8000-000000000021', 5, 'Inventory count')), 15,
  'AC-21 inventory_operator can receive (on_hand 15)');
select tests.as('service_role');
select is((select on_hand from public.receive_stock('a1200000-0000-4000-8000-000000000022', 3, 'Service receive', 'test:p12-svc')), 3,
  'AC-21 service_role can receive');
select tests.as('postgres');
select is((select coalesce(actor_id::text, 'null') || '|' || reference from public.stock_movements
            where variant_id = 'a1200000-0000-4000-8000-000000000022'),
  'null|test:p12-svc', 'AC-21 service_role receive records actor null and the reference');

select tests.as('p12-customer');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000021', 1, 'Customer try') $$, '42501', null,
  'AC-21 a customer cannot receive (42501)');
select tests.as('p12-fo');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000021', 1, 'FO try') $$, '42501', null,
  'AC-21 fulfilment_operator cannot receive (42501)');
select tests.as('p12-pc');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000021', 1, 'PC try') $$, '42501', null,
  'AC-21 priest_coordinator cannot receive (42501)');
select tests.as('p12-pr');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000021', 1, 'PR try') $$, '42501', null,
  'AC-21 prohithar cannot receive (42501)');
select tests.as('anon');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000021', 1, 'Anon try') $$, '42501', null,
  'AC-21 anon cannot receive (permission denied)');

select tests.as('p12-sa');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000021', 0, 'Zero qty') $$,
  'P0001', 'INVALID_QUANTITY', 'AC-21 quantity 0 → INVALID_QUANTITY');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000021', 100001, 'Too many') $$,
  'P0001', 'INVALID_QUANTITY', 'AC-21 quantity 100001 → INVALID_QUANTITY');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000021', null, 'Null qty') $$,
  'P0001', 'INVALID_QUANTITY', 'AC-21 quantity null → INVALID_QUANTITY');
select lives_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000025', 1, 'One unit') $$,
  'AC-21 quantity 1 is accepted');
select lives_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000025', 100000, 'Bulk lot') $$,
  'AC-21 quantity 100000 is accepted');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000021', 1, '  ab  ') $$,
  'P0001', 'INVALID_REASON', 'AC-21 reason of 2 characters after trim → INVALID_REASON');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000021', 1, null) $$,
  'P0001', 'INVALID_REASON', 'AC-21 reason null → INVALID_REASON');
select lives_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000025', 1, 'abc') $$,
  'AC-21 reason of 3 characters is accepted');
select lives_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000025', 1, repeat('r', 200)) $$,
  'AC-21 reason of 200 characters is accepted');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000025', 1, repeat('r', 201)) $$,
  'P0001', 'INVALID_REASON', 'AC-21 reason of 201 characters → INVALID_REASON');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-0000000000ff', 1, 'Unknown variant') $$,
  'P0001', 'VARIANT_UNAVAILABLE', 'AC-21 an unknown variant → VARIANT_UNAVAILABLE');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000025', 1, 'Bad ref', 'no colon') $$,
  'P0001', 'INVALID_REFERENCE', 'AC-21 a malformed reference → INVALID_REFERENCE');
select tests.as('postgres');
select is((select on_hand from public.inventory_levels where variant_id = 'a1200000-0000-4000-8000-000000000025'), 100003,
  'AC-21 refused receives changed nothing (only the 4 accepted ones counted)');

-- ===== AC-26 grants on reserve/release/drift =====
select tests.as('p12-sa');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1}]', 'test:p12-sa') $$,
  '42501', null, 'AC-26 store_admin cannot call reserve_stock');
select throws_ok($$ select * from public.release_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1}]', 'test:p12-sa') $$,
  '42501', null, 'AC-26 store_admin cannot call release_stock');
select throws_ok($$ select * from public.stock_ledger_drift() $$, '42501', null, 'AC-26 store_admin cannot call stock_ledger_drift');
select tests.as('anon');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1}]', 'test:p12-anon') $$,
  '42501', null, 'AC-26 anon cannot call reserve_stock');

-- ===== AC-22 reserve_stock =====  (A on_hand 15, B on_hand 3)
select tests.as('service_role');
select is(tests.p12_error($$ select * from public.reserve_stock(
            '[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":2},{"variant_id":"a1200000-0000-4000-8000-000000000022","quantity":4}]',
            'test:p12-short') $$),
  'P0001|INSUFFICIENT_STOCK|{"variant_ids": ["a1200000-0000-4000-8000-000000000022"]}',
  'AC-22 one short line → INSUFFICIENT_STOCK whose detail lists only the short variant');
select tests.as('postgres');
select is((select array_agg(on_hand || '/' || reserved order by variant_id) from public.inventory_levels
            where variant_id in ('a1200000-0000-4000-8000-000000000021', 'a1200000-0000-4000-8000-000000000022')),
  array['15/0', '3/0'], 'AC-22 after the refused call no line was reserved (all-or-nothing)');
select is((select count(*)::int from public.stock_movements where movement_type = 'reserve' and variant_id::text like 'a1200000-%'), 0,
  'AC-22 after the refused call no reserve movement exists');
select tests.as('service_role');
select is(tests.p12_error($$ select * from public.reserve_stock(
            '[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1},{"variant_id":"a1200000-0000-4000-8000-000000000023","quantity":1}]',
            'test:p12-inactive') $$),
  'P0001|VARIANT_UNAVAILABLE|{"variant_ids": ["a1200000-0000-4000-8000-000000000023"]}', 'AC-22 an inactive variant → VARIANT_UNAVAILABLE');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000024","quantity":1}]', 'test:p12-offprod') $$,
  'P0001', 'VARIANT_UNAVAILABLE', 'AC-22 a variant of an inactive product → VARIANT_UNAVAILABLE');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-0000000000ff","quantity":1}]', 'test:p12-unknown') $$,
  'P0001', 'VARIANT_UNAVAILABLE', 'AC-22 an unknown variant → VARIANT_UNAVAILABLE');
select throws_ok($$ select * from public.reserve_stock('[]', 'test:p12-empty') $$, 'P0001', 'INVALID_LINES', 'AC-22 no lines → INVALID_LINES');
select throws_ok($$ select * from public.reserve_stock('{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1}', 'test:p12-obj') $$,
  'P0001', 'INVALID_LINES', 'AC-22 lines that are not an array → INVALID_LINES');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":0}]', 'test:p12-q0') $$,
  'P0001', 'INVALID_LINES', 'AC-22 quantity 0 → INVALID_LINES');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1001}]', 'test:p12-q1001') $$,
  'P0001', 'INVALID_LINES', 'AC-22 quantity 1001 → INVALID_LINES');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1.5}]', 'test:p12-frac') $$,
  'P0001', 'INVALID_LINES', 'AC-22 fractional quantity → INVALID_LINES');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1},{"variant_id":"A1200000-0000-4000-8000-000000000021","quantity":1}]', 'test:p12-dup') $$,
  'P0001', 'INVALID_LINES', 'AC-22 the same variant twice (any case) → INVALID_LINES');
select throws_ok($$ select * from public.reserve_stock((select jsonb_agg(jsonb_build_object('variant_id', gen_random_uuid(), 'quantity', 1)) from generate_series(1, 51)), 'test:p12-51') $$,
  'P0001', 'INVALID_LINES', 'AC-22 51 lines → INVALID_LINES');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1}]', null) $$,
  'P0001', 'INVALID_REFERENCE', 'AC-22 reserve without a reference → INVALID_REFERENCE');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1}]', 'Order 12') $$,
  'P0001', 'INVALID_REFERENCE', 'AC-22 a malformed reference → INVALID_REFERENCE');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1}]', 'test:p12-k', repeat('k', 256)) $$,
  'P0001', 'INVALID_IDEMPOTENCY_KEY', 'AC-25 an idempotency key over 255 characters → INVALID_IDEMPOTENCY_KEY');

select is((select array_agg(variant_id || ':' || quantity || ':' || on_hand || '/' || reserved || '/' || available || ':' || replayed order by variant_id)
             from public.reserve_stock(
               '[{"variant_id":"a1200000-0000-4000-8000-000000000022","quantity":3},{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":4}]',
               'test:p12-ok')),
  array['a1200000-0000-4000-8000-000000000021:4:15/4/11:false', 'a1200000-0000-4000-8000-000000000022:3:3/3/0:false'],
  'AC-22 a successful two-line reserve returns each line''s new level, ordered by variant id');
select tests.as('postgres');
select is((select count(*)::int from public.stock_movements where movement_type = 'reserve' and reference = 'test:p12-ok'), 2,
  'AC-22 one reserve movement per line');
select is((select array_agg(quantity || ':' || reserved_delta || ':' || on_hand_delta order by variant_id) from public.stock_movements
            where movement_type = 'reserve' and reference = 'test:p12-ok'),
  array['4:4:0', '3:3:0'], 'AC-22 reserve movements carry reserved_delta = quantity and on_hand_delta 0');
select tests.as('service_role');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000022","quantity":1}]', 'test:p12-zero') $$,
  'P0001', 'INSUFFICIENT_STOCK', 'AC-22 nothing available (on_hand 3, reserved 3) → INSUFFICIENT_STOCK');

-- ===== AC-24 release_stock =====
select is((select reserved || '/' || available from public.release_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1}]', 'test:p12-rel')),
  '3/12', 'AC-24 release 1 → reserved 3, available 12');
select tests.as('postgres');
select is((select movement_type || ':' || quantity || ':' || reserved_delta from public.stock_movements where reference = 'test:p12-rel'),
  'release:1:-1', 'AC-24 one release movement with reserved_delta = -quantity');
select tests.as('service_role');
select is(tests.p12_error($$ select * from public.release_stock(
            '[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1},{"variant_id":"a1200000-0000-4000-8000-000000000022","quantity":4}]',
            'test:p12-over') $$),
  'P0001|RELEASE_EXCEEDS_RESERVED|{"variant_ids": ["a1200000-0000-4000-8000-000000000022"]}',
  'AC-24 releasing more than reserved → RELEASE_EXCEEDS_RESERVED listing the variant');
select tests.as('postgres');
select is((select array_agg(reserved order by variant_id) from public.inventory_levels
            where variant_id in ('a1200000-0000-4000-8000-000000000021', 'a1200000-0000-4000-8000-000000000022')),
  array[3, 3], 'AC-24 the refused release changed nothing');
update public.product_variants set is_active = false where id = 'a1200000-0000-4000-8000-000000000022';
select tests.as('service_role');
select is((select reserved from public.release_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000022","quantity":3}]', 'test:p12-relinactive')),
  0, 'AC-24 release works on an inactive variant');
select throws_ok($$ select * from public.release_stock('[{"variant_id":"a1200000-0000-4000-8000-0000000000ff","quantity":1}]', 'test:p12-relunknown') $$,
  'P0001', 'VARIANT_UNAVAILABLE', 'AC-24 releasing an unknown variant → VARIANT_UNAVAILABLE');
select throws_ok($$ select * from public.release_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1}]', null) $$,
  'P0001', 'INVALID_REFERENCE', 'AC-24 release without a reference → INVALID_REFERENCE');

-- ===== AC-25 idempotency =====  (A: on_hand 15, reserved 3)
select is((select on_hand || ':' || replayed from public.receive_stock('a1200000-0000-4000-8000-000000000021', 5, 'Keyed receive', null, 'tst-p12-rk')),
  '20:false', 'AC-25 first keyed receive applies');
select is((select on_hand || ':' || replayed from public.receive_stock('a1200000-0000-4000-8000-000000000021', 5, 'Keyed receive', null, 'tst-p12-rk')),
  '20:true', 'AC-25 same key + same line → current level, replayed = true');
select throws_ok($$ select * from public.receive_stock('a1200000-0000-4000-8000-000000000021', 6, 'Keyed receive', null, 'tst-p12-rk') $$,
  'P0001', 'IDEMPOTENCY_CONFLICT', 'AC-25 same receive key + different quantity → IDEMPOTENCY_CONFLICT');
select is((select reserved || ':' || replayed from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":2}]', 'test:p12-k1', 'tst-p12-key')),
  '5:false', 'AC-25 first keyed reserve applies (reserved 5)');
select is((select reserved || ':' || replayed from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":2}]', 'test:p12-k1', 'tst-p12-key')),
  '5:true', 'AC-25 same reserve key + same lines → replayed = true, nothing reserved again');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":3}]', 'test:p12-k1', 'tst-p12-key') $$,
  'P0001', 'IDEMPOTENCY_CONFLICT', 'AC-25 same reserve key + different quantity → IDEMPOTENCY_CONFLICT');
select throws_ok($$ select * from public.reserve_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":2},{"variant_id":"a1200000-0000-4000-8000-000000000025","quantity":1}]', 'test:p12-k1', 'tst-p12-key') $$,
  'P0001', 'IDEMPOTENCY_CONFLICT', 'AC-25 same reserve key + an extra line → IDEMPOTENCY_CONFLICT');
select is((select reserved || ':' || replayed from public.release_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":2}]', 'test:p12-k2', 'tst-p12-key')),
  '3:false', 'AC-25 a release may reuse a reserve key (keys are per movement type)');
select is((select reserved || ':' || replayed from public.release_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":2}]', 'test:p12-k2', 'tst-p12-key')),
  '3:true', 'AC-25 same release key + same lines → replayed = true');
select throws_ok($$ select * from public.release_stock('[{"variant_id":"a1200000-0000-4000-8000-000000000021","quantity":1}]', 'test:p12-k2', 'tst-p12-key') $$,
  'P0001', 'IDEMPOTENCY_CONFLICT', 'AC-25 same release key + different lines → IDEMPOTENCY_CONFLICT');
select tests.as('postgres');
select is((select count(*)::int from public.stock_movements where idempotency_key = 'tst-p12-key'), 2,
  'AC-25 replays wrote nothing: one reserve and one release movement for the key');
select is((select count(*)::int from public.stock_movements where idempotency_key = 'tst-p12-rk'), 1,
  'AC-25 one receive movement for the receive key');
select is((select on_hand || '/' || reserved from public.inventory_levels where variant_id = 'a1200000-0000-4000-8000-000000000021'),
  '20/3', 'AC-25 final level of A is on_hand 20, reserved 3');
select is((select count(*)::int from public.stock_ledger_drift() d where d.variant_id::text like 'a1200000-%'), 0,
  'AC-20 own variants reconcile with the ledger after every call above');

-- ===== private helpers are not callable by API roles =====
select tests.as('service_role');
select throws_ok($$ select * from private.receive_stock_core('a1200000-0000-4000-8000-000000000021', 1, 'Core call', null, null) $$,
  '42501', null, 'AC-26 service_role cannot call private.receive_stock_core');
select tests.as('p12-sa');
select throws_ok($$ select * from private.receive_stock_core('a1200000-0000-4000-8000-000000000021', 1, 'Core call', null, null) $$,
  '42501', null, 'AC-26 store_admin cannot call private.receive_stock_core');
select tests.as('postgres');

select * from finish();
rollback;
