-- 03a step 4 · AC-21 / AC-22 / AC-23 admin receive through the EXISTING public.receive_stock (no migration change):
-- store_admin and inventory_operator call it with their JWT, p_reference = 'receipt:<supplier ref>' or null, and
-- p_idempotency_key = 'admin-receive:<form key>'; on_hand rises, exactly one receive movement records the caller;
-- inactive variants can be received; the same key + quantity replays, another quantity → IDEMPOTENCY_CONFLICT;
-- field errors write nothing; the ledger reconciles. This file pins the call shape the stock service will use
-- (tests/unit/server/stock-service.test.ts) against the real function; it is green before and after the 03a
-- migration by design (regression pin, not a red-first file).
-- Own rows only (ids a2500000-…, SKUs TST-P25-…); supplier references are invented (INV-TEST-…).
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

select tests.create_user('p25-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p25-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p25-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p25-customer');

insert into public.categories (id, slug, name, is_active) values
  ('a2500000-0000-4000-8000-000000000001', 'tst-p25-cat', 'P25 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a2500000-0000-4000-8000-000000000011', 'a2500000-0000-4000-8000-000000000001', 'tst-p25-prod', 'P25 Product', false);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a2500000-0000-4000-8000-000000000021', 'a2500000-0000-4000-8000-000000000011', 'TST-P25-A', 'A', 1000, 1000, false),
  ('a2500000-0000-4000-8000-000000000022', 'a2500000-0000-4000-8000-000000000011', 'TST-P25-B', 'B', 1000, 1000, false);

-- ===== AC-21 store_admin with a supplier reference =====
select tests.as('p25-sa');
select is((select on_hand || '/' || reserved || '/' || available || '/' || replayed
             from public.receive_stock('a2500000-0000-4000-8000-000000000021', 12, 'Delivery from supplier',
                                       'receipt:INV-TEST-0001', 'admin-receive:6f1c2b9e-4a5d-4c3b-9e7f-0a1b2c3d4e5f')),
  '12/0/12/false', 'AC-21 store_admin receives 12 into an inactive variant of an inactive product');
select tests.as('postgres');
select is((select movement_type || '|' || quantity || '|' || coalesce(actor_id::text, 'null') || '|' || reason || '|' || reference || '|' || idempotency_key
             from public.stock_movements where variant_id = 'a2500000-0000-4000-8000-000000000021'),
  'receive|12|' || tests.user_id('p25-sa') || '|Delivery from supplier|receipt:INV-TEST-0001|admin-receive:6f1c2b9e-4a5d-4c3b-9e7f-0a1b2c3d4e5f',
  'AC-21 one receive movement: actor = store admin, note, receipt: reference, admin-receive: key');

-- ===== AC-21 inventory_operator without a reference =====
select tests.as('p25-io');
select is((select on_hand from public.receive_stock('a2500000-0000-4000-8000-000000000021', 3, '  Counted at shelf  ', null,
                                                     'admin-receive:0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70')), 15,
  'AC-21 inventory_operator receives 3 (on_hand 15)');
select tests.as('postgres');
select is((select coalesce(actor_id::text, 'null') || '|' || reason || '|' || coalesce(reference, 'null')
             from public.stock_movements where variant_id = 'a2500000-0000-4000-8000-000000000021'
              and idempotency_key = 'admin-receive:0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70'),
  tests.user_id('p25-io') || '|Counted at shelf|null', 'AC-21 actor = inventory operator, trimmed note, null reference when omitted');

-- ===== AC-22 idempotent =====
select tests.as('p25-sa');
select is((select on_hand || '/' || replayed
             from public.receive_stock('a2500000-0000-4000-8000-000000000021', 12, 'Delivery from supplier',
                                       'receipt:INV-TEST-0001', 'admin-receive:6f1c2b9e-4a5d-4c3b-9e7f-0a1b2c3d4e5f')),
  '15/true', 'AC-22 the same key and quantity replays: levels unchanged, replayed = true');
select is((select on_hand || '/' || replayed
             from public.receive_stock('a2500000-0000-4000-8000-000000000021', 12, 'Different note on resubmit',
                                       null, 'admin-receive:6f1c2b9e-4a5d-4c3b-9e7f-0a1b2c3d4e5f')),
  '15/true', 'AC-22 Back + resubmit with the same key and quantity replays even if the note changed');
select throws_ok($$ select * from public.receive_stock('a2500000-0000-4000-8000-000000000021', 13, 'Delivery from supplier',
                                                        'receipt:INV-TEST-0001', 'admin-receive:6f1c2b9e-4a5d-4c3b-9e7f-0a1b2c3d4e5f') $$,
  'P0001', 'IDEMPOTENCY_CONFLICT', 'AC-22 the same key with another quantity → IDEMPOTENCY_CONFLICT');
