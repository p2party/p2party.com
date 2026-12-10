#!/bin/bash
# The local stack for e2e/one-room.mjs, on loopback ports above 5000:
#
#   P2PARTY_SERVER_ARCHIVE=/path/to/p2party-server-copy \
#   SHOTS=/path/to/screenshots bash e2e/one-room-stack.sh
#
# P2PARTY_SERVER_ARCHIVE is a copy of p2party-server (git archive of the
# branch under test, its node_modules linked, `prisma generate` run). This
# script starts a throwaway PostgreSQL, migrates it, and runs two servers in
# the shape production takes at the cutover: one operator key signs both, as
# it will sign signaling.p2party.com and validator-1.p2party.com. The first
# has the signal role and a fresh DOOR_TAG_SECRET; the second runs the two
# introduction stores and publishes the operator's address lookup. Each signs
# its own descriptor, and `scripts/serverDirectory.mjs --local` verifies both
# and makes the build's directory from them, as `--write` does for
# production, and fails if a room link would find no backup way in. The site
# is built to name that directory (VITE_SERVER_DIRECTORY, VITE_INVITE_ORIGIN),
# served, and e2e/one-room.mjs runs in Chromium and WebKit at 390x700 and
# 1366x800; then e2e/developers-example.mjs runs the developers page's
# example against the same servers. Nothing it starts outlives it. Rebuild the site afterwards (npm
# run build): the stack's build names loopback servers.
#
# What differs from production: both servers listen on loopback without TLS,
# so the directory's signal URL is ws: where the operator signed wss:; they
# share one PostgreSQL; neither publishes a relay, so an arrival by the
# server stays direct; and the browsers reach the stores through
# e2e/one-room.mjs, which sends their requests to the second server.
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
  status=$?
  if [[ $status != 0 ]]; then
    for log in migrate build; do
      if [[ -f "$work/$log.log" ]]; then tail -40 "$work/$log.log"; fi
    done
  fi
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
introport=$(free_port)
stores="$(free_port),$(free_port)"
mkdir -p "$work/signal" "$work/introduce"
node -e 'process.stdout.write(require("node:crypto").generateKeyPairSync("ed25519").privateKey.export({ format: "pem", type: "pkcs8" }))' >"$work/operator.pem"
chmod 600 "$work/operator.pem"
# Run in the background, it becomes the server, so `kill` reaches it.
serve() {
  cd "$server" && exec env -i PATH="$PATH" HOME="$HOME" DATABASE_URL="$db" \
    SIGNALING_BIND_HOST=127.0.0.1 P2PARTY_OPERATOR_KEY_FILE="$work/operator.pem" \
    "$@" bun --no-env-file src/index.ts
}
serve PORT="$sigport" SIGNALING_HOST="127.0.0.1:$sigport" \
  DOOR_TAG_SECRET="$(openssl rand -hex 32)" P2PARTY_ROLES=signal \
  P2PARTY_ORIGIN=https://signaling.p2party.com P2PARTY_STATE_DIR="$work/signal" \
  >"$work/signal.log" 2>&1 &
pids+=($!)
# The second server signs the operator name production's validator-1 signs,
# which a browser matches against the lookup it agreed to; the signaling
# server signs its host name, as production's does.
serve PORT="$introport" P2PARTY_ROLES=introduce \
  P2PARTY_ORIGIN=https://validator-1.p2party.com P2PARTY_STATE_DIR="$work/introduce" \
  P2PARTY_OPERATOR_NAME=p2party P2PARTY_LOOKUP_URLS=stun:stun.p2party.com:3478 \
  RENDEZVOUS_ORIGINS=https://validator-1.p2party.com,https://validator-2.p2party.com \
  RENDEZVOUS_STORE_PORTS="$stores" RENDEZVOUS_RECEIVERS="" \
  >"$work/introduce.log" 2>&1 &
pids+=($!)
for _ in $(seq 1 150); do
  curl -sf -o /dev/null -H "host: validator-1.p2party.com" "http://127.0.0.1:$introport/service/terms" &&
    curl -sf -o /dev/null "http://127.0.0.1:$sigport/.well-known/p2party-server.json" && break
  sleep 0.2
done
directory=$(cd "$site" && node scripts/serverDirectory.mjs --local \
  "https://signaling.p2party.com=http://127.0.0.1:$sigport" \
  "https://validator-1.p2party.com=http://127.0.0.1:$introport")

webport=${WEBPORT:-$(free_port)}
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
    APP_URL="http://127.0.0.1:$webport" STACK_URL="http://127.0.0.1:$introport" \
      BROWSER="$browser" VIEWPORT="$viewport" \
      node "$site/e2e/one-room.mjs" || status=1
  done
done
# The developers page's example, built by Vite and filled from this stack's
# directory as the page fills it from the bundled one.
DIRECTORY="$directory" SHOTS="${SHOTS:-}" node "$site/e2e/developers-example.mjs" || status=1
if [[ $status != 0 ]]; then tail -40 "$work/signal.log" "$work/introduce.log"; fi
exit $status
