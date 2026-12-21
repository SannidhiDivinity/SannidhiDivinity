-- Step 7 · AC-21 last store_admin guard (single session; the two-session race is
-- e2e/api/last-admin-concurrency.spec.ts @writes @local-only). Revokes go through revoke_staff_role (C3).
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

select tests.create_user('p06-sa1', array['store_admin']::public.staff_role[]);
select tests.create_user('p06-sa2', array['store_admin']::public.staff_role[]);
select tests.create_user('p06-io', array['inventory_operator']::public.staff_role[]);

-- Make p06-sa1 + p06-sa2 the only store_admins in this transaction (a local stack may hold e2e fixture admins).
-- Runs as the database (no JWT): no reason needed, and the guard allows it because p06 admins remain.
delete from public.staff_roles
 where role = 'store_admin' and user_id not in (tests.user_id('p06-sa1'), tests.user_id('p06-sa2'));
select is((select count(*)::int from public.staff_roles where role = 'store_admin'), 2,
  'AC-21 setup: exactly two store_admins');

create temporary table p06_ids on commit drop as
  select tests.staff_role_id('p06-sa1', 'store_admin') as sa1_id,
         tests.staff_role_id('p06-sa2', 'store_admin') as sa2_id,
         tests.staff_role_id('p06-io', 'inventory_operator') as io_id;
grant select on p06_ids to authenticated;

-- a store_admin may revoke another store_admin while one remains
select tests.as('p06-sa1');
select is(public.revoke_staff_role((select sa2_id from p06_ids), 'Handing over the store'), (select sa2_id from p06_ids),
  'AC-21 revoking a store_admin is allowed while another store_admin remains');

-- now p06-sa1 is the last one
select throws_ok($$ select public.revoke_staff_role((select sa1_id from p06_ids), 'Leaving the store') $$,
  'P0001', 'LAST_STORE_ADMIN', 'AC-21 revoking the last store_admin is refused with LAST_STORE_ADMIN');
select tests.as('postgres');
select isnt(tests.staff_role_id('p06-sa1', 'store_admin'), null::uuid,
  'AC-21 the last store_admin row is unchanged after the refusal');
select is((select count(*)::int from public.audit_log
            where entity_id = (select sa1_id from p06_ids) and action = 'staff_role.revoked'), 0,
  'AC-21 no revoke audit row is written for the refused revoke');

-- other roles are still revocable while there is a single store_admin
select tests.as('p06-sa1');
select is(public.revoke_staff_role((select io_id from p06_ids), 'Role no longer needed'), (select io_id from p06_ids),
  'AC-21 non-admin roles can still be revoked when only one store_admin exists');

-- the guard holds for every caller and path, not only the app
select tests.as('service_role');
select throws_ok($$ delete from public.staff_roles where id = tests.staff_role_id('p06-sa1', 'store_admin') $$,
  'P0001', 'LAST_STORE_ADMIN', 'AC-21 service_role cannot delete the last store_admin');
select tests.as('postgres');
select throws_ok($$ delete from public.staff_roles where id = tests.staff_role_id('p06-sa1', 'store_admin') $$,
  'P0001', 'LAST_STORE_ADMIN', 'AC-21 a direct SQL delete of the last store_admin is refused');
select throws_ok($$ delete from auth.users where id = tests.user_id('p06-sa1') $$,
  'P0001', 'LAST_STORE_ADMIN', 'AC-21 deleting the last store_admin''s auth user is refused (cascade hits the guard)');

-- self-revoke is allowed when another store_admin exists; afterwards the ex-admin can revoke nothing
insert into public.staff_roles (user_id, role) values (tests.user_id('p06-sa2'), 'store_admin');
select tests.as('p06-sa1');
select is(public.revoke_staff_role((select sa1_id from p06_ids), 'Stepping down now'), (select sa1_id from p06_ids),
  'AC-21 a store_admin may revoke their own role while another store_admin exists');
select is(public.revoke_staff_role(tests.staff_role_id('p06-sa2', 'store_admin'), 'No longer allowed'), null::uuid,
  'AC-13 after self-revoke the next call no longer has store_admin rights');

-- serialisation: the guard takes a transaction advisory lock (the concurrent case is proven in e2e)
select tests.as('postgres');
select ok((select p.prosrc ~ 'pg_advisory_xact_lock' from pg_proc p
            where p.oid = 'public.prevent_last_store_admin_removal()'::regprocedure),
  'AC-21 the guard serialises store_admin removals with pg_advisory_xact_lock');

select * from finish();
rollback;
