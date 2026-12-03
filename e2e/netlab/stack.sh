#!/usr/bin/env bash
# Run as the ordinary test user in the hub or the single-peer loopback fixture.
set -euo pipefail
stack_role=internet
if [[ ${NETLAB_MODE:?} == loopback ]]; then stack_role=a; fi
[[ $(ip netns identify) == "${NETLAB_ID:?}-$stack_role" && $EUID -ne 0 ]]
site=$(cd "$(dirname "$0")/../.." && pwd)
work=${NETLAB_WORK:?}
server=${NETLAB_SERVER:?}
bundle=${NETLAB_BUILD:?}
pgbin=$(pg_config --bindir)
export DATABASE_URL='postgresql://netlab@127.0.0.1:58432/rooms?sslmode=disable' CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1
children=()
cleanup() {
  trap - EXIT TERM INT
  for pid in "${children[@]}"; do kill "$pid" 2>/dev/null || true; done
  "$pgbin/pg_ctl" -D "$work/pg" -m fast stop >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 1' TERM INT
stun_ips=(--listening-ip=127.0.0.1)
if [[ $NETLAB_MODE != loopback ]]; then
  stun_ips+=(--listening-ip=198.19.0.1)
  dnsmasq --keep-in-foreground --bind-dynamic --listen-address=198.19.0.1 --port=58453 \
    --no-resolv --no-poll --local='/#/' --pid-file="$work/dns.pid" --log-facility=- > "$work/dns.log" 2>&1 &
  children+=("$!")
fi
"$pgbin/initdb" -D "$work/pg" -U netlab -A trust --no-locale >/dev/null
"$pgbin/pg_ctl" -D "$work/pg" -l "$work/pg.log" -o "-h 127.0.0.1 -p 58432 -k $work" -w start >/dev/null
"$pgbin/createdb" -h 127.0.0.1 -p 58432 -U netlab rooms
(cd "$server"; bun --no-env-file run db:migrate) > "$work/migrate.log" 2>&1
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c 'CREATE SCHEMA IF NOT EXISTS p2party_rendezvous' >/dev/null
signaling_host=signaling.p2party.com
site_origin=https://p2party.com
proxy=true
if [[ $NETLAB_MODE == loopback ]]; then
  signaling_host=127.0.0.1:58481
  site_origin=http://127.0.0.1:58480
  proxy=false
fi
(cd "$server"; exec env SIGNALING_HOST="$signaling_host" SIGNALING_BIND_HOST=127.0.0.1 PORT=58481 SIGNALING_TRUSTED_ORIGINS="$site_origin" TRUST_LOCAL_PROXY="$proxy" bun --no-env-file run src/index.ts) > "$work/signaling.log" 2>&1 &
children+=("$!")
for n in 1 2; do
  (cd "$bundle"; exec env P2PARTY_STORE_PROTOTYPE=1 P2PARTY_STORE_OPEN_ALLOCATION=1 P2PARTY_STORE_PORT="5849$n" P2PARTY_STORE_PUBLIC_ORIGIN="https://validator-$n.p2party.com" P2PARTY_STORE_WINDOW_MS=500 P2PARTY_STORE_DELIVERY_PROFILE=experimental-compact-v1 P2PARTY_STORE_DB="$work/store-$n.sqlite" P2PARTY_STORE_KEY_FILE="$work/store-$n.key" bun --no-env-file store.mjs) > "$work/store-$n.log" 2>&1 &
  children+=("$!")
done
(cd "$bundle"; exec env RENDEZVOUS_PORT=58490 RENDEZVOUS_STORE_PORTS=58491,58492 RENDEZVOUS_RECEIVERS='' bun --no-env-file gateway.mjs) > "$work/gateway.log" 2>&1 &
children+=("$!")
# STUN only for the baseline. Its address lookup on loopback and the hub is
# local even when a test uses the shipping STUN hostname and port.
turnserver -n --stun-only --no-rfc5780 --no-cli --no-tls --no-dtls "${stun_ips[@]}" --listening-port=58478 --pidfile="$work/stun.pid" --log-file=stdout > "$work/stun.log" 2>&1 &
children+=("$!")
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=p2party.com' -addext 'subjectAltName=DNS:p2party.com,DNS:*.p2party.com,IP:127.0.0.1' -keyout "$work/tls.key" -out "$work/tls.crt" >/dev/null 2>&1
cat > "$work/nginx.conf" <<CONF
pid $work/nginx.pid;
error_log stderr warn;
events { worker_connections 512; }
http {
  include /etc/nginx/mime.types;
  default_type application/octet-stream;
  access_log off;
  client_body_temp_path $work/client;
  proxy_temp_path $work/proxy;
  fastcgi_temp_path $work/fastcgi;
  uwsgi_temp_path $work/uwsgi;
  scgi_temp_path $work/scgi;
  ssl_certificate $work/tls.crt;
  ssl_certificate_key $work/tls.key;
  server {
    listen 58443 ssl default_server;
    listen 127.0.0.1:58480;
    server_name p2party.com localhost;
    root "$site/dist";
    index index.html;
    location / { try_files \$uri \$uri/ =404; }
  }
  server {
    listen 58443 ssl;
    server_name validator-1.p2party.com validator-2.p2party.com;
    client_max_body_size 4m;
    proxy_set_header Host \$host;
    location / { proxy_pass http://127.0.0.1:58490; }
  }
  server {
    listen 58443 ssl;
    server_name signaling.p2party.com;
    location / {
      proxy_http_version 1.1;
      proxy_set_header Host \$host;
      proxy_set_header X-Real-IP \$remote_addr;
      proxy_set_header Upgrade \$http_upgrade;
      proxy_set_header Connection upgrade;
      proxy_pass http://127.0.0.1:58481;
    }
  }
}
CONF
nginx -p "$work" -c "$work/nginx.conf" -g 'daemon off;' > "$work/front.log" 2>&1 &
children+=("$!")
for _ in {1..100}; do
  for pid in "${children[@]}"; do
    if ! kill -0 "$pid" 2>/dev/null; then echo "A local stack process exited" >&2; exit 1; fi
  done
  if curl -fsS http://127.0.0.1:58481/health >/dev/null 2>&1 &&
     curl -fsSk -H 'Host: validator-1.p2party.com' https://127.0.0.1:58443/service/terms >/dev/null 2>&1 &&
     curl -fsS http://127.0.0.1:58480/rooms/ >/dev/null 2>&1; then
    touch "$work/ready"
    wait -n
    exit 1
  fi
  sleep .1
done
echo "The namespace-local room stack did not become ready" >&2
exit 1
