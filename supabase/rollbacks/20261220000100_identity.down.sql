-- Rollback for 20261220000100_identity.sql. Run by hand only (local/dev); on dev only with Raja's OK.
-- Destroys the audit history: on dev, pg_dump public.audit_log first. Runs in one transaction.
begin;
drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_email_changed on auth.users;
drop table if exists public.audit_log, public.staff_roles, public.profiles cascade;
drop function if exists public.handle_new_user(), public.handle_user_email_change(),
  public.prevent_last_store_admin_removal(), public.audit_staff_role_change(),
  public.audit_log_block_mutation(), public.has_role(public.staff_role), public.is_staff(),
  public.health(), public.set_updated_at(), public.revoke_staff_role(uuid, text);
drop type if exists public.staff_role;
commit;
