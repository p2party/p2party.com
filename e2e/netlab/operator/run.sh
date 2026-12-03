#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")" && pwd)
lab=$(cd "$root/.." && pwd)
site=$(cd "$lab/../.." && pwd)
[[ $(uname -s) == Linux && $EUID -ne 0 ]]
bundle=${NETLAB_SERVER_BUNDLE:?Set NETLAB_SERVER_BUNDLE to an absolute release-built p2party-server.mjs path}
[[ $bundle == /* && -f $bundle && -f $site/dist/index.html ]]
browser_env=()
if [[ -n ${PLAYWRIGHT_BROWSERS_PATH:-} ]]; then
  browser_env=("PLAYWRIGHT_BROWSERS_PATH=$PLAYWRIGHT_BROWSERS_PATH")
fi
engine=${1:-chromium}; mic=${2:-0}
[[ $engine == chromium || $engine == firefox || $engine == webkit ]]
[[ $mic == 0 || $mic == 1 ]]
firefox_prompt=0
if [[ $engine == firefox && $mic == 1 ]]; then firefox_prompt=1; fi
work=$(mktemp -d /tmp/operator-eye.XXXXXXXX)
export NETLAB_WORK=$work NETLAB_ID=p2pl-${work##*.}
printf 'RESULTS %s ENGINE %s MIC %s\n' "$work" "$engine" "$mic"
children=()
inside() { local role=$1; shift
 sudo -n ip netns exec "$NETLAB_ID-$role" runuser -u "$(id -un)" -- env PATH="$PATH" NETLAB_ID="$NETLAB_ID" NETLAB_WORK="$work" NETLAB_BROWSER="$engine" NETLAB_MIC="$mic" NETLAB_FIREFOX_PROMPT="$firefox_prompt" NETLAB_RECEIPTS="${NETLAB_RECEIPTS:-0}" "${browser_env[@]}" "$@"
}
cleanup() {
 local result=$? pgbin
 trap - EXIT INT TERM
 set +e
 pgbin=$(pg_config --bindir)
 # Stop the disposable database while its owning process can still reap it.
 if [[ -f $work/db/PG_VERSION ]] && "$pgbin/pg_ctl" -D "$work/db" status >/dev/null 2>&1; then
   "$pgbin/pg_ctl" -D "$work/db" -m fast -w -t 15 stop >/dev/null 2>&1
 fi
 for pid in "${children[@]}"; do kill -TERM "$pid" 2>/dev/null || true; done
 for r in a b c internet ra rb rc; do
   if sudo -n test -f "/run/p2party-netlab-$NETLAB_ID/$NETLAB_ID-$r"; then
     sudo -n ip netns pids "$NETLAB_ID-$r" | xargs -r sudo -n kill -TERM 2>/dev/null || true
   fi
 done
 wait 2>/dev/null || true
 sudo -n env NETLAB_ID="$NETLAB_ID" NETLAB_OPERATOR_VIEW=1 bash "$lab/setup.sh" down || result=1
 if [[ -d $work/db ]]; then
   for _ in {1..100}; do
     "$pgbin/pg_ctl" -D "$work/db" status >/dev/null 2>&1 || break
     sleep .1
   done
   if "$pgbin/pg_ctl" -D "$work/db" status >/dev/null 2>&1; then
     echo "The private lab database is still running in $work/db" >&2
     result=1
   else
     rm -rf -- "$work/db" || result=1
   fi
 fi
 rm -rf -- "$work/operator" || result=1
 rm -f -- "$work/tls.key" "$work/tls.crt" || result=1
 exit "$result"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
sudo -n env NETLAB_ID="$NETLAB_ID" NETLAB_OPERATOR_VIEW=1 bash "$lab/setup.sh" restricted restricted 50000 20
if [[ $mic == 1 ]]; then sudo -n env NETLAB_ID="$NETLAB_ID" bash "$root/ipv6.sh"; fi
inside internet python3 "$lab/nat-check.py" hub >"$work/reflector.log" 2>&1 & children+=("$!")
for _ in {1..50}; do [[ -s $work/reflector.log ]] && break; sleep .1; done
sides=(a b c)
if [[ $mic == 1 ]]; then sides=(a b); fi
for side in "${sides[@]}"; do inside "$side" python3 "$lab/nat-check.py" "$side" restricted --kbit 50000 --rtt 20 --output "$work/calibration-$side.json"; done
inside internet bash "$root/hub.sh" "$bundle" "$site/dist" >"$work/hub-status" 2>&1 & hub=$!; children+=("$hub")
for _ in {1..200}; do [[ -e $work/ready ]] && break; kill -0 "$hub" 2>/dev/null || break; sleep .1; done
if [[ ! -e $work/ready ]]; then cat "$work/hub-status"; exit 2; fi
for side in "${sides[@]}"; do
 synthetic=0; if [[ $mic == 1 && $side == b ]]; then synthetic=1; fi
 if [[ $firefox_prompt == 1 ]]; then
   inside "$side" env NETLAB_SYNTHETIC_MEDIA="$synthetic" xvfb-run -a bash "$root/firefox-peer.sh" "$root" "$side" >/dev/null 2>&1 &
 else
   inside "$side" env NETLAB_SYNTHETIC_MEDIA="$synthetic" node "$lab/peer.mjs" "$side" "$engine" >/dev/null 2>&1 &
 fi
 children+=("$!")
done
for side in "${sides[@]}"; do
 for _ in {1..350}; do [[ -S $work/$side.sock ]] && break; sleep .1; done
 if [[ ! -S $work/$side.sock ]]; then echo "Missing browser in $side"; exit 3; fi
done
sudo -n ip netns exec "$NETLAB_ID-internet" python3 "$root/packets.py" "$work" >"$work/packet-status" 2>&1 & collector=$!; children+=("$collector")
for _ in {1..80}; do [[ -e $work/packet-ready ]] && break; sleep .1; done
if [[ ! -e $work/packet-ready ]]; then cat "$work/packet-status"; exit 4; fi
touch "$work/sentinel-start"
for side in "${sides[@]}"; do
  inside "$side" curl -fsSk --http1.1 -H 'Connection: close' https://p2party.com/robots.txt >/dev/null
done
rc=0
inside internet node "$root/browser.mjs" || rc=$?
for _ in {1..80}; do [[ -s $work/application.json ]] && break; sleep .1; done
sudo -n kill -TERM "$(cat "$work/packet-ready")" 2>/dev/null || true
for _ in {1..80}; do [[ -s $work/packets.json ]] && break; sleep .1; done
[[ -s $work/application.json && -s $work/packets.json ]] || { cat "$work/packet-status"; exit 5; }
inside internet python3 "$root/assemble.py" "$work" "${sides[@]}"
if [[ $mic == 0 ]]; then
  node "$lab/operator-view.mjs" "$work/operator-view-input.json" >"$work/operator-view-result.json"
fi
exit "$rc"
