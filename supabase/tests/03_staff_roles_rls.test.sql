-- Step 7 · AC-22 non-admins refused at every layer (direct PostgREST/SQL under their JWT);
-- store_admin insert/delete rules; C3: a direct store_admin DELETE without a reason is refused.
begin;
create extension if not exists pgtap with schema extensions;
select plan(39);

select tests.create_user('p03-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p03-sa2', array['store_admin']::public.staff_role[]);
select tests.create_user('p03-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p03-fo', array['fulfilment_operator']::public.staff_role[]);
select tests.create_user('p03-pc', array['priest_coordinator']::public.staff_role[]);
select tests.create_user('p03-pr', array['prohithar', 'priest_coordinator']::public.staff_role[]);
select tests.create_user('p03-customer');
select tests.create_user('p03-target');

create temporary table p03_before on commit drop as
  select (select count(*) from public.staff_roles)::int as roles, (select count(*) from public.audit_log)::int as audits;

-- p03-io
select tests.as('p03-io');
select throws_ok($$ insert into public.staff_roles (user_id, role, granted_by)
                    values (tests.user_id('p03-target'), 'store_admin', tests.user_id('p03-io')) $$,
  '42501', null, 'AC-22 p03-io: insert on staff_roles is refused');
select throws_ok($$ update public.staff_roles set role = 'store_admin' where user_id = tests.user_id('p03-io') $$,
  '42501', null, 'AC-22 p03-io: update on staff_roles is refused');
select is(tests.row_count($$ delete from public.staff_roles $$), 0,
  'AC-22 p03-io: delete on staff_roles affects 0 rows');
select is((select count(*)::int from public.staff_roles where user_id <> tests.user_id('p03-io')), 0,
  'AC-22 p03-io: sees no other user''s staff_roles rows');
select is((select count(*)::int from public.staff_roles where user_id = tests.user_id('p03-io')), 1,
  'AC-22 p03-io: sees exactly their own staff_roles rows');
select is(public.revoke_staff_role(tests.staff_role_id('p03-sa', 'store_admin'), 'Trying to remove admin'), null::uuid,
  'AC-22 p03-io: revoke_staff_role on another user''s row returns null (RLS hides it)');

-- p03-fo
select tests.as('p03-fo');
select throws_ok($$ insert into public.staff_roles (user_id, role, granted_by)
                    values (tests.user_id('p03-target'), 'store_admin', tests.user_id('p03-fo')) $$,
  '42501', null, 'AC-22 p03-fo: insert on staff_roles is refused');
select throws_ok($$ update public.staff_roles set role = 'store_admin' where user_id = tests.user_id('p03-fo') $$,
  '42501', null, 'AC-22 p03-fo: update on staff_roles is refused');
select is(tests.row_count($$ delete from public.staff_roles $$), 0,
  'AC-22 p03-fo: delete on staff_roles affects 0 rows');
select is((select count(*)::int from public.staff_roles where user_id <> tests.user_id('p03-fo')), 0,
  'AC-22 p03-fo: sees no other user''s staff_roles rows');
select is((select count(*)::int from public.staff_roles where user_id = tests.user_id('p03-fo')), 1,
  'AC-22 p03-fo: sees exactly their own staff_roles rows');
select is(public.revoke_staff_role(tests.staff_role_id('p03-sa', 'store_admin'), 'Trying to remove admin'), null::uuid,
  'AC-22 p03-fo: revoke_staff_role on another user''s row returns null (RLS hides it)');

-- p03-pc
select tests.as('p03-pc');
select throws_ok($$ insert into public.staff_roles (user_id, role, granted_by)
                    values (tests.user_id('p03-target'), 'store_admin', tests.user_id('p03-pc')) $$,
  '42501', null, 'AC-22 p03-pc: insert on staff_roles is refused');
select throws_ok($$ update public.staff_roles set role = 'store_admin' where user_id = tests.user_id('p03-pc') $$,
  '42501', null, 'AC-22 p03-pc: update on staff_roles is refused');
select is(tests.row_count($$ delete from public.staff_roles $$), 0,
  'AC-22 p03-pc: delete on staff_roles affects 0 rows');
select is((select count(*)::int from public.staff_roles where user_id <> tests.user_id('p03-pc')), 0,
  'AC-22 p03-pc: sees no other user''s staff_roles rows');
select is((select count(*)::int from public.staff_roles where user_id = tests.user_id('p03-pc')), 1,
  'AC-22 p03-pc: sees exactly their own staff_roles rows');
select is(public.revoke_staff_role(tests.staff_role_id('p03-sa', 'store_admin'), 'Trying to remove admin'), null::uuid,
  'AC-22 p03-pc: revoke_staff_role on another user''s row returns null (RLS hides it)');

