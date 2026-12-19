#!/usr/bin/env bash
# Local SQL tests for 0027_oauth_connections.sql. Never point this at production.
# Needs a throw-away local PostgreSQL 16. Usage: PGHOST=<socket dir> PGPORT=<port> drizzle/pending/tests/oauth-0027/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../../.."
T=drizzle/pending/tests/oauth-0027
M=drizzle/migrations/0027_oauth_connections.sql
B="psql -U ${PGUSER:-postgres} -v ON_ERROR_STOP=1 -q"
$B -c "DROP DATABASE IF EXISTS tw_oauth_test" -c "DROP DATABASE IF EXISTS tw_dbg" -c "DROP ROLE IF EXISTS anon" -c "DROP ROLE IF EXISTS authenticated" -c "DROP ROLE IF EXISTS service_role"
$B -c "CREATE DATABASE tw_oauth_test"
P="$B -d tw_oauth_test"
check() { local out; out=$($P -At -F"|" -f "$1"); echo "$(basename "$1"): $out"; [ "${out##*|}" = "t" ] || { echo "CHECK FAILED: $1"; exit 1; }; }
must_fail() { # label, sql
  if $P -c "$2" >/dev/null 2>&1; then echo "UNEXPECTED SUCCESS: $1"; exit 1; fi; echo "blocked: $1"; }

$P -f $T/00_stub.sql
# The postcheck must fail before the migration.
if $P -At -F"|" -f drizzle/pending/0027_oauth_connections.postcheck.sql 2>/dev/null | grep -q "|t$"; then echo "postcheck passed before migration"; exit 1; fi
echo "postcheck correctly fails before migration"
SCHEMA="SELECT md5(string_agg(table_name || '.' || column_name || ':' || data_type || ':' || coalesce(column_default, ''), ',' ORDER BY table_name, column_name)) FROM information_schema.columns WHERE table_schema = 'public'"
COLS_BEFORE=$($P -At -c "SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'api_tokens'")
RESOLVE_MD5=$($P -At -c "SELECT md5(pg_get_functiondef('public.api_resolve_token(text,uuid)'::regprocedure)) || md5(pg_get_functiondef('public._proposal_token_ok(uuid)'::regprocedure))")

# Run twice (apply file the second time): the second run must change nothing.
$P --single-transaction -f $M
S1=$($P -At -c "$SCHEMA")
cmp -s $M drizzle/pending/apply_0027.sql && echo "apply_0027.sql is identical to the migration"
$P --single-transaction -f drizzle/pending/apply_0027.sql
S2=$($P -At -c "$SCHEMA")
[ "$S1" = "$S2" ] || { echo "second run changed the schema"; exit 1; }
echo "ran twice, schema unchanged: $S1"
check drizzle/pending/0027_oauth_connections.postcheck.sql
[ "$RESOLVE_MD5" = "$($P -At -c "SELECT md5(pg_get_functiondef('public.api_resolve_token(text,uuid)'::regprocedure)) || md5(pg_get_functiondef('public._proposal_token_ok(uuid)'::regprocedure))")" ] \
  && echo "existing functions unchanged (api_resolve_token, _proposal_token_ok)" || { echo "existing function changed"; exit 1; }

OUT=$($P -f $T/01_tests.sql 2>&1) || { echo "$OUT" | grep -v "NOTICE:  ok"; echo "SCENARIO TESTS FAILED"; exit 1; }
echo "$OUT" | sed -n 's/^psql:.*NOTICE:  //p'
echo "scenario checks passed: $(grep -c "NOTICE:  ok:" <<<"$OUT")"

# Clients are blocked: tables and functions.
for role in anon authenticated; do
  must_fail "$role select oauth_clients" "SET ROLE $role; SELECT * FROM public.oauth_clients"
  must_fail "$role select oauth_codes" "SET ROLE $role; SELECT * FROM public.oauth_codes"
  must_fail "$role select oauth_retired_refresh" "SET ROLE $role; SELECT * FROM public.oauth_retired_refresh"
  must_fail "$role insert oauth_clients" "SET ROLE $role; INSERT INTO public.oauth_clients (id, client_name, redirect_uris) VALUES ('client_x_00000000001', 'x', ARRAY['https://a.example/cb'])"
  must_fail "$role select api_tokens" "SET ROLE $role; SELECT refresh_hash FROM public.api_tokens"
  must_fail "$role execute oauth_exchange_code" "SET ROLE $role; SELECT public.oauth_exchange_code(repeat('a',64), 'x', NULL, 'https://a.example/cb', repeat('v',43), NULL, repeat('b',64), repeat('c',64))"
  must_fail "$role execute oauth_rotate_refresh" "SET ROLE $role; SELECT public.oauth_rotate_refresh(repeat('a',64), 'x', NULL, repeat('b',64), repeat('c',64))"
  must_fail "$role execute _oauth_pkce_s256" "SET ROLE $role; SELECT public._oauth_pkce_s256('x')"
done

# Rollback: revokes oauth connections, removes 0027, keeps PATs working.
OAUTH_LIVE=$($P -At -c "SELECT count(*) FROM public.api_tokens WHERE kind = 'oauth' AND revoked_at IS NULL")
echo "live oauth connections before rollback: $OAUTH_LIVE"
$P -f drizzle/pending/0027_oauth_connections.rollback.sql
$P -f drizzle/pending/0027_oauth_connections.rollback.sql   # re-runnable
COLS_AFTER=$($P -At -c "SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'api_tokens'")
[ "$COLS_BEFORE" = "$COLS_AFTER" ] && echo "rollback: api_tokens columns back to: $COLS_AFTER" || { echo "rollback left columns: $COLS_AFTER"; exit 1; }
[ "$($P -At -c "SELECT count(*) FROM pg_class WHERE relname IN ('oauth_clients','oauth_codes','oauth_retired_refresh')")" = 0 ] && echo "rollback: oauth tables gone"
[ "$($P -At -c "SELECT count(*) FROM pg_proc WHERE proname LIKE '%oauth%'")" = 0 ] && echo "rollback: oauth functions gone"
[ "$($P -At -c "SET ROLE service_role; SELECT status FROM public.api_resolve_token(encode(sha256('legacy-pat'),'hex'), NULL)")" = ok ] && echo "rollback: legacy PAT still resolves"
[ "$($P -At -c "SET ROLE service_role; SELECT status FROM public.api_resolve_token(encode(sha256('B2'),'hex'), NULL)")" = revoked ] && echo "rollback: former oauth access tokens stay revoked"
[ "$($P -At -c "SELECT count(*) FROM public.api_tokens WHERE revoked_at IS NULL AND token_hash NOT IN (encode(sha256('legacy-pat'),'hex'), encode(sha256('new-pat'),'hex'))")" = 0 ] \
  && echo "rollback: no former oauth row is left live" || { echo "rollback left a live oauth row"; exit 1; }
if $P -At -F"|" -f drizzle/pending/0027_oauth_connections.postcheck.sql 2>/dev/null | grep -q "|t$"; then echo "postcheck passed after rollback"; exit 1; fi
echo "postcheck correctly fails after rollback"

# Re-apply after rollback works.
$P --single-transaction -f $M
check drizzle/pending/0027_oauth_connections.postcheck.sql
$B -c "DROP DATABASE tw_oauth_test"
echo "RUN OK"
