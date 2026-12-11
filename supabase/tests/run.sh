#!/usr/bin/env bash
# Local-only database tests for the multiplayer migration.
#
# Usage: supabase/tests/run.sh
#   PGHOST           local socket directory (default /private/tmp/pupusa-pg-socket)
#   PGPORT           default 55432
#   PUPUSA_TEST_DB   scratch database to drop and recreate (default pupusa_test)
#
# Equivalent manual steps (superuser on a local cluster with the dblink contrib module):
#   psql -d postgres -c 'drop database if exists pupusa_test' -c "create database pupusa_test encoding 'UTF8' template template0"
#   psql -d pupusa_test -v ON_ERROR_STOP=1 -f 00_supabase_stub.sql -1 -f ../migrations/20261211002200_multiplayer.sql
#   psql -d pupusa_test -v ON_ERROR_STOP=1 -o /dev/null -f 01_helpers.sql -f 10_security.sql ... -f 60_concurrency.sql
#
# Refuses TCP hosts so it can never touch a remote database.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"

export PGHOST="${PGHOST:-/private/tmp/pupusa-pg-socket}"
export PGPORT="${PGPORT:-55432}"
DB="${PUPUSA_TEST_DB:-pupusa_test}"

case "$PGHOST" in
  /*) ;;
  *) echo "refusing non-socket PGHOST '$PGHOST' (local unix socket only)" >&2; exit 2 ;;
esac
case "$DB" in
  "" | *[!a-z0-9_]*) echo "invalid PUPUSA_TEST_DB '$DB'" >&2; exit 2 ;;
esac

psql -X -q -v ON_ERROR_STOP=1 -d postgres \
  -c "drop database if exists $DB" \
  -c "create database $DB encoding 'UTF8' template template0"

psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$HERE/00_supabase_stub.sql"
for migration in "$HERE"/../migrations/*.sql; do
  psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -1 -f "$migration"
done

suites=("$HERE/01_helpers.sql")
for suite in "$HERE"/[1-7][0-9]_*.sql; do
  suites+=("$suite")
done

args=()
for suite in "${suites[@]}"; do
  args+=(-f "$suite")
done

psql -X -q -v ON_ERROR_STOP=1 -o /dev/null -d "$DB" "${args[@]}"
echo "all suites passed"
