-- Hotfix before 03-admin-catalogue · explicit API-role privileges (architecture decision 2026-12-22).
-- Hosted dev applies no Supabase default privileges, so every privilege an API role needs comes from a migration.
-- Per object: revoke all from public, anon, authenticated, service_role, then grant exactly the matrix in
-- sdlc/features/03-admin-catalogue/fix-explicit-grants.md §2. Idempotent; changes no data.
-- Rollback (manual only): supabase/rollbacks/20261222000100_explicit_api_grants.down.sql

-- ===== schemas =====
grant usage on schema public to anon, authenticated, service_role;
revoke all on schema private from public, anon, authenticated, service_role;

-- ===== default privileges: fail closed, so local/CI behave like hosted dev =====
alter default privileges for role postgres in schema public revoke all on tables    from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;

-- ===== tables (revoking a table privilege also revokes the column privileges) =====
revoke all on table
  public.profiles, public.staff_roles, public.audit_log,
  public.categories, public.products, public.product_variants, public.product_images,
  public.inventory_levels, public.stock_movements
  from public, anon, authenticated, service_role;

-- identity (01): anon nothing (AC-25)
grant select on public.profiles to authenticated, service_role;
grant update (display_name, preferred_locale) on public.profiles to authenticated, service_role;
grant select, insert, delete on public.staff_roles to authenticated, service_role;
grant select on public.audit_log to authenticated, service_role;

-- catalogue (02): anon nothing (AC-35); no delete/truncate on categories, products, variants (FR-7)
grant select, insert, update on public.categories, public.products, public.product_variants, public.product_images
  to authenticated, service_role;
grant delete on public.product_images to authenticated, service_role;

-- inventory (02): read only; writes only through the SECURITY DEFINER stock functions
grant select on public.inventory_levels, public.stock_movements to authenticated, service_role;

-- ===== functions =====
revoke all on function
  public.set_updated_at(), public.audit_log_block_mutation(), public.has_role(public.staff_role), public.is_staff(),
  public.handle_new_user(), public.handle_user_email_change(), public.prevent_last_store_admin_removal(),
  public.audit_staff_role_change(), public.revoke_staff_role(uuid, text), public.health(),
  public.set_row_meta(), public.is_spec_list(jsonb), public.category_visible(uuid), public.product_visible(uuid),
  public.is_catalogue_staff(),
  public.receive_stock(uuid, integer, text, text, text), public.reserve_stock(jsonb, text, text),
  public.release_stock(jsonb, text, text), public.stock_ledger_drift(),
  public.catalogue_products(text, text, bigint, bigint, boolean, text, integer, integer),
  public.catalogue_category_counts(text, bigint, bigint, boolean),
  public.catalogue_price_range(text, text), public.catalogue_product(text)
  from public, anon, authenticated, service_role;

grant execute on function public.health() to anon, authenticated;
grant execute on function public.category_visible(uuid), public.product_visible(uuid) to anon, authenticated;
grant execute on function
  public.catalogue_products(text, text, bigint, bigint, boolean, text, integer, integer),
  public.catalogue_category_counts(text, bigint, bigint, boolean),
  public.catalogue_price_range(text, text), public.catalogue_product(text)
  to anon, authenticated, service_role;
grant execute on function public.has_role(public.staff_role), public.is_staff(), public.is_catalogue_staff(),
  public.revoke_staff_role(uuid, text) to authenticated;
grant execute on function public.is_spec_list(jsonb) to authenticated, service_role;
grant execute on function public.receive_stock(uuid, integer, text, text, text) to authenticated, service_role;
grant execute on function public.reserve_stock(jsonb, text, text), public.release_stock(jsonb, text, text),
  public.stock_ledger_drift() to service_role;
-- trigger functions: no grant (EXECUTE is checked at CREATE TRIGGER, not when the trigger fires)

revoke all on all functions in schema private from public, anon, authenticated, service_role;
