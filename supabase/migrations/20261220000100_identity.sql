-- 01-walking-skeleton · identity: profiles, staff_roles, audit_log
-- Spec §4 SQL with the C3 delta (architect, plan review 2026-12-20) folded in.
-- Rollback (manual only): supabase/rollbacks/20261220000100_identity.down.sql

create type public.staff_role as enum
  ('store_admin','inventory_operator','fulfilment_operator','priest_coordinator','prohithar');

-- shared updated_at trigger
create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- profiles: one per auth user
create table public.profiles (
  id               uuid primary key references auth.users(id) on delete cascade,
  email            text,
  display_name     text check (char_length(display_name) between 1 and 120),
  preferred_locale text not null default 'en' check (preferred_locale in ('en','ta')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index profiles_email_lower_key on public.profiles (lower(email)) where email is not null;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- staff_roles: revoke = delete (history lives in audit_log)
create table public.staff_roles (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  role       public.staff_role not null,
  granted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, role)
);
create index staff_roles_role_idx on public.staff_roles (role);
create trigger staff_roles_set_updated_at before update on public.staff_roles
  for each row execute function public.set_updated_at();

-- audit_log: append-only; actor_id has no FK so entries outlive users
create table public.audit_log (
  id              uuid primary key default gen_random_uuid(),
  actor_id        uuid,                 -- auth.uid(); null = service_role / database
  action          text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),  -- e.g. staff_role.granted
  entity_type     text not null,
  entity_id       uuid,
  subject_user_id uuid,
  details         jsonb not null default '{}'::jsonb,
  -- C3: revoke reason; trimmed by revoke_staff_role, null for grants and service_role/database revokes
  reason          text check (reason is null or char_length(reason) between 5 and 500),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()   -- never changes (append-only)
);
create index audit_log_created_at_idx on public.audit_log (created_at desc);
create index audit_log_subject_idx on public.audit_log (subject_user_id);
-- zero-growth rule 5: entity lookup
create index audit_log_entity_idx on public.audit_log (entity_type, entity_id);

create function public.audit_log_block_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'AUDIT_LOG_APPEND_ONLY' using errcode = 'P0001'; end $$;
create trigger audit_log_no_update_delete before update or delete on public.audit_log
  for each row execute function public.audit_log_block_mutation();
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function public.audit_log_block_mutation();

-- role helpers (caller-only; no user argument)
create function public.has_role(r public.staff_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff_roles sr
                 where sr.user_id = (select auth.uid()) and sr.role = r)
$$;
create function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff_roles sr where sr.user_id = (select auth.uid()))
$$;

-- profile on sign-up and email sync
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email) on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.handle_user_email_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end $$;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- last store_admin guard (serialised by advisory lock)
create function public.prevent_last_store_admin_removal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'store_admin' then
    perform pg_advisory_xact_lock(hashtext('staff_roles.store_admin'));
    if not exists (select 1 from public.staff_roles
                   where role = 'store_admin' and id <> old.id) then
      raise exception 'LAST_STORE_ADMIN' using errcode = 'P0001';
    end if;
  end if;
  return old;
end $$;
create trigger staff_roles_last_admin_guard before delete on public.staff_roles
  for each row execute function public.prevent_last_store_admin_removal();

-- audit every grant/revoke, same transaction (C3: stores the revoke reason; an app caller
-- (auth.uid() not null) revoking without one is refused, so a direct PostgREST DELETE cannot skip C3)
create function public.audit_staff_role_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor  uuid := auth.uid();
  v_source text := case when v_actor is not null then 'app'
                        else coalesce(nullif(auth.jwt() ->> 'role', ''), 'database') end;
  v_row    public.staff_roles := case when tg_op = 'DELETE' then old else new end;
  v_reason text := case when tg_op = 'DELETE'
                        then nullif(current_setting('sannidhi.audit_reason', true), '') end;
begin
  if tg_op = 'DELETE' and v_actor is not null and v_reason is null then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, subject_user_id, details, reason)
  values (v_actor,
          case when tg_op = 'INSERT' then 'staff_role.granted' else 'staff_role.revoked' end,
          'staff_roles', v_row.id, v_row.user_id,
          jsonb_build_object('role', v_row.role, 'source', v_source),
          v_reason);
  return v_row;
end $$;
create trigger staff_roles_audit after insert or delete on public.staff_roles
  for each row execute function public.audit_staff_role_change();

-- C3: revoke with reason. One call = one PostgREST transaction, so the reason and the delete share it.
-- SECURITY INVOKER: RLS (staff_roles_delete_admin) and the last-admin guard decide; returns null when
-- the id is unknown or not deletable by the caller (service maps null → 404 NOT_FOUND).
create function public.revoke_staff_role(p_id uuid, p_reason text) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_id     uuid;
begin
  if char_length(v_reason) not between 5 and 500 then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  perform set_config('sannidhi.audit_reason', v_reason, true);
  delete from public.staff_roles where id = p_id returning id into v_id;
  perform set_config('sannidhi.audit_reason', '', true);
  return v_id;
end $$;

-- health probe for /api/v1/health
create function public.health() returns text
language sql stable set search_path = '' as $$ select 'ok'::text $$;

-- ===== privileges =====
revoke all on public.profiles, public.staff_roles, public.audit_log from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, preferred_locale) on public.profiles to authenticated;
grant select, insert, delete on public.staff_roles to authenticated;
grant select on public.audit_log to authenticated;

revoke execute on function public.has_role(public.staff_role), public.is_staff(),
  public.handle_new_user(), public.handle_user_email_change(),
  public.prevent_last_store_admin_removal(), public.audit_staff_role_change(),
  public.audit_log_block_mutation(), public.set_updated_at() from public, anon, authenticated;
grant execute on function public.has_role(public.staff_role), public.is_staff() to authenticated;
grant execute on function public.health() to anon, authenticated;

revoke execute on function public.revoke_staff_role(uuid, text) from public, anon;
grant execute on function public.revoke_staff_role(uuid, text) to authenticated;

-- ===== RLS =====
alter table public.profiles    enable row level security;
alter table public.staff_roles enable row level security;
alter table public.audit_log   enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.has_role('store_admin')));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
-- no insert/delete policies: trigger creates, auth.users cascade deletes

create policy staff_roles_select on public.staff_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_role('store_admin')));
create policy staff_roles_insert_admin on public.staff_roles for insert to authenticated
  with check ((select public.has_role('store_admin')) and granted_by = (select auth.uid()));
create policy staff_roles_delete_admin on public.staff_roles for delete to authenticated
  using ((select public.has_role('store_admin')));
-- no update policy: roles are granted/revoked, never edited

create policy audit_log_select_admin on public.audit_log for select to authenticated
  using ((select public.has_role('store_admin')));
-- no insert/update/delete policies: only SECURITY DEFINER triggers insert
