-- 04a step 5 · public.save_kit_tier(p_tier_id, p_kit_id, p_expected_updated_at, p_slug, p_name, p_name_ta,
-- p_description, p_sort_order, p_is_popular, p_pricing_mode, p_fixed_price_paise, p_discount_type, p_discount_value,
-- p_lines) → (tier_id, updated_at, price_paise, items_total_paise, mrp_total_paise, price_check, replayed).
-- Spec Part A §4.2 section 6, Part C §2.1.
--   role gate first: IO, customer → 42501; anon and service_role have no EXECUTE (42501); nothing written
--   AC-4  a new tier is inactive; lines stored in submitted order (sort_order 10·n); an edit replaces the whole
--         recipe; 0 and 40 lines OK, 41 → KIT_LINES_INVALID; bad quantity / role / id / shape / duplicate
--         (variant, role) → KIT_LINES_INVALID; the same variant included AND optional OK; inactive variant and
--         variant of an inactive product accepted; unknown variant → VARIANT_UNAVAILABLE {variant_ids} (sorted);
--         slug unique per kit; name / Tamil name / description trimmed; nothing written on any refusal
--   AC-5  identical resubmit (with, without or with a STALE token) → replayed, no write, no audit; replay comes
--         before PRICES_CHANGED; create retry with other values → IDEMPOTENCY_CONFLICT; stale token + other values
--         → KIT_TIER_CHANGED {updated_at}; KIT_NOT_FOUND (unknown kit, tier of another kit, token for a tier that
--         does not exist); KIT_INPUT_INVALID (null tier id, sort order, popular)
--   AC-6  every Part A rounding example through the function; KIT_PRICING_INVALID shapes
--   AC-7  fixed above the MRP total → KIT_PRICE_ABOVE_MRP {price_paise, mrp_total_paise}; price under ₹1 →
--         KIT_PRICE_TOO_LOW; inactive tier with no included item saves; active tier emptied → KIT_TIER_NEEDS_ITEM
--   AC-8  a seen price or MRP that differs → PRICES_CHANGED {variant_ids} sorted, nothing written; omitted seen
--         values skip the check; malformed seen values → KIT_LINES_INVALID
--   AC-9  popular moves between tiers in the same save (one kit.updated audit each), unticking clears it; popular
--         is part of the replay comparison
--   AC-12 kit_tier.created / kit_tier.updated: key set {source, kit_id, changes, lines?, quote}; changes only for
--         the six named fields; lines {old,new} only when the recipe changed; description-only edit → changes {}
--         and no lines; quote = the returned figures; replay and refusals → no entry
-- Note: now() is fixed inside this one transaction, so every row's updated_at = now(): the current token is now(),
-- a stale one is now() − 1 minute, and "nothing rewritten" is checked through the row's ctid.
-- Red first: fails on `function public.save_kit_tier(...) does not exist` (nothing of 04a exists yet).
-- Negative control (run once by the tester, not committed): a save_kit_tier without the KIT_PRICE_ABOVE_MRP block
-- turns every "AC-7 above MRP" row red.
-- Own rows only (ids a3900000-…, slugs tst-p39-…, SKUs TST-P39-…); never reads kit seed rows; passes with or without
-- seed.sql. Tiers are activated only through set_kit_tier_active after their lines exist (FR-12 order).
begin;
create extension if not exists pgtap with schema extensions;
select plan(122);

select tests.create_user('p39-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p39-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p39-customer');

