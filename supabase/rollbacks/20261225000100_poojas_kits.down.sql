-- 04a rollback (manual only; dev only with Raja's OK). Drops every 04a object. Kit data is lost, so it refuses
-- while any kit exists; audit_log entries stay (append-only).
begin;
do $$ begin
  if exists (select 1 from public.kits) or exists (select 1 from public.poojas) or exists (select 1 from public.pooja_types) then
    raise exception 'ROLLBACK_BLOCKED: kit or pooja rows exist; export them first, then delete them by hand';
  end if;
end $$;
drop function if exists public.catalogue_pooja(text), public.catalogue_kit(text),
  public.catalogue_kits(text, integer, integer), public.catalogue_poojas(text, integer, integer),
  public.catalogue_pooja_types(), public.catalogue_offerings(),
  public.admin_kit_usage(uuid[]), public.admin_kit_price_check(text, integer, integer),
  public.admin_kit_tier_preview(uuid, text, bigint, text, bigint, jsonb), public.admin_kit_tier_lines(uuid),
  public.admin_kit_tiers(uuid), public.admin_kits(text, boolean, uuid, boolean, integer, integer),
  public.admin_kit_variant_search(text, integer),
  public.set_kit_tier_active(uuid, boolean, timestamptz),
  public.save_kit_tier(uuid, uuid, timestamptz, text, text, text, text, integer, boolean, text, bigint, text, bigint, jsonb);
drop table if exists public.kit_tier_components;
alter table if exists public.kits drop constraint if exists kits_default_tier_fk, drop constraint if exists kits_popular_tier_fk;
drop table if exists public.kit_tiers;
drop table if exists public.kits;
drop table if exists public.poojas;
drop table if exists public.pooja_types;
drop table if exists public.store_settings;
drop function if exists private.kit_lines_json(uuid, text), private.audit_kit_change(), private.kits_guard(),
  private.kit_tiers_guard(), private.kit_tier_allocation(uuid), private.kit_tier_quotes(uuid[], jsonb),
  private.kit_parse_lines(jsonb), private.kit_check_pricing(text, bigint, text, bigint),
  private.kit_line_rank(boolean, integer, integer, integer),
  private.kit_price_check(bigint, bigint, bigint, integer, integer),
  private.kit_price(text, bigint, text, bigint, bigint), private.kit_image_guard();
drop domain if exists public.kit_image_path;
commit;
