-- Step 7 · AC-16 grant audit, AC-20 + C3 revoke with reason, AC-23 append-only, AC-24 who reads it,
-- AC-28 service_role grant/revoke audit shape. Audit rows are asserted by subject/entity, never totals.
begin;
create extension if not exists pgtap with schema extensions;
select plan(53);

select tests.create_user('p04-sa', array['store_admin']::public.staff_role[]);
select tests.create_user('p04-sa2', array['store_admin']::public.staff_role[]);
select tests.create_user('p04-io', array['inventory_operator']::public.staff_role[]);
select tests.create_user('p04-customer');
select tests.create_user('p04-target');
select tests.create_user('p04-target2');

-- ===== AC-16 grant by store_admin (app) =====
select tests.as('p04-sa');
insert into public.staff_roles (user_id, role, granted_by)
values (tests.user_id('p04-target'), 'fulfilment_operator', tests.user_id('p04-sa'));
select tests.as('postgres');

select is(tests.audit_count(tests.user_id('p04-target'), 'staff_role.granted'), 1,
  'AC-16 one staff_role.granted audit row is written for the grant');
select results_eq(
  $$ select a.actor_id, a.entity_type, a.entity_id, a.details ->> 'role', a.details ->> 'source', a.reason
       from public.audit_log a
      where a.subject_user_id = tests.user_id('p04-target') and a.action = 'staff_role.granted' $$,
  $$ values (tests.user_id('p04-sa'), 'staff_roles'::text, tests.staff_role_id('p04-target', 'fulfilment_operator'),
             'fulfilment_operator'::text, 'app'::text, null::text) $$,
  'AC-16 grant audit row: actor = SA, entity = staff_roles row, details.role, details.source = app, reason null');
select ok(not exists (select 1 from public.audit_log a, jsonb_object_keys(a.details) k
                       where a.subject_user_id = tests.user_id('p04-target') and k not in ('role', 'source')),
  'NFR-PR1 audit details hold only role and source (no email or other PII)');

-- AC-18 (DB side) duplicate grant writes nothing
select tests.as('p04-sa');
insert into public.staff_roles (user_id, role, granted_by)
values (tests.user_id('p04-target'), 'fulfilment_operator', tests.user_id('p04-sa'))
on conflict (user_id, role) do nothing;
select tests.as('postgres');
select is(tests.audit_count(tests.user_id('p04-target'), 'staff_role.granted'), 1,
  'AC-18 a duplicate grant (on conflict do nothing) writes no audit row');

-- ===== C3 revoke_staff_role reason rules =====
select tests.as('p04-sa');
select throws_ok($$ select public.revoke_staff_role(tests.staff_role_id('p04-target', 'fulfilment_operator'), 'abcd') $$,
  'P0001', 'REASON_REQUIRED', 'C3 a reason shorter than 5 characters is refused');
select throws_ok($$ select public.revoke_staff_role(tests.staff_role_id('p04-target', 'fulfilment_operator'), '   ab   ') $$,
  'P0001', 'REASON_REQUIRED', 'C3 the reason is trimmed before the length check');
select throws_ok($$ select public.revoke_staff_role(tests.staff_role_id('p04-target', 'fulfilment_operator'), null) $$,
  'P0001', 'REASON_REQUIRED', 'C3 a null reason is refused');
select throws_ok($$ select public.revoke_staff_role(tests.staff_role_id('p04-target', 'fulfilment_operator'), repeat('x', 501)) $$,
  'P0001', 'REASON_REQUIRED', 'C3 a reason longer than 500 characters is refused');
select isnt(tests.staff_role_id('p04-target', 'fulfilment_operator'), null::uuid,
  'C3 refused revokes leave the row in place');

-- ===== AC-20 revoke by store_admin with a reason =====
select tests.as('postgres');
create temporary table p04_ids on commit drop as
  select tests.staff_role_id('p04-target', 'fulfilment_operator') as revoked_id;
grant select on p04_ids to authenticated;
select tests.as('p04-sa');

select is(public.revoke_staff_role((select revoked_id from p04_ids), '  Left the store  '),
          (select revoked_id from p04_ids),
  'AC-20 revoke_staff_role returns the id of the deleted row');
select is(tests.staff_role_id('p04-target', 'fulfilment_operator'), null::uuid,
  'AC-20 the staff_roles row is deleted');
