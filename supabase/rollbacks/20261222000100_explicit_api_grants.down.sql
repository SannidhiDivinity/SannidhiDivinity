-- Rollback for 20261222000100_explicit_api_grants.sql. Run by hand only (local/dev); on dev only with Raja's OK.
-- Restores the pre-hotfix local state (Supabase CLI defaults). Warning: re-grants service_role broad table
-- privileges. On hosted dev, skip section 1 (dev never had default privileges). Runs in one transaction.
begin;
-- 1. default privileges (local/CI only)
alter default privileges for role postgres in schema public grant all on tables    to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
-- 2. service_role table privileges as the 01/02 migrations left them under the defaults
grant all on public.profiles, public.staff_roles, public.audit_log,
  public.categories, public.products, public.product_variants, public.product_images to service_role;
revoke delete, truncate on public.categories, public.products, public.product_variants from service_role;
-- 3. function EXECUTE as before
grant execute on function public.health(), public.is_spec_list(jsonb) to public;
grant execute on all functions in schema public to service_role;
revoke all on all functions in schema private from public, anon, authenticated, service_role;
commit;
