-- Step 7 · AC-7 profile on sign-up, AC-8 own-profile access, AC-9 email sync.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

select has_trigger('auth', 'users', 'on_auth_user_created', 'AC-7 auth.users has the profile-creation trigger');

select tests.create_user('p02-a');
select tests.create_user('p02-b');
select tests.create_user('p02-admin', array['store_admin']::public.staff_role[]);

-- AC-7
select is((select count(*)::int from public.profiles where id = tests.user_id('p02-a')), 1,
  'AC-7 a new auth user gets exactly one profile with the same id');
select is((select email from public.profiles where id = tests.user_id('p02-a')), 'p02-a@sannidhi.test',
  'AC-7 the profile copies the email');
select is((select preferred_locale from public.profiles where id = tests.user_id('p02-a')), 'en',
  'AC-7 preferred_locale defaults to en');
select is((select display_name from public.profiles where id = tests.user_id('p02-a')), null,
  'AC-7 display_name starts empty');
select is((select count(*)::int from public.staff_roles where user_id = tests.user_id('p02-a')), 0,
  'AC-7 a new user has no staff role');

-- AC-8 as user A
select tests.as('p02-a');
select is((select count(*)::int from public.profiles where id = tests.user_id('p02-a')), 1,
  'AC-8 a user can select their own profile');
select is((select count(*)::int from public.profiles where id = tests.user_id('p02-b')), 0,
  'AC-8 selecting another user''s profile returns 0 rows');
select is(tests.row_count($$ update public.profiles set display_name = 'Asha Test', preferred_locale = 'ta'
                             where id = tests.user_id('p02-a') $$), 1,
  'AC-8 a user can update display_name and preferred_locale on their own profile');
select is((select display_name || '/' || preferred_locale from public.profiles where id = tests.user_id('p02-a')),
  'Asha Test/ta', 'AC-8 the own-profile update is stored');
select is(tests.row_count($$ update public.profiles set display_name = 'Hijack' where id = tests.user_id('p02-b') $$), 0,
  'AC-8 updating another user''s profile affects 0 rows');
select throws_ok($$ update public.profiles set email = 'other@sannidhi.test' where id = tests.user_id('p02-a') $$,
  '42501', null, 'AC-8 a user cannot update their email column');
select throws_ok($$ update public.profiles set id = gen_random_uuid() where id = tests.user_id('p02-a') $$,
  '42501', null, 'AC-8 a user cannot update their id');
select throws_ok($$ update public.profiles set created_at = now() where id = tests.user_id('p02-a') $$,
  '42501', null, 'AC-8 a user cannot update created_at');
select throws_ok($$ insert into public.profiles (id, email) values (gen_random_uuid(), 'new@sannidhi.test') $$,
  '42501', null, 'AC-8 a user cannot insert a profile (only the trigger does)');
select throws_ok($$ delete from public.profiles where id = tests.user_id('p02-a') $$,
  '42501', null, 'AC-8 a user cannot delete a profile');

-- store_admin reads every profile (needed for the staff list, AC-15)
select tests.as('p02-admin');
select is((select count(*)::int from public.profiles where id in (tests.user_id('p02-a'), tests.user_id('p02-b'))), 2,
  'AC-15 store_admin can select other users'' profiles');
select is(tests.row_count($$ update public.profiles set display_name = 'Admin Edit' where id = tests.user_id('p02-b') $$), 0,
  'AC-8 store_admin still cannot update another user''s profile');

-- AC-9 email sync, cascade on auth user delete
select tests.as('postgres');
update auth.users set email = 'p02-a-new@sannidhi.test' where id = tests.user_id('p02-a');
select is((select email from public.profiles where id = (select id from auth.users where email = 'p02-a-new@sannidhi.test')),
  'p02-a-new@sannidhi.test', 'AC-9 profiles.email follows an auth.users email change');
select is((select count(*)::int from public.profiles where email = 'p02-a@sannidhi.test'), 0,
  'AC-9 the old email is no longer on any profile');

select lives_ok($$ delete from auth.users where id = tests.user_id('p02-b') $$,
  'PLAN-7 deleting a non-admin auth user succeeds');
select is((select count(*)::int from public.profiles where email = 'p02-b@sannidhi.test'), 0,
  'PLAN-7 deleting the auth user cascades to the profile');

select * from finish();
rollback;