select is(nullif(current_setting('sannidhi.audit_reason', true), ''), null,
  'C3 the reason does not leak into the rest of the transaction');
select throws_ok($$ delete from public.staff_roles where id = tests.staff_role_id('p04-io', 'inventory_operator') $$,
  'P0001', 'REASON_REQUIRED', 'C3 a later direct DELETE in the same transaction still needs its own reason');
select is(public.revoke_staff_role((select revoked_id from p04_ids), 'Second attempt'), null::uuid,
  'AC-20 revoking an already-deleted id returns null (API maps to 404)');
select is(public.revoke_staff_role(gen_random_uuid(), 'Unknown row'), null::uuid,
  'AC-20 revoking an unknown id returns null (API maps to 404)');

select tests.as('postgres');
select is(tests.audit_count(tests.user_id('p04-target'), 'staff_role.revoked'), 1,
  'AC-20 exactly one staff_role.revoked audit row is written');
select results_eq(
  $$ select a.actor_id, a.entity_type, a.entity_id, a.details ->> 'role', a.details ->> 'source', a.reason
       from public.audit_log a
      where a.subject_user_id = tests.user_id('p04-target') and a.action = 'staff_role.revoked' $$,
  $$ select tests.user_id('p04-sa'), 'staff_roles'::text, revoked_id, 'fulfilment_operator'::text, 'app'::text,
            'Left the store'::text from p04_ids $$,
  'AC-20 revoke audit row: actor = SA, entity id, role, source = app, reason stored trimmed');

-- C3 boundaries: exactly 5 and exactly 500 characters are accepted
create temporary table p04_more on commit drop as
  select tests.staff_role_id('p04-io', 'inventory_operator') as io_id,
         tests.staff_role_id('p04-sa2', 'store_admin') as sa2_id;
grant select on p04_more to authenticated;

select tests.as('p04-sa');
select is(public.revoke_staff_role((select io_id from p04_more), 'Moved'), (select io_id from p04_more),
  'C3 a 5-character reason is accepted');
select is(public.revoke_staff_role((select sa2_id from p04_more), repeat('r', 500)), (select sa2_id from p04_more),
  'C3 a 500-character reason is accepted');
select tests.as('postgres');
select is((select reason from public.audit_log where entity_id = (select io_id from p04_more) and action = 'staff_role.revoked'),
  'Moved', 'C3 the 5-character reason is stored');
select is((select char_length(reason) from public.audit_log where entity_id = (select sa2_id from p04_more) and action = 'staff_role.revoked'),
  500, 'C3 the 500-character reason is stored whole');

-- ===== AC-23 append-only, for every principal =====
select tests.as('anon');
select throws_ok($$ update public.audit_log set action = 'x.y' $$, '42501', null, 'AC-23 anon cannot update audit_log');
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'AC-23 anon cannot delete from audit_log');
select throws_ok($$ truncate public.audit_log $$, '42501', null, 'AC-23 anon cannot truncate audit_log');
select throws_ok($$ insert into public.audit_log (action, entity_type) values ('fake.entry', 'x') $$, '42501', null,
  'AC-23 anon cannot insert into audit_log');

select tests.as('p04-customer');
select throws_ok($$ update public.audit_log set action = 'x.y' $$, '42501', null, 'AC-23 customer cannot update audit_log');
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'AC-23 customer cannot delete from audit_log');
select throws_ok($$ truncate public.audit_log $$, '42501', null, 'AC-23 customer cannot truncate audit_log');
select throws_ok($$ insert into public.audit_log (action, entity_type) values ('fake.entry', 'x') $$, '42501', null,
  'AC-23 customer cannot insert into audit_log directly');

select tests.as('p04-io');
select throws_ok($$ update public.audit_log set action = 'x.y' $$, '42501', null, 'AC-23 inventory_operator cannot update audit_log');
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'AC-23 inventory_operator cannot delete from audit_log');
select throws_ok($$ truncate public.audit_log $$, '42501', null, 'AC-23 inventory_operator cannot truncate audit_log');
select throws_ok($$ insert into public.audit_log (action, entity_type) values ('fake.entry', 'x') $$, '42501', null,
  'AC-23 inventory_operator cannot insert into audit_log directly');

