-- Step 7 · AC-25 anon has no access to identity tables; NFR-S1 explicit grants.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

select tests.create_user('p07-sa', array['store_admin']::public.staff_role[]);

-- catalogue check (as the owner): anon holds no table or column privilege on the identity tables
select is(
  (select array_agg(distinct t.table_name::text || ':' || t.privilege_type::text)
     from information_schema.role_table_grants t
    where t.grantee = 'anon' and t.table_schema = 'public' and t.table_name in ('profiles', 'staff_roles', 'audit_log')),
  null::text[], 'AC-25 anon holds no table privilege on profiles, staff_roles or audit_log');
select is(
  (select array_agg(distinct c.table_name::text || '.' || c.column_name::text)
     from information_schema.column_privileges c
    where c.grantee = 'anon' and c.table_schema = 'public' and c.table_name in ('profiles', 'staff_roles', 'audit_log')),
  null::text[], 'AC-25 anon holds no column privilege on the identity tables');
select is(
  (select array_agg(distinct t.table_name::text || ':' || t.privilege_type::text)
     from information_schema.role_table_grants t
    where t.grantee = 'authenticated' and t.table_schema = 'public'
      and (t.table_name::text, t.privilege_type::text) not in (('profiles', 'SELECT'), ('staff_roles', 'SELECT'),
            ('staff_roles', 'INSERT'), ('staff_roles', 'DELETE'), ('audit_log', 'SELECT'))
      and t.table_name in ('profiles', 'staff_roles', 'audit_log')),
  null::text[], 'NFR-S1 authenticated holds only the table privileges the policies need');

select tests.as('anon');
select throws_ok($$ select count(*) from public.profiles $$, '42501', null, 'AC-25 anon cannot select profiles');
select throws_ok($$ insert into public.profiles (id, email) values (gen_random_uuid(), 'anon@sannidhi.test') $$, '42501', null, 'AC-25 anon cannot insert into profiles');
select throws_ok($$ update public.profiles set display_name = 'Anon' $$, '42501', null, 'AC-25 anon cannot update profiles');
select throws_ok($$ delete from public.profiles $$, '42501', null, 'AC-25 anon cannot delete from profiles');
select throws_ok($$ select count(*) from public.staff_roles $$, '42501', null, 'AC-25 anon cannot select staff_roles');
select throws_ok($$ insert into public.staff_roles (user_id, role) values (tests.user_id('p07-sa'), 'prohithar') $$, '42501', null, 'AC-25 anon cannot insert into staff_roles');
select throws_ok($$ update public.staff_roles set role = 'prohithar' $$, '42501', null, 'AC-25 anon cannot update staff_roles');
select throws_ok($$ delete from public.staff_roles $$, '42501', null, 'AC-25 anon cannot delete from staff_roles');
select throws_ok($$ select count(*) from public.audit_log $$, '42501', null, 'AC-25 anon cannot select audit_log');
select throws_ok($$ insert into public.audit_log (action, entity_type) values ('fake.entry', 'x') $$, '42501', null, 'AC-25 anon cannot insert into audit_log');
select throws_ok($$ update public.audit_log set action = 'x.y' $$, '42501', null, 'AC-25 anon cannot update audit_log');
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'AC-25 anon cannot delete from audit_log');
select throws_ok($$ select public.revoke_staff_role(gen_random_uuid(), 'Anon attempt') $$, '42501', null,
  'AC-25 anon cannot call revoke_staff_role');
select is(public.health(), 'ok', 'FR-9 anon can still call health()');

select tests.as('postgres');
select isnt(tests.staff_role_id('p07-sa', 'store_admin'), null::uuid, 'AC-25 nothing anon tried changed staff_roles');

select * from finish();
rollback;