-- ===== in-file helpers (rolled back) =====
create function tests.p39_v(n int) returns uuid language sql immutable as $$
  select ('a3900000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid $$;
create function tests.p39_g(n int) returns uuid language sql immutable as $$
  select ('a3900000-0000-4000-8000-0000000002' || lpad(n::text, 2, '0'))::uuid $$;
create function tests.p39_t(n int) returns uuid language sql immutable as $$
  select ('a3900000-0000-4000-8000-0000000004' || lpad(n::text, 2, '0'))::uuid $$;
create function tests.p39_k(n int) returns uuid language sql immutable as $$
  select ('a3900000-0000-4000-8000-00000000030' || n)::uuid $$;
create function tests.p39_l(p_variant uuid, p_qty int, p_role text default 'included') returns jsonb language sql immutable as $$
  select jsonb_build_object('variant_id', p_variant, 'role', p_role, 'quantity', p_qty) $$;
-- save as the CURRENT role (no definer); slug defaults to t<nn of the id>
create function tests.p39_save(p_tier uuid, p_token timestamptz, p_lines jsonb, p_mode text default 'calculated',
                               p_fixed bigint default null, p_dtype text default 'none', p_dval bigint default 0,
                               p_name text default 'Tier', p_slug text default null, p_popular boolean default false,
                               p_kit uuid default 'a3900000-0000-4000-8000-000000000301', p_desc text default null,
                               p_name_ta text default null, p_sort int default 10)
returns table (tier_id uuid, updated_at timestamptz, price_paise bigint, items_total_paise bigint, mrp_total_paise bigint,
               price_check text, replayed boolean)
language sql as $$
  select * from public.save_kit_tier(p_tier, p_kit, p_token, coalesce(p_slug, 't' || right(p_tier::text, 2)), p_name,
                                     p_name_ta, p_desc, p_sort, p_popular, p_mode, p_fixed, p_dtype, p_dval, p_lines) $$;
create function tests.p39_err(p_sql text) returns text language plpgsql as $$
declare v_state text; v_msg text; v_detail text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail;
  return v_state || '|' || v_msg || '|' || coalesce(v_detail, '');
end $$;
create function tests.p39_code(p_sql text) returns text language sql as $$ select split_part(tests.p39_err(p_sql), '|', 2) $$;
create function tests.p39_detail(p_sql text) returns jsonb language sql as $$
  select nullif(split_part(tests.p39_err(p_sql), '|', 3), '')::jsonb $$;
-- reads bypassing RLS
create function tests.p39_state() returns text language sql stable security definer set search_path = '' as $$
  select md5(coalesce((select string_agg(t::text, ',' order by t.id) from public.kit_tiers t where t.id::text like 'a3900000-%'), '')
             || coalesce((select string_agg(c.tier_id || c.variant_id::text || c.role || c.quantity || c.sort_order, ',' order by c.tier_id, c.sort_order)
                            from public.kit_tier_components c where c.tier_id::text like 'a3900000-%'), '')
             || coalesce((select string_agg(k::text, ',' order by k.id) from public.kits k where k.id::text like 'a3900000-%'), '')
             || (select count(*) from public.audit_log a where a.entity_id::text like 'a3900000-%')) $$;
create function tests.p39_lines(p_tier uuid) returns text language sql stable security definer set search_path = '' as $$
  select string_agg(v.sku || ':' || c.role || ':' || c.quantity || ':' || c.sort_order, ',' order by c.sort_order)
  from public.kit_tier_components c join public.product_variants v on v.id = c.variant_id where c.tier_id = p_tier $$;
create function tests.p39_row(p_tier uuid) returns public.kit_tiers language sql stable security definer set search_path = '' as $$
  select t.* from public.kit_tiers t where t.id = p_tier $$;
create function tests.p39_ctid(p_tier uuid) returns text language sql stable security definer set search_path = '' as $$
  select t.ctid::text from public.kit_tiers t where t.id = p_tier $$;
create function tests.p39_popular(p_kit uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select k.popular_tier_id from public.kits k where k.id = p_kit $$;
create function tests.p39_n(p_entity uuid, p_action text default null) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.audit_log a where a.entity_id = p_entity and (p_action is null or a.action = p_action) $$;
-- Audit lookups never depend on storage order: every row in this transaction has the same created_at and ctid is
-- disk position, not write order. p39_audit returns the entry only when exactly ONE exists for (entity, action),
-- else null (so the assertion fails). p39_mark(step) labels every audit row not labelled yet with step; called
-- right before and right after an action, the rows labelled with the "after" step are exactly the ones that
-- action added, and p39_step_audit returns the only one of them for (entity, action), else null.
create table tests.p39_seen (audit_id uuid primary key, step text not null);
create function tests.p39_audit(p_entity uuid, p_action text) returns public.audit_log
language sql stable security definer set search_path = '' as $$
  select a.* from public.audit_log a where a.entity_id = p_entity and a.action = p_action
     and (select count(*) from public.audit_log b where b.entity_id = p_entity and b.action = p_action) = 1 $$;
create function tests.p39_mark(p_step text) returns void language sql security definer set search_path = '' as $$
  insert into tests.p39_seen (audit_id, step)
  select a.id, p_step from public.audit_log a where not exists (select 1 from tests.p39_seen s where s.audit_id = a.id) $$;
create function tests.p39_step_audit(p_step text, p_entity uuid, p_action text) returns public.audit_log
language sql stable security definer set search_path = '' as $$
  select a.* from public.audit_log a join tests.p39_seen s on s.audit_id = a.id
   where s.step = p_step and a.entity_id = p_entity and a.action = p_action
     and (select count(*) from public.audit_log b join tests.p39_seen t on t.audit_id = b.id
           where t.step = p_step and b.entity_id = p_entity and b.action = p_action) = 1 $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ===== fixtures (postgres) =====
update public.store_settings set kit_discount_warn_bp = 1500;
insert into public.categories (id, slug, name, is_active) values
  ('a3900000-0000-4000-8000-000000000001', 'tst-p39-cat', 'P39 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a3900000-0000-4000-8000-000000000011', 'a3900000-0000-4000-8000-000000000001', 'tst-p39-prod', 'P39 Product', true),
  ('a3900000-0000-4000-8000-000000000012', 'a3900000-0000-4000-8000-000000000001', 'tst-p39-off', 'P39 Inactive product', false);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active)
select tests.p39_v(n), case when n = 12 then 'a3900000-0000-4000-8000-000000000012'::uuid else 'a3900000-0000-4000-8000-000000000011'::uuid end,
       'TST-P39-V' || lpad(n::text, 2, '0'), 'V' || n, p, m, n <> 11
from (values (1, 12000, 15000), (2, 9900, 9900), (3, 18000, 20000), (4, 4500, 5000), (5, 4950, 5000), (6, 4949, 5000),
             (7, 51900, 60000), (8, 4000, 4000), (9, 15150, 16000), (10, 168500, 200000), (11, 1000, 1000), (12, 1000, 1000),
             (13, 40, 100)) x(n, p, m);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active)
select tests.p39_g(n), 'a3900000-0000-4000-8000-000000000011', 'TST-P39-G' || lpad(n::text, 2, '0'), 'G' || n, 100, 100, true
from generate_series(1, 41) n;
insert into public.kits (id, slug, name) values
  ('a3900000-0000-4000-8000-000000000301', 'tst-p39-kit-1', 'P39 Kit 1'),
  ('a3900000-0000-4000-8000-000000000302', 'tst-p39-kit-2', 'P39 Kit 2'),
  ('a3900000-0000-4000-8000-000000000303', 'tst-p39-kit-3', 'P39 Kit 3');

-- ===== objects =====
select has_function('public', 'save_kit_tier',
  array['uuid', 'uuid', 'timestamp with time zone', 'text', 'text', 'text', 'text', 'integer', 'boolean', 'text', 'bigint',
        'text', 'bigint', 'jsonb'], 'AC-4 public.save_kit_tier(…14 args) exists');
