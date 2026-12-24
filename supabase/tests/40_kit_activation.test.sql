-- 04a step 5 · activation guards, public.set_kit_tier_active(p_tier_id, p_active, p_expected_updated_at) →
-- (tier_id, is_active, updated_at, default_tier_id, kit_is_active, replayed), and the kit audit trigger.
-- Spec Part A §4.2 sections 4–6, AC-10 (D1), Part C §8 K2.
--   ordering: a store_admin inserting an ACTIVE kit gets NEW_ROW_INACTIVE, not the tier guard's error
--            (kits_insert_inactive fires before kits_tier_guard); postgres inserting one gets the guard
--   role gate: IO, customer → 42501; KIT_INPUT_INVALID, KIT_NOT_FOUND, KIT_TIER_CHANGED (stale or null token)
--   AC-10 (a) a tier activates only with ≥ 1 included item, a price ≥ ₹1 and ≤ its MRP total (KIT_TIER_NEEDS_ITEM,
--         KIT_PRICE_TOO_LOW, KIT_PRICE_ABOVE_MRP {price_paise, mrp_total_paise}); nothing written
--         (b) activating a tier makes it the default when the kit has none, or (K2) when its default is inactive
--         (c) a kit activates only when its default tier is active (KIT_NEEDS_ACTIVE_DEFAULT_TIER); the default of
--         an active kit can only move to an active tier
--         (d) deactivating the default hands "shown first" to the next active tier by sort_order, name, id; the
--         last active tier deactivates an active kit; both audited; the return row names the new default and the
--         kit's state; a replay writes nothing
--         (e) the guards hold for postgres too (KIT_DEFAULT_TIER, KIT_TIER_NEEDS_ITEM, KIT_NEEDS_ACTIVE_DEFAULT_TIER)
--   AC-1 / AC-2 / AC-3 / AC-12 trigger audit: pooja_type / pooja / kit / kit_tier / store_setting entries with
--         {changes {field {old,new}}, source, slug, kit_id?}; source app (auth.uid()) / service_role / database;
--         name, description and same-value updates write nothing; audit rows stay append-only
-- Note: now() is fixed in this transaction, so every row's token is now(); a stale token is now() − 1 minute.
-- Red first: fails on `relation "public.kits" does not exist` (nothing of 04a exists yet).
-- Negative control (run once by the tester, not committed): a set_kit_tier_active whose hand-over picks the next
-- tier by id only (no sort_order / name) turns the AC-10 (d) "next by display order" rows red.
-- Own rows only (ids a4000000-…, slugs tst-p40-…, SKUs TST-P40-…); rows built in FR-12 order (insert inactive,
-- lines, activate tier, set default, activate kit). Never reads kit seed rows; passes with or without seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(84);

select tests.create_user('p40-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p40-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p40-customer');

-- ===== in-file helpers (rolled back) =====
create function tests.p40_t(n int) returns uuid language sql immutable as $$
  select ('a4000000-0000-4000-8000-0000000004' || lpad(n::text, 2, '0'))::uuid $$;
create function tests.p40_err(p_sql text) returns text language plpgsql as $$
declare v_state text; v_msg text; v_detail text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail;
  return v_state || '|' || v_msg || '|' || coalesce(v_detail, '');
end $$;
create function tests.p40_code(p_sql text) returns text language sql as $$ select split_part(tests.p40_err(p_sql), '|', 2) $$;
create function tests.p40_detail(p_sql text) returns jsonb language sql as $$
  select nullif(split_part(tests.p40_err(p_sql), '|', 3), '')::jsonb $$;
-- activate / deactivate with the current token, as the CURRENT role: 'is_active|default nn|kit active|replayed'
create function tests.p40_set(p_tier uuid, p_active boolean) returns text language sql as $$
  select r.is_active || '|' || coalesce(right(r.default_tier_id::text, 2), 'null') || '|' || r.kit_is_active || '|' || r.replayed
  from public.set_kit_tier_active(p_tier, p_active, now()) r $$;
-- reads bypassing RLS
create function tests.p40_kit(p_kit uuid) returns text language sql stable security definer set search_path = '' as $$
  select k.is_active || '|' || coalesce(right(k.default_tier_id::text, 2), 'null') from public.kits k where k.id = p_kit $$;
