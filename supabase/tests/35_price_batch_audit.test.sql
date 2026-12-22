-- 03b step 7 · batch marker on catalogue audit entries (spec Part A §4 section 8 + audit_log_batch_idx; NFR-S4).
--   AC-23 each variant changed by bulk_price_apply gets exactly one product_variant.updated entry written by the
--         03a trigger: only the changed fields {old, new} in paise, actor = SA, source 'app', sku, product_id, plus
--         batch_id (one uuid per batch) and batch_rule {mode, value, apply_to_mrp} (value in basis points for %,
--         in paise for ₹ and set); key set exactly {batch_id, batch_rule, changes, product_id, sku, source}
--         single edit, activation and creation keep exactly the 03a key sets; leak check: a single edit after a
--         batch IN THE SAME TRANSACTION carries no batch_id; an INSERT while a marker is set is never tagged;
--         audit_log_batch_idx exists, is partial and is on (details ->> 'batch_id')
--   NFR-S4 the marker sannidhi.price_batch is set only inside bulk_price_apply (and read only by the trigger) and
--         is reset before bulk_price_apply returns
-- Red first: fails on `function public.bulk_price_apply(...) does not exist` / missing index.
-- Negative control (run once by the tester, not committed): a bulk_price_apply without the final
-- set_config('sannidhi.price_batch', '', true) turns the leak checks red.
-- Own rows only (ids a3500000-…, SKUs TST-P35-…); passes with or without seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

select tests.create_user('p35-sa', array['store_admin']::public.staff_role[]);

insert into public.categories (id, slug, name, is_active) values
  ('a3500000-0000-4000-8000-000000000001', 'tst-p35-cat', 'P35 Category', false);
insert into public.products (id, category_id, slug, name, is_active) values
  ('a3500000-0000-4000-8000-000000000011', 'a3500000-0000-4000-8000-000000000001', 'tst-p35-prod', 'P35 Product', false);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise, is_active) values
  ('a3500000-0000-4000-8000-000000000021', 'a3500000-0000-4000-8000-000000000011', 'TST-P35-A', 'A', 1000, 2000, false),
  ('a3500000-0000-4000-8000-000000000022', 'a3500000-0000-4000-8000-000000000011', 'TST-P35-B', 'B', 2000, 4000, false),
  ('a3500000-0000-4000-8000-000000000023', 'a3500000-0000-4000-8000-000000000011', 'TST-P35-C', 'C', 100, 200, false),
  ('a3500000-0000-4000-8000-000000000024', 'a3500000-0000-4000-8000-000000000011', 'TST-P35-D', 'D', 3000, 6000, false);

create function tests.p35_entries(p_variant uuid) returns setof public.audit_log
language sql stable security definer set search_path = '' as $$
  select a.* from public.audit_log a where a.entity_id = p_variant and a.action = 'product_variant.updated' $$;
create function tests.p35_keys(p_details jsonb) returns text[] language sql immutable as $$
  select array_agg(k order by k) from jsonb_object_keys(p_details) k $$;
grant execute on function tests.p35_entries(uuid), tests.p35_keys(jsonb) to authenticated;

-- ===== batch 1: +15 % (1500 bp), MRP not ticked, over A, B, C (C rounds back: no change) =====
select tests.as('p35-sa');
select is((select (count(*) filter (where changed))::int from public.bulk_price_apply('percent', 1500, false,
             array['a3500000-0000-4000-8000-000000000021', 'a3500000-0000-4000-8000-000000000022', 'a3500000-0000-4000-8000-000000000023']::uuid[],
             array[1000::bigint, 2000, 100], array[2000::bigint, 4000, 200], 'c3500000-0000-4000-8000-000000000001')),
  2, 'AC-23 batch 1 changes A and B (C rounds back to ₹1)');
