-- 03b step 4 · public.adjust_stock(p_variant_id, p_delta, p_reason_code, p_note, p_expected_on_hand,
-- p_idempotency_key) → (variant_id, on_hand_delta, on_hand, reserved, available, replayed). Spec Part A §4 section 2.
--   role gate first (store_admin / inventory_operator only; others 42501, nothing written)
--   AC-1 SA and IO adjust up/down; exactly one 'adjust' movement with every column as specified; inactive variant
--        and variant of an inactive product accepted
--   AC-2 reason/direction rules through the function → INVALID_ADJUST_REASON, note rules → INVALID_REASON
--   AC-3 never below reserved: ADJUST_BELOW_RESERVED with DETAIL {on_hand, reserved, max_decrease}, never clamped
--   AC-4 idempotent (same key + variant + delta + code = replay; any of those different = IDEMPOTENCY_CONFLICT;
--        a different note is still a replay; replay is checked BEFORE the stale count; adjust and receive keys
--        never collide)
--   AC-5 stale count: STOCK_CHANGED with DETAIL {on_hand, reserved, available}; a reservation in between is not
--        stale; null expected skips the check
--   AC-6 INVALID_QUANTITY (0, ±100 001, -2147483648, null), VARIANT_UNAVAILABLE, INVALID_IDEMPOTENCY_KEY
--   AC-7 drift 0, append-only, first adjust SKU-locks, stranded stock moved by two count_correction adjusts
-- Red first: fails on `function public.adjust_stock(...) does not exist` (and the 'adjust' enum value).
-- Negative control (run once by the tester, not committed): a reference that checks the stale count before the
-- replay lookup turns "AC-4 replay before stale" red.
-- Own rows only (ids a3000000-…, SKUs TST-P30-…); passes with or without seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(77);

select tests.create_user('p30-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p30-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p30-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p30-pc', array['priest_coordinator']::public.staff_role[]);
select tests.create_user('p30-customer');

-- in-file helpers (rolled back): error capture under the CURRENT role (no definer), movement count bypassing RLS
create function tests.p30_err(p_sql text) returns text language plpgsql as $$
declare v_state text; v_msg text; v_detail text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail;
  return v_state || '|' || v_msg || '|' || coalesce(v_detail, '');
end $$;
create function tests.p30_detail(p_sql text) returns jsonb language sql as $$
  select nullif(split_part(tests.p30_err(p_sql), '|', 3), '')::jsonb $$;
