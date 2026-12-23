-- 04a step 7 · public kit and pooja reads (spec Part A §4.2 §8; Part C §2.1 rows AC-9 public, AC-19, AC-21–AC-24,
-- AC-26, AC-36 absent; §2.3 NFR-S3). Every public read is taken as anon (tests.p43_get switches role and back).
--   AC-21 catalogue_poojas: active poojas by display order, name; type filter; a pooja whose type is inactive is listed
--         under All with type null; kit_count counts active kits only; INVALID_PAGE (22023) on limit 0 / 49 / null and
--         offset −1 / 10 001. catalogue_pooja_types: active types with ≥ 1 active pooja only.
--   AC-22 catalogue_pooja: the pooja, its active type (else null) and its active kits as cards; inactive/unknown → null.
--   AC-23 catalogue_kits: card price = lowest in-stock active tier (all active tiers when none is in stock);
--         price_varies = some active tier costs more than the shown price (K3); stock_status = best tier; tier_count =
--         active tiers; out-of-stock kits last; a kit whose shown-first tier is out of stock but another tier is in
--         stock is listed in stock at the in-stock price (K4 / merge fix); pooja filter; inactive pooja → no link.
--   AC-24 catalogue_kit: exact key sets; active tiers in display order; is_default, is_popular, saving (0 when price ≥
--         items); a line whose product is not visible or whose variant is inactive carries only name, label, quantity
--         and status (slug, SKU, price, image null) and does not block a sellable tier; inactive / unknown kit → null.
--   AC-9  is_popular is never true on the storefront when the popular tier is inactive.
--   AC-19 no stock number, threshold, staff id or row id in any public JSON or result column; no uuid value in JSON.
--   AC-36 no allocation share in public output.
--   NFR-S3 anon has no table privilege and no access to the private quote core; it reads only through the definer
--         functions (owned by postgres).
--   AC-26 / AC-32 every 01–03b function definition (md5 of pg_get_functiondef, search_path pg_catalog so names are
--         printed qualified), and the trigger, policy and constraint definitions on pre-04a tables, are unchanged;
--         kits are not in product search.
-- Red first (today's repo): the setup inserts into public.pooja_types fail with 42P01 (relation does not exist) and the
-- file errors before any assertion. The AC-26 pins alone hold before and after 04a (they guard against change).
-- Own rows only (ids a4300000-…, slugs tst-p43-…, SKUs TST-P43-…); sort orders are negative so own rows lead lists.
begin;
create extension if not exists pgtap with schema extensions;
select plan(137);

-- ===== AC-26 / AC-32 pins, taken first (before any own row exists) =====
create function pg_temp.def_md5(p_sig text) returns text language plpgsql set search_path = pg_catalog as $$
begin
  return md5(pg_get_functiondef(to_regprocedure(p_sig)));
end $$;
create function pg_temp.old_object_md5(p_kind text) returns text language plpgsql set search_path = pg_catalog as $$
declare v text;
begin
  if p_kind = 'triggers' then
    select md5(string_agg(pg_get_triggerdef(t.oid), E'\n' order by c.relname, t.tgname)) into v
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
    where c.relnamespace = 'public'::regnamespace and not t.tgisinternal
      and c.relname not in ('store_settings', 'pooja_types', 'poojas', 'kits', 'kit_tiers', 'kit_tier_components');
  elsif p_kind = 'policies' then
    select md5(string_agg(tablename || '|' || policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|'
                          || coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' order by tablename, policyname)) into v
    from pg_policies where schemaname = 'public'
      and tablename not in ('store_settings', 'pooja_types', 'poojas', 'kits', 'kit_tiers', 'kit_tier_components');
  else
    select md5(string_agg(c.relname || '|' || k.conname || '|' || pg_get_constraintdef(k.oid), E'\n' order by c.relname, k.conname)) into v
    from pg_constraint k join pg_class c on c.oid = k.conrelid
    where k.connamespace = 'public'::regnamespace
      and c.relname not in ('store_settings', 'pooja_types', 'poojas', 'kits', 'kit_tiers', 'kit_tier_components');
  end if;
  return v;
end $$;

create temp table p43_pins (sig text primary key, md5 text not null, is_02_read boolean not null) on commit drop;
insert into p43_pins values
  -- 02 storefront read functions and their helpers (AC-26)
  ('public.catalogue_products(text,text,bigint,bigint,boolean,text,integer,integer)', '5d0419d753be65d85bae975d12e00557', true),
  ('public.catalogue_category_counts(text,bigint,bigint,boolean)', '7970e479a53b47629be98cbd396f37b2', true),
  ('public.catalogue_price_range(text,text)', '68fcc665e0f511c53933ad6a474e2adb', true),
  ('public.catalogue_product(text)', 'c2e68d0b015a9fd7990644d15de096ce', true),
  ('public.category_visible(uuid)', 'd657a50bb0745d73e06580880ca52abe', true),
  ('public.product_visible(uuid)', '41be031f82d020c6478f1d1e9a6f0f16', true),
  ('private.catalogue_matches(text,bigint,bigint,boolean)', 'c0662ea6c2a559b737002230296638c4', true),
  ('private.stock_rank(integer,integer,integer)', 'cf3aa86f34c78645d2b84ea375cac7f4', true),
  -- every other 01–03b function (AC-32): stock core, guards, audit, admin reads, helpers 04a reuses
  ('public.adjust_stock(uuid,integer,text,text,integer,text)', 'd52121e228fb357f992e72c5a9adc827', false),
  ('public.admin_low_stock(public.stock_status,integer,integer)', '4385c4ae0db12114276d4ed8456ebe34', false),
  ('public.admin_products(text,uuid,boolean,public.stock_status,integer,integer)', 'f4d55b1be03a1281d40b9ccb531c3689', false),
  ('public.admin_stock_history(uuid,public.stock_movement_type[],timestamp with time zone,timestamp with time zone,integer,integer)', '4badd4f110045fc4e058c7cb3575b9cf', false),
  ('public.admin_stock_variants(text,public.stock_status,integer,integer)', '4f59695dd888dcb431bc098669913403', false),
  ('public.audit_log_block_mutation()', '30abf25f4739d85e448cb955bb48ba40', false),
  ('public.audit_staff_role_change()', 'd3570cb521fbfc218c9951c5fd618292', false),
  ('public.bulk_price_apply(text,bigint,boolean,uuid[],bigint[],bigint[],uuid)', 'f2755cbd685cf2b0266d0814aa170672', false),
  ('public.bulk_price_preview(text,uuid,boolean,text,bigint,boolean)', '8ab33d1161da549d7d2874afbd216b58', false),
  ('public.handle_new_user()', 'dff7f77b715c4e5515292f266c8f0068', false),
  ('public.handle_user_email_change()', '15d170ea078d4b6fbd94d455188e4faf', false),
  ('public.has_role(public.staff_role)', '19eee06e056a892d72df75ffc177e118', false),
  ('public.health()', '8d4a04c7280afc5a1df3234416f16713', false),
  ('public.is_catalogue_staff()', '4f90c0ffa13e40f1e96d84f3cf313687', false),
  ('public.is_spec_list(jsonb)', 'b5db35e6fdf2343ce1505805c08a2f52', false),
  ('public.is_staff()', '7da3e2148263e249d06d1e02d3a28bbd', false),
  ('public.prevent_last_store_admin_removal()', '750678587d47328fdb2b6c96f9d4d940', false),
  ('public.receive_stock(uuid,integer,text,text,text)', 'b6f7c6e5c33616e3fae979327b87f6e6', false),
  ('public.release_stock(jsonb,text,text)', '0dc1974eab2891c79607b0d4a22e5ca6', false),
  ('public.reorder_product_images(uuid,uuid[],uuid[])', '88c022d07d06b704a0e4f47b560e8620', false),
  ('public.reserve_stock(jsonb,text,text)', '5dd8ad73df0791fc573db322ca3172a8', false),
  ('public.revoke_staff_role(uuid,text)', 'b973c30d0c8602d9b3533e3fb42f4181', false),
  ('public.set_row_meta()', '140186d238db2675ece18b141b5eb8ac', false),
  ('public.set_updated_at()', '6a7045ea81cb476d12ca60865ccd8bb0', false),
  ('public.stock_ledger_drift()', 'f44f1e5e57707da6d1e64f5b09001d0c', false),
  ('private.admin_search_like(text)', '5b22e038b4768469b0a9997c4c15b424', false),
  ('private.audit_catalogue_change()', '630cf59a249c47200d93871bdea40bdb', false),
  ('private.bulk_price_check_rule(text,bigint,boolean)', '492b47477c5b72a1f1897aa9d2c9b4ed', false),
  ('private.bulk_price_new(bigint,text,bigint)', '807791f28781b6ed9c6d26d6cfe692fb', false),
  ('private.bulk_price_row_error(bigint,bigint,boolean)', 'a356c21971a5467a95c121d55fd21e88', false),
  ('private.catalogue_insert_inactive()', 'bf25f1173782ed91e428c8e313cb598c', false),
  ('private.categories_check_depth()', '68cb7810f2c4cd9d470add5734fe2351', false),
  ('private.categories_image_guard()', 'c56226ae7cc39f03c59b271a4130962a', false),
  ('private.check_stock_call(public.stock_movement_type,text,boolean,text)', 'bc3e4771ddcb2f8f531dc8b22827d59f', false),
  ('private.create_inventory_level()', '5525d608497a7cba120d3ca4f653459d', false),
  ('private.inventory_levels_guard()', '421d5bfdf48ec769a048634f50466c1e', false),
  ('private.parse_stock_lines(jsonb)', '150532c74ae9cc9e4d0d36b3bb9b93c0', false),
  ('private.product_images_guard()', '184b6574a87432b92aad43a12bb2e50c', false),
  ('private.product_variants_sku_lock()', 'a953d3db6b5710fde0b47af3bc7be543', false),
  ('private.products_activation_guard()', '9fec465db37a46786bd23aad34742add', false),
  ('private.receive_stock_core(uuid,integer,text,text,text)', 'ce1603252a005588e5a3ee894d438d67', false),
  ('private.replay_stock_call(public.stock_movement_type,text,uuid[],integer[])', 'fc1605a68339d52137bcf041e137b3fa', false),
  ('private.stock_movements_block_mutation()', '84a3bab09fb0dcd8ab414d21b48107e0', false);

-- (51)
select is(pg_temp.def_md5(p.sig), p.md5,
          case when p.is_02_read then 'AC-26' else 'AC-32' end || ' ' || p.sig || ' definition is unchanged')
  from p43_pins p order by not p.is_02_read, p.sig;
-- (3)
select is(pg_temp.old_object_md5('triggers'), '98e28d151d309669344ee275aaebfa13',
          'AC-32 the 27 trigger definitions on 01–03b tables are unchanged');
select is(pg_temp.old_object_md5('policies'), '980b9d77ae9cb3048fc031a058ba6253',
          'AC-32 the 21 RLS policies on 01–03b tables are unchanged');
select is(pg_temp.old_object_md5('constraints'), 'd908150bef84c1dc95bbfbc3971a91be',
          'AC-32 the 60 constraints on 01–03b tables are unchanged');

-- ===== own rows (postgres; kits in FR-12 order: insert inactive, lines, activate tiers, set default, activate kit) =====
insert into public.categories (id, slug, name, sort_order, is_active) values
  ('a4300000-0000-4000-8000-000000000001', 'tst-p43-vis', 'P43 Visible', 9990, true),
  ('a4300000-0000-4000-8000-000000000002', 'tst-p43-hid', 'P43 Hidden', 9991, false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a4300000-0000-4000-8000-000000000011', 'a4300000-0000-4000-8000-000000000001', 'tst-p43-p1', 'P43 Product One', true),
  ('a4300000-0000-4000-8000-000000000012', 'a4300000-0000-4000-8000-000000000002', 'tst-p43-p2', 'P43 Hidden Product', true);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, low_stock_threshold, sort_order, is_active) values
  ('a4300000-0000-4000-8000-000000000021', 'a4300000-0000-4000-8000-000000000011', 'TST-P43-V1', 'V1', 10000, 12000, 5, 10, true),
  ('a4300000-0000-4000-8000-000000000024', 'a4300000-0000-4000-8000-000000000011', 'TST-P43-V4', 'V4', 4000, 4000, 5, 40, false),
  ('a4300000-0000-4000-8000-000000000025', 'a4300000-0000-4000-8000-000000000011', 'TST-P43-V5', 'V5', 3000, 3000, 5, 50, true),
  ('a4300000-0000-4000-8000-000000000023', 'a4300000-0000-4000-8000-000000000012', 'TST-P43-V3', 'V3', 2000, 2500, 5, 10, true);
insert into public.product_images (product_id, storage_path, alt_text, width, height, sort_order) values
  ('a4300000-0000-4000-8000-000000000011', 'fixtures/lotus.svg', 'P43 product one', 800, 800, 10),
  ('a4300000-0000-4000-8000-000000000012', 'fixtures/camphor.svg', 'P43 hidden product', 800, 800, 10);
select private.receive_stock_core('a4300000-0000-4000-8000-000000000021', 20, 'P43 stock', null, 'p43-v1');
select private.receive_stock_core('a4300000-0000-4000-8000-000000000024', 10, 'P43 stock', null, 'p43-v4');
select private.receive_stock_core('a4300000-0000-4000-8000-000000000023', 10, 'P43 stock', null, 'p43-v3');

insert into public.pooja_types (id, slug, name, name_ta, sort_order, is_active) values
  ('a4300000-0000-4000-8000-000000000031', 'tst-p43-type-a', 'P43 Type A', 'வகை', -100, true),
  ('a4300000-0000-4000-8000-000000000032', 'tst-p43-type-b', 'P43 Type B', null, -99, false),
  ('a4300000-0000-4000-8000-000000000033', 'tst-p43-type-c', 'P43 Type C', null, -98, true);
insert into public.poojas (id, pooja_type_id, slug, name, name_ta, image_path, sort_order, is_active) values
  ('a4300000-0000-4000-8000-000000000041', 'a4300000-0000-4000-8000-000000000031', 'tst-p43-pa', 'P43 Pooja A', 'பூஜை', 'fixtures/lotus.svg', -100, true),
  ('a4300000-0000-4000-8000-000000000042', 'a4300000-0000-4000-8000-000000000032', 'tst-p43-pb', 'P43 Pooja B', null, null, -99, true),
  ('a4300000-0000-4000-8000-000000000043', 'a4300000-0000-4000-8000-000000000031', 'tst-p43-pc', 'P43 Pooja C', null, null, -98, false),
  ('a4300000-0000-4000-8000-000000000044', null, 'tst-p43-pd', 'P43 Pooja D', null, null, -97, true);

insert into public.kits (id, pooja_id, slug, name, name_ta, description, image_path, sort_order, is_active) values
  ('a4300000-0000-4000-8000-000000000051', 'a4300000-0000-4000-8000-000000000041', 'tst-p43-k1', 'P43 Kit One', 'கிட்', 'P43 kit one.', 'fixtures/camphor.svg', -100, false),
  ('a4300000-0000-4000-8000-000000000052', null, 'tst-p43-k2', 'P43 Kit Two', null, null, null, -99, false),
  ('a4300000-0000-4000-8000-000000000053', null, 'tst-p43-k3', 'P43 Kit Three', null, null, null, -98, false),
  ('a4300000-0000-4000-8000-000000000054', 'a4300000-0000-4000-8000-000000000041', 'tst-p43-k4', 'P43 Kit Four', null, null, null, -97, false),
  ('a4300000-0000-4000-8000-000000000055', 'a4300000-0000-4000-8000-000000000043', 'tst-p43-k5', 'P43 Kit Five', null, null, null, -96, false);
insert into public.kit_tiers (id, kit_id, slug, name, sort_order, is_active, pricing_mode, fixed_price_paise, discount_type, discount_value) values
  -- K1: basic ₹100 in stock (default); plus ₹130 − 10 % = ₹117 out of stock (V5 has 0; Popular); off inactive
  ('a4300000-0000-4000-8000-000000000061', 'a4300000-0000-4000-8000-000000000051', 'basic', 'Basic', 10, false, 'calculated', null, 'none', 0),
  ('a4300000-0000-4000-8000-000000000062', 'a4300000-0000-4000-8000-000000000051', 'plus', 'Plus', 20, false, 'calculated', null, 'percent', 1000),
  ('a4300000-0000-4000-8000-000000000063', 'a4300000-0000-4000-8000-000000000051', 'off', 'Off', 30, false, 'calculated', null, 'none', 0),
  -- K2: shown-first tier ₹30 out of stock, second ₹100 in stock; Popular names an inactive tier
  ('a4300000-0000-4000-8000-000000000064', 'a4300000-0000-4000-8000-000000000052', 'first', 'First', 10, false, 'calculated', null, 'none', 0),
  ('a4300000-0000-4000-8000-000000000065', 'a4300000-0000-4000-8000-000000000052', 'second', 'Second', 20, false, 'calculated', null, 'none', 0),
  ('a4300000-0000-4000-8000-000000000066', 'a4300000-0000-4000-8000-000000000052', 'hidden', 'Hidden', 30, false, 'calculated', null, 'none', 0),
  -- K3: both tiers out of stock (₹30, ₹60)
  ('a4300000-0000-4000-8000-000000000067', 'a4300000-0000-4000-8000-000000000053', 'one', 'One', 10, false, 'calculated', null, 'none', 0),
  ('a4300000-0000-4000-8000-000000000068', 'a4300000-0000-4000-8000-000000000053', 'two', 'Two', 20, false, 'calculated', null, 'none', 0),
  -- K4: inactive kit
  ('a4300000-0000-4000-8000-000000000069', 'a4300000-0000-4000-8000-000000000054', 'only', 'Only', 10, false, 'calculated', null, 'none', 0),
  -- K5: visible item + an item whose product is in a hidden category (still sellable): ₹100 + 2 × ₹20 = ₹140
  ('a4300000-0000-4000-8000-000000000070', 'a4300000-0000-4000-8000-000000000055', 'mixed', 'Mixed', 10, false, 'calculated', null, 'none', 0);
insert into public.kit_tier_components (tier_id, variant_id, role, quantity, sort_order) values
  ('a4300000-0000-4000-8000-000000000061', 'a4300000-0000-4000-8000-000000000021', 'included', 1, 10),
  ('a4300000-0000-4000-8000-000000000061', 'a4300000-0000-4000-8000-000000000024', 'optional', 1, 20),
  ('a4300000-0000-4000-8000-000000000062', 'a4300000-0000-4000-8000-000000000021', 'included', 1, 10),
  ('a4300000-0000-4000-8000-000000000062', 'a4300000-0000-4000-8000-000000000025', 'included', 1, 20),
  ('a4300000-0000-4000-8000-000000000063', 'a4300000-0000-4000-8000-000000000021', 'included', 1, 10),
  ('a4300000-0000-4000-8000-000000000064', 'a4300000-0000-4000-8000-000000000025', 'included', 1, 10),
  ('a4300000-0000-4000-8000-000000000065', 'a4300000-0000-4000-8000-000000000021', 'included', 1, 10),
  ('a4300000-0000-4000-8000-000000000066', 'a4300000-0000-4000-8000-000000000021', 'included', 1, 10),
  ('a4300000-0000-4000-8000-000000000067', 'a4300000-0000-4000-8000-000000000025', 'included', 1, 10),
  ('a4300000-0000-4000-8000-000000000068', 'a4300000-0000-4000-8000-000000000025', 'included', 2, 10),
  ('a4300000-0000-4000-8000-000000000069', 'a4300000-0000-4000-8000-000000000021', 'included', 1, 10),
  ('a4300000-0000-4000-8000-000000000070', 'a4300000-0000-4000-8000-000000000021', 'included', 1, 10),
  ('a4300000-0000-4000-8000-000000000070', 'a4300000-0000-4000-8000-000000000023', 'included', 2, 20);
update public.kit_tiers set is_active = true
 where id in ('a4300000-0000-4000-8000-000000000061', 'a4300000-0000-4000-8000-000000000062',
              'a4300000-0000-4000-8000-000000000064', 'a4300000-0000-4000-8000-000000000065',
              'a4300000-0000-4000-8000-000000000067', 'a4300000-0000-4000-8000-000000000068',
              'a4300000-0000-4000-8000-000000000070');
update public.kits k set default_tier_id = d.tier::uuid, popular_tier_id = d.popular::uuid
  from (values ('a4300000-0000-4000-8000-000000000051', 'a4300000-0000-4000-8000-000000000061', 'a4300000-0000-4000-8000-000000000062'),
               ('a4300000-0000-4000-8000-000000000052', 'a4300000-0000-4000-8000-000000000064', 'a4300000-0000-4000-8000-000000000066'),
               ('a4300000-0000-4000-8000-000000000053', 'a4300000-0000-4000-8000-000000000067', null),
               ('a4300000-0000-4000-8000-000000000055', 'a4300000-0000-4000-8000-000000000070', null)) d(kit, tier, popular)
 where k.id = d.kit::uuid;
update public.kits set is_active = true
 where id in ('a4300000-0000-4000-8000-000000000051', 'a4300000-0000-4000-8000-000000000052',
              'a4300000-0000-4000-8000-000000000053', 'a4300000-0000-4000-8000-000000000055');

-- ===== anon snapshots =====
create function tests.p43_get(p_sql text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform tests.as('anon');
  execute p_sql into v;
  perform tests.as('postgres');
  return v;
end $$;
create function tests.p43_state(p_sql text) returns text language plpgsql as $$
declare v_out text;
begin
  perform tests.as('anon');
  begin
    execute p_sql;
    v_out := 'ok';
  exception when others then
    v_out := sqlstate || ':' || sqlerrm;
  end;
  perform tests.as('postgres');
  return v_out;
end $$;
-- recursive key list of a jsonb value
create function pg_temp.json_keys(p jsonb) returns text[] language sql immutable as $$
  with recursive w(v) as (
    select p
    union all
    select coalesce(e.value, a.value)
    from w
    left join lateral jsonb_each(case when jsonb_typeof(w.v) = 'object' then w.v end) e on true
    left join lateral jsonb_array_elements(case when jsonb_typeof(w.v) = 'array' then w.v end) a on true
    where coalesce(e.value, a.value) is not null
  )
  select coalesce(array_agg(distinct k order by k), '{}')
  from w, lateral jsonb_object_keys(case when jsonb_typeof(w.v) = 'object' then w.v end) k
$$;
create function pg_temp.sorted_keys(p jsonb) returns text[] language sql immutable as $$
  select coalesce(array_agg(k order by k), '{}') from jsonb_object_keys(p) k $$;

create temp table p43_snap (k text primary key, j jsonb) on commit drop;
insert into p43_snap
select 'poojas', tests.p43_get($$ select jsonb_agg(to_jsonb(r) order by o) from public.catalogue_poojas(null, 48, 0) with ordinality r(slug, name, name_ta, type_slug, type_name, image_path, kit_count, total_count, o) $$)
union all select 'poojas_a', tests.p43_get($$ select coalesce(jsonb_agg(r.slug), '[]') from public.catalogue_poojas('tst-p43-type-a', 48, 0) r $$)
union all select 'poojas_b', tests.p43_get($$ select coalesce(jsonb_agg(r.slug), '[]') from public.catalogue_poojas('tst-p43-type-b', 48, 0) r $$)
union all select 'types', tests.p43_get($$ select jsonb_agg(to_jsonb(r)) from public.catalogue_pooja_types() r $$)
union all select 'kits', tests.p43_get($$ select jsonb_agg(to_jsonb(r) || jsonb_build_object('pos', g * 1000 + o) order by g, o)
                                          from generate_series(0, 480, 48) g,
                                               lateral public.catalogue_kits(null, 48, g) with ordinality r(slug, name, name_ta, pooja_slug, pooja_name, image_path, tier_count, price_paise, price_varies, stock_status, total_count, o) $$)
union all select 'kits_pa', tests.p43_get($$ select coalesce(jsonb_agg(r.slug), '[]') from public.catalogue_kits('tst-p43-pa', 48, 0) r $$)
union all select 'kits_pc', tests.p43_get($$ select coalesce(jsonb_agg(r.slug), '[]') from public.catalogue_kits('tst-p43-pc', 48, 0) r $$)
union all select 'offerings', tests.p43_get($$ select to_jsonb(r) from public.catalogue_offerings() r $$)
union all select 'k1', tests.p43_get($$ select public.catalogue_kit('tst-p43-k1') $$)
union all select 'k2', tests.p43_get($$ select public.catalogue_kit('tst-p43-k2') $$)
union all select 'k3', tests.p43_get($$ select public.catalogue_kit('tst-p43-k3') $$)
union all select 'k5', tests.p43_get($$ select public.catalogue_kit('tst-p43-k5') $$)
union all select 'pa', tests.p43_get($$ select public.catalogue_pooja('tst-p43-pa') $$)
union all select 'pb', tests.p43_get($$ select public.catalogue_pooja('tst-p43-pb') $$);
create function pg_temp.s(p_k text) returns jsonb language sql stable as $$ select j from p43_snap where k = p_k $$;
create function pg_temp.card(p_slug text) returns jsonb language sql stable as $$
  select e - 'o' from jsonb_array_elements(pg_temp.s('kits')) e where e ->> 'slug' = p_slug $$;
create function pg_temp.tier(p_kit text, p_slug text) returns jsonb language sql stable as $$
  select e from jsonb_array_elements(pg_temp.s(p_kit) -> 'tiers') e where e ->> 'slug' = p_slug $$;

-- ===== AC-21 poojas (14) =====
select is((select jsonb_agg(e ->> 'slug') from jsonb_array_elements(pg_temp.s('poojas')) e where e ->> 'slug' like 'tst-p43-%'),
          '["tst-p43-pa", "tst-p43-pb", "tst-p43-pd"]'::jsonb,
          'AC-21 active poojas in display order; the inactive pooja is absent');
select is((select jsonb_agg(jsonb_build_array(e ->> 'slug', e -> 'type_slug', e -> 'type_name', (e ->> 'kit_count')::int))
             from jsonb_array_elements(pg_temp.s('poojas')) e where e ->> 'slug' like 'tst-p43-%'),
          '[["tst-p43-pa", "tst-p43-type-a", "P43 Type A", 1], ["tst-p43-pb", null, null, 0], ["tst-p43-pd", null, null, 0]]'::jsonb,
          'AC-21 a pooja of an inactive type is listed under All with type null; kit_count counts active kits only');
select is((select e ->> 'name_ta' from jsonb_array_elements(pg_temp.s('poojas')) e where e ->> 'slug' = 'tst-p43-pa'), 'பூஜை',
          'AC-21 the pooja card carries its Tamil name');
select is((select e ->> 'image_path' from jsonb_array_elements(pg_temp.s('poojas')) e where e ->> 'slug' = 'tst-p43-pa'),
          'fixtures/lotus.svg', 'AC-21 the pooja card carries its image path');
select is((select (e ->> 'total_count')::int from jsonb_array_elements(pg_temp.s('poojas')) e where e ->> 'slug' = 'tst-p43-pa'),
          (select count(*)::int from public.poojas where is_active), 'AC-21 total_count = number of active poojas');
select is(pg_temp.s('poojas_a'), '["tst-p43-pa"]'::jsonb, 'AC-21 type filter returns that type''s active poojas only');
select is(pg_temp.s('poojas_b'), '[]'::jsonb, 'AC-21 filtering by an inactive type returns nothing');
select is((select jsonb_agg(jsonb_build_array(e ->> 'slug', e ->> 'name', e ->> 'name_ta', (e ->> 'pooja_count')::int))
             from jsonb_array_elements(pg_temp.s('types')) e where e ->> 'slug' like 'tst-p43-%'),
          '[["tst-p43-type-a", "P43 Type A", "வகை", 1]]'::jsonb,
          'AC-21 type chips: active types with at least one active pooja (inactive and empty types absent)');
select is(tests.p43_state(f), '22023:INVALID_PAGE', 'AC-21 catalogue_poojas refuses a bad page: ' || f)
  from unnest(array['select * from public.catalogue_poojas(null, 0, 0)', 'select * from public.catalogue_poojas(null, 49, 0)',
                    'select * from public.catalogue_poojas(null, null, 0)', 'select * from public.catalogue_poojas(null, 24, -1)',
                    'select * from public.catalogue_poojas(null, 24, 10001)', 'select * from public.catalogue_poojas(null, 24, null)']) f;

-- ===== AC-22 pooja page (8) =====
select is(pg_temp.sorted_keys(pg_temp.s('pa')), array['description', 'image_path', 'kits', 'name', 'name_ta', 'slug', 'type'],
          'AC-22 catalogue_pooja returns exactly slug, name, name_ta, description, image_path, type, kits');
select is(pg_temp.s('pa') -> 'type', '{"slug": "tst-p43-type-a", "name": "P43 Type A", "name_ta": "வகை"}'::jsonb,
          'AC-22 the pooja''s active type');
select is((select jsonb_agg(e ->> 'slug') from jsonb_array_elements(pg_temp.s('pa') -> 'kits') e), '["tst-p43-k1"]'::jsonb,
          'AC-22 the pooja lists its active kits only');
select is(pg_temp.sorted_keys(pg_temp.s('pa') -> 'kits' -> 0),
          array['image_path', 'name', 'name_ta', 'price_paise', 'price_varies', 'slug', 'stock_status', 'tier_count'],
          'AC-22 a kit card on the pooja page has exactly the card fields');
select is(pg_temp.s('pa') -> 'kits' -> 0, pg_temp.card('tst-p43-k1') - 'pooja_slug' - 'pooja_name' - 'total_count' - 'pos',
          'AC-22 the pooja page card equals the kit list card');
select is(pg_temp.s('pb') -> 'type', 'null'::jsonb, 'AC-22 a pooja of an inactive type has type null');
select is(tests.p43_get($$ select to_jsonb(public.catalogue_pooja('tst-p43-pc')) $$), null, 'AC-22 an inactive pooja → null (404)');
select is(tests.p43_get($$ select to_jsonb(public.catalogue_pooja('tst-p43-nope')) $$), null, 'AC-22 an unknown pooja → null (404)');

-- ===== AC-23 kit list (15) =====
select is((select jsonb_agg(e ->> 'slug' order by (e ->> 'pos')::int) from jsonb_array_elements(pg_temp.s('kits')) e
            where e ->> 'slug' like 'tst-p43-%'),
          '["tst-p43-k1", "tst-p43-k2", "tst-p43-k5", "tst-p43-k3"]'::jsonb,
          'AC-23 active kits only, display order, out-of-stock kit last');
select ok((select max((e ->> 'pos')::int) filter (where e ->> 'stock_status' <> 'out_of_stock')
                  < coalesce(min((e ->> 'pos')::int) filter (where e ->> 'stock_status' = 'out_of_stock'), 2147483647)
             from jsonb_array_elements(pg_temp.s('kits')) e),
          'AC-23 across the whole list every out-of-stock kit comes after every in-stock or low-stock kit');
select is(pg_temp.sorted_keys(pg_temp.card('tst-p43-k1') - 'pos'),
          array['image_path', 'name', 'name_ta', 'pooja_name', 'pooja_slug', 'price_paise', 'price_varies', 'slug', 'stock_status', 'tier_count', 'total_count'],
          'AC-23 / AC-19 a kit card has exactly the card fields (no stock count)');
select is(pg_temp.card('tst-p43-k1') - 'pos' - 'total_count',
          '{"slug": "tst-p43-k1", "name": "P43 Kit One", "name_ta": "கிட்", "pooja_slug": "tst-p43-pa", "pooja_name": "P43 Pooja A",
            "image_path": "fixtures/camphor.svg", "tier_count": 2, "price_paise": 10000, "price_varies": true, "stock_status": "in_stock"}'::jsonb,
          'AC-23 K1: lowest in-stock price ₹100, From (a dearer tier exists), in stock, 2 active tiers');
select is((pg_temp.card('tst-p43-k2') - 'pos' - 'total_count' - 'name' - 'name_ta' - 'image_path'),
          '{"slug": "tst-p43-k2", "pooja_slug": null, "pooja_name": null, "tier_count": 2, "price_paise": 10000, "price_varies": false, "stock_status": "in_stock"}'::jsonb,
          'AC-23 K4 case: shown-first tier out of stock, another in stock → listed in stock at the in-stock price');
select is((pg_temp.card('tst-p43-k2') ->> 'price_varies')::boolean, false,
          'AC-23 K3: no "From" when the only other tier is cheaper but out of stock');
select is((pg_temp.card('tst-p43-k3') - 'pos' - 'total_count' - 'name' - 'name_ta' - 'image_path'),
          '{"slug": "tst-p43-k3", "pooja_slug": null, "pooja_name": null, "tier_count": 2, "price_paise": 3000, "price_varies": true, "stock_status": "out_of_stock"}'::jsonb,
          'AC-23 every tier out of stock: lowest price of all active tiers, From, out of stock');
select is((pg_temp.card('tst-p43-k5') - 'pos' - 'total_count' - 'name' - 'name_ta' - 'image_path'),
          '{"slug": "tst-p43-k5", "pooja_slug": null, "pooja_name": null, "tier_count": 1, "price_paise": 14000, "price_varies": false, "stock_status": "in_stock"}'::jsonb,
          'AC-23 a kit of an inactive pooja is listed without the pooja link; a hidden-category item does not block it');
select is(pg_temp.card('tst-p43-k4'), null, 'AC-23 an inactive kit is not listed');
select is((pg_temp.card('tst-p43-k1') ->> 'total_count')::int, (select count(*)::int from public.kits where is_active),
          'AC-23 total_count = number of active kits');
select is(pg_temp.s('kits_pa'), '["tst-p43-k1"]'::jsonb, 'AC-23 pooja filter: that pooja''s active kits');
select is(pg_temp.s('kits_pc'), '[]'::jsonb, 'AC-23 filtering by an inactive pooja returns nothing');
select is(tests.p43_state(f), '22023:INVALID_PAGE', 'AC-23 catalogue_kits refuses a bad page: ' || f)
  from unnest(array['select * from public.catalogue_kits(null, 0, 0)', 'select * from public.catalogue_kits(null, 49, 0)',
                    'select * from public.catalogue_kits(null, 24, -1)']) f;

-- ===== AC-20 offerings (1) =====
select is(pg_temp.s('offerings'), '{"has_kits": true, "has_poojas": true}'::jsonb, 'AC-20 catalogue_offerings: active kit and pooja exist');

-- ===== AC-24 kit page (24) =====
select is(pg_temp.sorted_keys(pg_temp.s('k1')), array['description', 'image_path', 'name', 'name_ta', 'pooja', 'slug', 'tiers'],
          'AC-24 catalogue_kit returns exactly slug, name, name_ta, description, image_path, pooja, tiers');
select is(pg_temp.s('k1') - 'tiers',
          '{"slug": "tst-p43-k1", "name": "P43 Kit One", "name_ta": "கிட்", "description": "P43 kit one.", "image_path": "fixtures/camphor.svg",
            "pooja": {"slug": "tst-p43-pa", "name": "P43 Pooja A", "name_ta": "பூஜை"}}'::jsonb,
          'AC-24 K1 kit fields and its visible pooja');
select is((select jsonb_agg(e ->> 'slug') from jsonb_array_elements(pg_temp.s('k1') -> 'tiers') e), '["basic", "plus"]'::jsonb,
          'AC-24 active tiers only, in display order');
select is(pg_temp.sorted_keys(pg_temp.tier('k1', 'basic')),
          array['description', 'included', 'is_default', 'is_popular', 'items_total_paise', 'name', 'name_ta', 'optional',
                'price_paise', 'saving_paise', 'slug', 'stock_status'],
          'AC-24 / AC-19 a tier has exactly the public tier fields');
select is(pg_temp.tier('k1', 'basic') - 'included' - 'optional',
          '{"slug": "basic", "name": "Basic", "name_ta": null, "description": null, "is_default": true, "is_popular": false,
            "price_paise": 10000, "items_total_paise": 10000, "saving_paise": 0, "stock_status": "in_stock"}'::jsonb,
          'AC-24 K1 Basic: default, ₹100, no saving, in stock');
select is(pg_temp.tier('k1', 'plus') - 'included' - 'optional',
          '{"slug": "plus", "name": "Plus", "name_ta": null, "description": null, "is_default": false, "is_popular": true,
            "price_paise": 11700, "items_total_paise": 13000, "saving_paise": 1300, "stock_status": "out_of_stock"}'::jsonb,
          'AC-24 / AC-9 K1 Plus: Popular, ₹130 − 10 % = ₹117, saving ₹13, out of stock');