-- p03-pr
select tests.as('p03-pr');
select throws_ok($$ insert into public.staff_roles (user_id, role, granted_by)
                    values (tests.user_id('p03-target'), 'store_admin', tests.user_id('p03-pr')) $$,
  '42501', null, 'AC-22 p03-pr: insert on staff_roles is refused');
select throws_ok($$ update public.staff_roles set role = 'store_admin' where user_id = tests.user_id('p03-pr') $$,
  '42501', null, 'AC-22 p03-pr: update on staff_roles is refused');
select is(tests.row_count($$ delete from public.staff_roles $$), 0,
  'AC-22 p03-pr: delete on staff_roles affects 0 rows');
select is((select count(*)::int from public.staff_roles where user_id <> tests.user_id('p03-pr')), 0,
  'AC-22 p03-pr: sees no other user''s staff_roles rows');
select is((select count(*)::int from public.staff_roles where user_id = tests.user_id('p03-pr')), 2,
  'AC-22 p03-pr: sees exactly their own staff_roles rows');
select is(public.revoke_staff_role(tests.staff_role_id('p03-sa', 'store_admin'), 'Trying to remove admin'), null::uuid,
  'AC-22 p03-pr: revoke_staff_role on another user''s row returns null (RLS hides it)');

-- p03-customer
select tests.as('p03-customer');
select throws_ok($$ insert into public.staff_roles (user_id, role, granted_by)
                    values (tests.user_id('p03-target'), 'store_admin', tests.user_id('p03-customer')) $$,
  '42501', null, 'AC-22 p03-customer: insert on staff_roles is refused');
select throws_ok($$ update public.staff_roles set role = 'store_admin' where user_id = tests.user_id('p03-customer') $$,
  '42501', null, 'AC-22 p03-customer: update on staff_roles is refused');
select is(tests.row_count($$ delete from public.staff_roles $$), 0,
  'AC-22 p03-customer: delete on staff_roles affects 0 rows');
select is((select count(*)::int from public.staff_roles where user_id <> tests.user_id('p03-customer')), 0,
  'AC-22 p03-customer: sees no other user''s staff_roles rows');
select is((select count(*)::int from public.staff_roles where user_id = tests.user_id('p03-customer')), 0,
  'AC-22 p03-customer: sees exactly their own staff_roles rows');
select is(public.revoke_staff_role(tests.staff_role_id('p03-sa', 'store_admin'), 'Trying to remove admin'), null::uuid,
  'AC-22 p03-customer: revoke_staff_role on another user''s row returns null (RLS hides it)');

select tests.as('postgres');
select is((select count(*)::int from public.staff_roles), (select roles from p03_before),
  'AC-22 no staff_roles row changed after all non-admin attempts');
select is((select count(*)::int from public.audit_log), (select audits from p03_before),
  'AC-22 no audit_log row was written by non-admin attempts');

-- store_admin
select tests.as('p03-sa');
select is((select count(*)::int from public.staff_roles
            where user_id in (tests.user_id('p03-io'), tests.user_id('p03-pr'), tests.user_id('p03-sa2'))), 4,
  'AC-15 store_admin sees every staff_roles row');
select lives_ok($$ insert into public.staff_roles (user_id, role, granted_by)
                   values (tests.user_id('p03-target'), 'fulfilment_operator', tests.user_id('p03-sa')) $$,
  'AC-16 store_admin can grant a role with granted_by = self');
select throws_ok($$ insert into public.staff_roles (user_id, role, granted_by)
                    values (tests.user_id('p03-target'), 'inventory_operator', tests.user_id('p03-sa2')) $$,
  '42501', null, 'AC-16 store_admin cannot grant on behalf of someone else (granted_by must be self)');
select throws_ok($$ insert into public.staff_roles (user_id, role)
                    values (tests.user_id('p03-target'), 'prohithar') $$,
  '42501', null, 'AC-16 store_admin cannot grant without granted_by');
select throws_ok($$ update public.staff_roles set role = 'prohithar' where user_id = tests.user_id('p03-target') $$,
  '42501', null, 'PLAN-7 nobody updates staff_roles (roles are granted/revoked, never edited)');
select throws_ok($$ delete from public.staff_roles where id = tests.staff_role_id('p03-io', 'inventory_operator') $$,
  'P0001', 'REASON_REQUIRED', 'C3 a direct store_admin DELETE without a reason is refused');

select tests.as('postgres');
select isnt(tests.staff_role_id('p03-io', 'inventory_operator'), null::uuid,
  'C3 the refused direct DELETE left the row in place');

select * from finish();
rollback;