create function tests.p30_moves(p_variant uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.stock_movements m where m.variant_id = p_variant $$;
create function tests.p30_level(p_variant uuid) returns text
language sql stable security definer set search_path = '' as $$
  select il.on_hand || '/' || il.reserved from public.inventory_levels il where il.variant_id = p_variant $$;
grant execute on function tests.p30_err(text), tests.p30_detail(text), tests.p30_moves(uuid), tests.p30_level(uuid)
  to anon, authenticated, service_role;

-- ===== fixtures (postgres) =====
insert into public.categories (id, slug, name, is_active) values
  ('a3000000-0000-4000-8000-000000000001', 'tst-p30-cat', 'P30 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a3000000-0000-4000-8000-000000000011', 'a3000000-0000-4000-8000-000000000001', 'tst-p30-prod', 'P30 Product', true),
  ('a3000000-0000-4000-8000-000000000012', 'a3000000-0000-4000-8000-000000000001', 'tst-p30-off', 'P30 Inactive', false);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a3000000-0000-4000-8000-000000000021', 'a3000000-0000-4000-8000-000000000011', 'TST-P30-MAIN', 'Main', 1000, 1000, true),
  ('a3000000-0000-4000-8000-000000000022', 'a3000000-0000-4000-8000-000000000011', 'TST-P30-OFFV', 'Off variant', 1000, 1000, false),
  ('a3000000-0000-4000-8000-000000000023', 'a3000000-0000-4000-8000-000000000012', 'TST-P30-OFFP', 'Off product', 1000, 1000, true),
  ('a3000000-0000-4000-8000-000000000024', 'a3000000-0000-4000-8000-000000000011', 'TST-P30-RES', 'Reserved', 1000, 1000, true),
  ('a3000000-0000-4000-8000-000000000025', 'a3000000-0000-4000-8000-000000000011', 'TST-P30-FOUR', 'Four', 1000, 1000, true),
  ('a3000000-0000-4000-8000-000000000026', 'a3000000-0000-4000-8000-000000000011', 'TST-P30-LOCK', 'Lock', 1000, 1000, true),
  ('a3000000-0000-4000-8000-000000000027', 'a3000000-0000-4000-8000-000000000011', 'TST-P30-OLD', 'Old', 1000, 1000, true),
  ('a3000000-0000-4000-8000-000000000028', 'a3000000-0000-4000-8000-000000000011', 'TST-P30-NEW', 'New', 1000, 1000, true),
  ('a3000000-0000-4000-8000-000000000029', 'a3000000-0000-4000-8000-000000000011', 'TST-P30-STALE', 'Stale', 1000, 1000, true),
  ('a3000000-0000-4000-8000-00000000002a', 'a3000000-0000-4000-8000-000000000011', 'TST-P30-SIB', 'Sibling', 1000, 1000, true);
select private.receive_stock_core('a3000000-0000-4000-8000-000000000021', 20, 'P30 opening stock', null, 'p30-open-main');
select private.receive_stock_core('a3000000-0000-4000-8000-000000000024', 10, 'P30 opening stock', null, 'p30-open-res');
select private.receive_stock_core('a3000000-0000-4000-8000-000000000025', 4, 'P30 opening stock', null, 'p30-open-four');
select private.receive_stock_core('a3000000-0000-4000-8000-000000000027', 5, 'P30 mistyped SKU', null, 'p30-open-old');
select private.receive_stock_core('a3000000-0000-4000-8000-000000000029', 10, 'P30 opening stock', null, 'p30-open-stale');
select public.reserve_stock('[{"variant_id": "a3000000-0000-4000-8000-000000000024", "quantity": 8}]', 'order:P30-ORDER-1', 'p30-res-1');

-- ===== role gate: FO, PC and customer refused, nothing written (3 + 1) =====
select tests.as('p30-fo');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', -1, 'damaged', null, 20, 'p30-fo') $$,
  '42501', null, 'AC-29 fulfilment_operator cannot adjust (42501)');
select tests.as('p30-pc');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', -1, 'damaged', null, 20, 'p30-pc') $$,
  '42501', null, 'AC-29 priest_coordinator cannot adjust (42501)');
select tests.as('p30-customer');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 1, 'found', null, 20, 'p30-cu') $$,
  '42501', null, 'AC-29 a customer cannot adjust (42501)');
select tests.as('postgres');
select is(tests.p30_moves('a3000000-0000-4000-8000-000000000021'), 1, 'AC-29 refused callers wrote no movement');

-- ===== AC-1 store_admin adds (found), inventory_operator removes (damaged with a note) =====
select tests.as('p30-sa');
select is((select on_hand_delta || '/' || on_hand || '/' || reserved || '/' || available || '/' || replayed
             from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 7, 'found', null, 20, 'admin-adjust:p30-k1')),
  '7/27/0/27/false', 'AC-1 store_admin adds 7 (found): returns delta 7, on hand 27, reserved 0, available 27, not replayed');
select tests.as('postgres');
select is((select movement_type::text || '|' || quantity || '|' || on_hand_delta || '|' || reserved_delta || '|' || on_hand_after
                  || '|' || reserved_after || '|' || reason_code || '|' || coalesce(reason, 'null') || '|'
                  || coalesce(reference, 'null') || '|' || actor_id || '|' || idempotency_key
             from public.stock_movements where idempotency_key = 'admin-adjust:p30-k1'),
  'adjust|7|7|0|27|0|found|null|null|' || tests.user_id('p30-sa') || '|admin-adjust:p30-k1',
  'AC-1 one adjust movement: quantity 7, deltas +7/0, after 27/0, reason_code found, no note, no reference, actor SA, key as sent');