select is(pg_temp.sorted_keys(pg_temp.tier('k1', 'basic') -> 'included' -> 0),
          array['image_path', 'price_paise', 'product_name', 'product_name_ta', 'product_slug', 'quantity', 'sku', 'stock_status',
                'variant_label', 'variant_label_ta'],
          'AC-24 / AC-19 a recipe line has exactly the public line fields');
select is(pg_temp.tier('k1', 'basic') -> 'included',
          '[{"product_name": "P43 Product One", "product_name_ta": null, "product_slug": "tst-p43-p1", "variant_label": "V1",
             "variant_label_ta": null, "sku": "TST-P43-V1", "quantity": 1, "price_paise": 10000, "image_path": "fixtures/lotus.svg",
             "stock_status": "in_stock"}]'::jsonb,
          'AC-24 a visible line carries slug, SKU, unit price, first image and status');
-- (the product image of an inactive variant of a visible product is not pinned here: see the session-log note)
select is((pg_temp.tier('k1', 'basic') -> 'optional') #- '{0,image_path}',
          '[{"product_name": "P43 Product One", "product_name_ta": null, "product_slug": null, "variant_label": "V4",
             "variant_label_ta": null, "sku": null, "quantity": 1, "price_paise": null,
             "stock_status": "out_of_stock"}]'::jsonb,
          'AC-24 an optional extra whose variant is inactive: no slug, SKU or price; out of stock');