select tests.as('p04-sa');
select throws_ok($$ update public.audit_log set action = 'x.y' $$, '42501', null, 'AC-23 store_admin cannot update audit_log');
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'AC-23 store_admin cannot delete from audit_log');
select throws_ok($$ truncate public.audit_log $$, '42501', null, 'AC-23 store_admin cannot truncate audit_log');
select throws_ok($$ insert into public.audit_log (action, entity_type) values ('fake.entry', 'x') $$, '42501', null,
  'AC-23 store_admin cannot insert into audit_log directly');

select tests.as('service_role');
select throws_ok($$ update public.audit_log set action = 'x.y' $$, null::bpchar, null::text,
  'AC-23 service_role cannot update audit_log');
select throws_ok($$ delete from public.audit_log $$, null::bpchar, null::text,
  'AC-23 service_role cannot delete from audit_log');
select throws_ok($$ truncate public.audit_log $$, null::bpchar, null::text,
  'AC-23 service_role cannot truncate audit_log');

select tests.as('postgres');
select throws_ok($$ update public.audit_log set action = 'x.y' $$, 'P0001', 'AUDIT_LOG_APPEND_ONLY',
  'AC-23 even the table owner cannot update audit_log (trigger)');
select throws_ok($$ delete from public.audit_log $$, 'P0001', 'AUDIT_LOG_APPEND_ONLY',
  'AC-23 even the table owner cannot delete from audit_log (trigger)');
select throws_ok($$ truncate public.audit_log $$, 'P0001', 'AUDIT_LOG_APPEND_ONLY',
  'AC-23 even the table owner cannot truncate audit_log (trigger)');

-- ===== AC-24 who can read =====
select tests.as('p04-sa');
select ok((select count(*) from public.audit_log where subject_user_id = tests.user_id('p04-target')) >= 2,
  'AC-24 store_admin can select audit_log');
select tests.as('p04-io');
select is((select count(*)::int from public.audit_log), 0, 'AC-24 inventory_operator sees 0 audit rows');
select tests.as('p04-customer');
select is((select count(*)::int from public.audit_log), 0, 'AC-24 customer sees 0 audit rows');
select tests.as('anon');
select throws_ok($$ select count(*) from public.audit_log $$, '42501', null, 'AC-24 anon gets permission denied on audit_log');

-- ===== AC-28 service_role grant (first-admin script path) =====
select tests.as('service_role');
insert into public.staff_roles (user_id, role) values (tests.user_id('p04-target2'), 'store_admin')
on conflict (user_id, role) do nothing;
select tests.as('postgres');
select results_eq(
  $$ select a.actor_id, a.details ->> 'role', a.details ->> 'source', a.reason
       from public.audit_log a
      where a.subject_user_id = tests.user_id('p04-target2') and a.action = 'staff_role.granted' $$,
  $$ values (null::uuid, 'store_admin'::text, 'service_role'::text, null::text) $$,
  'AC-28 a service_role grant is audited with actor_id null and source service_role');

select tests.as('service_role');
insert into public.staff_roles (user_id, role) values (tests.user_id('p04-target2'), 'store_admin')
on conflict (user_id, role) do nothing;
select tests.as('postgres');
select is(tests.audit_count(tests.user_id('p04-target2'), 'staff_role.granted'), 1,
  'AC-28 running the grant again is a no-op (no new audit row)');
select is((select count(*)::int from public.staff_roles where user_id = tests.user_id('p04-target2')), 1,
  'AC-28 running the grant again adds no row');

-- service_role / database deletes have no auth.uid(), so no reason is required (C3 applies to app callers)
select tests.as('service_role');
select lives_ok($$ delete from public.staff_roles where id = tests.staff_role_id('p04-target2', 'store_admin') $$,
  'C3 a service_role delete (no auth.uid) needs no reason');
select tests.as('postgres');
select results_eq(
  $$ select a.actor_id, a.details ->> 'source', a.reason from public.audit_log a
      where a.subject_user_id = tests.user_id('p04-target2') and a.action = 'staff_role.revoked' $$,
  $$ values (null::uuid, 'service_role'::text, null::text) $$,
  'C3 a service_role revoke is audited with actor null, source service_role and no reason');

insert into public.staff_roles (user_id, role) values (tests.user_id('p04-target2'), 'prohithar');
select is((select a.details ->> 'source' from public.audit_log a
            where a.subject_user_id = tests.user_id('p04-target2') and a.action = 'staff_role.granted'
              and a.details ->> 'role' = 'prohithar'),
  'database', 'FR-7 a grant made directly in SQL (no JWT) is audited with source database');

select * from finish();
rollback;
