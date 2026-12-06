#!/bin/bash
# The local stack for e2e/one-room.mjs, on loopback ports above 5000:
#
#   P2PARTY_SERVER_ARCHIVE=/path/to/p2party-server-copy \
#   SHOTS=/path/to/screenshots bash e2e/one-room-stack.sh
#
# P2PARTY_SERVER_ARCHIVE is a copy of p2party-server (git archive of the
# branch under test, its node_modules linked, `prisma generate` run). This
# script starts a throwaway PostgreSQL, migrates it, runs the server with the
# signal and introduce roles and a fresh DOOR_TAG_SECRET, builds the site to
# name that server (VITE_SERVER_DIRECTORY, VITE_INVITE_ORIGIN), serves it,
# and runs e2e/one-room.mjs in Chromium and WebKit at 390x700 and 1366x800.
# Nothing it starts outlives it. Rebuild the site afterwards (npm run build):
# the stack's build names loopback servers.
set -euo pipefail
site="$(cd "$(dirname "$0")/.." && pwd)"
server="${P2PARTY_SERVER_ARCHIVE:?Set the server copy path}"
PGBIN="${PGBIN:-/opt/homebrew/opt/postgresql@18/bin}"
export PATH="/opt/homebrew/bin:$PATH"
work="$(mktemp -d /private/tmp/p2party-one-room.XXXXXXXX)"
chmod 700 "$work"
free_port() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); n=s.getsockname()[1]; assert n>5000 and n!=5432; print(n)'; }
pids=()
end() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  "$PGBIN/pg_ctl" -D "$work/pg" -m fast -w stop >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap end EXIT

pgport=$(free_port)
"$PGBIN/initdb" -D "$work/pg" -U p2partylab -A trust --no-locale >/dev/null
"$PGBIN/pg_ctl" -D "$work/pg" -l "$work/pg.log" -o "-h 127.0.0.1 -p $pgport -k $work" -w start >/dev/null
db="postgresql://p2partylab@127.0.0.1:$pgport/postgres?sslmode=disable"
"$PGBIN/psql" "$db" -qc "CREATE SCHEMA p2party_rendezvous" >/dev/null
(cd "$server" && DATABASE_URL="$db" bun --no-env-file node_modules/prisma/build/index.js migrate deploy --schema prisma/schema.prisma >"$work/migrate.log" 2>&1)

sigport=${SIGPORT:-$(free_port)}
stores="$(free_port),$(free_port)"
mkdir -p "$work/state"
(cd "$server" && env -i PATH="$PATH" HOME="$HOME" \
  DATABASE_URL="$db" PORT="$sigport" SIGNALING_BIND_HOST=127.0.0.1 \
  SIGNALING_HOST="127.0.0.1:$sigport" DOOR_TAG_SECRET="$(openssl rand -hex 32)" \
  P2PARTY_ROLES=signal,introduce P2PARTY_STATE_DIR="$work/state" \
  RENDEZVOUS_STORE_PORTS="$stores" RENDEZVOUS_RECEIVERS="" \
  bun --no-env-file src/index.ts >"$work/server.log" 2>&1) &
pids+=($!)
for _ in $(seq 1 150); do
  curl -sf -o /dev/null -H "host: validator-1.p2party.com" "http://127.0.0.1:$sigport/service/terms" && break
  sleep 0.2
done

# One operator runs the stores and the signal role, as the hosted service
# will: a link's backup way is looked for at the stores' operator.
webport=${WEBPORT:-$(free_port)}
key="ed25519.$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')"
directory=$(printf '{"instances":[{"origin":"https://validator-1.p2party.com","operator":{"key":"%s"},"roles":{"signal":{"url":"ws://127.0.0.1:%s/ws"}}}]}' "$key" "$sigport")
# The stack's build is copied out of dist/ (E2E_DIST), so a later build of
# the site does not change what is served. SKIP_BUILD=1 reuses that copy,
# made by an earlier run with the same ports.
served="${E2E_DIST:-$work/dist}"
if [[ -z "${SKIP_BUILD:-}" ]]; then
  (cd "$site" && VITE_INVITE_ORIGIN="http://127.0.0.1:$webport" VITE_SERVER_DIRECTORY="$directory" npm run build >"$work/build.log" 2>&1)
  rm -rf "$served" && cp -R "$site/dist" "$served"
fi
python3 -m http.server "$webport" --bind 127.0.0.1 --directory "$served" >"$work/web.log" 2>&1 &
pids+=($!)
for _ in $(seq 1 50); do curl -sf -o /dev/null "http://127.0.0.1:$webport/" && break; sleep 0.1; done

status=0
for browser in ${BROWSERS:-chromium webkit}; do
  for viewport in ${VIEWPORTS:-390x700 1366x800}; do
    APP_URL="http://127.0.0.1:$webport" STACK_URL="http://127.0.0.1:$sigport" \
      BROWSER="$browser" VIEWPORT="$viewport" \
      node "$site/e2e/one-room.mjs" || status=1
  done
done
if [[ $status != 0 ]]; then tail -40 "$work/server.log"; fi
exit $status