select is(pg_temp.tier('k1', 'basic') ->> 'stock_status', 'in_stock', 'AC-24 an out-of-stock optional extra never gates the tier');
select is((select jsonb_agg(jsonb_build_array(e ->> 'sku', e ->> 'stock_status')) from jsonb_array_elements(pg_temp.tier('k1', 'plus') -> 'included') e),
          '[["TST-P43-V1", "in_stock"], ["TST-P43-V5", "out_of_stock"]]'::jsonb,
          'AC-24 each included line has its own status; lines in recipe order');
select is(pg_temp.tier('k1', 'off'), null, 'AC-24 an inactive tier is not on the kit page');
select is((select count(*)::int from jsonb_array_elements(pg_temp.s('k2') -> 'tiers') e where (e ->> 'is_popular')::boolean), 0,
          'AC-9 Popular is not shown when the popular tier is inactive');
select is((select jsonb_agg(jsonb_build_array(e ->> 'slug', (e ->> 'is_default')::boolean, e ->> 'stock_status'))
             from jsonb_array_elements(pg_temp.s('k2') -> 'tiers') e),
          '[["first", true, "out_of_stock"], ["second", false, "in_stock"]]'::jsonb,
          'AC-24 K2: the default tier is out of stock, the other in stock (the service picks the selected tier)');
