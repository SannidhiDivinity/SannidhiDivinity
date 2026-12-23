-- Rollback for 20261224000200_stock_ops_pricing.sql. Run by hand only (local/dev); on dev only with Raja's OK.
-- Refuses (ROLLBACK_BLOCKED) once any adjust movement exists: the ledger is append-only, so forward-fix only.
begin;
do $$ begin
  if exists (select 1 from public.stock_movements m where m.movement_type = 'adjust') then
    raise exception 'ROLLBACK_BLOCKED: adjust movements exist and the ledger is append-only';
  end if;
end $$;
drop function if exists public.bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid);
drop function if exists public.bulk_price_preview(text, uuid, boolean, text, bigint, boolean);
drop function if exists public.admin_low_stock(public.stock_status, integer, integer);
drop function if exists public.admin_stock_history(uuid, public.stock_movement_type[], timestamptz, timestamptz, integer, integer);
drop function if exists public.adjust_stock(uuid, integer, text, text, integer, text);
drop function if exists private.bulk_price_row_error(bigint, bigint, boolean), private.bulk_price_new(bigint, text, bigint),
  private.bulk_price_check_rule(text, bigint, boolean);
drop index if exists public.audit_log_batch_idx;
-- restore the 03a trigger body (section 4 of 20261223000100_admin_catalogue.sql, verbatim)
create or replace function private.audit_catalogue_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor   uuid := (select auth.uid());
  v_source  text := case when v_actor is not null then 'app'
                         else coalesce(nullif((select auth.jwt()) ->> 'role', ''), 'database') end;
  v_changes jsonb := '{}'::jsonb;
  v_action  text;
  v_details jsonb;
begin
  if tg_table_name = 'product_variants' then
    if tg_op = 'INSERT' then
      v_action  := 'product_variant.created';
      v_changes := jsonb_build_object(
        'price_paise', jsonb_build_object('old', null, 'new', new.price_paise),
        'mrp_paise',   jsonb_build_object('old', null, 'new', new.mrp_paise),
        'is_active',   jsonb_build_object('old', null, 'new', new.is_active));
    else
      v_action := 'product_variant.updated';
      if old.price_paise is distinct from new.price_paise then
        v_changes := v_changes || jsonb_build_object('price_paise', jsonb_build_object('old', old.price_paise, 'new', new.price_paise));
      end if;
      if old.mrp_paise is distinct from new.mrp_paise then
        v_changes := v_changes || jsonb_build_object('mrp_paise', jsonb_build_object('old', old.mrp_paise, 'new', new.mrp_paise));
      end if;
      if old.is_active is distinct from new.is_active then
        v_changes := v_changes || jsonb_build_object('is_active', jsonb_build_object('old', old.is_active, 'new', new.is_active));
      end if;
    end if;
    v_details := jsonb_build_object('changes', v_changes, 'source', v_source,
                                    'sku', new.sku, 'product_id', new.product_id);
  else
    v_action  := case tg_table_name when 'products' then 'product' else 'category' end
                 || case when new.is_active then '.activated' else '.deactivated' end;
    v_details := jsonb_build_object('changes', jsonb_build_object('is_active',
                                      jsonb_build_object('old', old.is_active, 'new', new.is_active)),
                                    'source', v_source, 'slug', new.slug);
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, details)
  values (v_actor, v_action, tg_table_name, new.id, v_details);
  return null;
end $$;
alter table public.stock_movements drop constraint if exists stock_movements_adjust_reason;
alter table public.stock_movements drop constraint if exists stock_movements_delta_shape;
alter table public.stock_movements add constraint stock_movements_delta_shape check (
     (movement_type = 'receive' and on_hand_delta = quantity and reserved_delta = 0)
  or (movement_type = 'reserve' and on_hand_delta = 0 and reserved_delta = quantity)
  or (movement_type = 'release' and on_hand_delta = 0 and reserved_delta = -quantity));
alter table public.stock_movements drop column if exists reason_code;
commit;