select tests.as('p30-io');
select is((select on_hand_delta || '/' || on_hand || '/' || reserved || '/' || available
             from public.adjust_stock('a3000000-0000-4000-8000-000000000021', -3, 'damaged', '  Cracked lid  ', 27, 'admin-adjust:p30-k2')),
  '-3/24/0/24', 'AC-1 inventory_operator removes 3 (damaged): on hand 24');
select tests.as('postgres');
select is((select quantity || '|' || on_hand_delta || '|' || reserved_delta || '|' || on_hand_after || '|' || reason_code
                  || '|' || reason || '|' || actor_id
             from public.stock_movements where idempotency_key = 'admin-adjust:p30-k2'),
  '3|-3|0|24|damaged|Cracked lid|' || tests.user_id('p30-io'),
  'AC-1 removal row: quantity = |delta| 3, on_hand_delta -3, trimmed note, actor IO');
select is(tests.p30_moves('a3000000-0000-4000-8000-000000000021'), 3, 'AC-1 exactly one movement per adjust (opening + 2)');
select is(tests.p30_level('a3000000-0000-4000-8000-000000000021'), '24/0', 'AC-1 reserved is unchanged by adjusts');
select tests.as('p30-sa');
select is((select on_hand from public.adjust_stock('a3000000-0000-4000-8000-000000000022', 5, 'count_correction', null, 0, 'admin-adjust:p30-offv')),
  5, 'AC-1 an inactive variant can be adjusted');
select is((select on_hand from public.adjust_stock('a3000000-0000-4000-8000-000000000023', 6, 'found', null, 0, 'admin-adjust:p30-offp')),
  6, 'AC-1 a variant of an inactive product can be adjusted');

-- ===== AC-2 reasons through the function (as SA) =====
select throws_ok(format($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 1, %L, null, null, %L) $$, c, 'p30-up-' || c),
  'P0001', 'INVALID_ADJUST_REASON', 'AC-2 ' || c || ' with an increase → INVALID_ADJUST_REASON')
  from unnest(array['damaged', 'expired', 'lost', 'returned_to_supplier']) c;
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', -1, 'found', null, null, 'p30-found-down') $$,
  'P0001', 'INVALID_ADJUST_REASON', 'AC-2 found with a decrease → INVALID_ADJUST_REASON');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', -1, 'stolen', 'Gone', null, 'p30-stolen') $$,
  'P0001', 'INVALID_ADJUST_REASON', 'AC-2 unknown code → INVALID_ADJUST_REASON');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', -1, null, 'No code', null, 'p30-nullcode') $$,
  'P0001', 'INVALID_ADJUST_REASON', 'AC-2 null code → INVALID_ADJUST_REASON');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', -1, 'other', null, null, 'p30-other-null') $$,
  'P0001', 'INVALID_REASON', 'AC-2 other without a note → INVALID_REASON');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', -1, 'other', '    ', null, 'p30-other-blank') $$,
  'P0001', 'INVALID_REASON', 'AC-2 other with a blank note (trimmed to nothing) → INVALID_REASON');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', -1, 'damaged', ' ab ', null, 'p30-note2') $$,
  'P0001', 'INVALID_REASON', 'AC-2 a note of 2 characters after trimming → INVALID_REASON');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', -1, 'damaged', repeat('n', 201), null, 'p30-note201') $$,
  'P0001', 'INVALID_REASON', 'AC-2 a 201-character note → INVALID_REASON');
select tests.as('postgres');
select is(tests.p30_moves('a3000000-0000-4000-8000-000000000021'), 3, 'AC-2 none of the refused adjusts wrote a movement');
select tests.as('p30-sa');
select is((select on_hand from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 2, 'count_correction', null, null, 'p30-cc-up')),
  26, 'AC-2 count_correction up is accepted');