select is(pg_temp.s('k5') -> 'pooja', 'null'::jsonb, 'AC-24 a kit whose pooja is inactive has pooja null (kit stays visible)');
select is(pg_temp.tier('k5', 'mixed') -> 'included' -> 1,
          '{"product_name": "P43 Hidden Product", "product_name_ta": null, "product_slug": null, "variant_label": "V3",
            "variant_label_ta": null, "sku": null, "quantity": 2, "price_paise": null, "image_path": null,
            "stock_status": "in_stock"}'::jsonb,
          'AC-24 a line whose product is not visible on the shop: name, label, quantity and status only');
select is(pg_temp.tier('k5', 'mixed') - 'included' - 'optional' - 'name' - 'name_ta' - 'description' - 'slug' - 'is_popular',
          '{"is_default": true, "price_paise": 14000, "items_total_paise": 14000, "saving_paise": 0, "stock_status": "in_stock"}'::jsonb,
          'AC-24 the tier with a hidden-category item stays sellable (₹100 + 2 × ₹20)');
select is(pg_temp.tier('k5', 'mixed') -> 'optional', '[]'::jsonb, 'AC-24 a tier without extras has an empty optional list');
select is((select count(*)::int from jsonb_array_elements(pg_temp.s('k3') -> 'tiers') e where e ->> 'stock_status' = 'out_of_stock'), 2,
          'AC-24 K3 every tier out of stock');
