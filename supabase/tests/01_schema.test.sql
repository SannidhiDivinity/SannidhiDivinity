-- Step 7 · AC-27 schema shape, NFR-S1 RLS on every table, C3 reason column, zero-growth rule 5 indexes.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

-- tables and the role enum
select has_table('public', 'profiles', 'profiles table exists');
select has_table('public', 'staff_roles', 'staff_roles table exists');
select has_table('public', 'audit_log', 'audit_log table exists');
select enum_has_labels('public', 'staff_role',
  array['store_admin', 'inventory_operator', 'fulfilment_operator', 'priest_coordinator', 'prohithar'],
  'staff_role enum holds exactly the five roles in order');

-- AC-27 generic: every public table has id uuid, created_at/updated_at timestamptz not null
select is(
  (select array_agg(c.relname::text order by c.relname)
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and not (
        exists (select 1 from information_schema.columns ic where ic.table_schema = 'public' and ic.table_name = c.relname
                  and ic.column_name = 'id' and ic.data_type = 'uuid')
        and exists (select 1 from information_schema.columns ic where ic.table_schema = 'public' and ic.table_name = c.relname
                  and ic.column_name = 'created_at' and ic.data_type = 'timestamp with time zone' and ic.is_nullable = 'NO')
        and exists (select 1 from information_schema.columns ic where ic.table_schema = 'public' and ic.table_name = c.relname
                  and ic.column_name = 'updated_at' and ic.data_type = 'timestamp with time zone' and ic.is_nullable = 'NO'))),
  null::text[],
  'AC-27 every public table has id uuid, created_at and updated_at (timestamptz not null)');

-- NFR-S1: RLS on every public table, never FORCE (definer functions rely on owner bypass)
select is(
  (select array_agg(c.relname::text order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  null::text[], 'NFR-S1 row level security is enabled on every public table');
select is(
  (select array_agg(c.relname::text order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relforcerowsecurity),
  null::text[], 'PLAN-7 no public table uses FORCE ROW LEVEL SECURITY');

-- updated_at triggers
select has_trigger('public', 'profiles', 'profiles_set_updated_at', 'AC-27 profiles has the updated_at trigger');
select has_trigger('public', 'staff_roles', 'staff_roles_set_updated_at', 'AC-27 staff_roles has the updated_at trigger');

select tests.create_user('p01-user');
select tests.create_user('p01-staff', array['inventory_operator']::public.staff_role[]);

update public.profiles set display_name = 'Test Person', updated_at = '2000-01-01T00:00:00Z'
 where id = tests.user_id('p01-user');
select is((select updated_at from public.profiles where id = tests.user_id('p01-user')), now(),
  'AC-27 an update on profiles sets updated_at to now(), ignoring the value sent');

update public.staff_roles set updated_at = '2000-01-01T00:00:00Z'
 where id = tests.staff_role_id('p01-staff', 'inventory_operator');
select is((select updated_at from public.staff_roles where id = tests.staff_role_id('p01-staff', 'inventory_operator')), now(),
  'AC-27 an update on staff_roles sets updated_at to now()');

-- constraints
select throws_ok(
  $$ insert into public.staff_roles (user_id, role) values (tests.user_id('p01-staff'), 'inventory_operator') $$,
  '23505', null, 'PLAN-7 a user holds a role at most once (unique user_id, role)');
select tests.create_user('P01-Case');
select throws_ok($$ select tests.create_user('p01-case') $$, '23505', null,
  'PLAN-7 profile emails are unique case-insensitively');
select throws_ok(
  $$ update public.profiles set display_name = '' where id = tests.user_id('p01-user') $$,
  '23514', null, 'PLAN-7 display_name must be 1-120 characters');
select throws_ok(
  $$ update public.profiles set preferred_locale = 'fr' where id = tests.user_id('p01-user') $$,
  '23514', null, 'PLAN-7 preferred_locale is en or ta');

-- audit_log columns (C3 reason) and checks
select has_column('public', 'audit_log', 'reason', 'C3 audit_log has a reason column');
select col_type_is('public', 'audit_log', 'reason', 'text', 'C3 audit_log.reason is text');
select throws_ok(
  $$ insert into public.audit_log (action, entity_type, reason) values ('test.check', 'test', 'abcd') $$,
  '23514', null, 'C3 audit_log.reason shorter than 5 characters is refused');
select throws_ok(
  $$ insert into public.audit_log (action, entity_type, reason) values ('test.check', 'test', repeat('x', 501)) $$,
  '23514', null, 'C3 audit_log.reason longer than 500 characters is refused');
select lives_ok(
  $$ insert into public.audit_log (action, entity_type, reason) values ('test.check', 'test', 'abcde'),
                                                                        ('test.check', 'test', null) $$,
  'C3 audit_log.reason may be null or 5-500 characters');
select throws_ok(
  $$ insert into public.audit_log (action, entity_type) values ('Not An Action', 'test') $$,
  '23514', null, 'PLAN-7 audit_log.action must look like entity.verb');
select col_not_null('public', 'audit_log', 'details', 'PLAN-7 audit_log.details is not null');
select ok(
  not exists (select 1 from pg_constraint where conrelid = 'public.audit_log'::regclass and contype = 'f'),
  'PLAN-7 audit_log has no foreign keys (entries outlive users)');

-- indexes (NFR-P3, zero-growth rule 5)
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'audit_log'
                    and indexdef ~* '\(created_at( desc)?\)$'),
  'ZG-5 audit_log has an index on created_at');
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'audit_log'
                    and indexdef ~* '\(entity_type, entity_id\)$'),
  'ZG-5 audit_log has an index on (entity_type, entity_id)');
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'audit_log'
                    and indexdef ~* '\(subject_user_id\)$'),
  'PLAN-7 audit_log has an index on subject_user_id');
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'staff_roles'
                    and indexdef ~* '^create unique index .*\(user_id, role\)$'),
  'NFR-P3 staff_roles has a unique index on (user_id, role) serving has_role()');

select * from finish();
rollback;