select is(current_setting('sannidhi.price_batch', true), '', 'NFR-S4 the batch marker is reset when bulk_price_apply returns');
select is((select count(*)::int from tests.p35_entries('a3500000-0000-4000-8000-000000000021')), 1,
  'AC-23 exactly one entry for a changed variant');
select is((select count(*)::int from tests.p35_entries('a3500000-0000-4000-8000-000000000023')), 0,
  'AC-23 no entry for a "no change" variant');
select is((select tests.p35_keys(details) from tests.p35_entries('a3500000-0000-4000-8000-000000000021')),
  array['batch_id', 'batch_rule', 'changes', 'product_id', 'sku', 'source'], 'AC-23 batch entry key set is exactly the 03a keys + batch_id + batch_rule');
select is((select details from tests.p35_entries('a3500000-0000-4000-8000-000000000021')),
  jsonb_build_object('changes', jsonb_build_object('price_paise', jsonb_build_object('old', 1000, 'new', 1200)),
                     'source', 'app', 'sku', 'TST-P35-A', 'product_id', 'a3500000-0000-4000-8000-000000000011',
                     'batch_id', 'c3500000-0000-4000-8000-000000000001',
                     'batch_rule', jsonb_build_object('mode', 'percent', 'value', 1500, 'apply_to_mrp', false)),
  'AC-23 details: only price changed {old 1000, new 1200}, source app, sku, product_id, batch_id, rule in basis points');
select is((select actor_id::text || '|' || action || '|' || entity_type from tests.p35_entries('a3500000-0000-4000-8000-000000000022')),
  tests.user_id('p35-sa') || '|product_variant.updated|product_variants', 'AC-23 actor = the store admin, action and entity as 03a');
select is((select array_agg(distinct details ->> 'batch_id') from tests.p35_entries('a3500000-0000-4000-8000-000000000021')
            union all select array_agg(distinct details ->> 'batch_id') from tests.p35_entries('a3500000-0000-4000-8000-000000000022') limit 1),
  array['c3500000-0000-4000-8000-000000000001'], 'AC-23 the batch id is the one passed in');
select is((select count(distinct a.details ->> 'batch_id')::int from public.audit_log a
            where a.entity_id in ('a3500000-0000-4000-8000-000000000021', 'a3500000-0000-4000-8000-000000000022')
              and a.details ? 'batch_id'), 1, 'AC-23 one shared batch id across the batch');

-- ===== leak check: a single edit after the batch, same transaction =====
select is(tests.row_count($$ update public.product_variants set price_paise = 1300 where id = 'a3500000-0000-4000-8000-000000000021' $$), 1,
  'AC-23 a single price edit after the batch, in the same transaction');
select is((select tests.p35_keys(details) from tests.p35_entries('a3500000-0000-4000-8000-000000000021') where details -> 'changes' -> 'price_paise' ->> 'new' = '1300'),
  array['changes', 'product_id', 'sku', 'source'], 'AC-23 leak check: the later single edit carries no batch_id (exact 03a key set)');
select is(tests.row_count($$ update public.product_variants set is_active = true where id = 'a3500000-0000-4000-8000-000000000022' $$), 1,
  'AC-23 an activation after the batch');
select is((select tests.p35_keys(details) from tests.p35_entries('a3500000-0000-4000-8000-000000000022') where details -> 'changes' ? 'is_active'),
  array['changes', 'product_id', 'sku', 'source'], 'AC-23 activation keeps exactly the 03a key set');
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise)
  values ('a3500000-0000-4000-8000-000000000025', 'a3500000-0000-4000-8000-000000000011', 'TST-P35-E', 'E', 500, 500);
select is((select array_agg(tests.p35_keys(a.details)) from public.audit_log a where a.entity_id = 'a3500000-0000-4000-8000-000000000025'),
  array[array['changes', 'product_id', 'sku', 'source']], 'AC-23 creation keeps exactly the 03a key set');