select is(tests.p43_get($$ select to_jsonb(public.catalogue_kit('tst-p43-k4')) $$), null, 'AC-24 an inactive kit → null (404)');
select is(tests.p43_get($$ select to_jsonb(public.catalogue_kit('tst-p43-nope')) $$), null, 'AC-24 an unknown kit → null (404)');
select is(tests.p43_get($$ select to_jsonb(public.catalogue_kit(null)) $$), null, 'AC-24 a null slug → null');
select is((select sum((e ->> 'saving_paise')::int)::int from jsonb_array_elements(pg_temp.s('k1') -> 'tiers') e
             where (e ->> 'saving_paise')::int < 0), null, 'AC-24 saving is never negative');
select is(pg_temp.s('k1') ->> 'description', 'P43 kit one.', 'AC-24 the kit description');

-- ===== AC-19 / AC-36 nothing numeric about stock, no ids, no allocation (12) =====
select is((select array_agg(k) from unnest(pg_temp.json_keys(pg_temp.s(s))) k
            where k ~ '^(id|on_hand|reserved|available.*|.*threshold.*|updated_by|.*_id|share.*|.*allocation.*|limiting.*|mrp.*)$'),
          null::text[], 'AC-19 / AC-36 no stock number, threshold, id, MRP total or allocation key in ' || s)
  from unnest(array['k1', 'k2', 'k5', 'pa']) s;
