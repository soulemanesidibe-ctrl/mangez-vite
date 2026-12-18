# Tests SQL locaux

Rejoue toutes les migrations sur un Postgres 16 local, avec des bouchons pour `auth`, `cron` et les rôles Supabase,
puis exécute les scénarios. Aucune base distante n'est touchée.

```bash
createdb mv_test
psql -d mv_test -f supabase/tests/stub_supabase.sql
for f in supabase/migrations/*.sql; do sed 's/create extension if not exists pg_cron;//' "$f" | psql -d mv_test -v ON_ERROR_STOP=1 -q; done
psql -d mv_test -f supabase/tests/fidelite_quartier_test.sql
```