select is((select on_hand from public.adjust_stock('a3000000-0000-4000-8000-000000000021', -2, 'count_correction', null, null, 'p30-cc-down')),
  24, 'AC-2 count_correction down is accepted');
select is((select on_hand from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 1, 'other', 'Rain damage relabelled', null, 'p30-other-up')),
  25, 'AC-2 other up with a note is accepted');
select is((select on_hand from public.adjust_stock('a3000000-0000-4000-8000-000000000021', -1, 'other', 'abc', null, 'p30-other-down')),
  24, 'AC-2 other down with a 3-character note is accepted');
select is((select on_hand from public.adjust_stock('a3000000-0000-4000-8000-000000000021', -2, c, repeat('x', 200), null, 'p30-down-' || c)),
  24 - 2 * n::int, 'AC-2 ' || c || ' with a decrease and a 200-character note is accepted')
  from unnest(array['damaged', 'expired', 'lost', 'returned_to_supplier']) with ordinality as t(c, n) order by n;
select tests.as('postgres');
select is((select reason_code from public.stock_movements where idempotency_key = 'p30-down-returned_to_supplier'),
  'returned_to_supplier', 'AC-2 the reason code is stored as sent');

-- ===== AC-3 never below reserved (H = 10, R = 8) =====
select tests.as('p30-io');
select is(split_part(tests.p30_err($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000024', -3, 'damaged', null, 10, 'p30-below') $$), '|', 2),
  'ADJUST_BELOW_RESERVED', 'AC-3 removing 3 of on hand 10 with 8 reserved → ADJUST_BELOW_RESERVED');
select is(tests.p30_detail($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000024', -3, 'damaged', null, 10, 'p30-below') $$),
  '{"on_hand": 10, "reserved": 8, "max_decrease": 2}'::jsonb, 'AC-3 DETAIL = {on_hand 10, reserved 8, max_decrease 2}');
select is(tests.p30_level('a3000000-0000-4000-8000-000000000024'), '10/8', 'AC-3 refused: levels unchanged, never clamped');
select is(tests.p30_moves('a3000000-0000-4000-8000-000000000024'), 2, 'AC-3 refused: no movement written');
select is((select on_hand || '/' || reserved || '/' || available
             from public.adjust_stock('a3000000-0000-4000-8000-000000000024', -2, 'damaged', null, 10, 'p30-to-reserved')),
  '8/8/0', 'AC-3 removing exactly down to reserved succeeds (available 0)');
select is(tests.p30_detail($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000025', -5, 'lost', null, 4, 'p30-below-zero') $$),
  '{"on_hand": 4, "reserved": 0, "max_decrease": 4}'::jsonb, 'AC-3 removing 5 of 4 (below zero) → same refusal, DETAIL max_decrease 4');
select is(tests.p30_level('a3000000-0000-4000-8000-000000000025'), '4/0', 'AC-3 below-zero refusal: on hand stays 4 (not clamped to 0)');

-- ===== AC-4 idempotent =====
select tests.as('p30-sa');
select is((select on_hand_delta || '/' || on_hand || '/' || reserved || '/' || available || '/' || replayed
             from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 7, 'found', null, 20, 'admin-adjust:p30-k1')),
  '7/16/0/16/true', 'AC-4 replay before stale: same key/variant/delta/code with the OLD expected on hand (20, now 16) → replayed, current levels');
select is((select replayed from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 7, 'found', 'A note on resubmit', 20, 'admin-adjust:p30-k1')),
  true, 'AC-4 a different note is still a replay');
select tests.as('p30-io');
select is((select replayed from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 7, 'found', null, null, 'admin-adjust:p30-k1')),
  true, 'AC-4 a replay is a replay whoever resubmits (the action makes keys per form)');
select tests.as('p30-sa');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000022', 7, 'found', null, null, 'admin-adjust:p30-k1') $$,
  'P0001', 'IDEMPOTENCY_CONFLICT', 'AC-4 same key, other variant → IDEMPOTENCY_CONFLICT');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 8, 'found', null, null, 'admin-adjust:p30-k1') $$,
  'P0001', 'IDEMPOTENCY_CONFLICT', 'AC-4 same key, other delta → IDEMPOTENCY_CONFLICT');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 7, 'count_correction', null, null, 'admin-adjust:p30-k1') $$,
  'P0001', 'IDEMPOTENCY_CONFLICT', 'AC-4 same key, other reason code → IDEMPOTENCY_CONFLICT');
