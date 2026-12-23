-- Exact row count of every table in public, for the before/after comparison in apply-dev-migrations.yml.
-- Read only. The two outputs must be identical: a migration run must not add, change or remove data rows.
select t.table_name,
       (xpath('/row/c/text()',
              query_to_xml(format('select count(*) as c from %I.%I', t.table_schema, t.table_name),
                           false, true, '')))[1]::text::bigint as row_count
  from information_schema.tables t
 where t.table_schema = 'public' and t.table_type = 'BASE TABLE'
 order by t.table_name;
