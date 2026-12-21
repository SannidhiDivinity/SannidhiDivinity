-- Step 7 · pgTAP helpers (tester-owned). Runs first (file order) and is NOT wrapped in a rolled-back
-- transaction: it installs the `tests` schema that 01–07 use. Only ever run on an ephemeral/local stack
-- (`supabase test db`); never against a hosted project (zero-growth rule 1).
--
-- Helpers
--   tests.create_user(key, roles[])  → uuid   insert an auth.users row `<key>@sannidhi.test` (the
--                                             on_auth_user_created trigger makes the profile) and grant
--                                             roles as the database (actor null). Call as postgres.
--   tests.user_id(key)               → uuid   id of `<key>@sannidhi.test` (works under any role)
--   tests.as(principal)              → void   impersonate for the rest of the transaction:
--                                             'postgres' | 'anon' | 'service_role' | <user key>
--                                             (role authenticated + request.jwt.claims.sub)
--   tests.row_count(sql)             → int    run a DML statement as the current role, return rows affected
--   tests.staff_role_id(key, role)   → uuid   id of that user's staff_roles row (bypasses RLS)
--   tests.audit_count(subject, action) → int  audit_log rows for a subject (bypasses RLS)
create extension if not exists pgtap with schema extensions;
create schema if not exists tests;
grant usage on schema tests to anon, authenticated, service_role;

create or replace function tests.user_id(p_key text) returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where u.email = p_key || '@sannidhi.test'
$$;

create or replace function tests.create_user(p_key text, p_roles public.staff_role[] default '{}')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id     uuid := gen_random_uuid();
  v_claims text := current_setting('request.jwt.claims', true);
  r        public.staff_role;
begin
  -- fixture rows are written by "the database": no caller identity leaks into their audit rows
  perform set_config('request.jwt.claims', '', true);
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          p_key || '@sannidhi.test', '', now(),
          '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());
  foreach r in array p_roles loop
    insert into public.staff_roles (user_id, role) values (v_id, r);
  end loop;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  return v_id;
end $$;

-- No SET clause on tests.as: a function-level SET makes Postgres undo every SET LOCAL/set_config(..., true)
-- done inside the function when it returns, which would drop the impersonation.
create or replace function tests.as(p_principal text) returns void
language plpgsql as $$
declare
  v_id uuid;
begin
  if p_principal = 'postgres' then
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims', '', true);
  elsif p_principal in ('anon', 'service_role') then
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims', json_build_object('role', p_principal)::text, true);
    perform set_config('role', p_principal, true);
  else
    v_id := tests.user_id(p_principal);
    if v_id is null then
      raise exception 'tests.as: no fixture user %', p_principal;
    end if;
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_id, 'role', 'authenticated', 'aud', 'authenticated',
                        'email', p_principal || '@sannidhi.test')::text, true);
    perform set_config('role', 'authenticated', true);
  end if;
end $$;

create or replace function tests.row_count(p_sql text) returns integer
language plpgsql as $$
declare
  n integer;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function tests.staff_role_id(p_key text, p_role public.staff_role) returns uuid
language sql stable security definer set search_path = '' as $$
  select sr.id from public.staff_roles sr
  where sr.user_id = tests.user_id(p_key) and sr.role = p_role
$$;

create or replace function tests.audit_count(p_subject uuid, p_action text default null) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.audit_log a
  where a.subject_user_id = p_subject and (p_action is null or a.action = p_action)
$$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

select plan(6);

select has_function('tests', 'as', array['text'], 'helper tests.as(principal) exists');
select has_function('tests', 'create_user', array['text', 'staff_role[]'], 'helper tests.create_user(key, roles) exists');
select has_function('tests', 'user_id', array['text'], 'helper tests.user_id(key) exists');
select has_function('tests', 'row_count', array['text'], 'helper tests.row_count(sql) exists');
select has_function('tests', 'staff_role_id', array['text', 'staff_role'], 'helper tests.staff_role_id(key, role) exists');
select has_function('tests', 'audit_count', array['uuid', 'text'], 'helper tests.audit_count(subject, action) exists');

select * from finish();