select tests.as('postgres');
select is((select count(*)::int from public.stock_movements where idempotency_key = 'admin-adjust:p30-k1'), 1,
  'AC-4 replays and conflicts wrote nothing: one movement for the key');
select tests.as('p30-sa');
select is((select replayed from public.receive_stock('a3000000-0000-4000-8000-000000000021', 5, 'Receipt with shared key', null, 'p30-shared-key')),
  false, 'AC-4 a receive with key K writes a receipt');
select is((select on_hand || '/' || replayed from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 1, 'found', null, null, 'p30-shared-key')),
  '22/false', 'AC-4 an adjust with the same key K is not a replay of the receipt (keys scoped by type)');
select is((select replayed from public.receive_stock('a3000000-0000-4000-8000-000000000021', 5, 'Receipt with shared key', null, 'p30-shared-key')),
  true, 'AC-4 the receipt with key K still replays after the adjust');

-- ===== AC-5 stale count =====
select is(split_part(tests.p30_err($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000029', -1, 'damaged', null, 9, 'admin-adjust:p30-stale') $$), '|', 2),
  'STOCK_CHANGED', 'AC-5 expected on hand 9 but current 10 → STOCK_CHANGED');
select is(tests.p30_detail($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000029', -1, 'damaged', null, 9, 'admin-adjust:p30-stale') $$),
  '{"on_hand": 10, "reserved": 0, "available": 10}'::jsonb, 'AC-5 DETAIL carries the current on hand, reserved and available');
select is(tests.p30_moves('a3000000-0000-4000-8000-000000000029'), 1, 'AC-5 stale refusal wrote nothing');
select tests.as('postgres');
select public.reserve_stock('[{"variant_id": "a3000000-0000-4000-8000-000000000029", "quantity": 3}]', 'order:P30-ORDER-2', 'p30-res-2');
select tests.as('p30-sa');
select is((select on_hand || '/' || reserved || '/' || available
             from public.adjust_stock('a3000000-0000-4000-8000-000000000029', -1, 'damaged', null, 10, 'admin-adjust:p30-stale')),
  '9/3/6', 'AC-5 a reservation between page load and adjust is not stale (on hand unchanged): adjust succeeds');
select is((select on_hand from public.adjust_stock('a3000000-0000-4000-8000-000000000029', -1, 'lost', null, null, 'admin-adjust:p30-nullexp')),
  8, 'AC-5 a null expected on hand skips the check');

-- ===== AC-6 input errors =====
select throws_ok(format($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', %s, 'count_correction', null, null, %L) $$, d, 'p30-q' || n),
  'P0001', 'INVALID_QUANTITY', 'AC-6 delta ' || d || ' → INVALID_QUANTITY')
  from unnest(array['0', '-100001', '100001', '-2147483648', 'null']) with ordinality as t(d, n);
select is((select on_hand from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 100000, 'count_correction', null, null, 'p30-qmax')),
  100022, 'AC-6 delta 100 000 is the largest accepted');
select is(split_part(tests.p30_err($$ select * from public.adjust_stock('a3000000-0000-4000-8000-0000000000ff', 1, 'found', null, null, 'p30-unknown') $$), '|', 2),
  'VARIANT_UNAVAILABLE', 'AC-6 an unknown variant → VARIANT_UNAVAILABLE');
select is(tests.p30_detail($$ select * from public.adjust_stock('a3000000-0000-4000-8000-0000000000ff', 1, 'found', null, null, 'p30-unknown') $$),
  '{"variant_ids": ["a3000000-0000-4000-8000-0000000000ff"]}'::jsonb, 'AC-6 VARIANT_UNAVAILABLE DETAIL lists the variant id');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 1, 'found', null, null, null) $$,
  'P0001', 'INVALID_IDEMPOTENCY_KEY', 'AC-6 a null key → INVALID_IDEMPOTENCY_KEY');
select throws_ok($$ select * from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 1, 'found', null, null, repeat('k', 256)) $$,
  'P0001', 'INVALID_IDEMPOTENCY_KEY', 'AC-6 a 256-character key → INVALID_IDEMPOTENCY_KEY');
