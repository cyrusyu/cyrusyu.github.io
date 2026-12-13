#!/usr/bin/env bash
# Runs the SQL tests against a local Postgres (default: port 54329 on /tmp socket).
set -euo pipefail
cd "$(dirname "$0")/.."
PGOPTS=(-h "${PGHOST:-/tmp}" -p "${PGPORT:-54329}" -U "${PGUSER:-postgres}" -v ON_ERROR_STOP=1 -q -X)
DB=lintel_test
psql "${PGOPTS[@]}" -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
psql "${PGOPTS[@]}" -d $DB -f test/stub.sql >/dev/null
psql "${PGOPTS[@]}" -d $DB -f generated/fair_housing_rules.sql >/dev/null
psql "${PGOPTS[@]}" -d $DB -f schema.sql >/dev/null
psql "${PGOPTS[@]}" -d $DB -f schema.sql >/dev/null   # must be safe to run twice
for t in test/[0-9]*.sql; do
  psql "${PGOPTS[@]}" -d $DB -f "$t" 2>&1 | sed "s#^#$(basename "$t"): #"
  echo "PASS $(basename "$t")"
done
node test/parity.mjs