-- ===== batch 2: ₹ change (paise), MRP ticked =====
select is((select count(*)::int from public.bulk_price_apply('amount', 2000, true, array['a3500000-0000-4000-8000-000000000024']::uuid[],
             array[3000::bigint], array[6000::bigint], 'c3500000-0000-4000-8000-000000000002') where changed), 1,
  'AC-23 batch 2 (+₹20, MRP ticked) changes D');
select is((select details -> 'changes' from tests.p35_entries('a3500000-0000-4000-8000-000000000024')),
  jsonb_build_object('price_paise', jsonb_build_object('old', 3000, 'new', 5000), 'mrp_paise', jsonb_build_object('old', 6000, 'new', 8000)),
  'AC-23 ticked: changes list price and MRP {old, new} in paise');
select is((select details -> 'batch_rule' from tests.p35_entries('a3500000-0000-4000-8000-000000000024')),
  jsonb_build_object('mode', 'amount', 'value', 2000, 'apply_to_mrp', true), 'AC-23 batch_rule value for a ₹ change is in paise');

-- ===== an INSERT while a marker is set is never tagged (UPDATE-only branch) =====
select tests.as('postgres');
select set_config('sannidhi.price_batch', '{"id": "c3500000-0000-4000-8000-0000000000ff", "rule": {"mode": "percent", "value": 10, "apply_to_mrp": false}}', true);
insert into public.product_variants (id, product_id, sku, label, price_paise, mrp_paise)
  values ('a3500000-0000-4000-8000-000000000026', 'a3500000-0000-4000-8000-000000000011', 'TST-P35-F', 'F', 500, 500);
select is((select count(*)::int from public.audit_log a where a.entity_id = 'a3500000-0000-4000-8000-000000000026' and a.details ? 'batch_id'), 0,
  'AC-23 a variant INSERT while a marker is set carries no batch_id');
select set_config('sannidhi.price_batch', '', true);

-- ===== index =====
select ok(to_regclass('public.audit_log_batch_idx') is not null, 'AC-23 index audit_log_batch_idx exists');
select ok(coalesce((select i.indpred is not null from pg_index i where i.indexrelid = to_regclass('public.audit_log_batch_idx')), false),
  'AC-23 audit_log_batch_idx is partial');
select ok(coalesce(pg_get_indexdef(to_regclass('public.audit_log_batch_idx')) ~ $re$details ->> 'batch_id'::text$re$, false)
          and coalesce(pg_get_indexdef(to_regclass('public.audit_log_batch_idx')) ~ $re$WHERE \(details \? 'batch_id'::text\)$re$, false),
  'AC-23 audit_log_batch_idx is on (details ->> ''batch_id'') where details ? ''batch_id''');

-- ===== NFR-S4 the marker is written only by bulk_price_apply, read only by the audit trigger =====
select is((select array_agg(n.nspname || '.' || p.proname order by n.nspname, p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.prosrc ~ $re$set_config\(\s*'sannidhi\.price_batch'$re$),
  array['public.bulk_price_apply'], 'NFR-S4 sannidhi.price_batch is set only inside public.bulk_price_apply');
select is((select array_agg(n.nspname || '.' || p.proname order by n.nspname, p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.prosrc ~ 'sannidhi\.price_batch'),
  array['private.audit_catalogue_change', 'public.bulk_price_apply'], 'NFR-S4 only the audit trigger reads the marker');
select ok((select p.prosrc ~ $re$set_config\(\s*'sannidhi\.price_batch',\s*'',\s*true\)$re$ from pg_proc p
            where p.oid = 'public.bulk_price_apply(text, bigint, boolean, uuid[], bigint[], bigint[], uuid)'::regprocedure),
  'NFR-S4 bulk_price_apply resets the marker to '''' (transaction-local)');
select ok((select count(*) = 0 from public.audit_log a where a.details ->> 'batch_id' = 'c3500000-0000-4000-8000-0000000000ff'),
  'NFR-S4 no entry carries the hand-set marker id');

select * from finish();
rollback;