select tests.as('p25-io');
select is((select on_hand || '/' || replayed
             from public.receive_stock('a2500000-0000-4000-8000-000000000021', 12, 'Delivery from supplier',
                                       'receipt:INV-TEST-0001', 'admin-receive:6f1c2b9e-4a5d-4c3b-9e7f-0a1b2c3d4e5f')),
  '15/true', 'AC-22 a replay is a replay whoever resubmits (key is per form, made per user by the action)');
select tests.as('postgres');
select is((select count(*)::int from public.stock_movements where variant_id = 'a2500000-0000-4000-8000-000000000021'), 2,
  'AC-22 exactly two movements after two receipts and three replays');

-- ===== AC-23 field errors write nothing =====
select tests.as('p25-sa');
select throws_ok($$ select * from public.receive_stock('a2500000-0000-4000-8000-000000000022', 0, 'Zero', null, 'admin-receive:p25-q0') $$,
  'P0001', 'INVALID_QUANTITY', 'AC-23 quantity 0 → INVALID_QUANTITY');
select throws_ok($$ select * from public.receive_stock('a2500000-0000-4000-8000-000000000022', 100001, 'Too many', null, 'admin-receive:p25-qmax') $$,
  'P0001', 'INVALID_QUANTITY', 'AC-23 quantity 100 001 → INVALID_QUANTITY');
select throws_ok($$ select * from public.receive_stock('a2500000-0000-4000-8000-000000000022', 1, 'ab', null, 'admin-receive:p25-note') $$,
  'P0001', 'INVALID_REASON', 'AC-23 a 2-character note → INVALID_REASON');
select throws_ok($$ select * from public.receive_stock('a2500000-0000-4000-8000-000000000022', 1, 'Bad reference', 'receipt:INV TEST', 'admin-receive:p25-ref1') $$,
  'P0001', 'INVALID_REFERENCE', 'AC-23 a reference with a space → INVALID_REFERENCE');
select throws_ok($$ select * from public.receive_stock('a2500000-0000-4000-8000-000000000022', 1, 'Bad reference', 'receipt:INV/1', 'admin-receive:p25-ref2') $$,
  'P0001', 'INVALID_REFERENCE', 'AC-23 a reference with / → INVALID_REFERENCE');
select throws_ok($$ select * from public.receive_stock('a2500000-0000-4000-8000-000000000022', 1, 'Bad reference', 'receipt:' || repeat('R', 101), 'admin-receive:p25-ref3') $$,
  'P0001', 'INVALID_REFERENCE', 'AC-23 a 101-character supplier reference → INVALID_REFERENCE');
select throws_ok($$ select * from public.receive_stock('a2500000-0000-4000-8000-0000000000ff', 1, 'Unknown variant', null, 'admin-receive:p25-unk') $$,
  'P0001', 'VARIANT_UNAVAILABLE', 'AC-23 an unknown variant → VARIANT_UNAVAILABLE');
select tests.as('postgres');
select is((select count(*)::int from public.stock_movements where variant_id = 'a2500000-0000-4000-8000-000000000022'), 0,
  'AC-23 none of the refused receipts wrote a movement');
select tests.as('p25-sa');
select is((select on_hand from public.receive_stock('a2500000-0000-4000-8000-000000000022', 1, 'Long reference',
                                                     'receipt:' || repeat('R', 100), 'admin-receive:p25-ref100')), 1,
  'AC-21 a 100-character supplier reference with all allowed characters is accepted');
select is((select on_hand from public.receive_stock('a2500000-0000-4000-8000-000000000022', 100000, 'Large lot',
                                                     'receipt:INV-TEST_0002.a:b', 'admin-receive:p25-max')), 100001,
  'AC-21 quantity 100 000 and a reference using . _ : - are accepted');

-- ===== AC-25 other principals refused by the function =====
select tests.as('p25-fo');
select throws_ok($$ select * from public.receive_stock('a2500000-0000-4000-8000-000000000022', 1, 'FO try', null, 'admin-receive:p25-fo') $$,
  '42501', null, 'AC-25 fulfilment_operator cannot receive (42501)');
select tests.as('p25-customer');
select throws_ok($$ select * from public.receive_stock('a2500000-0000-4000-8000-000000000022', 1, 'Customer try', null, 'admin-receive:p25-cu') $$,
  '42501', null, 'AC-25 a customer cannot receive (42501)');

-- ===== AC-22 ledger reconciles =====
select tests.as('postgres');
select is((select count(*)::int from public.stock_ledger_drift() d where d.variant_id::text like 'a2500000-%'), 0,
  'AC-22 stock_ledger_drift() reports 0 rows for these variants');
select is((select on_hand from public.inventory_levels where variant_id = 'a2500000-0000-4000-8000-000000000021'), 15,
  'AC-22 final on_hand of the replayed variant is 15');

select * from finish();
rollback;
