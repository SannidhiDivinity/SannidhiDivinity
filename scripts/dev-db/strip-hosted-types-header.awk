# Removes the one block that `supabase gen types --remote` adds and `--local` (which made src/types/database.ts)
# does not: the __InternalSupabase PostgrestVersion header. It is replaced by the blank "  " line the local
# generator writes in its place, so everything else (every table, function, enum and argument) is still compared
# byte for byte. Seen on dev 2026-12-23 (apply-dev-migrations run 51264522139). Used by apply-dev-migrations.yml.
/^  \/\/ Allows to automatically instantiate createClient with right options$/ && !done { state = 1; next }
state == 1 && /^  \/\/ instead of createClient<Database, \{ PostgrestVersion: 'XX' \}>\(URL, KEY\)$/ { state = 2; next }
state == 2 && /^  __InternalSupabase: \{$/ { state = 3; next }
state == 3 && /^    PostgrestVersion: '[0-9.]+'$/ { state = 4; next }
state == 4 && /^  \}$/ { print "  "; state = 0; done = 1; next }
state != 0 { exit 3 }
{ print }