select ok(coalesce((select p.prosecdef and 'search_path=""' = any(p.proconfig) and p.provolatile = 'v' from pg_proc p
                     join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'save_kit_tier'), false),
  'NFR-S2 save_kit_tier is a volatile SECURITY DEFINER function with search_path = ''''');

-- ===== role gate (nothing written) =====
select tests.as('p39-io');
select throws_ok($$ select * from tests.p39_save(tests.p39_t(1), null, jsonb_build_array(tests.p39_l(tests.p39_v(1), 1))) $$,
  '42501', null, 'AC-29 inventory_operator cannot save a tier (42501)');
select tests.as('p39-customer');
select throws_ok($$ select * from tests.p39_save(tests.p39_t(1), null, jsonb_build_array(tests.p39_l(tests.p39_v(1), 1))) $$,
  '42501', null, 'AC-29 a customer cannot save a tier (42501)');
select tests.as('anon');
select throws_ok($$ select * from tests.p39_save(tests.p39_t(1), null, '[]'::jsonb) $$,
  '42501', null, 'AC-29 anon has no EXECUTE on save_kit_tier (42501)');
select tests.as('service_role');
select throws_ok($$ select * from tests.p39_save(tests.p39_t(1), null, '[]'::jsonb) $$,
  '42501', null, 'AC-29 service_role has no EXECUTE on save_kit_tier (42501)');
select tests.as('postgres');
select is((select count(*)::int from public.kit_tiers where id = tests.p39_t(1)), 0, 'AC-29 refused callers created no tier');

-- ===== AC-4 create, order, whole-recipe replace =====
select tests.as('p39-sa');
select is((select s.tier_id::text || '|' || s.price_paise || '|' || s.items_total_paise || '|' || s.mrp_total_paise || '|'
                  || s.price_check || '|' || s.replayed || '|' || (s.updated_at = now())
             from tests.p39_save(tests.p39_t(1), null,
                    jsonb_build_array(tests.p39_l(tests.p39_v(3), 1), tests.p39_l(tests.p39_v(1), 2), tests.p39_l(tests.p39_v(2), 1, 'optional')),
                    p_name => '  Standard  ', p_name_ta => '   ', p_desc => '') s),
  tests.p39_t(1)::text || '|42000|42000|50000|ok|false|true',
  'AC-4 create returns the tier id, price ₹420 (items ₹420, MRP ₹500, extras excluded), ok, not replayed, updated_at');
select tests.as('postgres');
select is((select r.is_active::text || '|' || r.kit_id || '|' || r.name || '|' || coalesce(r.name_ta, 'null') || '|'
                  || coalesce(r.description, 'null') || '|' || r.updated_by from tests.p39_row(tests.p39_t(1)) r),
  'false|a3900000-0000-4000-8000-000000000301|Standard|null|null|' || tests.user_id('p39-sa'),
  'AC-4 the new tier is inactive, in its kit, name trimmed, blank Tamil name and description stored as null');
select is(tests.p39_lines(tests.p39_t(1)), 'TST-P39-V03:included:1:10,TST-P39-V01:included:2:20,TST-P39-V02:optional:1:30',
  'AC-4 lines are stored in the submitted order (not id order) with sort_order 10, 20, 30');
select tests.as('p39-sa');
select is((select s.replayed::text || '|' || s.price_paise
             from tests.p39_save(tests.p39_t(1), now(),
                    jsonb_build_array(tests.p39_l(tests.p39_v(1), 2), tests.p39_l(tests.p39_v(4), 1)), p_name => 'Standard') s),
  'false|28500', 'AC-4 an edit with the current token saves (₹240 + ₹45 = ₹285)');
select is(tests.p39_lines(tests.p39_t(1)), 'TST-P39-V01:included:2:10,TST-P39-V04:included:1:20',
  'AC-4 the edit replaced the whole recipe: removed lines gone, new line present, renumbered in submitted order');
select is((select s.price_check || '|' || s.price_paise from tests.p39_save(tests.p39_t(2), null, '[]'::jsonb) s),
  null, 'AC-4 / AC-7 a tier with 0 lines saves as a draft (price check null)');
select is((select count(*)::int from public.kit_tiers where id = tests.p39_t(2)), 1, 'AC-4 the 0-line draft exists');
select is((select s.items_total_paise from tests.p39_save(tests.p39_t(3), null,
             (select jsonb_agg(tests.p39_l(tests.p39_g(n), 1) order by n) from generate_series(1, 40) n)) s),
  4000::bigint, 'AC-4 40 lines are accepted (S6 limit)');
select is((select count(*)::int from public.kit_tier_components where tier_id = tests.p39_t(3)), 40, 'AC-4 all 40 lines stored');
select tests.as('postgres');
select tests.p39_state() as p39_before \gset
select tests.as('p39-sa');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(4), null,
             (select jsonb_agg(tests.p39_l(tests.p39_g(n), 1) order by n) from generate_series(1, 41) n)) $$),
  'KIT_LINES_INVALID', 'AC-4 41 lines → KIT_LINES_INVALID');
select is(tests.p39_code(format($q$ select * from tests.p39_save(tests.p39_t(4), null, %L::jsonb) $q$, l)),
  'KIT_LINES_INVALID', 'AC-4 ' || d || ' → KIT_LINES_INVALID')
  from (values
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included", "quantity": 0}]', 'quantity 0'),
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included", "quantity": 1000}]', 'quantity 1 000'),
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included", "quantity": "2"}]', 'quantity "2" (a string)'),
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included", "quantity": 1.5}]', 'quantity 1.5'),
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included", "quantity": -1}]', 'quantity −1'),
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included", "quantity": null}]', 'quantity null'),
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included"}]', 'a missing quantity'),
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "extra", "quantity": 1}]', 'role "extra"'),
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "quantity": 1}]', 'a missing role'),
    ('[{"variant_id": "not-a-uuid", "role": "included", "quantity": 1}]', 'a variant id that is not a uuid'),
    ('[{"variant_id": 101, "role": "included", "quantity": 1}]', 'a numeric variant id'),
    ('["a3900000-0000-4000-8000-000000000101"]', 'a line that is not an object'),
    ('{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included", "quantity": 1}', 'lines that are not an array'),
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included", "quantity": 1},
       {"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included", "quantity": 2}]', 'the same variant twice as included'),
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "optional", "quantity": 1},
       {"variant_id": "A3900000-0000-4000-8000-000000000101", "role": "optional", "quantity": 1}]', 'the same variant twice as optional (case differs)'),
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included", "quantity": 1, "price_paise": "12000"}]', 'a seen price sent as a string'),
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included", "quantity": 1, "price_paise": null}]', 'a null seen price'),
    ('[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included", "quantity": 1, "mrp_paise": -1}]', 'a negative seen MRP')) x(l, d);
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(4), null, null) $$),
  'KIT_LINES_INVALID', 'AC-4 null lines → KIT_LINES_INVALID');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(4), null,
             jsonb_build_array(tests.p39_l(tests.p39_v(1), 1), tests.p39_l('a3900000-0000-4000-8000-0000000001ff', 1),
                               tests.p39_l('a3900000-0000-4000-8000-0000000001fe', 1, 'optional'))) $$),
  'VARIANT_UNAVAILABLE', 'AC-4 an unknown variant → VARIANT_UNAVAILABLE');
select is(tests.p39_detail($$ select * from tests.p39_save(tests.p39_t(4), null,
             jsonb_build_array(tests.p39_l(tests.p39_v(1), 1), tests.p39_l('a3900000-0000-4000-8000-0000000001ff', 1),
                               tests.p39_l('a3900000-0000-4000-8000-0000000001fe', 1, 'optional'))) $$),
  '{"variant_ids": ["a3900000-0000-4000-8000-0000000001fe", "a3900000-0000-4000-8000-0000000001ff"]}'::jsonb,
  'AC-4 VARIANT_UNAVAILABLE DETAIL lists the unknown variant ids, sorted');
select tests.as('postgres');
select is(tests.p39_state(), :'p39_before', 'AC-4 none of the refused saves wrote a tier, a line, a kit change or an audit entry');
select tests.as('p39-sa');
select is((select s.replayed from tests.p39_save(tests.p39_t(5), null,
             jsonb_build_array(tests.p39_l(tests.p39_v(1), 1), tests.p39_l(tests.p39_v(1), 1, 'optional'))) s),
  false, 'AC-4 the same variant as included AND optional is accepted');
select is(tests.p39_lines(tests.p39_t(5)), 'TST-P39-V01:included:1:10,TST-P39-V01:optional:1:20', 'AC-4 both lines stored');
select is((select s.replayed::text || '|' || s.items_total_paise from tests.p39_save(tests.p39_t(6), null,
             jsonb_build_array(tests.p39_l(tests.p39_v(11), 1), tests.p39_l(tests.p39_v(12), 1))) s),
  'false|2000', 'AC-4 an inactive variant and a variant of an inactive product may be added (kits built before launch)');
select is(split_part(tests.p39_err($$ select * from tests.p39_save(tests.p39_t(7), null, '[]'::jsonb, p_slug => 't01') $$), '|', 1),
  '23505', 'AC-4 a tier slug already used in the same kit → 23505 (kit_tiers_kit_slug_key)');
select is((select s.replayed from tests.p39_save(tests.p39_t(8), null, '[]'::jsonb, p_slug => 't01', p_kit => tests.p39_k(2)) s),
  false, 'AC-4 the same slug in another kit is accepted');

-- ===== AC-5 replays and conflicts =====
select tests.as('postgres');
select tests.p39_ctid(tests.p39_t(1)) as p39_ctid1 \gset
select tests.p39_n(tests.p39_t(1)) as p39_audit1 \gset
select tests.as('p39-sa');
select is((select s.replayed::text || '|' || s.price_paise || '|' || (s.updated_at = now())
             from tests.p39_save(tests.p39_t(1), now(),
                    jsonb_build_array(tests.p39_l(tests.p39_v(1), 2), tests.p39_l(tests.p39_v(4), 1)), p_name => 'Standard') s),
  'true|28500|true', 'AC-5 identical resubmit with the token → replayed, current figures and token');
select is((select s.replayed from tests.p39_save(tests.p39_t(1), null,
             jsonb_build_array(tests.p39_l(tests.p39_v(1), 2), tests.p39_l(tests.p39_v(4), 1)), p_name => ' Standard ') s),
  true, 'AC-5 identical resubmit WITHOUT a token (lost response on create) → replayed (name compared trimmed)');
select is((select s.replayed from tests.p39_save(tests.p39_t(1), now() - interval '1 minute',
             jsonb_build_array(tests.p39_l(tests.p39_v(1), 2), tests.p39_l(tests.p39_v(4), 1)), p_name => 'Standard') s),
  true, 'AC-5 replay before stale: identical values with an OLD token → replayed, not KIT_TIER_CHANGED');
select tests.as('postgres');
select is(tests.p39_ctid(tests.p39_t(1)), :'p39_ctid1', 'AC-5 the replays did not rewrite the tier row');
select is(tests.p39_n(tests.p39_t(1)), :p39_audit1, 'AC-5 the replays wrote no audit entry');
select tests.as('p39-sa');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(1), null,
             jsonb_build_array(tests.p39_l(tests.p39_v(1), 2), tests.p39_l(tests.p39_v(4), 1)), p_name => 'Other name') $$),
  'IDEMPOTENCY_CONFLICT', 'AC-5 the same create key (tier id) with other values and no token → IDEMPOTENCY_CONFLICT');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(1), null,
             jsonb_build_array(tests.p39_l(tests.p39_v(4), 1), tests.p39_l(tests.p39_v(1), 2)), p_name => 'Standard') $$),
  'IDEMPOTENCY_CONFLICT', 'AC-5 the same lines in another order are other values (order is part of the recipe)');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(1), now() - interval '1 minute',
             jsonb_build_array(tests.p39_l(tests.p39_v(1), 3)), p_name => 'Standard') $$),
  'KIT_TIER_CHANGED', 'AC-5 a stale token with other values → KIT_TIER_CHANGED');
select is((tests.p39_detail($$ select * from tests.p39_save(tests.p39_t(1), now() - interval '1 minute',
             jsonb_build_array(tests.p39_l(tests.p39_v(1), 3)), p_name => 'Standard') $$) ->> 'updated_at')::timestamptz,
  (select r.updated_at from tests.p39_row(tests.p39_t(1)) r), 'AC-5 KIT_TIER_CHANGED DETAIL carries the current updated_at');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(9), now(), '[]'::jsonb) $$),
  'KIT_NOT_FOUND', 'AC-5 a token for a tier that does not exist → KIT_NOT_FOUND');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(1), now(), '[]'::jsonb, p_kit => tests.p39_k(2)) $$),
  'KIT_NOT_FOUND', 'AC-5 a tier saved under another kit → KIT_NOT_FOUND');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(9), null, '[]'::jsonb, p_kit => 'a3900000-0000-4000-8000-0000000003ff') $$),
  'KIT_NOT_FOUND', 'AC-5 an unknown kit → KIT_NOT_FOUND');
select is(tests.p39_code($$ select * from public.save_kit_tier(null, tests.p39_k(1), null, 'x', 'X', null, null, 10, false,
                                                                 'calculated', null, 'none', 0, '[]') $$),
  'KIT_INPUT_INVALID', 'AC-5 a null tier id → KIT_INPUT_INVALID');
select is(tests.p39_code($$ select * from public.save_kit_tier(tests.p39_t(9), tests.p39_k(1), null, 'x', 'X', null, null, null, false,
                                                                 'calculated', null, 'none', 0, '[]') $$),
  'KIT_INPUT_INVALID', 'AC-5 a null sort order → KIT_INPUT_INVALID');
select is(tests.p39_code($$ select * from public.save_kit_tier(tests.p39_t(9), tests.p39_k(1), null, 'x', 'X', null, null, 10, null,
                                                                 'calculated', null, 'none', 0, '[]') $$),
  'KIT_INPUT_INVALID', 'AC-5 a null popular flag → KIT_INPUT_INVALID');
-- replay precedes PRICES_CHANGED: a retry carrying the prices seen before a later price edit is still a replay
select is((select s.replayed from tests.p39_save(tests.p39_t(10), null,
             '[{"variant_id": "a3900000-0000-4000-8000-000000000104", "role": "included", "quantity": 1, "price_paise": 4500, "mrp_paise": 5000}]'::jsonb) s),
  false, 'AC-5 / AC-8 a create with the seen price and MRP of the line');
select tests.as('postgres');
update public.product_variants set price_paise = 4600 where id = tests.p39_v(4);
select tests.as('p39-sa');
select is((select s.replayed::text || '|' || s.price_paise from tests.p39_save(tests.p39_t(10), null,
             '[{"variant_id": "a3900000-0000-4000-8000-000000000104", "role": "included", "quantity": 1, "price_paise": 4500, "mrp_paise": 5000}]'::jsonb) s),
  'true|4600', 'AC-5 the retry after a later price edit is still a replay (replay before PRICES_CHANGED), quoting today''s price');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(10), now(),
             '[{"variant_id": "a3900000-0000-4000-8000-000000000104", "role": "included", "quantity": 2, "price_paise": 4500, "mrp_paise": 5000}]'::jsonb) $$),
  'PRICES_CHANGED', 'AC-8 an edit carrying the old seen price → PRICES_CHANGED');

-- ===== AC-6 every Part A example through the function =====
select is((select s.price_paise from tests.p39_save(tests.p39_t(n), null, l, p_dtype => dt, p_dval => dv) s), want,
  'AC-6 through save_kit_tier: ' || d)
  from (values
    (11, jsonb_build_array(tests.p39_l(tests.p39_v(1), 1), tests.p39_l(tests.p39_v(2), 1), tests.p39_l(tests.p39_v(3), 1)),
         'percent', 1000::bigint, 35900::bigint, '₹399 − 10 % → ₹359'),
    (12, jsonb_build_array(tests.p39_l(tests.p39_v(4), 1)), 'percent', 1000, 4100, '₹46 − 10 % = ₹41.40 → ₹41 (V04 is now ₹46)'),
    (13, jsonb_build_array(tests.p39_l(tests.p39_v(5), 1)), 'none', 0, 4900, 'items ₹49.50, no discount → ₹49 (D3)'),
    (14, jsonb_build_array(tests.p39_l(tests.p39_v(6), 1)), 'percent', 10, 4900, '₹49.49 − 0.1 % → ₹49'),
    (15, jsonb_build_array(tests.p39_l(tests.p39_v(7), 1)), 'amount', 10000, 41900, '₹519 − ₹100 → ₹419'),
    (16, jsonb_build_array(tests.p39_l(tests.p39_v(9), 1)), 'none', 0, 15100, 'items ₹151.50 → ₹151 (never above items)'),
    (17, jsonb_build_array(tests.p39_l(tests.p39_v(10), 1)), 'percent', 1000, 151700, '₹1 685 − 10 % = ₹1 516.50 → ₹1 517')) x(n, l, dt, dv, want, d);
select tests.as('postgres');
update public.product_variants set price_paise = 4500 where id = tests.p39_v(4);
select tests.as('p39-sa');
select is((select s.price_paise from tests.p39_save(tests.p39_t(18), null, jsonb_build_array(tests.p39_l(tests.p39_v(4), 1)),
                                                    p_dtype => 'percent', p_dval => 1000) s),
  4100::bigint, 'AC-6 through save_kit_tier: ₹45 − 10 % = ₹40.50 → ₹41');
select is(tests.p39_code(format($$ select * from tests.p39_save(tests.p39_t(19), null, '[]'::jsonb, p_mode => %L, p_fixed => %s, p_dtype => %L, p_dval => %s) $$,
                                m, coalesce(f::text, 'null'), dt, dv)),
  'KIT_PRICING_INVALID', 'AC-6 ' || d || ' → KIT_PRICING_INVALID')
  from (values ('fixed', 150::bigint, 'none', 0::bigint, 'fixed ₹1.50'), ('fixed', 99, 'none', 0, 'fixed 99 paise'),
               ('fixed', null, 'none', 0, 'fixed without a price'), ('fixed', 10000, 'amount', 100, 'fixed with a discount'),
               ('calculated', null, 'percent', 15, 'percent 0.15 %'), ('calculated', null, 'percent', 9010, 'percent 90.1 %'),
               ('calculated', null, 'amount', 150, 'amount ₹1.50'), ('free', null, 'none', 0, 'an unknown mode')) x(m, f, dt, dv, d);
select is((select s.price_paise from tests.p39_save(tests.p39_t(19), null, '[]'::jsonb, p_mode => 'fixed', p_fixed => 100000000) s),
  100000000::bigint, 'AC-6 fixed ₹10,00,000 (the maximum) saves on a draft with no included item');

-- ===== AC-7 save-time price rules =====
select tests.as('postgres');
select tests.p39_state() as p39_before7 \gset
select tests.as('p39-sa');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(20), null, jsonb_build_array(tests.p39_l(tests.p39_v(1), 1)),
                                                         p_mode => 'fixed', p_fixed => 15100) $$),
  'KIT_PRICE_ABOVE_MRP', 'AC-7 fixed ₹151 above the ₹150 MRP total → KIT_PRICE_ABOVE_MRP');
select is(tests.p39_detail($$ select * from tests.p39_save(tests.p39_t(20), null, jsonb_build_array(tests.p39_l(tests.p39_v(1), 1)),
                                                           p_mode => 'fixed', p_fixed => 15100) $$),
  '{"price_paise": 15100, "mrp_total_paise": 15000}'::jsonb, 'AC-7 KIT_PRICE_ABOVE_MRP DETAIL = {price_paise, mrp_total_paise}');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(20), null, jsonb_build_array(tests.p39_l(tests.p39_v(8), 1)),
                                                         p_dtype => 'amount', p_dval => 5000) $$),
  'KIT_PRICE_TOO_LOW', 'AC-6 / AC-7 ₹40 − ₹50 → ₹0 → KIT_PRICE_TOO_LOW');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(20), null, jsonb_build_array(tests.p39_l(tests.p39_v(13), 1))) $$),
  'KIT_PRICE_TOO_LOW', 'AC-7 items ₹0.40 → price ₹0 → KIT_PRICE_TOO_LOW');
select tests.as('postgres');
select is(tests.p39_state(), :'p39_before7', 'AC-7 the refused saves wrote nothing (no tier, line or audit entry)');
select tests.as('p39-sa');
select is((select s.price_paise || '|' || s.price_check from tests.p39_save(tests.p39_t(20), null,
             jsonb_build_array(tests.p39_l(tests.p39_v(1), 1)), p_mode => 'fixed', p_fixed => 15000) s),
  '15000|above_items_total', 'AC-7 fixed exactly at the MRP total saves (status above_items_total)');
select is((select s.price_paise || '|' || coalesce(s.price_check, 'null') from tests.p39_save(tests.p39_t(21), null,
             jsonb_build_array(tests.p39_l(tests.p39_v(1), 1, 'optional')), p_mode => 'fixed', p_fixed => 99900) s),
  '99900|null', 'AC-7 an inactive tier with only an optional extra saves as a draft, even priced above the extras');
select is((select r.is_active from public.set_kit_tier_active(tests.p39_t(20), true, now()) r), true,
  'AC-7 setup: tier 20 activated through set_kit_tier_active');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(20), now(), jsonb_build_array(tests.p39_l(tests.p39_v(1), 1, 'optional')),
                                                         p_mode => 'fixed', p_fixed => 15000) $$),
  'KIT_TIER_NEEDS_ITEM', 'AC-7 an ACTIVE tier saved with no included item → KIT_TIER_NEEDS_ITEM');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(20), now(), '[]'::jsonb, p_mode => 'fixed', p_fixed => 15000) $$),
  'KIT_TIER_NEEDS_ITEM', 'AC-7 an ACTIVE tier emptied → KIT_TIER_NEEDS_ITEM');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(20), now(), jsonb_build_array(tests.p39_l(tests.p39_v(1), 1)),
                                                         p_mode => 'fixed', p_fixed => 15100) $$),
  'KIT_PRICE_ABOVE_MRP', 'AC-7 editing an active tier above its MRP total → KIT_PRICE_ABOVE_MRP');
select tests.as('postgres');
select is(tests.p39_lines(tests.p39_t(20)) || '|' || (tests.p39_row(tests.p39_t(20))).fixed_price_paise,
  'TST-P39-V01:included:1:10|15000', 'AC-7 the refused edits left the active tier''s recipe and price unchanged');

-- ===== AC-8 prices the admin saw =====
select tests.as('p39-sa');
select is((select s.replayed from tests.p39_save(tests.p39_t(30), null,
             '[{"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "included", "quantity": 1, "price_paise": 12000, "mrp_paise": 15000},
               {"variant_id": "a3900000-0000-4000-8000-000000000102", "role": "optional", "quantity": 1, "price_paise": 9900, "mrp_paise": 9900}]'::jsonb) s),
  false, 'AC-8 seen prices and MRPs equal to the current ones → saved');
select tests.as('postgres');
select tests.p39_state() as p39_before8 \gset
select tests.as('p39-sa');
select is(tests.p39_code($q$ select * from tests.p39_save(tests.p39_t(31), null,
             '[{"variant_id": "a3900000-0000-4000-8000-000000000103", "role": "included", "quantity": 1, "price_paise": 17000},
               {"variant_id": "a3900000-0000-4000-8000-000000000102", "role": "included", "quantity": 1, "price_paise": 9900},
               {"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "optional", "quantity": 1, "mrp_paise": 14000}]'::jsonb) $q$),
  'PRICES_CHANGED', 'AC-8 a seen price or a seen MRP that differs → PRICES_CHANGED');
select is(tests.p39_detail($q$ select * from tests.p39_save(tests.p39_t(31), null,
             '[{"variant_id": "a3900000-0000-4000-8000-000000000103", "role": "included", "quantity": 1, "price_paise": 17000},
               {"variant_id": "a3900000-0000-4000-8000-000000000102", "role": "included", "quantity": 1, "price_paise": 9900},
               {"variant_id": "a3900000-0000-4000-8000-000000000101", "role": "optional", "quantity": 1, "mrp_paise": 14000}]'::jsonb) $q$),
  '{"variant_ids": ["a3900000-0000-4000-8000-000000000101", "a3900000-0000-4000-8000-000000000103"]}'::jsonb,
  'AC-8 PRICES_CHANGED DETAIL lists exactly the changed variants, sorted');
select tests.as('postgres');
select is(tests.p39_state(), :'p39_before8', 'AC-8 PRICES_CHANGED wrote nothing');

-- ===== AC-9 popular =====
select tests.as('p39-sa');
select is((select s.replayed from tests.p39_save(tests.p39_t(40), null, jsonb_build_array(tests.p39_l(tests.p39_v(1), 1)),
                                                 p_popular => true, p_kit => tests.p39_k(3), p_slug => 'pa') s),
  false, 'AC-9 tier A saved as Popular');
select tests.as('postgres');
select is(tests.p39_popular(tests.p39_k(3)), tests.p39_t(40), 'AC-9 kits.popular_tier_id = A');
select is((select a.details -> 'changes' from tests.p39_audit(tests.p39_k(3), 'kit.updated') a),
  jsonb_build_object('popular_tier_id', jsonb_build_object('old', null, 'new', tests.p39_t(40))),
  'AC-9 / AC-3 one kit.updated audit entry: popular_tier_id {old: null, new: A}, both keys present as 03a does');
select tests.p39_mark('before AC-9 move');
select tests.as('p39-sa');
select is((select s.replayed from tests.p39_save(tests.p39_t(41), null, jsonb_build_array(tests.p39_l(tests.p39_v(2), 1)),
                                                 p_popular => true, p_kit => tests.p39_k(3), p_slug => 'pb') s),
  false, 'AC-9 tier B saved as Popular while A holds it');
select tests.p39_mark('AC-9 move');
select tests.as('postgres');
select is(tests.p39_popular(tests.p39_k(3)), tests.p39_t(41), 'AC-9 Popular moved to B in the same save');
select is(tests.p39_n(tests.p39_k(3), 'kit.updated'), 2, 'AC-9 exactly one more kit.updated entry for the move');
select is((select a.details -> 'changes' from tests.p39_step_audit('AC-9 move', tests.p39_k(3), 'kit.updated') a),
  jsonb_build_object('popular_tier_id', jsonb_build_object('old', tests.p39_t(40), 'new', tests.p39_t(41))),
  'AC-9 the move is audited {old A, new B}');
select tests.as('p39-sa');
select is((select s.replayed from tests.p39_save(tests.p39_t(40), null, jsonb_build_array(tests.p39_l(tests.p39_v(1), 1)),
                                                 p_popular => false, p_kit => tests.p39_k(3), p_slug => 'pa') s),
  true, 'AC-9 A resubmitted unticked (as it now is) → replay');
select is(tests.p39_code($$ select * from tests.p39_save(tests.p39_t(40), null, jsonb_build_array(tests.p39_l(tests.p39_v(1), 1)),
                                                         p_popular => true, p_kit => tests.p39_k(3), p_slug => 'pa') $$),
  'IDEMPOTENCY_CONFLICT', 'AC-9 Popular is part of the compared values: A ticked again without a token is not a replay');
select is((select s.replayed from tests.p39_save(tests.p39_t(41), now(), jsonb_build_array(tests.p39_l(tests.p39_v(2), 1)),
                                                 p_popular => false, p_kit => tests.p39_k(3), p_slug => 'pb') s),
  false, 'AC-9 B saved unticked');
select tests.as('postgres');
select is(tests.p39_popular(tests.p39_k(3)), null, 'AC-9 unticking the popular tier clears kits.popular_tier_id');

-- ===== AC-12 audit of tier saves =====
select is(tests.p39_n(tests.p39_t(1), 'kit_tier.created'), 1, 'AC-12 one kit_tier.created entry for tier 1');
select is((select a.actor_id::text || '|' || a.entity_type || '|' || (select string_agg(k, ',' order by k) from jsonb_object_keys(a.details) k)
             from tests.p39_audit(tests.p39_t(1), 'kit_tier.created') a),
  tests.user_id('p39-sa') || '|kit_tiers|changes,kit_id,lines,quote,source',
  'AC-12 created: actor = SA, entity kit_tiers, details keys exactly {changes, kit_id, lines, quote, source}');
select is((select a.details - 'lines' from tests.p39_audit(tests.p39_t(1), 'kit_tier.created') a),
  jsonb_build_object('source', 'app', 'kit_id', tests.p39_k(1), 'changes', '{}'::jsonb,
                     'quote', jsonb_build_object('price_paise', 42000, 'items_total_paise', 42000, 'mrp_total_paise', 50000, 'price_check', 'ok')),
  'AC-12 created: source app, kit_id, changes {}, quote = the figures the save returned');
select is((select a.details #> '{lines,new}' from tests.p39_audit(tests.p39_t(1), 'kit_tier.created') a),
  (jsonb_build_array(
    jsonb_build_object('variant_id', tests.p39_v(3), 'role', 'included', 'quantity', 1),
    jsonb_build_object('variant_id', tests.p39_v(1), 'role', 'included', 'quantity', 2),
    jsonb_build_object('variant_id', tests.p39_v(2), 'role', 'optional', 'quantity', 1))),
  'AC-12 created: lines.new = the submitted recipe in submitted order');
select is(tests.p39_n(tests.p39_t(1), 'kit_tier.updated'), 1, 'AC-12 one kit_tier.updated entry for the one real edit (replays wrote none)');
select is((select a.details -> 'lines' from tests.p39_audit(tests.p39_t(1), 'kit_tier.updated') a),
  jsonb_build_object(
    'old', jsonb_build_array(
      jsonb_build_object('variant_id', tests.p39_v(3), 'role', 'included', 'quantity', 1),
      jsonb_build_object('variant_id', tests.p39_v(1), 'role', 'included', 'quantity', 2),
      jsonb_build_object('variant_id', tests.p39_v(2), 'role', 'optional', 'quantity', 1)),
    'new', jsonb_build_array(
      jsonb_build_object('variant_id', tests.p39_v(1), 'role', 'included', 'quantity', 2),
      jsonb_build_object('variant_id', tests.p39_v(4), 'role', 'included', 'quantity', 1))),
  'AC-12 a recipe change is audited with the whole old and new recipe (removals stay visible)');
select is((select a.details -> 'changes' from tests.p39_audit(tests.p39_t(1), 'kit_tier.updated') a), '{}'::jsonb,
  'AC-12 a recipe-only edit has changes {}');
select tests.p39_mark('before pricing edit');
select tests.as('p39-sa');
select is((select s.replayed from tests.p39_save(tests.p39_t(1), now(),
             jsonb_build_array(tests.p39_l(tests.p39_v(1), 2), tests.p39_l(tests.p39_v(4), 1)), p_name => 'Standard',
             p_dtype => 'percent', p_dval => 1000) s),
  false, 'AC-12 setup: pricing edit (10 % discount)');
select tests.p39_mark('pricing edit');
select tests.as('postgres');
select is((select a.details from tests.p39_step_audit('pricing edit', tests.p39_t(1), 'kit_tier.updated') a) - 'quote' - 'source' - 'kit_id',
  jsonb_build_object('changes', jsonb_build_object('discount_type', jsonb_build_object('old', 'none', 'new', 'percent'),
                                                   'discount_value', jsonb_build_object('old', 0, 'new', 1000))),
  'AC-12 a pricing edit lists only the changed fields {old, new} and no lines');
select is((select a.details -> 'quote' from tests.p39_step_audit('pricing edit', tests.p39_t(1), 'kit_tier.updated') a),
  '{"price_paise": 25700, "items_total_paise": 28500, "mrp_total_paise": 35000, "price_check": "ok"}'::jsonb,
  'AC-12 the quote is the new figures (₹285 − 10 % = ₹256.50 → ₹257)');
select tests.as('p39-sa');
select is((select s.replayed from tests.p39_save(tests.p39_t(1), now(),
             jsonb_build_array(tests.p39_l(tests.p39_v(1), 2), tests.p39_l(tests.p39_v(4), 1)), p_name => 'Premium', p_slug => 'premium',
             p_dtype => 'percent', p_dval => 1000, p_desc => 'Now with more', p_name_ta => 'சிறப்பு', p_sort => 20) s),
  false, 'AC-12 setup: name, slug, description, Tamil name and sort order edit');
select tests.p39_mark('name edit');
select tests.as('postgres');
select is((select a.details -> 'changes' from tests.p39_step_audit('name edit', tests.p39_t(1), 'kit_tier.updated') a),
  '{"name": {"old": "Standard", "new": "Premium"}, "slug": {"old": "t01", "new": "premium"}}'::jsonb,
  'AC-12 only the six named fields are listed (name, slug); description, Tamil name, sort order are not');
select tests.as('p39-sa');
select is((select s.replayed from tests.p39_save(tests.p39_t(1), now(),
             jsonb_build_array(tests.p39_l(tests.p39_v(1), 2), tests.p39_l(tests.p39_v(4), 1)), p_name => 'Premium', p_slug => 'premium',
             p_dtype => 'percent', p_dval => 1000, p_desc => 'Description only', p_name_ta => 'சிறப்பு', p_sort => 20) s),
  false, 'AC-12 setup: description-only edit');
select tests.p39_mark('description edit');
select tests.as('postgres');
select is((select (a.details -> 'changes')::text || '|' || (a.details ? 'lines')::text from tests.p39_step_audit('description edit', tests.p39_t(1), 'kit_tier.updated') a),
  '{}|false', 'AC-12 a description-only edit → kit_tier.updated with changes {} and no lines');
select is((select (select string_agg(k, ',' order by k) from jsonb_object_keys(a.details -> 'quote') k)
             from tests.p39_audit(tests.p39_t(2), 'kit_tier.created') a),
  'items_total_paise,mrp_total_paise,price_paise', 'AC-12 a draft''s quote has no price_check key (null is stripped)');
select is((select count(*)::int from public.audit_log a where a.entity_id = tests.p39_t(4) or a.entity_id = tests.p39_t(31)), 0,
  'AC-12 refused saves wrote no audit entry');

select * from finish();
rollback;
