-- Step 7 · AC-26 has_role / is_staff (caller-only, definer, search_path = ''), NFR-S2 definer hygiene,
-- C3 revoke_staff_role (invoker, search_path = '', authenticated only), FR-9 health().
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

select tests.create_user('p05-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p05-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p05-customer');

-- ===== signatures: no user argument =====
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'has_role'), 1,
  'AC-26 there is exactly one has_role function');
select ok((select p.pronargs = 1 and p.proargtypes[0] = 'public.staff_role'::regtype
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'has_role'),
  'AC-26 has_role takes only the role (no user argument to probe others)');
select ok((select p.pronargs = 0 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'is_staff'),
  'AC-26 is_staff takes no argument');

-- ===== definer + search_path =====
select ok((select p.prosecdef and 'search_path=""' = any(p.proconfig)
             from pg_proc p where p.oid = 'public.has_role(public.staff_role)'::regprocedure),
  'AC-26 has_role is SECURITY DEFINER with search_path = ''''');
select ok((select p.prosecdef and 'search_path=""' = any(p.proconfig)
             from pg_proc p where p.oid = 'public.is_staff()'::regprocedure),
  'AC-26 is_staff is SECURITY DEFINER with search_path = ''''');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and not ('search_path=""' = any(coalesce(p.proconfig, '{}')))),
  null::text[], 'NFR-S2 every SECURITY DEFINER function in public sets search_path = ''''');
-- 02 exception (Raja approved this test change, 2026-12-21; 02 spec, architecture decision 2026-12-21
-- "public catalogue reads only via SECURITY DEFINER read functions"): exactly these six read functions
-- are anon-executable; every other SECURITY DEFINER function in public must still be closed to anon.
-- 04a (Raja approved this test change, 2026-12-23, spec S7 / Part C §6 #2): the six 04a public kit and pooja
-- read functions join the allow-list.
select is(
  (select array_agg(p.oid::regprocedure::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')
      and p.proname not in ('category_visible', 'product_visible', 'catalogue_products',
                            'catalogue_category_counts', 'catalogue_price_range', 'catalogue_product',
                            'catalogue_offerings', 'catalogue_pooja_types', 'catalogue_poojas',
                            'catalogue_pooja', 'catalogue_kits', 'catalogue_kit')),
  null::text[], 'NFR-S2 anon can execute no SECURITY DEFINER function in public except the six 02 catalogue read functions and the six 04a kit and pooja read functions');

-- ===== execute privileges =====
select ok(has_function_privilege('authenticated', 'public.has_role(public.staff_role)', 'execute'),
  'AC-26 authenticated can execute has_role');
select ok(has_function_privilege('authenticated', 'public.is_staff()', 'execute'),
  'AC-26 authenticated can execute is_staff');
select ok(not has_function_privilege('anon', 'public.has_role(public.staff_role)', 'execute'),
  'AC-26 anon cannot execute has_role');
select ok(not has_function_privilege('anon', 'public.is_staff()', 'execute'),
  'AC-26 anon cannot execute is_staff');
select is(
  (select array_agg(f order by f) from unnest(array[
      'public.handle_new_user()', 'public.handle_user_email_change()',
      'public.prevent_last_store_admin_removal()', 'public.audit_staff_role_change()',
      'public.audit_log_block_mutation()', 'public.set_updated_at()']) f
    where has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute')),
  null::text[], 'NFR-S2 trigger functions are not executable by anon or authenticated');

-- ===== has_role / is_staff answer for the caller only =====
select tests.as('p05-io');
select is(public.has_role('inventory_operator'), true, 'AC-26 has_role is true for a role the caller holds');
select is(public.has_role('store_admin'), false, 'AC-26 has_role is false for a role the caller lacks');
select is(public.is_staff(), true, 'AC-26 is_staff is true for a staff caller');
select tests.as('p05-sa');
select is(public.has_role('store_admin'), true, 'AC-26 has_role(store_admin) is true for a store_admin');
select is(public.has_role('inventory_operator'), false, 'AC-26 store_admin does not imply other roles');
select tests.as('p05-customer');
select is(public.has_role('store_admin'), false, 'AC-26 has_role is false for a customer');
select is(public.is_staff(), false, 'AC-26 is_staff is false for a customer');
select tests.as('anon');
select throws_ok($$ select public.has_role('store_admin') $$, '42501', null, 'AC-26 anon calling has_role is refused');
select throws_ok($$ select public.is_staff() $$, '42501', null, 'AC-26 anon calling is_staff is refused');

-- ===== C3 revoke_staff_role =====
select tests.as('postgres');
select has_function('public', 'revoke_staff_role', array['uuid', 'text'], 'C3 revoke_staff_role(uuid, text) exists');
select is((select p.prorettype::regtype from pg_proc p where p.oid = 'public.revoke_staff_role(uuid, text)'::regprocedure),
  'uuid'::regtype, 'C3 revoke_staff_role returns uuid');
select ok((select not p.prosecdef and 'search_path=""' = any(p.proconfig)
             from pg_proc p where p.oid = 'public.revoke_staff_role(uuid, text)'::regprocedure),
  'C3 revoke_staff_role is SECURITY INVOKER with search_path = '''' (RLS decides)');
select ok(has_function_privilege('authenticated', 'public.revoke_staff_role(uuid, text)', 'execute'),
  'C3 authenticated can execute revoke_staff_role');
select ok(not has_function_privilege('anon', 'public.revoke_staff_role(uuid, text)', 'execute'),
  'C3 anon cannot execute revoke_staff_role');

-- ===== FR-9 health =====
select ok(has_function_privilege('anon', 'public.health()', 'execute'), 'FR-9 anon can execute health()');
select tests.as('anon');
select is(public.health(), 'ok', 'FR-9 health() returns ok for anon');

select * from finish();
rollback;