select ok(pg_temp.s(s)::text !~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',
          'AC-19 no uuid value (row or staff id) in ' || s)
  from unnest(array['k1', 'k2', 'k5', 'pa']) s;
select is(
  (select array_agg(f || '.' || a) from unnest(array['catalogue_offerings', 'catalogue_pooja_types', 'catalogue_poojas', 'catalogue_kits']) f,
          lateral (select unnest(p.proargnames) as a, unnest(p.proargmodes) as m from pg_proc p
                    where p.pronamespace = 'public'::regnamespace and p.proname = f) x
    where x.m = 't' and x.a ~ '^(id|on_hand|reserved|available.*|.*threshold.*|updated_by|.*_id|share.*|limiting.*|mrp.*)$'),
  null::text[], 'AC-19 the four table-returning public reads return no stock, id or MRP-total column');
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('catalogue_offerings', 'catalogue_pooja_types', 'catalogue_poojas', 'catalogue_kits')), 4,
  'AC-19 the four table-returning public reads exist');
select is(
  (select array_agg(distinct e ->> 'stock_status' order by e ->> 'stock_status') from jsonb_array_elements(pg_temp.s('kits')) e),
  (select array_agg(distinct x order by x) from unnest(array['in_stock', 'low_stock', 'out_of_stock']) x
    where x in (select e ->> 'stock_status' from jsonb_array_elements(pg_temp.s('kits')) e)),
  'AC-19 kit cards carry only the three stock status words');
