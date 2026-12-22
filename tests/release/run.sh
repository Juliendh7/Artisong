#!/usr/bin/env bash
# This suite never accepts a database URL. Only a disposable local cluster on loopback.
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
for tool in initdb pg_ctl pg_dump pg_restore createdb node; do command -v "$tool" >/dev/null || { echo "Missing $tool" >&2; exit 1; }; done
unset PGHOSTADDR PGDATABASE PGSERVICE PGSERVICEFILE PGOPTIONS PGPASSWORD PGSSLMODE PGUSER DATABASE_URL
work=$(mktemp -d /tmp/artisong-release.XXXXXXXX)
export PGHOST=127.0.0.1 PGUSER=artisong_test
PGPORT=$(node -e "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})")
PGPASSWORD=$(node -p "require('crypto').randomUUID()")
export PGPORT PGPASSWORD
printf '%s\n' "$PGPASSWORD" > "$work/password"
cleanup(){
 if [[ -f "$work/db/postmaster.pid" ]]; then
  pg_ctl -D "$work/db" -m fast -w stop >/dev/null || return 1
 fi
 rm -rf -- "$work"
}
trap cleanup EXIT
initdb -U "$PGUSER" -D "$work/db" --auth-local=reject --auth-host=scram-sha-256 --pwfile="$work/password" --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$work/db" -l "$work/log" -o "-h 127.0.0.1 -k '' -p $PGPORT -c shared_buffers=32MB" -w start >/dev/null || { cat "$work/log"; exit 1; }
createdb exercise
node tests/release/load.mjs
pg_dump --format=custom --file="$work/game.dump" exercise
createdb recovery
pg_restore --exit-on-error --single-transaction --dbname=recovery "$work/game.dump"
node tests/release/recovery.mjs