create function tests.p40_active(p_tier uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select t.is_active from public.kit_tiers t where t.id = p_tier $$;
create function tests.p40_n(p_entity uuid, p_action text default null) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.audit_log a where a.entity_id = p_entity and (p_action is null or a.action = p_action) $$;
-- Audit lookups never depend on storage order: every row in this transaction has the same created_at and ctid is
-- disk position, not write order. p40_audit returns the entry only when exactly ONE exists for (entity, action),
-- else null (so the assertion fails). p40_mark(step) labels every audit row not labelled yet with step; called
-- right before and right after an action, the rows labelled with the "after" step are exactly the ones that
-- action added; p40_step_audit returns the only one of them for (entity, action), else null.
create table tests.p40_seen (audit_id uuid primary key, step text not null);
create function tests.p40_audit(p_entity uuid, p_action text) returns public.audit_log
language sql stable security definer set search_path = '' as $$
  select a.* from public.audit_log a where a.entity_id = p_entity and a.action = p_action
     and (select count(*) from public.audit_log b where b.entity_id = p_entity and b.action = p_action) = 1 $$;
create function tests.p40_mark(p_step text) returns void language sql security definer set search_path = '' as $$
  insert into tests.p40_seen (audit_id, step)
  select a.id, p_step from public.audit_log a where not exists (select 1 from tests.p40_seen s where s.audit_id = a.id) $$;
create function tests.p40_step_audit(p_step text, p_entity uuid, p_action text) returns public.audit_log
language sql stable security definer set search_path = '' as $$
  select a.* from public.audit_log a join tests.p40_seen s on s.audit_id = a.id
   where s.step = p_step and a.entity_id = p_entity and a.action = p_action
     and (select count(*) from public.audit_log b join tests.p40_seen t on t.audit_id = b.id
           where t.step = p_step and b.entity_id = p_entity and b.action = p_action) = 1 $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ===== objects =====
select has_function('public', 'set_kit_tier_active', array['uuid', 'boolean', 'timestamp with time zone'],
  'AC-10 public.set_kit_tier_active(uuid, boolean, timestamptz) exists');
select ok(coalesce((select p.prosecdef and 'search_path=""' = any(p.proconfig) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                     where n.nspname = 'public' and p.proname = 'set_kit_tier_active'), false),
  'NFR-S2 set_kit_tier_active is SECURITY DEFINER with search_path = ''''');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'private' and p.proname in ('kit_tiers_guard', 'kits_guard', 'audit_kit_change')
              and p.prosecdef and 'search_path=""' = any(p.proconfig)),
  3, 'AC-10 / AC-12 the three trigger functions exist, SECURITY DEFINER with search_path = ''''');
select has_trigger('public', tb, tg, 'AC-10 / AC-12 trigger ' || tg || ' on ' || tb || ' exists')
  from (values ('kit_tiers', 'kit_tiers_guard'), ('kits', 'kits_tier_guard'), ('store_settings', 'store_settings_audit'),
               ('pooja_types', 'pooja_types_audit'), ('poojas', 'poojas_audit'), ('kits', 'kits_audit'),
               ('kit_tiers', 'kit_tiers_audit')) x(tb, tg);

-- ===== fixtures (postgres) =====
update public.store_settings set kit_discount_warn_bp = 1500;
insert into public.categories (id, slug, name, is_active) values
  ('a4000000-0000-4000-8000-000000000001', 'tst-p40-cat', 'P40 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a4000000-0000-4000-8000-000000000011', 'a4000000-0000-4000-8000-000000000001', 'tst-p40-prod', 'P40 Product', true);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a4000000-0000-4000-8000-000000000101', 'a4000000-0000-4000-8000-000000000011', 'TST-P40-V1', 'V1', 10000, 15000, true),
  ('a4000000-0000-4000-8000-000000000102', 'a4000000-0000-4000-8000-000000000011', 'TST-P40-V2', 'V2', 20000, 24900, true),
  ('a4000000-0000-4000-8000-000000000103', 'a4000000-0000-4000-8000-000000000011', 'TST-P40-V3', 'V3', 40, 100, true);
insert into public.pooja_types (id, slug, name) values ('a4000000-0000-4000-8000-000000000201', 'tst-p40-type', 'P40 Type');
insert into public.poojas (id, slug, name) values ('a4000000-0000-4000-8000-000000000211', 'tst-p40-pooja', 'P40 Pooja');
insert into public.kits (id, slug, name) values
  ('a4000000-0000-4000-8000-000000000301', 'tst-p40-kit-a', 'P40 Kit A'),
  ('a4000000-0000-4000-8000-000000000302', 'tst-p40-kit-e', 'P40 Kit refusals'),
  ('a4000000-0000-4000-8000-000000000303', 'tst-p40-kit-k2', 'P40 Kit K2');
-- kit A: tiers 01 A(10,'Alpha') 02 B(20,'Zeta') 03 C(20,'Beta') 04 D(30,'Same') 05 E(30,'Same') 06 F(40) 07 G(50)
insert into public.kit_tiers (id, kit_id, slug, name, sort_order) values
  (tests.p40_t(1), 'a4000000-0000-4000-8000-000000000301', 'a', 'Alpha', 10),
  (tests.p40_t(2), 'a4000000-0000-4000-8000-000000000301', 'b', 'Zeta', 20),
  (tests.p40_t(3), 'a4000000-0000-4000-8000-000000000301', 'c', 'Beta', 20),
  (tests.p40_t(4), 'a4000000-0000-4000-8000-000000000301', 'd', 'Same', 30),
  (tests.p40_t(5), 'a4000000-0000-4000-8000-000000000301', 'e', 'Same', 30),
  (tests.p40_t(6), 'a4000000-0000-4000-8000-000000000301', 'f', 'Foxtrot', 40),
  (tests.p40_t(7), 'a4000000-0000-4000-8000-000000000301', 'g', 'Golf', 50);
insert into public.kit_tier_components (tier_id, variant_id, role, quantity)
select tests.p40_t(n), 'a4000000-0000-4000-8000-000000000101', 'included', 1 from generate_series(1, 7) n;
-- refusal kit: 11 empty, 12 only an extra, 13 price ₹0 (₹0.40 items), 14 fixed ₹300 above the ₹249 MRP total
insert into public.kit_tiers (id, kit_id, slug, name, pricing_mode, fixed_price_paise) values
  (tests.p40_t(11), 'a4000000-0000-4000-8000-000000000302', 'empty', 'Empty', 'calculated', null),
  (tests.p40_t(12), 'a4000000-0000-4000-8000-000000000302', 'extras', 'Extras only', 'calculated', null),
  (tests.p40_t(13), 'a4000000-0000-4000-8000-000000000302', 'too-low', 'Too low', 'calculated', null),
  (tests.p40_t(14), 'a4000000-0000-4000-8000-000000000302', 'over-mrp', 'Over MRP', 'fixed', 30000);
insert into public.kit_tier_components (tier_id, variant_id, role, quantity) values
  (tests.p40_t(12), 'a4000000-0000-4000-8000-000000000101', 'optional', 1),
  (tests.p40_t(13), 'a4000000-0000-4000-8000-000000000103', 'included', 1),
  (tests.p40_t(14), 'a4000000-0000-4000-8000-000000000102', 'included', 1);
-- K2 kit: 21 X (10), 22 Y (20)
insert into public.kit_tiers (id, kit_id, slug, name, sort_order) values
  (tests.p40_t(21), 'a4000000-0000-4000-8000-000000000303', 'x', 'X', 10),
  (tests.p40_t(22), 'a4000000-0000-4000-8000-000000000303', 'y', 'Y', 20);
insert into public.kit_tier_components (tier_id, variant_id, role, quantity) values
  (tests.p40_t(21), 'a4000000-0000-4000-8000-000000000101', 'included', 1),
  (tests.p40_t(22), 'a4000000-0000-4000-8000-000000000101', 'included', 1);

-- ===== ordering: NEW_ROW_INACTIVE fires before the kit tier guard =====
select tests.as('p40-sa');
select is(tests.p40_code($$ insert into public.kits (slug, name, is_active) values ('tst-p40-on', 'Active by SA', true) $$),
  'NEW_ROW_INACTIVE', 'AC-3 store_admin inserting an ACTIVE kit (no default tier) → NEW_ROW_INACTIVE, not the tier guard');
select tests.as('postgres');
select is(tests.p40_code($$ insert into public.kits (slug, name, is_active) values ('tst-p40-on', 'Active by postgres', true) $$),
  'KIT_NEEDS_ACTIVE_DEFAULT_TIER', 'AC-10 (e) postgres inserting an active kit without a default → KIT_NEEDS_ACTIVE_DEFAULT_TIER');

-- ===== role gate and input errors =====
select tests.as('p40-io');
select throws_ok($$ select * from public.set_kit_tier_active(tests.p40_t(1), true, now()) $$, '42501', null,
  'AC-29 inventory_operator cannot activate a tier (42501)');
select tests.as('p40-customer');
select throws_ok($$ select * from public.set_kit_tier_active(tests.p40_t(1), true, now()) $$, '42501', null,
  'AC-29 a customer cannot activate a tier (42501)');
select tests.as('p40-sa');
select is(tests.p40_code($$ select * from public.set_kit_tier_active(tests.p40_t(1), null, now()) $$),
  'KIT_INPUT_INVALID', 'AC-10 a null p_active → KIT_INPUT_INVALID');
select is(tests.p40_code($$ select * from public.set_kit_tier_active('a4000000-0000-4000-8000-0000000004ff', true, now()) $$),
  'KIT_NOT_FOUND', 'AC-10 an unknown tier → KIT_NOT_FOUND');
select is(tests.p40_code($$ select * from public.set_kit_tier_active(tests.p40_t(1), true, now() - interval '1 minute') $$),
  'KIT_TIER_CHANGED', 'AC-5 a stale token → KIT_TIER_CHANGED');
select is((tests.p40_detail($$ select * from public.set_kit_tier_active(tests.p40_t(1), true, now() - interval '1 minute') $$) ->> 'updated_at')::timestamptz,
  now(), 'AC-5 KIT_TIER_CHANGED DETAIL carries the current updated_at');
select is(tests.p40_code($$ select * from public.set_kit_tier_active(tests.p40_t(1), true, null) $$),
  'KIT_TIER_CHANGED', 'AC-5 a change without a token → KIT_TIER_CHANGED');
select tests.as('postgres');
select is(tests.p40_active(tests.p40_t(1)), false, 'AC-29 / AC-5 refused calls left tier A inactive');

-- ===== AC-10 (a) activation prerequisites (nothing written) =====
select tests.as('p40-sa');
select is(tests.p40_code(format($$ select * from public.set_kit_tier_active(%L, true, now()) $$, tests.p40_t(n))), want, 'AC-10 (a) ' || d)
  from (values (11, 'KIT_TIER_NEEDS_ITEM', 'a tier with no lines → KIT_TIER_NEEDS_ITEM'),
               (12, 'KIT_TIER_NEEDS_ITEM', 'a tier with only an optional extra → KIT_TIER_NEEDS_ITEM'),
               (13, 'KIT_PRICE_TOO_LOW', 'a tier priced ₹0 (items ₹0.40) → KIT_PRICE_TOO_LOW'),
               (14, 'KIT_PRICE_ABOVE_MRP', 'a fixed ₹300 tier over a ₹249 MRP total → KIT_PRICE_ABOVE_MRP')) x(n, want, d);
select is(tests.p40_detail(format($$ select * from public.set_kit_tier_active(%L, true, now()) $$, tests.p40_t(14))),
  '{"price_paise": 30000, "mrp_total_paise": 24900}'::jsonb, 'AC-10 (a) KIT_PRICE_ABOVE_MRP DETAIL = {price_paise, mrp_total_paise}');
select tests.as('postgres');
select is((select count(*)::int from public.kit_tiers where kit_id = 'a4000000-0000-4000-8000-000000000302' and is_active), 0,
  'AC-10 (a) none of the refused tiers became active');
select is((select count(*)::int from public.audit_log where entity_id in (tests.p40_t(11), tests.p40_t(12), tests.p40_t(13), tests.p40_t(14),
                                                                           'a4000000-0000-4000-8000-000000000302')), 0,
  'AC-10 (a) refusals wrote no audit entry and no kit change');
-- (e) the same rules for postgres
select is(tests.p40_code(format($$ update public.kit_tiers set is_active = true where id = %L $$, tests.p40_t(n))), want, 'AC-10 (e) postgres: ' || d)
  from (values (11, 'KIT_TIER_NEEDS_ITEM', 'activating an empty tier → KIT_TIER_NEEDS_ITEM'),
               (13, 'KIT_PRICE_TOO_LOW', 'activating a ₹0 tier → KIT_PRICE_TOO_LOW'),
               (14, 'KIT_PRICE_ABOVE_MRP', 'activating an above-MRP tier → KIT_PRICE_ABOVE_MRP')) x(n, want, d);

-- ===== AC-10 (b), (c) default tier and kit activation =====
select tests.as('p40-sa');
select is(tests.p40_code($$ update public.kits set is_active = true where id = 'a4000000-0000-4000-8000-000000000301' $$),
  'KIT_NEEDS_ACTIVE_DEFAULT_TIER', 'AC-10 (c) a kit without a default tier cannot be activated');
select is(tests.p40_set(tests.p40_t(3), true), 'true|03|false|false',
  'AC-10 (b) activating C on a kit without a default makes C the default; kit still inactive');
select is(tests.p40_set(tests.p40_t(1), true), 'true|03|false|false', 'AC-10 (b) activating A keeps the active default C');
select is(tests.p40_set(tests.p40_t(1), true), 'true|03|false|true', 'AC-10 activating an active tier again → replayed');
select tests.as('postgres');
select is(tests.p40_n(tests.p40_t(1), 'kit_tier.activated'), 1, 'AC-10 / AC-12 the replay wrote no second kit_tier.activated entry');
select tests.as('p40-sa');
select is(tests.p40_set(tests.p40_t(n), true), 'true|03|false|false', 'AC-10 (b) tier ' || n || ' activated, default unchanged')
  from unnest(array[2, 4, 5, 7]) n;
select is(tests.row_count($$ update public.kits set is_active = true where id = 'a4000000-0000-4000-8000-000000000301' $$), 1,
  'AC-10 (c) a kit whose default tier is active can be activated');
select tests.as('postgres');
select is(tests.p40_kit('a4000000-0000-4000-8000-000000000301'), 'true|03', 'AC-10 kit A is active with default C');
select tests.as('p40-sa');
select is(tests.p40_code(format($$ update public.kits set default_tier_id = %L where id = 'a4000000-0000-4000-8000-000000000301' $$, tests.p40_t(6))),
  'KIT_NEEDS_ACTIVE_DEFAULT_TIER', 'AC-10 (c) the default of an active kit cannot move to an inactive tier');
select is(tests.row_count(format($$ update public.kits set default_tier_id = %L where id = 'a4000000-0000-4000-8000-000000000301' $$, tests.p40_t(1))), 1,
  'AC-10 (c) the default of an active kit can move to another active tier (A)');
select tests.as('postgres');
select is(tests.p40_code(format($$ update public.kit_tiers set is_active = false where id = %L $$, tests.p40_t(1))),
  'KIT_DEFAULT_TIER', 'AC-10 (e) postgres cannot deactivate the default tier of an active kit (KIT_DEFAULT_TIER)');
select is(tests.p40_code($$ update public.kits set default_tier_id = null where id = 'a4000000-0000-4000-8000-000000000301' $$),
  'KIT_NEEDS_ACTIVE_DEFAULT_TIER', 'AC-10 (e) postgres cannot clear the default of an active kit');
select is(tests.row_count(format($$ update public.kit_tiers set is_active = false where id = %L $$, tests.p40_t(7))), 1,
  'AC-10 (e) control: postgres may deactivate a NON-default tier of an active kit');

-- ===== AC-10 (d) hand-over by sort_order, name, id; last tier deactivates the kit =====
select tests.as('p40-sa');
select is(tests.p40_set(tests.p40_t(2), false), 'false|01|true|false', 'AC-10 (d) deactivating non-default B leaves default A and the kit active');
select is(tests.p40_set(tests.p40_t(2), true), 'true|01|true|false', 'AC-10 B active again');
select tests.p40_mark('before A off');
select is(tests.p40_set(tests.p40_t(1), false), 'false|03|true|false',
  'AC-10 (d) deactivating default A hands over to C (sort 20, name Beta before Zeta); the kit stays active');
select tests.p40_mark('A off');
select is(tests.p40_set(tests.p40_t(3), false), 'false|02|true|false', 'AC-10 (d) deactivating default C hands over to B (sort 20 before 30)');
select is(tests.p40_set(tests.p40_t(2), false), 'false|04|true|false', 'AC-10 (d) same sort and name (D, E) → the smaller id D');
select is(tests.p40_set(tests.p40_t(4), false), 'false|05|true|false', 'AC-10 (d) deactivating default D hands over to E');
select tests.as('postgres');
select is((select a.details -> 'changes' from tests.p40_step_audit('A off', 'a4000000-0000-4000-8000-000000000301', 'kit.updated') a),
  jsonb_build_object('default_tier_id', jsonb_build_object('old', tests.p40_t(1), 'new', tests.p40_t(3))),
  'AC-10 (d) / AC-3 the hand-over is audited: kit.updated default_tier_id {old A, new C}');
select is(tests.p40_n('a4000000-0000-4000-8000-000000000301', 'kit.updated'), 6,
  'AC-3 kit.updated entries: first default (C), manual move (A), four hand-overs');
select tests.as('p40-sa');
select is(tests.p40_set(tests.p40_t(5), false), 'false|05|false|false',
  'AC-10 (d) deactivating the LAST active tier deactivates the kit in the same call; default stays E');
select tests.as('postgres');
select is(tests.p40_kit('a4000000-0000-4000-8000-000000000301'), 'false|05', 'AC-10 (d) kit A is now inactive');
select is((select a.details -> 'changes' from tests.p40_audit('a4000000-0000-4000-8000-000000000301', 'kit.deactivated') a),
  '{"is_active": {"old": true, "new": false}}'::jsonb, 'AC-10 (d) / AC-3 one kit.deactivated entry listing is_active only');
select is(tests.p40_n(tests.p40_t(5), 'kit_tier.deactivated'), 1, 'AC-10 (d) / AC-12 the tier change is audited too (kit_tier.deactivated)');
select is(tests.p40_code($$ update public.kits set is_active = true where id = 'a4000000-0000-4000-8000-000000000301' $$),
  'KIT_NEEDS_ACTIVE_DEFAULT_TIER', 'AC-10 (c) postgres cannot activate a kit whose default is inactive');
select tests.as('p40-sa');
select is(tests.p40_set(tests.p40_t(5), false), 'false|05|false|true', 'AC-10 deactivating an inactive tier again → replayed');

-- ===== K2: hand-over from an inactive default =====
select is(tests.p40_set(tests.p40_t(21), true), 'true|21|false|false', 'K2 X activated on a kit without a default becomes the default');
select is(tests.p40_set(tests.p40_t(21), false), 'false|21|false|false',
  'K2 deactivating X (the only active tier) on an INACTIVE kit keeps X as the (inactive) default');
select is(tests.p40_code($$ update public.kits set is_active = true where id = 'a4000000-0000-4000-8000-000000000303' $$),
  'KIT_NEEDS_ACTIVE_DEFAULT_TIER', 'K2 the kit cannot be activated while its default is inactive');
select is(tests.p40_set(tests.p40_t(22), true), 'true|22|false|false', 'K2 activating Y takes over from the inactive default X');
select is(tests.row_count($$ update public.kits set is_active = true where id = 'a4000000-0000-4000-8000-000000000303' $$), 1,
  'K2 the kit can then be activated');

-- ===== AC-12 trigger audit: kit_tier, sources =====
select tests.as('postgres');
select is((select a.actor_id::text || '|' || a.entity_type || '|' || (a.details - 'kit_id')::text || '|' || (a.details ->> 'kit_id')
             from tests.p40_audit(tests.p40_t(3), 'kit_tier.activated') a),
  tests.user_id('p40-sa') || '|kit_tiers|{"slug": "c", "source": "app", "changes": {"is_active": {"new": true, "old": false}}}|a4000000-0000-4000-8000-000000000301',
  'AC-12 kit_tier.activated by the store admin: actor, entity, {changes, source app, slug, kit_id}');
select is(tests.row_count(format($$ update public.kit_tiers set is_active = true where id = %L $$, tests.p40_t(6))), 1,
  'AC-12 setup: postgres activates tier F directly');
select is((select coalesce(a.actor_id::text, 'null') || '|' || (a.details ->> 'source') from tests.p40_audit(tests.p40_t(6), 'kit_tier.activated') a),
  'null|database', 'AC-12 a postgres change: actor null, source database');
select tests.as('service_role');
select is(tests.row_count($$ update public.kits set pooja_id = 'a4000000-0000-4000-8000-000000000211'
                              where id = 'a4000000-0000-4000-8000-000000000303' $$), 1,
  'AC-12 setup: service_role links a pooja to kit K2');
select tests.as('postgres');
select is((select coalesce(a.actor_id::text, 'null') || '|' || (a.details ->> 'source') || '|' || (a.details #>> '{changes,pooja_id,new}')
             from public.audit_log a
            where a.entity_id = 'a4000000-0000-4000-8000-000000000303' and a.action = 'kit.updated' and a.details -> 'changes' ? 'pooja_id'),
  'null|service_role|a4000000-0000-4000-8000-000000000211', 'AC-3 / AC-12 a pooja change by service_role: kit.updated, actor null, source service_role');
select tests.as('p40-sa');
select is(tests.row_count($$ update public.kits set name = 'P40 Kit A renamed', description = 'New words', sort_order = 99, image_path = 'fixtures/lotus.svg'
                              where id = 'a4000000-0000-4000-8000-000000000301' $$), 1,
  'AC-3 setup: name, description, sort order and image edit');
select tests.as('postgres');
select is(tests.p40_n('a4000000-0000-4000-8000-000000000301'), 8, 'AC-3 name / description / sort / image edits write no audit entry (still 8)');

-- ===== AC-1 / AC-2 pooja types and poojas =====
select tests.p40_mark('before type edits');
select tests.as('p40-sa');
select is(tests.row_count($$ update public.pooja_types set is_active = true where id = 'a4000000-0000-4000-8000-000000000201' $$), 1,
  'AC-1 store_admin activates a pooja type');
select tests.p40_mark('1 type on');
select is(tests.row_count($$ update public.pooja_types set is_active = true, name = 'Renamed' where id = 'a4000000-0000-4000-8000-000000000201' $$), 1,
  'AC-1 setup: same is_active with a new name');
select tests.p40_mark('2 type renamed');
select is(tests.row_count($$ update public.pooja_types set is_active = false where id = 'a4000000-0000-4000-8000-000000000201' $$), 1,
  'AC-1 store_admin deactivates the pooja type');
select tests.p40_mark('3 type off');
select tests.as('postgres');
select is((select string_agg(coalesce(m.step, 'unlabelled') || ':' || a.action || ':' || (a.details ->> 'source') || ':' || (a.details ->> 'slug') || ':' || a.actor_id,
                             ',' order by m.step)
             from public.audit_log a left join tests.p40_seen m on m.audit_id = a.id
            where a.entity_id = 'a4000000-0000-4000-8000-000000000201'),
  '1 type on:pooja_type.activated:app:tst-p40-type:' || tests.user_id('p40-sa') || ',3 type off:pooja_type.deactivated:app:tst-p40-type:' || tests.user_id('p40-sa'),
  'AC-1 exactly two entries (activated, deactivated) by the SA; the rename with is_active unchanged wrote none');
select is((select a.details -> 'changes' from tests.p40_audit('a4000000-0000-4000-8000-000000000201', 'pooja_type.deactivated') a),
  '{"is_active": {"old": true, "new": false}}'::jsonb, 'AC-1 the entry lists is_active {old, new}');
select tests.as('p40-sa');
select is(tests.row_count($$ update public.poojas set is_active = true where id = 'a4000000-0000-4000-8000-000000000211' $$), 1,
  'AC-2 a pooja can be activated before any kit exists (no prerequisite)');
select is(tests.row_count($$ update public.poojas set description = 'Words', name = 'P40 Pooja renamed' where id = 'a4000000-0000-4000-8000-000000000211' $$), 1,
  'AC-2 setup: name / description edit');
select tests.as('postgres');
select is((select string_agg(a.action || ':' || (a.details ->> 'source'), ',') from public.audit_log a
            where a.entity_id = 'a4000000-0000-4000-8000-000000000211'),
  'pooja.activated:app', 'AC-2 one pooja.activated entry; the name / description edit wrote none');

-- ===== AC-13 / AC-12 store_settings =====
select tests.as('p40-sa');
select is(tests.row_count($$ update public.store_settings set kit_discount_warn_bp = 1250 $$), 1, 'AC-13 store_admin edits the discount limit');
select is(tests.row_count($$ update public.store_settings set kit_discount_warn_bp = 1250 $$), 1, 'AC-13 setup: same value again');
select tests.as('postgres');
select is((select count(*)::int || '|' || min(a.details ->> 'source') || '|' || min((a.details -> 'changes')::text)
             from public.audit_log a where a.action = 'store_setting.updated' and a.actor_id = tests.user_id('p40-sa')),
  '1|app|{"kit_discount_warn_bp": {"new": 1250, "old": 1500}}',
  'AC-12 one store_setting.updated entry {old 1500, new 1250}, source app; the same-value update wrote none');
select is(tests.p40_code($$ update public.audit_log set action = 'kit.tampered' where entity_id = 'a4000000-0000-4000-8000-000000000301' $$),
  'AUDIT_LOG_APPEND_ONLY', 'AC-12 kit audit rows stay append-only (01 trigger)');

select * from finish();
rollback;