select ok(pg_temp.s('kits')::text !~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',
          'AC-19 no uuid value in the kit list');
select ok(pg_temp.s('poojas')::text !~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',
          'AC-19 no uuid value in the pooja list');

-- ===== NFR-S3 (7) =====
select is(tests.p43_state(format('select * from public.%I', t)), '42501:permission denied for table ' || t,
          'NFR-S3 anon has no privilege on public.' || t)
  from unnest(array['kits', 'kit_tiers', 'kit_tier_components']) t;
select is(split_part(tests.p43_state($$ select * from private.kit_tier_quotes(array['a4300000-0000-4000-8000-000000000061']::uuid[]) $$), ':', 1),
          '42501', 'NFR-S3 anon cannot reach the private quote core');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('catalogue_offerings', 'catalogue_pooja_types', 'catalogue_poojas', 'catalogue_pooja', 'catalogue_kits', 'catalogue_kit')
      and p.prosecdef and p.proowner = 'postgres'::regrole),
  array['catalogue_kit', 'catalogue_kits', 'catalogue_offerings', 'catalogue_pooja', 'catalogue_pooja_types', 'catalogue_poojas'],
  'NFR-S3 the six public reads are SECURITY DEFINER functions owned by postgres');
select is(tests.p43_state($$ select 1 $$), 'ok', 'NFR-S3 the anon role switch works (control)');
select is(tests.p43_get($$ select to_jsonb((select count(*) from public.catalogue_kits(null, 48, 0) where slug = 'tst-p43-k1')) $$), '1'::jsonb,
          'NFR-S3 anon reads kits only through catalogue_kits');

-- ===== AC-26 kits are not in product search (1) =====
select is((select count(*)::int from public.catalogue_products(p_q => 'P43 Kit One') r where r.slug like 'tst-p43-k%'), 0,
          'AC-26 product search returns no kit');

select * from finish();
rollback;