select is((select on_hand from public.adjust_stock('a3000000-0000-4000-8000-000000000021', 1, 'found', null, null, repeat('k', 255))),
  100023, 'AC-6 a 255-character non-UUID key is accepted (C21)');
select tests.as('postgres');
select is((select count(*)::int from public.stock_movements
            where variant_id = 'a3000000-0000-4000-8000-000000000021' and idempotency_key like 'p30-q%' and idempotency_key <> 'p30-qmax'), 0,
  'AC-6 none of the refused quantities wrote a movement');

-- ===== AC-7 ledger =====
select is((select count(*)::int from public.stock_ledger_drift() d where d.variant_id::text like 'a3000000-%'), 0,
  'AC-7 stock_ledger_drift() reports 0 rows for these variants after receive / adjust / reserve sequences');
select is((select count(*)::int from public.stock_ledger_drift()), 0, 'AC-7 stock_ledger_drift() reports 0 rows globally');
select throws_ok($$ update public.stock_movements set quantity = 99 where idempotency_key = 'admin-adjust:p30-k1' $$,
  'P0001', 'STOCK_LEDGER_APPEND_ONLY', 'AC-7 an adjust row cannot be updated (append-only)');
select throws_ok($$ delete from public.stock_movements where idempotency_key = 'admin-adjust:p30-k1' $$,
  'P0001', 'STOCK_LEDGER_APPEND_ONLY', 'AC-7 an adjust row cannot be deleted (append-only)');
select tests.as('p30-sa');
select is((select on_hand from public.adjust_stock('a3000000-0000-4000-8000-000000000026', 2, 'found', null, 0, 'p30-lock')),
  2, 'AC-7 first adjust on a variant without movements');
select throws_ok($$ update public.product_variants set sku = 'TST-P30-LOCK2' where id = 'a3000000-0000-4000-8000-000000000026' $$,
  'P0001', 'SKU_LOCKED', 'AC-7 the first adjust locks the SKU (SKU_LOCKED for store_admin)');
select is(tests.row_count($$ update public.product_variants set sku = 'TST-P30-SIB2' where id = 'a3000000-0000-4000-8000-00000000002a' $$),
  1, 'AC-7 a sibling variant without movements can still change its SKU');
select is((select on_hand from public.adjust_stock('a3000000-0000-4000-8000-000000000027', -5, 'count_correction', 'Moved to TST-P30-NEW', 5, 'p30-move-out')),
  0, 'AC-7 stranded stock: count_correction down on the mistyped SKU');
select is((select on_hand from public.adjust_stock('a3000000-0000-4000-8000-000000000028', 5, 'count_correction', 'Moved from TST-P30-OLD', 0, 'p30-move-in')),
  5, 'AC-7 stranded stock: count_correction up on the right SKU');
select tests.as('postgres');
select is((select count(*)::int from public.stock_ledger_drift() d where d.variant_id::text like 'a3000000-%'), 0,
  'AC-7 drift stays 0 after the two-adjust SKU move');

select * from finish();
rollback;
