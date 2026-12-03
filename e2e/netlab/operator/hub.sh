#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")" && pwd)
bundle=$1
dist=$2
work=${NETLAB_WORK:?}
[[ $(ip netns identify) == "${NETLAB_ID:?}-internet" ]]
export DATABASE_URL='postgresql://netlab@127.0.0.1:58432/rooms?sslmode=disable'
pgbin=$(pg_config --bindir)
children=()
cleanup() {
 for pid in "${children[@]}"; do kill -TERM "$pid" 2>/dev/null || true; done
 wait 2>/dev/null || true
 "$pgbin/pg_ctl" -D "$work/db" -m fast -w stop >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 1' INT TERM
"$pgbin/initdb" -D "$work/db" -U netlab -A trust --no-locale >/dev/null
"$pgbin/pg_ctl" -D "$work/db" -l /dev/null -o "-h 127.0.0.1 -p 58432 -k $work -c log_connections=off -c log_disconnections=off -c log_statement=none" -w start >/dev/null
"$pgbin/createdb" -h 127.0.0.1 -p 58432 -U netlab rooms
psql "$DATABASE_URL" -q -c 'CREATE SCHEMA p2party_rendezvous'
env P2PARTY_ROLES=introduce P2PARTY_ORIGIN=https://validator-1.p2party.com P2PARTY_OPERATOR_NAME=p2party P2PARTY_STATE_DIR="$work/operator" \
 RENDEZVOUS_ORIGINS=https://validator-1.p2party.com,https://validator-2.p2party.com RENDEZVOUS_STORE_PORTS=58491,58492 \
 RENDEZVOUS_WORK_BITS=4 RENDEZVOUS_UPLINK_BPS=9100000 PORT=58490 SIGNALING_BIND_HOST=127.0.0.1 \
 bun --no-env-file "$bundle" >/dev/null 2>&1 & children+=("$!")
turnserver -n --stun-only --no-rfc5780 --no-cli --no-tls --no-dtls --listening-ip=198.19.0.1 --listening-port=58478 --pidfile="$work/stun.pid" --log-file=stdout >/dev/null 2>&1 & children+=("$!")
dnsmasq --keep-in-foreground --bind-dynamic --listen-address=198.19.0.1 --port=58453 --no-resolv --no-poll --local='/#/' --pid-file="$work/dns.pid" --log-facility=- >/dev/null 2>&1 & children+=("$!")
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=p2party.com' -addext 'subjectAltName=DNS:p2party.com,DNS:*.p2party.com' -keyout "$work/tls.key" -out "$work/tls.crt" >/dev/null 2>&1
bun --no-env-file "$root/front.mjs" "$work" "$dist" >/dev/null 2>&1 & children+=("$!")
for _ in {1..100}; do
 if curl -fsSk -H 'Host: validator-1.p2party.com' https://127.0.0.1:58443/service/terms >/dev/null 2>&1 &&
    curl -fsSk -H 'Host: p2party.com' https://127.0.0.1:58443/robots.txt >/dev/null 2>&1; then touch "$work/ready"; wait -n; exit 1; fi
 sleep .15
done
echo 'Local role did not become ready' >&2
for service in backend front; do
 if [[ $service == backend ]]; then url=http://127.0.0.1:58490/service/terms; else url=https://127.0.0.1:58443/service/terms; fi
 curl -sk -o /dev/null -w "$service %{http_code}\n" -H 'Host: validator-1.p2party.com' "$url" || true
done
curl -sk -o /dev/null -w "website %{http_code}\n" -H 'Host: p2party.com' https://127.0.0.1:58443/robots.txt || true
exit 2
