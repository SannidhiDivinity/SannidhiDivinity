-- 02 review fix 3 · AC-16 category depth (max 2 levels) holds under concurrency.
-- private.categories_check_depth() (migration 20261221000100_catalogue.sql) checks "parent is top-level" and
-- "I have no children" with plain reads. Two concurrent transactions (A: make P a child of Q; B: add C under P)
-- can each pass the check and commit a 3-level tree. A real race is not practical in pgTAP, so this file pins the
-- fix statically: the trigger function must lock the parent row it reads (FOR SHARE, FOR NO KEY UPDATE or
-- FOR UPDATE — not FOR KEY SHARE, which does not conflict with the NO KEY UPDATE taken by a parent_id change).
-- Contract for the builder: a NEW migration (schema lock: 02) that `create or replace`s the function, keeping
-- security definer, search_path '' and errcode P0001 'CATEGORY_DEPTH'; the existing depth tests in
-- 10_catalogue_schema.test.sql must stay green. Reads catalog metadata only; writes nothing.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

select has_function('private', 'categories_check_depth', array[]::text[], 'AC-16 private.categories_check_depth() exists');
select is(
  (select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'categories_check_depth'),
  true, 'NFR-S5 categories_check_depth stays security definer');
select ok(
  (select pg_get_functiondef(p.oid) ~* '\mfor\s+(share|update|no\s+key\s+update)\M'
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'categories_check_depth'),
  'AC-16 categories_check_depth locks the row it reads (FOR SHARE / FOR NO KEY UPDATE / FOR UPDATE)');
select ok(
  (select pg_get_functiondef(p.oid) ~* 'new\.parent_id[^;]*\mfor\s+(share|update|no\s+key\s+update)\M'
       or pg_get_functiondef(p.oid) ~* '\mfor\s+(share|update|no\s+key\s+update)\M[^;]*new\.parent_id'
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'categories_check_depth'),
  'AC-16 the lock is taken in the statement that reads the parent (id = new.parent_id)');
select ok(
  (select pg_get_functiondef(p.oid) !~* '\mfor\s+key\s+share\M'
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'categories_check_depth'),
  'AC-16 no FOR KEY SHARE (it does not block a concurrent parent_id change)');

select * from finish();
rollback;
